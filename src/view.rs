//! What the screens show: the live state, and the takings of a day.

use crate::db::{self, Role};
use crate::discount::{self, Discount};
use crate::error::Result;
use crate::orders;
use rusqlite::{Connection, Row};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;

/// All rows of a query, each made into what the screen needs.
fn rows<T>(
	conn: &Connection,
	sql: &str,
	args: impl rusqlite::Params,
	make: impl FnMut(&Row) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
	let mut query = conn.prepare_cached(sql)?;
	let found = query.query_map(args, make)?.collect::<rusqlite::Result<_>>()?;
	Ok(found)
}

/// One ordered dish, as the screens show it.
#[derive(Serialize)]
struct Line {
	id: i64,
	name: String,
	price: i64,
	qty: i64,
	note: String,
	status: String,
	ticket: i64,
	waiter: String,
	sent_at: i64,
	bill: i64,
	table: String,
	served_by: String,
	news: String,
}

const LINES: &str = "SELECT l.id, l.name, l.price, l.qty, l.note, l.status,
	t.id, t.waiter, t.sent_at, b.id, d.name, l.served_by, l.news
	FROM order_line l JOIN ticket t ON t.id = l.ticket_id
	JOIN bill b ON b.id = t.bill_id JOIN dining_table d ON d.id = b.table_id ";

/// The columns in the order of LINES.
fn line(r: &Row) -> rusqlite::Result<Line> {
	Ok(Line {
		id: r.get(0)?,
		name: r.get(1)?,
		price: r.get(2)?,
		qty: r.get(3)?,
		note: r.get(4)?,
		status: r.get(5)?,
		ticket: r.get(6)?,
		waiter: r.get(7)?,
		sent_at: r.get(8)?,
		bill: r.get(9)?,
		table: r.get(10)?,
		served_by: r.get(11)?,
		news: r.get(12)?,
	})
}

fn lines_where(conn: &Connection, condition: &str) -> Result<Vec<Line>> {
	rows(conn, &format!("{LINES} WHERE {condition} ORDER BY l.id"), [], line)
}

/// The dishes on the menu; the groups stand in the order in which they were first made.
fn menu(conn: &Connection) -> Result<Vec<Value>> {
	rows(
		conn,
		"SELECT id, name, category, price, kitchen, available FROM menu_item WHERE active
		 ORDER BY (SELECT min(m.id) FROM menu_item m WHERE m.active
		 AND m.category = menu_item.category), id",
		[],
		|r| {
			Ok(json!({
				"id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?,
				"category": r.get::<_, String>(2)?, "price": r.get::<_, i64>(3)?,
				"kitchen": r.get::<_, bool>(4)?, "available": r.get::<_, bool>(5)?,
			}))
		},
	)
}

/// What one kind of screen needs, in one answer. The kitchen gets no bills.
pub fn state(conn: &Connection, role: Role) -> Result<Value> {
	let waiting = lines_where(conn, "l.status IN ('cooking','ready')")?;
	// Cancelled while cooking, and not yet seen by the cook.
	let stopped =
		lines_where(conn, "l.news = 'cancelled' AND t.sent_at > unixepoch() - 14400")?;
	let now: i64 = conn.query_row("SELECT unixepoch()", [], |r| r.get(0))?;
	let mut all = json!({
		"role": role.name(), "version": crate::update::VERSION, "now": now,
		"shop": db::setting(conn, "shop")?, "currency": db::setting(conn, "currency")?,
		"late_after": db::late_after(conn)?, "calls": crate::calls::list(conn, role)?,
		"menu": menu(conn)?, "waiting": waiting, "stopped": stopped,
	});
	if role != Role::Kitchen {
		all["tables"] = tables(conn)?.into();
	}
	Ok(all)
}

/// Every table, with its open bill if it has one.
fn tables(conn: &Connection) -> Result<Vec<Value>> {
	let mut lines: HashMap<i64, Vec<Line>> = HashMap::new();
	for l in lines_where(conn, "b.status = 'open' AND l.status <> 'cancelled'")? {
		lines.entry(l.bill).or_default().push(l);
	}
	rows(
		conn,
		"SELECT d.id, d.name, b.id, b.asked, b.opened_at, b.discount_percent,
		 b.discount_amount FROM dining_table d
		 LEFT JOIN bill b ON b.table_id = d.id AND b.status = 'open'
		 WHERE d.active ORDER BY d.id",
		[],
		|r| {
			let bill = match r.get::<_, Option<i64>>(2)? {
				None => Value::Null,
				// A bill whose dishes were all moved away has no lines.
				Some(id) => {
					open_bill(r, id, &lines.remove(&id).unwrap_or_default())?
				}
			};
			let (id, name): (i64, String) = (r.get(0)?, r.get(1)?);
			Ok(json!({ "id": id, "name": name, "bill": bill }))
		},
	)
}

/// The bill of one row of the query in tables().
fn open_bill(r: &Row, id: i64, lines: &[Line]) -> rusqlite::Result<Value> {
	let mut bill = json!({
		"id": id, "asked": r.get::<_, bool>(3)?, "opened_at": r.get::<_, i64>(4)?,
		"lines": lines,
	});
	let dishes = lines.iter().map(|l| l.price * l.qty).sum();
	add_amounts(&mut bill, dishes, Discount { percent: r.get(5)?, amount: r.get(6)? });
	Ok(bill)
}

/// Adds subtotal, discount and total to a bill or receipt.
fn add_amounts(bill: &mut Value, dishes: i64, off: Discount) {
	bill["subtotal"] = dishes.into();
	bill["percent"] = off.percent.into();
	bill["discount"] = off.taken_off(dishes).into();
	bill["total"] = (dishes - off.taken_off(dishes)).into();
}

/// Paid bills, dishes sold and logged changes of one day (YYYY-MM-DD, local time).
pub fn day(conn: &Connection, date: Option<String>) -> Result<Value> {
	let date = match date {
		Some(d) => d,
		None => db::today(conn)?,
	};
	let bills = rows(
		conn,
		"SELECT b.id, d.name, b.total, b.method,
		 strftime('%H:%M', b.closed_at,'unixepoch','localtime'),
		 (SELECT coalesce(sum(l.price * l.qty), 0) FROM order_line l JOIN ticket t
		 ON t.id = l.ticket_id WHERE t.bill_id = b.id AND l.status <> 'cancelled') - b.total
		 FROM bill b JOIN dining_table d ON d.id = b.table_id WHERE b.status = 'paid'
		 AND date(b.closed_at,'unixepoch','localtime') = ?
		 ORDER BY b.closed_at DESC, b.id DESC",
		[&date],
		|r| {
			Ok(json!({
				"id": r.get::<_, i64>(0)?, "table": r.get::<_, String>(1)?,
				"total": r.get::<_, i64>(2)?, "method": r.get::<_, String>(3)?,
				"time": r.get::<_, String>(4)?, "discount": r.get::<_, i64>(5)?,
			}))
		},
	)?;
	let sold = rows(
		conn,
		"SELECT l.name, sum(l.qty), sum(l.qty * l.price) FROM order_line l
		 JOIN ticket t ON t.id = l.ticket_id JOIN bill b ON b.id = t.bill_id
		 WHERE b.status = 'paid' AND l.status <> 'cancelled'
		 AND date(b.closed_at,'unixepoch','localtime') = ?
		 GROUP BY l.name ORDER BY 2 DESC, 1",
		[&date],
		|r| {
			Ok(json!({ "name": r.get::<_, String>(0)?, "qty": r.get::<_, i64>(1)?,
				"amount": r.get::<_, i64>(2)? }))
		},
	)?;
	let log = rows(
		conn,
		"SELECT strftime('%H:%M', at,'unixepoch','localtime'), who, what FROM log
		 WHERE date(at,'unixepoch','localtime') = ? ORDER BY id DESC",
		[&date],
		|r| {
			Ok(json!({ "time": r.get::<_, String>(0)?, "who": r.get::<_, String>(1)?,
				"what": r.get::<_, String>(2)? }))
		},
	)?;
	Ok(json!({ "date": date, "bills": bills, "sold": sold, "log": log }))
}

/// One bill as printed on the receipt.
pub fn receipt(conn: &Connection, bill: i64) -> Result<Value> {
	let lines = rows(
		conn,
		"SELECT l.name, l.price, sum(l.qty) FROM order_line l
		 JOIN ticket t ON t.id = l.ticket_id
		 WHERE t.bill_id = ? AND l.status <> 'cancelled'
		 GROUP BY l.name, l.price ORDER BY min(l.id)",
		[bill],
		|r| {
			Ok(json!({ "name": r.get::<_, String>(0)?, "price": r.get::<_, i64>(1)?,
				"qty": r.get::<_, i64>(2)? }))
		},
	)?;
	let (table, time): (String, String) = conn.query_row(
		"SELECT d.name, strftime('%Y-%m-%d %H:%M', coalesce(b.closed_at, unixepoch()),
		 'unixepoch','localtime') FROM bill b JOIN dining_table d ON d.id = b.table_id
		 WHERE b.id = ?",
		[bill],
		|r| Ok((r.get(0)?, r.get(1)?)),
	)?;
	let mut receipt = json!({ "id": bill, "shop": db::setting(conn, "shop")?,
		"table": table, "time": time, "lines": lines });
	add_amounts(&mut receipt, orders::subtotal(conn, bill)?, discount::of(conn, bill)?);
	Ok(receipt)
}
