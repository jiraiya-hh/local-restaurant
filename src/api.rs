//! The web side: who may do what, and one address per action.

use crate::db::Role;
use crate::error::{refuse, Error, Result};
use crate::{calls, db, discount, menu, orders, report, sheet, update, view};
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use futures_util::stream::{self, Stream, StreamExt};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::watch;

/// How long a joined device stays joined, in seconds.
const YEAR: u32 = 365 * 24 * 60 * 60;
/// The largest spreadsheet accepted.
const MOST_BYTES: usize = 5 * 1024 * 1024;
/// The largest message a phone may send; a full order is far smaller.
const MOST_WORDS: usize = 64 * 1024;
const PING_EVERY: Duration = Duration::from_secs(8);
/// What browsers must keep to: only our own files run, and no other site shows our pages
/// inside its own, where it could trick somebody into a tap.
const RULES: [(HeaderName, &str); 4] = [
	(
		header::CONTENT_SECURITY_POLICY,
		"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; \
		 base-uri 'none'; form-action 'self'",
	),
	(header::X_FRAME_OPTIONS, "DENY"),
	(header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
	(header::REFERRER_POLICY, "no-referrer"),
];

#[derive(Clone)]
pub struct App {
	pub conn: Arc<Mutex<Connection>>,
	/// Tells every open screen that something changed.
	pub changed: watch::Sender<u64>,
	/// Lets one join attempt through at a time, so the code cannot be guessed quickly.
	pub joining: Arc<tokio::sync::Mutex<()>>,
	pub folder: PathBuf,
	pub port: u16,
	pub program: PathBuf,
	/// Rung when a new version is in place.
	pub restart: Arc<tokio::sync::Notify>,
}

type Done = Result<Json<Value>>;

impl App {
	/// The connection, also after another request failed: SQLite has rolled its work back.
	fn db(&self) -> MutexGuard<'_, Connection> {
		self.conn.lock().unwrap_or_else(|broken| broken.into_inner())
	}

	/// Runs one change and, when it is saved, refreshes every screen.
	fn change(&self, work: impl FnOnce(&mut Connection) -> Result<()>) -> Done {
		work(&mut self.db())?;
		self.changed.send_modify(|count| *count += 1);
		Ok(Json(json!({ "ok": true })))
	}
}

/// Every address of the program: the pages, and one group of actions per kind of screen.
pub fn router(app: App) -> Router {
	let staff = Router::new()
		.route("/api/state", get(state))
		.route("/api/events", get(events))
		.route("/api/line/{id}/status", post(set_status))
		.route("/api/call", post(call))
		.route("/api/call/{id}/answer", post(answer_call))
		.route("/api/call/{id}/end", post(end_call))
		.merge(waiter_actions())
		.merge(kitchen_actions())
		.layer(DefaultBodyLimit::max(MOST_WORDS))
		.route_layer(middleware::from_fn_with_state(app.clone(), only_staff));
	Router::new()
		.merge(pages())
		.route("/api/join", post(join))
		.merge(counter_actions())
		.merge(staff)
		.layer(middleware::from_fn(own_address))
		.layer(middleware::map_response(with_rules))
		.with_state(app)
}

fn counter_actions() -> Router<App> {
	let spreadsheet = post(preview_menu).layer(DefaultBodyLimit::max(MOST_BYTES));
	Router::new()
		.route("/api/dish", post(save_dish))
		.route("/api/dish/{id}/remove", post(remove_dish))
		.route("/api/menu.csv", get(menu_file))
		.route("/api/menu/preview", spreadsheet)
		.route("/api/menu/save", post(save_menu))
		.route("/api/table", post(save_table))
		.route("/api/table/{id}/remove", post(remove_table))
		.route("/api/bill/{id}/pay", post(pay))
		.route("/api/bill/{id}/reopen", post(reopen))
		.route("/api/bill/{id}/discount", post(set_discount))
		.route("/api/bill/{id}/receipt", get(receipt))
		.route("/api/day", get(day))
		.route("/api/report", get(report))
		.route("/api/report.csv", get(report_file))
		.route("/api/shop", get(shop).post(save_shop))
		.route("/api/new-code/{role}", post(new_code))
		.route("/api/backup", get(backup))
		.route("/api/update", get(look_for_update).post(install_update))
		.route_layer(middleware::from_fn(only_counter))
}

fn waiter_actions() -> Router<App> {
	Router::new()
		.route("/api/order", post(place))
		.route("/api/line/{id}/cancel", post(cancel))
		.route("/api/line/{id}/change", post(change_line))
		.route("/api/bill/{id}/ask", post(ask))
		.route("/api/bill/{id}/move", post(move_bill))
		.route_layer(middleware::from_fn(not_kitchen))
}

fn kitchen_actions() -> Router<App> {
	Router::new()
		.route("/api/dish/{id}/available", post(set_available))
		.route("/api/line/{id}/seen", post(seen))
		.route_layer(middleware::from_fn(not_waiter))
}

/// The pages and their files, which are part of the program itself.
fn pages() -> Router<App> {
	const HTML: &str = "text/html; charset=utf-8";
	const SCRIPT: &str = "text/javascript; charset=utf-8";
	const STYLE: &str = "text/css; charset=utf-8";
	let files = [
		("/", HTML, include_str!("../web/index.html")),
		("/waiter", HTML, include_str!("../web/waiter.html")),
		("/kitchen", HTML, include_str!("../web/kitchen.html")),
		("/counter", HTML, include_str!("../web/counter.html")),
		("/style.css", STYLE, include_str!("../web/style.css")),
		("/join.js", SCRIPT, include_str!("../web/join.js")),
		("/words.js", SCRIPT, include_str!("../web/words.js")),
		("/common.js", SCRIPT, include_str!("../web/common.js")),
		("/bills.js", SCRIPT, include_str!("../web/bills.js")),
		("/calls.js", SCRIPT, include_str!("../web/calls.js")),
		("/waiter.js", SCRIPT, include_str!("../web/waiter.js")),
		("/kitchen.js", SCRIPT, include_str!("../web/kitchen.js")),
		("/counter.js", SCRIPT, include_str!("../web/counter.js")),
		("/menu.js", SCRIPT, include_str!("../web/menu.js")),
		("/today.js", SCRIPT, include_str!("../web/today.js")),
		("/reports.js", SCRIPT, include_str!("../web/reports.js")),
		("/setup.js", SCRIPT, include_str!("../web/setup.js")),
		("/update.js", SCRIPT, include_str!("../web/update.js")),
	];
	files.into_iter().fold(Router::new(), |pages, (path, kind, text)| {
		let head = [(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-cache")];
		pages.route(path, get(move || async move { (head, text) }))
	})
}

async fn with_rules(mut answer: Response) -> Response {
	for (name, rule) in RULES {
		answer.headers_mut().insert(name, HeaderValue::from_static(rule));
	}
	answer
}

/// Keeps other websites open on the laptop from acting as the counter: the address must be an
/// IP address or localhost, and a change must be JSON or a plain file, which browsers do not let
/// one site send to another without permission. Browsers also say when another site is asking.
async fn own_address(request: Request, next: Next) -> Response {
	let host = request.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
	let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
	let kind = request.headers().get(header::CONTENT_TYPE).and_then(|k| k.to_str().ok());
	let ours = kind.is_some_and(|k| {
		k.starts_with("application/json") || k == "application/octet-stream"
	});
	if request.method() != Method::GET && !ours {
		return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
	}
	let sender = request.headers().get("sec-fetch-site").and_then(|s| s.to_str().ok());
	let other_site = matches!(sender, Some("cross-site" | "same-site"));
	if other_site && request.uri().path().starts_with("/api/") {
		return StatusCode::FORBIDDEN.into_response();
	}
	if name == "localhost" || name.parse::<IpAddr>().is_ok() {
		return next.run(request).await;
	}
	(StatusCode::FORBIDDEN, "Please open the address shown on the counter screen.")
		.into_response()
}

/// The counter is the laptop that runs this program, and nothing else.
async fn only_counter(
	ConnectInfo(from): ConnectInfo<SocketAddr>,
	request: Request,
	next: Next,
) -> Result<Response> {
	if !from.ip().is_loopback() {
		return Err(Error::NotAllowed("This can only be done on the counter laptop."));
	}
	Ok(next.run(request).await)
}

/// Finds out which screen is asking and passes that on as the request's Role.
async fn only_staff(
	State(app): State<App>,
	ConnectInfo(from): ConnectInfo<SocketAddr>,
	mut request: Request,
	next: Next,
) -> Result<Response> {
	let role = if from.ip().is_loopback() {
		Role::Counter
	} else {
		joined_as(&app.db(), cookie(request.headers(), "staff"))?
	};
	request.extensions_mut().insert(role);
	Ok(next.run(request).await)
}

fn joined_as(conn: &Connection, token: Option<&str>) -> Result<Role> {
	for role in [Role::Waiter, Role::Kitchen] {
		if token == Some(db::setting(conn, &format!("{}_token", role.name()))?.as_str()) {
			return Ok(role);
		}
	}
	Err(Error::NotAllowed("Please join with the code from the counter."))
}

async fn not_kitchen(
	Extension(role): Extension<Role>,
	request: Request,
	next: Next,
) -> Result<Response> {
	if role == Role::Kitchen {
		return Err(Error::NotAllowed("This is for the waiters."));
	}
	Ok(next.run(request).await)
}

async fn not_waiter(
	Extension(role): Extension<Role>,
	request: Request,
	next: Next,
) -> Result<Response> {
	if role == Role::Waiter {
		return Err(Error::NotAllowed("This is for the kitchen."));
	}
	Ok(next.run(request).await)
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
	headers.get(header::COOKIE)?
		.to_str()
		.ok()?
		.split(';')
		.filter_map(|part| part.trim().split_once('='))
		.find(|(key, _)| *key == name)
		.map(|(_, value)| value)
}

#[derive(Deserialize)]
struct Code {
	code: String,
}

/// Lets a device in; its code decides whether it is a waiter or the kitchen.
async fn join(State(app): State<App>, Json(body): Json<Code>) -> Result<Response> {
	let _one_at_a_time = app.joining.lock().await;
	for role in [Role::Waiter, Role::Kitchen] {
		let (code, token) = {
			let conn = app.db();
			let of = |what| db::setting(&conn, &format!("{}_{what}", role.name()));
			(of("code")?, of("token")?)
		};
		if body.code.trim() == code {
			let value = format!(
				"staff={token}; Path=/; Max-Age={YEAR}; HttpOnly; SameSite=Strict"
			);
			let answer = Json(json!({ "role": role.name() }));
			return Ok(([(header::SET_COOKIE, value)], answer).into_response());
		}
	}
	tokio::time::sleep(Duration::from_secs(1)).await;
	refuse("That code is not right. Please look at the counter screen.")
}

async fn state(State(app): State<App>, Extension(role): Extension<Role>) -> Done {
	Ok(Json(view::state(&app.db(), role)?))
}

/// Sends "changed" when something changed, and "ping" while nothing does, so that a
/// tablet notices when it has lost the Wi-Fi.
async fn events(
	State(app): State<App>,
) -> Sse<impl Stream<Item = std::result::Result<Event, Infallible>>> {
	let stream = stream::unfold(app.changed.subscribe(), |mut news| async move {
		let name = match tokio::time::timeout(PING_EVERY, news.changed()).await {
			Err(_) => "ping",
			Ok(Err(_)) => return None, // The program is stopping.
			Ok(Ok(())) => "changed",
		};
		Some((Ok(Event::default().event(name).data("-")), news))
	});
	// Firefox counts the line as open only when the first message arrives.
	let hello = stream::once(async { Ok(Event::default().event("ping").data("-")) });
	Sse::new(hello.chain(stream)).keep_alive(KeepAlive::default())
}

/// The name a device signs with. It is taken on trust, but no phone can sign as the counter
/// or as a screen it is not.
fn signed(role: Role, who: &str) -> Result<String> {
	let name: String = who.trim().chars().take(30).collect();
	let taken = [Role::Counter, Role::Kitchen]
		.iter()
		.any(|other| *other != role && name.eq_ignore_ascii_case(other.name()));
	if name.is_empty() || (taken && role != Role::Counter) {
		return refuse("Please write your name first.");
	}
	Ok(name)
}

async fn place(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Json(mut order): Json<orders::NewOrder>,
) -> Done {
	order.waiter = signed(role, &order.waiter)?;
	app.change(|c| orders::place(c, &order))
}

#[derive(Deserialize)]
struct Status {
	status: String,
	#[serde(default)]
	who: String,
}

/// The kitchen says "ready"; a waiter says "I take it"; neither can do the other's part.
async fn set_status(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
	Json(body): Json<Status>,
) -> Done {
	let serving = body.status == "served";
	if role == Role::Waiter && !serving {
		return Err(Error::NotAllowed("Only the kitchen can do this."));
	}
	if role == Role::Kitchen && serving {
		return Err(Error::NotAllowed("Only a waiter can take the food."));
	}
	let who = if serving { signed(role, &body.who)? } else { String::new() };
	app.change(|c| orders::set_status(c, id, &body.status, &who))
}

#[derive(Deserialize)]
struct Cancel {
	qty: i64,
	who: String,
	#[serde(default)]
	reason: String,
}

async fn cancel(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
	Json(body): Json<Cancel>,
) -> Done {
	let who = signed(role, &body.who)?;
	let at_counter = role == Role::Counter;
	app.change(|c| orders::cancel(c, id, body.qty, &who, &body.reason, at_counter))
}

#[derive(Deserialize)]
struct Changed {
	qty: i64,
	note: String,
	who: String,
}

async fn change_line(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
	Json(body): Json<Changed>,
) -> Done {
	let who = signed(role, &body.who)?;
	app.change(|c| orders::change_line(c, id, body.qty, &body.note, &who))
}

async fn seen(State(app): State<App>, Path(id): Path<i64>) -> Done {
	app.change(|c| orders::seen(c, id))
}

async fn call(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Json(new): Json<calls::NewCall>,
) -> Done {
	app.change(|c| calls::call(c, role, &new))
}

#[derive(Deserialize)]
struct Coming {
	who: String,
}

async fn answer_call(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
	Json(body): Json<Coming>,
) -> Done {
	let who = signed(role, &body.who)?;
	app.change(|c| calls::answer(c, role, id, &who))
}

async fn end_call(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
) -> Done {
	app.change(|c| calls::end(c, role, id))
}

#[derive(Deserialize)]
struct Available {
	available: bool,
}

async fn set_available(
	State(app): State<App>,
	Path(id): Path<i64>,
	Json(body): Json<Available>,
) -> Done {
	app.change(|c| menu::set_available(c, id, body.available))
}

async fn ask(State(app): State<App>, Path(id): Path<i64>) -> Done {
	app.change(|c| orders::ask_for_bill(c, id))
}

#[derive(Deserialize)]
struct Move {
	table_id: i64,
	who: String,
}

async fn move_bill(
	State(app): State<App>,
	Extension(role): Extension<Role>,
	Path(id): Path<i64>,
	Json(body): Json<Move>,
) -> Done {
	let who = signed(role, &body.who)?;
	app.change(|c| orders::move_bill(c, id, body.table_id, &who))
}

async fn save_dish(State(app): State<App>, Json(dish): Json<menu::Dish>) -> Done {
	app.change(|c| menu::save_dish(c, &dish))
}

async fn remove_dish(State(app): State<App>, Path(id): Path<i64>) -> Done {
	app.change(|c| menu::remove_dish(c, id))
}

/// Shows what a spreadsheet would change; saving is a separate step.
async fn preview_menu(State(app): State<App>, file: Bytes) -> Result<Json<sheet::Preview>> {
	Ok(Json(sheet::preview(&app.db(), &file)?))
}

async fn save_menu(State(app): State<App>, Json(dishes): Json<Vec<menu::Dish>>) -> Done {
	app.change(|c| sheet::save(c, dishes))
}

async fn menu_file(State(app): State<App>) -> Result<Response> {
	let head = [
		(header::CONTENT_TYPE, "text/csv; charset=utf-8"),
		(header::CONTENT_DISPOSITION, "attachment; filename=\"menu.csv\""),
	];
	Ok((head, sheet::export(&app.db())?).into_response())
}

#[derive(Deserialize)]
struct Table {
	id: Option<i64>,
	name: String,
}

async fn save_table(State(app): State<App>, Json(body): Json<Table>) -> Done {
	app.change(|c| menu::save_table(c, body.id, &body.name))
}

async fn remove_table(State(app): State<App>, Path(id): Path<i64>) -> Done {
	app.change(|c| menu::remove_table(c, id))
}

#[derive(Deserialize)]
struct Payment {
	total: i64,
	method: String,
}

async fn pay(State(app): State<App>, Path(id): Path<i64>, Json(body): Json<Payment>) -> Done {
	app.change(|c| orders::pay(c, id, body.total, &body.method))
}

async fn set_discount(
	State(app): State<App>,
	Path(id): Path<i64>,
	Json(new): Json<discount::Discount>,
) -> Done {
	app.change(|c| discount::set(c, id, new))
}

async fn reopen(State(app): State<App>, Path(id): Path<i64>) -> Done {
	app.change(|c| orders::reopen(c, id))
}

async fn receipt(State(app): State<App>, Path(id): Path<i64>) -> Done {
	Ok(Json(view::receipt(&app.db(), id)?))
}

#[derive(Deserialize)]
struct Day {
	date: Option<String>,
}

async fn day(State(app): State<App>, Query(q): Query<Day>) -> Done {
	Ok(Json(view::day(&app.db(), q.date)?))
}

#[derive(Deserialize)]
struct Asked {
	period: String,
}

async fn report(State(app): State<App>, Query(q): Query<Asked>) -> Done {
	Ok(Json(report::report(&app.db(), &report::Period::read(&q.period)?)?))
}

async fn report_file(State(app): State<App>, Query(q): Query<Asked>) -> Result<Response> {
	let file = report::spreadsheet(&app.db(), &report::Period::read(&q.period)?)?;
	let name = format!("attachment; filename=\"takings-{}.csv\"", q.period);
	let kind = "text/csv; charset=utf-8".to_string();
	Ok(([(header::CONTENT_TYPE, kind), (header::CONTENT_DISPOSITION, name)], file)
		.into_response())
}

/// What the Set-up page shows: one picture and code for waiters, one for the kitchen.
async fn shop(State(app): State<App>) -> Done {
	let conn = app.db();
	let address = crate::wifi_address().map(|ip| format!("http://{ip}:{}", app.port));
	let mut joins = Vec::new();
	for role in [Role::Waiter, Role::Kitchen] {
		let code = db::setting(&conn, &format!("{}_code", role.name()))?;
		let qr = address.as_ref().and_then(|a| join_picture(&format!("{a}/#{code}")));
		joins.push(json!({ "role": role.name(), "code": code, "qr": qr }));
	}
	Ok(Json(json!({
		"shop": db::setting(&conn, "shop")?, "currency": db::setting(&conn, "currency")?,
		"late_after": db::late_after(&conn)?,
		"address": address, "joins": joins,
	})))
}

/// The address as a QR picture. Without it people can still type the address and the code.
fn join_picture(address: &str) -> Option<String> {
	match qrcode::QrCode::new(address) {
		Ok(code) => {
			let mut picture = code.render::<qrcode::render::svg::Color>();
			Some(picture.min_dimensions(180, 180).build())
		}
		Err(e) => {
			eprintln!("The QR picture could not be made: {e}");
			None
		}
	}
}

#[derive(Deserialize)]
struct Shop {
	shop: String,
	currency: String,
	late_after: i64,
}

async fn save_shop(State(app): State<App>, Json(body): Json<Shop>) -> Done {
	if !(1..=240).contains(&body.late_after) {
		return refuse("Please choose between 1 and 240 minutes.");
	}
	app.change(|c| {
		db::set_setting(c, "late_after", &body.late_after.to_string())?;
		db::set_setting(c, "shop", body.shop.trim())?;
		db::set_setting(c, "currency", body.currency.trim())
	})
}

async fn new_code(State(app): State<App>, Path(role): Path<String>) -> Done {
	let role = match role.as_str() {
		"waiter" => Role::Waiter,
		"kitchen" => Role::Kitchen,
		_ => return refuse("There is no such screen."),
	};
	app.change(|c| db::new_code(c, role))
}

/// Runs slow work, such as a download, without holding up the orders.
async fn aside<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
	match tokio::task::spawn_blocking(work).await {
		Ok(result) => result,
		Err(e) => refuse(format!("This stopped unexpectedly: {e}")),
	}
}

async fn look_for_update() -> Result<Json<update::Offer>> {
	Ok(Json(aside(update::look).await?))
}

/// Backs up the data, puts the new version in place and starts it.
async fn install_update(State(app): State<App>) -> Done {
	{
		let conn = app.db();
		if orders::any_open(&conn)? {
			return refuse("Some tables still have an open bill. Please update when all are paid.");
		}
		db::backup_before_update(&conn, &app.folder, update::VERSION)?;
	}
	let program = app.program.clone();
	aside(move || update::install(&program)).await?;
	app.restart.notify_one();
	Ok(Json(json!({ "ok": true })))
}

/// Downloads a complete copy of the database, for a USB stick.
async fn backup(State(app): State<App>) -> Result<Response> {
	let conn = app.db();
	let path = app.folder.join("backup-download.tmp");
	let read = || -> std::io::Result<Vec<u8>> {
		if path.exists() {
			std::fs::remove_file(&path)?;
		}
		db::copy_to(&conn, &path).map_err(|e| std::io::Error::other(e.to_string()))?;
		let bytes = std::fs::read(&path)?;
		std::fs::remove_file(&path)?;
		Ok(bytes)
	};
	let bytes = read().or_else(|e| refuse(format!("The backup could not be made: {e}")))?;
	let name = format!("attachment; filename=\"local-restaurant-{}.db\"", db::today(&conn)?);
	let kind = "application/octet-stream".to_string();
	Ok(([(header::CONTENT_TYPE, kind), (header::CONTENT_DISPOSITION, name)], bytes)
		.into_response())
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn a_phone_cannot_sign_as_another_screen() {
		assert_eq!(signed(Role::Waiter, " Aye ").unwrap(), "Aye");
		assert_eq!(signed(Role::Counter, "Counter").unwrap(), "Counter");
		assert_eq!(signed(Role::Kitchen, "Kitchen").unwrap(), "Kitchen");
		for name in ["", "  ", "Counter", " counter ", "KITCHEN"] {
			assert!(signed(Role::Waiter, name).is_err(), "{name}");
		}
		assert!(signed(Role::Kitchen, "Counter").is_err());
	}
}
