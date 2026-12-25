//! What the screens show: the live state, and the takings of a day.

use crate::db::{self, Role};
use crate::discount::{self, Discount};
use crate::error::Result;
use rusqlite::{Connection, Row};
use serde_json::{json, Value};
use std::collections::HashMap;

fn rows(
	conn: &Connection,
	sql: &str,
	args: impl rusqlite::Params,
	make: impl FnMut(&Row) -> rusqlite::Result<Value>,
) -> Result<Vec<Value>> {
	let mut query = conn.prepare_cached(sql)?;
	let found = query
		.query_map(args, make)?
		.collect::<rusqlite::Result<_>>()?;
	Ok(found)
}

const LINES: &str = "SELECT l.id, l.name, l.price, l.qty, l.note, l.status,
	t.id, t.waiter, t.sent_at, b.id, d.name, l.served_by, l.news
	FROM order_line l JOIN ticket t ON t.id = l.ticket_id
	JOIN bill b ON b.id = t.bill_id JOIN dining_table d ON d.id = b.table_id ";

fn line(r: &Row) -> rusqlite::Result<Value> {
	Ok(json!({
		"id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?,
		"price": r.get::<_, i64>(2)?, "qty": r.get::<_, i64>(3)?,
		"note": r.get::<_, String>(4)?, "status": r.get::<_, String>(5)?,
		"ticket": r.get::<_, i64>(6)?, "waiter": r.get::<_, String>(7)?,
		"sent_at": r.get::<_, i64>(8)?, "bill": r.get::<_, i64>(9)?,
		"table": r.get::<_, String>(10)?, "served_by": r.get::<_, String>(11)?,
		"news": r.get::<_, String>(12)?,
	}))
}

/// What one kind of screen needs, in one answer. The kitchen gets no bills.
pub fn state(conn: &Connection, role: Role) -> Result<Value> {
	let menu = rows(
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
	)?;
	let waiting = rows(
		conn,
		&format!("{LINES} WHERE l.status IN ('cooking','ready') ORDER BY l.id"),
		[],
		line,
	)?;
	// Cancelled while cooking, and not yet seen by the cook.
	let stopped = rows(
		conn,
		&format!("{LINES} WHERE l.news = 'cancelled' AND t.sent_at > unixepoch() - 14400 ORDER BY l.id"),
		[],
		line,
	)?;
	let now: i64 = conn.query_row("SELECT unixepoch()", [], |r| r.get(0))?;
	let mut all = json!({
		"role": role.name(), "version": crate::update::VERSION, "now": now, "menu": menu, "waiting": waiting, "stopped": stopped,
		"shop": db::setting(conn, "shop")?, "currency": db::setting(conn, "currency")?,
		"late_after": db::late_after(conn)?, "calls": crate::calls::list(conn, role)?,
	});
	if role != Role::Kitchen {
		all["tables"] = tables(conn)?.into();
	}
	Ok(all)
}

/// Every table, with its open bill if it has one.
fn tables(conn: &Connection) -> Result<Vec<Value>> {
	let mut lines: HashMap<i64, Vec<Value>> = HashMap::new();
	let open = format!("{LINES} WHERE b.status='open' AND l.status<>'cancelled' ORDER BY l.id");
	for l in rows(conn, &open, [], line)? {
		lines.entry(l["bill"].as_i64().unwrap_or(0))
			.or_default()
			.push(l);
	}
	rows(
		conn,
		"SELECT d.id, d.name, b.id, b.asked, b.opened_at, b.discount_percent, b.discount_amount FROM dining_table d
		 LEFT JOIN bill b ON b.table_id = d.id AND b.status = 'open'
		 WHERE d.active ORDER BY d.id",
		[],
		|r| {
			let bill = match r.get::<_, Option<i64>>(2)? {
				None => Value::Null,
				Some(id) => {
					let lines = lines.remove(&id).unwrap_or_default();
					let dishes = sum(&lines);
					let off = Discount { percent: r.get(5)?, amount: r.get(6)? };
					let mut bill = json!({
						"id": id, "asked": r.get::<_, bool>(3)?,
						"opened_at": r.get::<_, i64>(4)?,
						"lines": lines,
					});
					add_amounts(&mut bill, dishes, off);
					bill
				}
			};
			Ok(
				json!({ "id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?, "bill": bill }),
			)
		},
	)
}

/// Adds subtotal, discount and total to a bill or receipt.
fn add_amounts(bill: &mut Value, dishes: i64, off: Discount) {
	bill["subtotal"] = dishes.into();
	bill["percent"] = off.percent.into();
	bill["discount"] = off.taken_off(dishes).into();
	bill["total"] = (dishes - off.taken_off(dishes)).into();
}

fn sum(lines: &[Value]) -> i64 {
	lines.iter()
		.map(|l| l["price"].as_i64().unwrap_or(0) * l["qty"].as_i64().unwrap_or(0))
		.sum()
}

/// Paid bills, dishes sold and logged changes of one day (YYYY-MM-DD, local time).
pub fn day(conn: &Connection, date: Option<String>) -> Result<Value> {
	let date = match date {
		Some(d) => d,
		None => db::today(conn)?,
	};
	let bills = rows(
		conn,
		"SELECT b.id, d.name, b.total, b.method, strftime('%H:%M', b.closed_at,'unixepoch','localtime'),
		 (SELECT coalesce(sum(l.price * l.qty), 0) FROM order_line l JOIN ticket t
		 ON t.id = l.ticket_id WHERE t.bill_id = b.id AND l.status <> 'cancelled') - b.total
		 FROM bill b JOIN dining_table d ON d.id = b.table_id WHERE b.status = 'paid'
		 AND date(b.closed_at,'unixepoch','localtime') = ? ORDER BY b.closed_at DESC, b.id DESC",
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
			Ok(
				json!({ "name": r.get::<_, String>(0)?, "qty": r.get::<_, i64>(1)?,
				"amount": r.get::<_, i64>(2)? }),
			)
		},
	)?;
	let log = rows(
		conn,
		"SELECT strftime('%H:%M', at,'unixepoch','localtime'), who, what FROM log
		 WHERE date(at,'unixepoch','localtime') = ? ORDER BY id DESC",
		[&date],
		|r| {
			Ok(
				json!({ "time": r.get::<_, String>(0)?, "who": r.get::<_, String>(1)?,
				"what": r.get::<_, String>(2)? }),
			)
		},
	)?;
	Ok(json!({ "date": date, "bills": bills, "sold": sold, "log": log }))
}

/// One bill as printed on the receipt.
pub fn receipt(conn: &Connection, bill: i64) -> Result<Value> {
	let lines = rows(
		conn,
		"SELECT l.name, l.price, sum(l.qty) FROM order_line l JOIN ticket t ON t.id = l.ticket_id
		 WHERE t.bill_id = ? AND l.status <> 'cancelled' GROUP BY l.name, l.price ORDER BY min(l.id)",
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
	add_amounts(&mut receipt, sum(&lines), discount::of(conn, bill)?);
	Ok(receipt)
}
