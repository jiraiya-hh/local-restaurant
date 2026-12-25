//! Orders and bills: everything that changes what a table owes.

use crate::db;
use crate::discount::{self, Discount};
use crate::error::{refuse, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::Deserialize;

const MOST_LINES: usize = 100;

#[derive(Deserialize)]
pub struct NewOrder {
	pub table_id: i64,
	pub waiter: String,
	/// Made by the tablet. Sending the same order twice over bad Wi-Fi saves it once.
	pub request_key: String,
	pub lines: Vec<NewLine>,
}

#[derive(Deserialize)]
pub struct NewLine {
	pub item_id: i64,
	pub qty: i64,
	#[serde(default)]
	pub note: String,
}

struct Line {
	bill_id: i64,
	name: String,
	qty: i64,
	status: String,
	served_by: String,
	bill_open: bool,
	table: String,
}

fn begin(conn: &mut Connection) -> Result<Transaction<'_>> {
	Ok(conn.transaction_with_behavior(TransactionBehavior::Immediate)?)
}

/// Saves an order for a table, all of it or nothing, and opens a bill if needed.
pub fn place(conn: &mut Connection, order: &NewOrder) -> Result<()> {
	let tx = begin(conn)?;
	let seen: i64 = tx.query_row(
		"SELECT count(*) FROM ticket WHERE request_key = ?",
		[&order.request_key],
		|r| r.get(0),
	)?;
	if seen > 0 {
		return Ok(());
	}
	if order.lines.is_empty() || order.lines.len() > MOST_LINES || order.request_key.is_empty()
	{
		return refuse("There is nothing to send.");
	}
	let waiter = order.waiter.trim();
	if waiter.is_empty() {
		return refuse("Please write your name first.");
	}
	let bill = open_bill(&tx, order.table_id)?;
	tx.execute(
		"INSERT INTO ticket (bill_id, waiter, request_key) VALUES (?, ?, ?)",
		params![bill, waiter, order.request_key],
	)?;
	let ticket = tx.last_insert_rowid();
	for line in &order.lines {
		add_line(&tx, ticket, waiter, line)?;
	}
	tx.execute("UPDATE bill SET asked = 0 WHERE id = ?", [bill])?;
	tx.commit()?;
	Ok(())
}

/// The open bill of a table, or a new one.
fn open_bill(tx: &Transaction, table_id: i64) -> Result<i64> {
	let table: Option<i64> = tx
		.query_row("SELECT id FROM dining_table WHERE id = ? AND active", [table_id], |r| {
			r.get(0)
		})
		.optional()?;
	if table.is_none() {
		return refuse("This table no longer exists.");
	}
	let bill = tx
		.query_row(
			"SELECT id FROM bill WHERE table_id = ? AND status = 'open'",
			[table_id],
			|r| r.get(0),
		)
		.optional()?;
	if let Some(id) = bill {
		return Ok(id);
	}
	tx.execute("INSERT INTO bill (table_id) VALUES (?)", [table_id])?;
	Ok(tx.last_insert_rowid())
}

/// Copies the dish's name and price into the order, so later menu changes do not touch it.
fn add_line(tx: &Transaction, ticket: i64, waiter: &str, line: &NewLine) -> Result<()> {
	if !(1..=99).contains(&line.qty) {
		return refuse("Please check the quantity.");
	}
	let dish: Option<(String, i64, bool, bool)> = tx
		.query_row(
			"SELECT name, price, kitchen, available AND active
			 FROM menu_item WHERE id = ?",
			[line.item_id],
			|r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
		)
		.optional()?;
	let Some((name, price, kitchen, available)) = dish else {
		return refuse("A dish in this order is no longer on the menu.");
	};
	if !available {
		return refuse(format!(
			"{name} is sold out. Nothing was sent; please change the order."
		));
	}
	let (status, served_by) = if kitchen { ("cooking", "") } else { ("served", waiter) };
	tx.execute(
		"INSERT INTO order_line
		 (ticket_id, item_id, name, price, qty, note, status, served_by)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		params![
			ticket,
			line.item_id,
			name,
			price,
			line.qty,
			line.note.trim(),
			status,
			served_by
		],
	)?;
	Ok(())
}

/// A dish of an order with its bill and table.
fn find_line(tx: &Transaction, id: i64) -> Result<Line> {
	let line = tx
		.query_row(
			"SELECT b.id, l.name, l.qty, l.status, b.status = 'open',
			 d.name, l.served_by FROM order_line l JOIN ticket t ON t.id = l.ticket_id
			 JOIN bill b ON b.id = t.bill_id JOIN dining_table d ON d.id = b.table_id
			 WHERE l.id = ?",
			[id],
			|r| {
				Ok(Line {
					bill_id: r.get(0)?,
					name: r.get(1)?,
					qty: r.get(2)?,
					status: r.get(3)?,
					bill_open: r.get(4)?,
					table: r.get(5)?,
					served_by: r.get(6)?,
				})
			},
		)
		.optional()?;
	match line {
		Some(line) => Ok(line),
		None => refuse("This dish is no longer in the order."),
	}
}

/// Moves a dish along: cooking, ready, served. The kitchen may also take back "ready".
/// The first waiter to take a ready dish has it; `who` is recorded as the one who served it.
pub fn set_status(conn: &mut Connection, id: i64, to: &str, who: &str) -> Result<()> {
	let who = who.trim();
	let tx = begin(conn)?;
	let line = find_line(&tx, id)?;
	let allowed = matches!(
		(line.status.as_str(), to),
		("cooking", "ready") | ("ready", "served") | ("ready", "cooking")
	);
	if line.status == "served" && to == "served" && line.served_by != who {
		let other = match line.served_by.as_str() {
			"" => "someone else",
			name => name,
		};
		return refuse(format!(
			"{other} already took {} to table {}.",
			line.name, line.table
		));
	}
	if line.status == to {
		return Ok(());
	}
	if !allowed {
		return refuse(format!(
			"{} for table {} is already {}.",
			line.name, line.table, line.status
		));
	}
	tx.execute(
		"UPDATE order_line SET status = ?, served_by = ?, news = '' WHERE id = ?",
		params![to, if to == "served" { who } else { "" }, id],
	)?;
	tx.commit()?;
	Ok(())
}

/// Takes some or all of a dish off the bill and records who did it and why.
/// Once the food is ready, only the counter may cancel it.
pub fn cancel(
	conn: &mut Connection,
	id: i64,
	qty: i64,
	who: &str,
	reason: &str,
	at_counter: bool,
) -> Result<()> {
	let tx = begin(conn)?;
	let line = find_line(&tx, id)?;
	if line.status == "cancelled" {
		return refuse(format!("{} is already cancelled.", line.name));
	}
	if !line.bill_open {
		return refuse("This bill is already paid.");
	}
	if line.status != "cooking" && !at_counter {
		return refuse("This is already made. Please ask the counter to cancel it.");
	}
	if !(1..=line.qty).contains(&qty) {
		return refuse(format!("There are only {} on the bill now.", line.qty));
	}
	take_off(&tx, id, qty, &line)?;
	let why = match reason.trim() {
		"" => String::new(),
		text => format!(" ({text})"),
	};
	let what = format!("Cancelled {qty} x {}, table {}{why}", line.name, line.table);
	db::log(&tx, who, &what)?;
	close_if_empty(&tx, line.bill_id)?;
	tx.commit()?;
	Ok(())
}

/// Marks `qty` of a line as cancelled. The rest, if any, stays as it was.
fn take_off(tx: &Transaction, id: i64, qty: i64, line: &Line) -> Result<()> {
	// Only a cook who is still at it has to be told.
	let news = if line.status == "cooking" { "cancelled" } else { "" };
	if qty == line.qty {
		tx.execute(
			"UPDATE order_line SET status = 'cancelled', news = ? WHERE id = ?",
			params![news, id],
		)?;
		return Ok(());
	}
	tx.execute(
		"INSERT INTO order_line (ticket_id, item_id, name, price, qty, note, status, news)
		 SELECT ticket_id, item_id, name, price, ?, note, 'cancelled', ?
		 FROM order_line WHERE id = ?",
		params![qty, news, id],
	)?;
	tx.execute("UPDATE order_line SET qty = qty - ? WHERE id = ?", params![qty, id])?;
	Ok(())
}

/// Changes the number or the note of a dish that is still cooking. The price stays the
/// one it was ordered at. A smaller number is logged, because it lowers the bill.
pub fn change_line(conn: &mut Connection, id: i64, qty: i64, note: &str, who: &str) -> Result<()> {
	let tx = begin(conn)?;
	let line = find_line(&tx, id)?;
	if line.status != "cooking" {
		return refuse(format!(
			"{} for table {} is already {}.",
			line.name, line.table, line.status
		));
	}
	if !line.bill_open {
		return refuse("This bill is already paid.");
	}
	if !(1..=99).contains(&qty) {
		return refuse("Please check the quantity.");
	}
	let available: bool = tx.query_row(
		"SELECT m.available AND m.active FROM order_line l
		 JOIN menu_item m ON m.id = l.item_id WHERE l.id = ?",
		[id],
		|r| r.get(0),
	)?;
	if qty > line.qty && !available {
		return refuse(format!("{} is sold out. There can be no more of it.", line.name));
	}
	let changed = tx.execute(
		"UPDATE order_line SET qty = ?1, note = ?2, news = 'changed'
		 WHERE id = ?3 AND (qty <> ?1 OR note <> ?2)",
		params![qty, note.trim(), id],
	)?;
	if changed > 0 && qty < line.qty {
		let what = format!(
			"Changed {}, table {}: {} to {qty}",
			line.name, line.table, line.qty
		);
		db::log(&tx, who, &what)?;
	}
	tx.commit()?;
	Ok(())
}

/// The cook has seen that a dish was cancelled.
pub fn seen(conn: &Connection, id: i64) -> Result<()> {
	conn.execute(
		"UPDATE order_line SET news = '' WHERE id = ? AND status = 'cancelled'",
		[id],
	)?;
	Ok(())
}

/// Frees the table when every dish on its bill was cancelled.
fn close_if_empty(tx: &Transaction, bill: i64) -> Result<()> {
	tx.execute(
		"UPDATE bill SET status = 'closed', closed_at = unixepoch(), total = 0
		 WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM order_line l JOIN ticket t
		 ON t.id = l.ticket_id WHERE t.bill_id = ?1 AND l.status <> 'cancelled')",
		[bill],
	)?;
	Ok(())
}

/// Marks that the table wants to pay, so the counter sees it.
pub fn ask_for_bill(conn: &Connection, bill: i64) -> Result<()> {
	let changed =
		conn.execute("UPDATE bill SET asked = 1 WHERE id = ? AND status = 'open'", [bill])?;
	if changed == 0 {
		return refuse("This bill is already closed.");
	}
	Ok(())
}

/// Moves a bill to another table. If that table already has a bill, the two are joined.
pub fn move_bill(conn: &mut Connection, bill: i64, to_table: i64, who: &str) -> Result<()> {
	let tx = begin(conn)?;
	let from: Option<(i64, String)> = tx
		.query_row(
			"SELECT b.table_id, d.name FROM bill b
			 JOIN dining_table d ON d.id = b.table_id
			 WHERE b.id = ? AND b.status = 'open'",
			[bill],
			|r| Ok((r.get(0)?, r.get(1)?)),
		)
		.optional()?;
	let Some((from_table, from_name)) = from else {
		return refuse("This bill is already closed.");
	};
	if from_table == to_table {
		return Ok(());
	}
	let target = open_bill(&tx, to_table)?;
	carry_discount(&tx, bill, target)?;
	tx.execute("UPDATE ticket SET bill_id = ? WHERE bill_id = ?", [target, bill])?;
	tx.execute(
		"UPDATE bill SET status = 'closed', closed_at = unixepoch(), total = 0
		 WHERE id = ?",
		[bill],
	)?;
	let to_name: String =
		tx.query_row("SELECT name FROM dining_table WHERE id = ?", [to_table], |r| {
			r.get(0)
		})?;
	db::log(&tx, who, &format!("Moved table {from_name} to table {to_name}"))?;
	tx.commit()?;
	Ok(())
}

/// Takes a discount along to a free table. Two bills are joined only without discounts,
/// because nobody could say which dishes the discount was meant for.
fn carry_discount(tx: &Transaction, from: i64, to: i64) -> Result<()> {
	let (ours, theirs) = (discount::of(tx, from)?, discount::of(tx, to)?);
	let joining = subtotal(tx, to)? > 0;
	if joining && !(ours.is_none() && theirs.is_none()) {
		return refuse("One of these tables has a discount. The counter must remove it before joining.");
	}
	let Discount { percent, amount } = ours;
	tx.execute(
		"UPDATE bill SET discount_percent = ?, discount_amount = ? WHERE id = ?",
		[percent, amount, to],
	)?;
	Ok(())
}

/// What the table owes: the dishes minus the discount.
pub fn total(conn: &Connection, bill: i64) -> Result<i64> {
	let dishes = subtotal(conn, bill)?;
	Ok(dishes - discount::of(conn, bill)?.taken_off(dishes))
}

/// True while any table still has to pay.
pub fn any_open(conn: &Connection) -> Result<bool> {
	Ok(conn.query_row("SELECT EXISTS (SELECT 1 FROM bill WHERE status = 'open')", [], |r| {
		r.get(0)
	})?)
}

/// The dishes before any discount.
pub fn subtotal(conn: &Connection, bill: i64) -> Result<i64> {
	Ok(conn.query_row(
		"SELECT coalesce(sum(l.price * l.qty), 0) FROM order_line l
		 JOIN ticket t ON t.id = l.ticket_id
		 WHERE t.bill_id = ? AND l.status <> 'cancelled'",
		[bill],
		|r| r.get(0),
	)?)
}

/// Closes a bill as paid. `expected` is the amount the counter saw; if an order
/// arrived in the meantime the payment is refused, so nobody pays an old amount.
pub fn pay(conn: &mut Connection, bill: i64, expected: i64, method: &str) -> Result<()> {
	if !matches!(method, "cash" | "phone") {
		return refuse("Please choose cash or phone payment.");
	}
	let tx = begin(conn)?;
	let open: i64 = tx.query_row(
		"SELECT count(*) FROM bill WHERE id = ? AND status = 'open'",
		[bill],
		|r| r.get(0),
	)?;
	if open == 0 {
		return refuse("This bill is already closed.");
	}
	let now = total(&tx, bill)?;
	if now != expected {
		return refuse(format!("The bill has just changed. The total is now {now}."));
	}
	tx.execute(
		"UPDATE bill SET status = 'paid', closed_at = unixepoch(), total = ?, method = ?
		 WHERE id = ?",
		params![now, method, bill],
	)?;
	tx.execute(
		"UPDATE order_line SET status = 'served' WHERE status = 'ready'
		 AND ticket_id IN (SELECT id FROM ticket WHERE bill_id = ?)",
		[bill],
	)?;
	tx.commit()?;
	Ok(())
}

/// Opens a paid bill again after a mistake at the counter.
pub fn reopen(conn: &mut Connection, bill: i64) -> Result<()> {
	let tx = begin(conn)?;
	let found: Option<(i64, i64, String, bool)> = tx
		.query_row(
			"SELECT b.table_id, b.total, d.name, d.active FROM bill b
			 JOIN dining_table d ON d.id = b.table_id
			 WHERE b.id = ? AND b.status = 'paid'",
			[bill],
			|r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
		)
		.optional()?;
	let Some((table, amount, name, active)) = found else {
		return refuse("This bill is not a paid bill.");
	};
	let busy: i64 = tx.query_row(
		"SELECT count(*) FROM bill WHERE table_id = ? AND status = 'open'",
		[table],
		|r| r.get(0),
	)?;
	if busy > 0 || !active {
		return refuse(format!(
			"Table {name} is in use. Move its bill first, then try again."
		));
	}
	tx.execute(
		"UPDATE bill SET status='open', closed_at=NULL, total=NULL, method=NULL
		 WHERE id = ?",
		[bill],
	)?;
	db::log(&tx, "Counter", &format!("Reopened paid bill {bill}, table {name}, {amount}"))?;
	tx.commit()?;
	Ok(())
}

#[cfg(test)]
#[path = "orders_tests.rs"]
mod tests;
