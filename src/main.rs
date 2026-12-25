//! Local Restaurant: one program on the counter laptop; tablets use it through the browser.

mod api;
mod calls;
mod db;
mod discount;
mod error;
mod menu;
mod orders;
mod report;
mod sheet;
mod update;
mod view;

use std::io::{IsTerminal, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::net::TcpListener;

const HELP: &str = "local-restaurant [--folder DIR] [--port 8080] [--demo] [--no-browser]
  --folder      where the data is kept. Without it: a folder called data next to the
                program if there is one, otherwise local-restaurant-data in your home
  --port        the port tablets connect to
  --demo        fill an empty restaurant with sample tables and dishes
  --no-browser  do not open the counter page";

type Outcome<T> = Result<T, Box<dyn std::error::Error>>;

struct Options {
	folder: PathBuf,
	port: u16,
	demo: bool,
	browser: bool,
}

/// Where the data is kept when --folder is not given.
fn usual_folder() -> Outcome<PathBuf> {
	let program = std::env::current_exe()?;
	if let Some(beside) = program.parent().map(|p| p.join("data")).filter(|f| f.is_dir()) {
		return Ok(beside);
	}
	let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
	let Some(home) = home.filter(|h| !h.is_empty()).map(PathBuf::from) else {
		return Err("Your home folder was not found. Please say where to keep the data, \
			with --folder."
			.into());
	};
	// The name before the first release.
	let earlier = home.join("table-order-data");
	if earlier.is_dir() {
		return Ok(earlier);
	}
	Ok(home.join("local-restaurant-data"))
}

/// Reads the words after the program's name.
fn options() -> Outcome<Options> {
	let (mut folder, mut port, mut demo, mut browser) = (None, 8080, false, true);
	let mut args = std::env::args().skip(1);
	while let Some(arg) = args.next() {
		match arg.as_str() {
			"--folder" => folder = Some(args.next().ok_or(HELP)?.into()),
			"--port" => port = args.next().ok_or(HELP)?.parse()?,
			"--version" => {
				println!("local-restaurant {}", update::VERSION);
				std::process::exit(0);
			}
			"--demo" => demo = true,
			"--no-browser" => browser = false,
			_ => return Err(HELP.into()),
		}
	}
	let folder = folder.map_or_else(usual_folder, Ok)?;
	Ok(Options { folder, port, demo, browser })
}

/// This laptop's address on the Wi-Fi, or None without a network. Nothing is sent; the
/// system only picks a route.
pub fn wifi_address() -> Option<IpAddr> {
	let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
	socket.connect("8.8.8.8:80").ok()?;
	Some(socket.local_addr().ok()?.ip())
}

/// Keeps one copy per day in the backups folder, made at the first start of the day.
fn daily_backup(conn: &rusqlite::Connection, folder: &Path) -> Outcome<()> {
	let backups = folder.join("backups");
	std::fs::create_dir_all(&backups)?;
	let file = backups.join(format!("{}.db", db::today(conn).map_err(|e| e.to_string())?));
	if !file.exists() {
		db::copy_to(conn, &file).map_err(|e| e.to_string())?;
	}
	Ok(())
}

/// Fills an empty restaurant with sample tables and dishes; a used one is left alone.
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

/// Opens the counter page in the usual browser.
fn open_browser(address: &str) {
	let started = if cfg!(windows) {
		Command::new("rundll32").args(["url.dll,FileProtocolHandler", address]).spawn()
	} else {
		Command::new("xdg-open")
			.arg(address)
			.stdout(Stdio::null())
			.stderr(Stdio::null())
			.spawn()
	};
	if started.is_err() {
		println!("Please open this address in your browser: {address}");
	}
}

/// Opens the port. Just after an update, the old program may need a moment to let go.
async fn take_port(port: u16, patient: bool) -> std::io::Result<TcpListener> {
	let mut tries = if patient { 50 } else { 1 };
	loop {
		tries -= 1;
		match TcpListener::bind(("0.0.0.0", port)).await {
			Err(_) if tries > 0 => tokio::time::sleep(Duration::from_millis(200)).await,
			result => return result,
		}
	}
}

/// True when the program on this port is another copy of this one.
fn already_running(port: u16) -> bool {
	let ask =
		|| -> std::io::Result<String> {
			let mut line = TcpStream::connect(("127.0.0.1", port))?;
			line.set_read_timeout(Some(Duration::from_secs(2)))?;
			line.write_all(b"GET /counter HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
			let mut page = String::new();
			line.read_to_string(&mut page)?;
			Ok(page)
		};
	ask().is_ok_and(|page| page.contains("/counter.js"))
}

#[tokio::main]
async fn main() {
	let Err(problem) = run().await else { return };
	eprintln!("{problem}");
	// After a double click the window would close before anyone could read this.
	if cfg!(windows) && std::io::stdin().is_terminal() {
		eprintln!("Press Enter to close.");
		if let Err(e) = std::io::stdin().read_line(&mut String::new()) {
			eprintln!("The keyboard cannot be read: {e}");
		}
	}
	std::process::exit(1);
}

/// The port, or None when this program already runs there.
async fn own_port(port: u16, updated: bool) -> Outcome<Option<TcpListener>> {
	match take_port(port, updated).await {
		Ok(listener) => Ok(Some(listener)),
		Err(_) if already_running(port) => Ok(None),
		Err(e) => Err(format!(
			"Port {port} is used by another program ({e}). Try --port 8090."
		)
		.into()),
	}
}

/// Opens the data, makes the backup of the day and, if asked, adds the samples.
fn open_data(options: &Options) -> Outcome<rusqlite::Connection> {
	std::fs::create_dir_all(&options.folder)?;
	let file = options.folder.join("table-order.db");
	let mut conn = db::open(&file).map_err(|e| e.to_string())?;
	if let Err(e) = daily_backup(&conn, &options.folder) {
		eprintln!("WARNING: today's backup could not be made: {e}");
	}
	if options.demo {
		fill_demo(&mut conn).map_err(|e| e.to_string())?;
	}
	Ok(conn)
}

/// Starts everything and serves the screens until Ctrl+C or an update.
async fn run() -> Outcome<()> {
	let options = options()?;
	// Asked now, because an update renames the running program.
	let program = std::env::current_exe()?;
	let updated = std::env::var_os(update::JUST_UPDATED).is_some();
	let counter = format!("http://localhost:{}/counter", options.port);
	// The port comes first: a second copy must not touch the data.
	let Some(listener) = own_port(options.port, updated).await? else {
		println!("It is already running.");
		if options.browser {
			open_browser(&counter);
		}
		return Ok(());
	};
	let app = api::App {
		conn: Arc::new(Mutex::new(open_data(&options)?)),
		changed: tokio::sync::watch::Sender::new(0),
		joining: Arc::default(),
		folder: options.folder.clone(),
		port: options.port,
		program: program.clone(),
		restart: Arc::default(),
	};
	let restart = app.restart.clone();
	println!("Local Restaurant is running. Keep this window open.");
	println!("Counter:  {counter}");
	println!("Data:     {}", options.folder.display());
	let service = api::router(app).into_make_service_with_connect_info::<SocketAddr>();
	// After an update the page is still open and loads itself again.
	if options.browser && !updated {
		open_browser(&counter);
	}
	tokio::select! {
		ended = axum::serve(listener, service) => ended?,
		stop = tokio::signal::ctrl_c() => stop?,
		() = restart.notified() => {
			// Long enough for the counter to get its answer.
			tokio::time::sleep(Duration::from_millis(500)).await;
			update::restart(&program)?;
		}
	}
	Ok(())
}
