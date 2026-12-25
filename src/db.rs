//! The database file: tables, settings, the log and backups.

use crate::error::{refuse, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

const CODE_DIGITS: usize = 8;

/// Which screen a device belongs to.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Role {
	Counter,
	Waiter,
	Kitchen,
}

impl Role {
	pub fn name(self) -> &'static str {
		match self {
			Role::Counter => "counter",
			Role::Waiter => "waiter",
			Role::Kitchen => "kitchen",
		}
	}
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dining_table (
	id INTEGER PRIMARY KEY, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS menu_item (
	id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
	price INTEGER NOT NULL CHECK (price >= 0),
	kitchen INTEGER NOT NULL DEFAULT 1,
	available INTEGER NOT NULL DEFAULT 1,
	active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS bill (
	id INTEGER PRIMARY KEY, table_id INTEGER NOT NULL REFERENCES dining_table(id),
	status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','closed')),
	asked INTEGER NOT NULL DEFAULT 0,
	opened_at INTEGER NOT NULL DEFAULT (unixepoch()),
	closed_at INTEGER, total INTEGER, method TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_bill ON bill(table_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS bill_closed ON bill(closed_at);
CREATE TABLE IF NOT EXISTS ticket (
	id INTEGER PRIMARY KEY, bill_id INTEGER NOT NULL REFERENCES bill(id),
	waiter TEXT NOT NULL, request_key TEXT NOT NULL UNIQUE,
	sent_at INTEGER NOT NULL DEFAULT (unixepoch()));
CREATE INDEX IF NOT EXISTS ticket_bill ON ticket(bill_id);
CREATE TABLE IF NOT EXISTS order_line (
	id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES ticket(id),
	item_id INTEGER NOT NULL REFERENCES menu_item(id),
	name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0),
	note TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL CHECK (status IN ('cooking','ready','served','cancelled')));
CREATE INDEX IF NOT EXISTS line_ticket ON order_line(ticket_id);
CREATE INDEX IF NOT EXISTS line_waiting ON order_line(status) WHERE status IN ('cooking','ready');
CREATE TABLE IF NOT EXISTS call (
	id INTEGER PRIMARY KEY, caller TEXT NOT NULL, called TEXT NOT NULL,
	table_id INTEGER REFERENCES dining_table(id), who TEXT NOT NULL DEFAULT '',
	at INTEGER NOT NULL DEFAULT (unixepoch()),
	answered_by TEXT NOT NULL DEFAULT '', answered_at INTEGER);
CREATE TABLE IF NOT EXISTS log (
	id INTEGER PRIMARY KEY, at INTEGER NOT NULL DEFAULT (unixepoch()),
	who TEXT NOT NULL, what TEXT NOT NULL);
INSERT OR IGNORE INTO setting
VALUES ('shop', 'My Restaurant'), ('currency', 'Ks'), ('late_after', '25');
";

/// Opens the file, creating it on the first run. Every change is flushed to the
/// disk before it is confirmed, so a power cut cannot lose a confirmed order.
pub fn open(path: &Path) -> Result<Connection> {
	let conn = Connection::open(path)?;
	conn.pragma_update(None, "journal_mode", "WAL")?;
	prepare(&conn)?;
	Ok(conn)
}

/// Makes what is missing: tables, newer columns and the join codes.
fn prepare(conn: &Connection) -> Result<()> {
	conn.pragma_update(None, "synchronous", "FULL")?;
	conn.pragma_update(None, "foreign_keys", true)?;
	conn.execute_batch(SCHEMA)?;
	add_new_columns(conn)?;
	conn.execute("DELETE FROM setting WHERE key IN ('staff_code', 'staff_token')", [])?;
	for role in [Role::Waiter, Role::Kitchen] {
		let code: Option<String> = conn
			.query_row(
				"SELECT value FROM setting WHERE key = ? || '_code'",
				[role.name()],
				|r| r.get(0),
			)
			.optional()?;
		match code {
			None => new_code(conn, role)?,
			// From before 0.3.1. Devices that have joined stay joined.
			Some(code) if code.len() < CODE_DIGITS => new_join_code(conn, role)?,
			Some(_) => {}
		}
	}
	Ok(())
}

/// Columns that came after the first version, for databases made before them.
fn add_new_columns(conn: &Connection) -> Result<()> {
	for (table, column, kind) in [
		("order_line", "served_by", "TEXT NOT NULL DEFAULT ''"),
		// For the kitchen: 'changed', or 'cancelled' until the cook has seen it.
		("order_line", "news", "TEXT NOT NULL DEFAULT ''"),
		("bill", "discount_percent", "INTEGER NOT NULL DEFAULT 0"),
		("bill", "discount_amount", "INTEGER NOT NULL DEFAULT 0"),
	] {
		let there: i64 = conn.query_row(
			"SELECT count(*) FROM pragma_table_info(?) WHERE name = ?",
			[table, column],
			|r| r.get(0),
		)?;
		if there == 0 {
			conn.execute(
				&format!("ALTER TABLE {table} ADD COLUMN {column} {kind}"),
				[],
			)?;
		}
	}
	Ok(())
}

/// Makes a new join code and device token for waiters or the kitchen; their devices
/// must join again.
pub fn new_code(conn: &Connection, role: Role) -> Result<()> {
	conn.execute(
		"INSERT OR REPLACE INTO setting VALUES (? || '_token', lower(hex(randomblob(24))))",
		[role.name()],
	)?;
	new_join_code(conn, role)
}

/// Makes only a new join code. At one try per second, 8 digits take years to guess. The two
/// kinds of code never overlap, so a code says who joins.
fn new_join_code(conn: &Connection, role: Role) -> Result<()> {
	let lowest = if role == Role::Kitchen { 55_000_000 } else { 10_000_000 };
	conn.execute(
		"INSERT OR REPLACE INTO setting VALUES (? || '_code', ? + abs(random() % 45000000))",
		params![role.name(), lowest],
	)?;
	Ok(())
}

pub fn setting(conn: &Connection, key: &str) -> Result<String> {
	Ok(conn.query_row("SELECT value FROM setting WHERE key = ?", [key], |r| r.get(0))?)
}

/// Minutes after which food that has not been served counts as late.
pub fn late_after(conn: &Connection) -> Result<i64> {
	let saved = setting(conn, "late_after")?;
	Ok(saved.parse().unwrap_or_else(|e| {
		eprintln!("The waiting limit \"{saved}\" is not a number ({e}); 25 is used.");
		25
	}))
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
	conn.execute("INSERT OR REPLACE INTO setting VALUES (?, ?)", [key, value])?;
	Ok(())
}

/// Records who did something that changes money: cancel, move, reopen, new price.
pub fn log(conn: &Connection, who: &str, what: &str) -> Result<()> {
	conn.execute("INSERT INTO log (who, what) VALUES (?, ?)", params![who, what])?;
	Ok(())
}

/// Writes a complete copy of the database to a new file.
pub fn copy_to(conn: &Connection, path: &Path) -> Result<()> {
	conn.execute("VACUUM INTO ?", [path.to_string_lossy()])?;
	Ok(())
}

/// Keeps a copy of the data as the old version left it.
pub fn backup_before_update(conn: &Connection, folder: &Path, version: &str) -> Result<()> {
	let file = folder.join("backups").join(format!("before-update-from-{version}.db"));
	if file.exists() {
		if let Err(e) = std::fs::remove_file(&file) {
			return refuse(format!(
				"The backup before the update could not be made: {e}"
			));
		}
	}
	copy_to(conn, &file)
}

pub fn today(conn: &Connection) -> Result<String> {
	Ok(conn.query_row("SELECT date('now','localtime')", [], |r| r.get(0))?)
}

#[cfg(test)]
pub fn in_memory() -> Connection {
	let conn = Connection::open_in_memory().unwrap();
	prepare(&conn).unwrap();
	conn
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn a_short_code_is_renewed_and_joined_devices_stay() {
		let c = in_memory();
		let token = setting(&c, "waiter_token").unwrap();
		set_setting(&c, "waiter_code", "123456").unwrap();
		prepare(&c).unwrap();
		let code = setting(&c, "waiter_code").unwrap();
		assert_eq!(code.len(), CODE_DIGITS);
		assert_eq!(setting(&c, "waiter_token").unwrap(), token);
		prepare(&c).unwrap();
		assert_eq!(setting(&c, "waiter_code").unwrap(), code, "a good code stays");
	}
}
