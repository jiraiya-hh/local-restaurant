//! Discounts on a whole bill: a percentage or a fixed amount, given at the counter.

use crate::db;
use crate::error::{refuse, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;

/// Zero in both means no discount; only one of them is ever set.
#[derive(Deserialize, Clone, Copy, Default, PartialEq, Debug)]
pub struct Discount {
	#[serde(default)]
	pub percent: i64,
	#[serde(default)]
	pub amount: i64,
}

impl Discount {
	/// What is taken off. A percentage is rounded to the nearest whole unit, and a
	/// fixed amount never makes a bill negative, also after dishes were cancelled.
	pub fn taken_off(self, subtotal: i64) -> i64 {
		let percent = (subtotal * self.percent + 50) / 100;
		(percent + self.amount).min(subtotal)
	}

	pub fn is_none(self) -> bool {
		self == Discount::default()
	}
}

pub fn of(conn: &Connection, bill: i64) -> Result<Discount> {
	Ok(conn.query_row(
		"SELECT discount_percent, discount_amount FROM bill WHERE id = ?",
		[bill],
		|r| {
			Ok(Discount {
				percent: r.get(0)?,
				amount: r.get(1)?,
			})
		},
	)?)
}

/// Sets, replaces or (with zero) removes the discount of an open bill, and logs it.
pub fn set(conn: &mut Connection, bill: i64, new: Discount) -> Result<()> {
	if !(0..=100).contains(&new.percent)
		|| new.amount < 0
		|| (new.percent > 0 && new.amount > 0)
	{
		return refuse("Please check the discount.");
	}
	let tx = conn.transaction()?;
	let table: Option<String> = tx
		.query_row(
			"SELECT d.name FROM bill b JOIN dining_table d ON d.id = b.table_id
			 WHERE b.id = ? AND b.status = 'open'",
			[bill],
			|r| r.get(0),
		)
		.optional()?;
	let Some(table) = table else {
		return refuse("This bill is already closed.");
	};
	if new.amount > crate::orders::subtotal(&tx, bill)? {
		return refuse("The discount is more than the bill.");
	}
	if of(&tx, bill)? == new {
		return Ok(());
	}
	tx.execute(
		"UPDATE bill SET discount_percent = ?, discount_amount = ? WHERE id = ?",
		params![new.percent, new.amount, bill],
	)?;
	let what = match new {
		Discount {
			percent: 0,
			amount: 0,
		} => format!("Discount removed, table {table}"),
		Discount { percent: 0, amount } => format!("Discount of {amount}, table {table}"),
		Discount { percent, .. } => format!("Discount of {percent}%, table {table}"),
	};
	db::log(&tx, "Counter", &what)?;
	tx.commit()?;
	Ok(())
}
