//! Table Order: one program on the counter laptop; tablets use it through the browser.

mod api;
mod db;
mod discount;
mod error;
mod menu;
mod orders;
mod sheet;
mod view;

use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

const HELP: &str = "table-order [--folder DIR] [--port 8080] [--demo]
  --folder  where the data is kept (default: ~/table-order-data)
  --port    the port tablets connect to
  --demo    fill an empty restaurant with sample tables and dishes";

type Outcome<T> = Result<T, Box<dyn std::error::Error>>;

struct Options {
	folder: PathBuf,
	port: u16,
	demo: bool,
}

fn options() -> Outcome<Options> {
	let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
	let folder = PathBuf::from(home.unwrap_or_default()).join("table-order-data");
	let mut found = Options {
		folder,
		port: 8080,
		demo: false,
	};
	let mut args = std::env::args().skip(1);
	while let Some(arg) = args.next() {
		match arg.as_str() {
			"--folder" => found.folder = args.next().ok_or(HELP)?.into(),
			"--port" => found.port = args.next().ok_or(HELP)?.parse()?,
			"--demo" => found.demo = true,
			_ => return Err(HELP.into()),
		}
	}
	Ok(found)
}

/// This laptop's address on the Wi-Fi. Nothing is sent; the system only picks a route.
pub fn wifi_address() -> Option<IpAddr> {
	let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
	socket.connect("8.8.8.8:80").ok()?;
	Some(socket.local_addr().ok()?.ip())
}

/// Keeps one copy per day in the backups folder, made at the first start of the day.
fn daily_backup(conn: &rusqlite::Connection, folder: &Path) -> Outcome<()> {
	let backups = folder.join("backups");
	std::fs::create_dir_all(&backups)?;
	let file = backups.join(format!(
		"{}.db",
		db::today(conn).map_err(|e| e.to_string())?
	));
	if !file.exists() {
		db::copy_to(conn, &file).map_err(|e| e.to_string())?;
	}
	Ok(())
}

fn fill_demo(conn: &mut rusqlite::Connection) -> error::Result<()> {
	let used: i64 = conn.query_row(
		"SELECT (SELECT count(*) FROM menu_item) + (SELECT count(*) FROM dining_table)",
		[],
		|r| r.get(0),
	)?;
	if used > 0 {
		return Ok(());
	}
	for n in 1..=8 {
		menu::save_table(conn, None, &n.to_string())?;
	}
	let dishes = [
		("မုန့်ဟင်းခါး", "Noodles", 2500, true),
		("ရှမ်းခေါက်ဆွဲ", "Noodles", 3000, true),
		("ထမင်းကြော်", "Rice", 3500, true),
		("Chicken curry with rice", "Rice", 5000, true),
		("လက်ဖက်သုပ်", "Salads", 2000, true),
		("Tomato salad", "Salads", 2000, true),
		("လက်ဖက်ရည်", "Drinks", 1000, true),
		("Water", "Drinks", 500, false),
		("Cola", "Drinks", 1200, false),
	];
	for (name, category, price, kitchen) in dishes {
		let dish = menu::Dish {
			id: None,
			name: name.into(),
			category: category.into(),
			price,
			kitchen,
		};
		menu::save_dish(conn, &dish)?;
	}
	Ok(())
}

#[tokio::main]
async fn main() -> Outcome<()> {
	let options = options()?;
	std::fs::create_dir_all(&options.folder)?;
	let mut conn =
		db::open(&options.folder.join("table-order.db")).map_err(|e| e.to_string())?;
	if let Err(e) = daily_backup(&conn, &options.folder) {
		eprintln!("WARNING: today's backup could not be made: {e}");
	}
	if options.demo {
		fill_demo(&mut conn).map_err(|e| e.to_string())?;
	}
	let app = api::App {
		conn: Arc::new(Mutex::new(conn)),
		changed: tokio::sync::broadcast::channel(16).0,
		joining: Arc::default(),
		folder: options.folder.clone(),
		port: options.port,
	};
	let listener = tokio::net::TcpListener::bind(("0.0.0.0", options.port))
		.await
		.map_err(|e| {
			format!(
				"Port {} cannot be used ({e}). Is it already running?",
				options.port
			)
		})?;
	println!("Counter:  http://localhost:{}/counter", options.port);
	println!("Data:     {}", options.folder.display());
	let service = api::router(app).into_make_service_with_connect_info::<SocketAddr>();
	tokio::select! {
		ended = axum::serve(listener, service) => ended?,
		stop = tokio::signal::ctrl_c() => stop?,
	}
	Ok(())
}
