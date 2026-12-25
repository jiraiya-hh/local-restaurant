//! The menu and the tables of the room.

use crate::db;
use crate::error::{refuse, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

const HIGHEST_PRICE: i64 = 100_000_000;

#[derive(Serialize, Deserialize)]
pub struct Dish {
	/// None for a new dish.
	pub id: Option<i64>,
	pub name: String,
	#[serde(default)]
	pub category: String,
	pub price: i64,
	/// False for things the waiter takes directly, such as bottled drinks.
	pub kitchen: bool,
}

/// Adds a dish or changes one. Orders keep the name and price they were sent with.
pub fn save_dish(conn: &mut Connection, dish: &Dish) -> Result<()> {
	let tx = conn.transaction()?;
	save_dish_in(&tx, dish)?;
	tx.commit()?;
	Ok(())
}

/// The same, as part of a larger change.
pub fn save_dish_in(tx: &Connection, dish: &Dish) -> Result<()> {
	let name = dish.name.trim();
	let category = match dish.category.trim() {
		"" => "Other",
		text => text,
	};
	if name.is_empty() {
		return refuse("Please give the dish a name.");
	}
	if !(0..=HIGHEST_PRICE).contains(&dish.price) {
		return refuse("Please check the price.");
	}
	let Some(id) = dish.id else {
		tx.execute(
			"INSERT INTO menu_item (name, category, price, kitchen)
			 VALUES (?, ?, ?, ?)",
			params![name, category, dish.price, dish.kitchen],
		)?;
		return Ok(());
	};
	let old: Option<i64> = tx
		.query_row("SELECT price FROM menu_item WHERE id = ? AND active", [id], |r| {
			r.get(0)
		})
		.optional()?;
	let Some(old) = old else {
		return refuse("This dish is no longer on the menu.");
	};
	tx.execute(
		"UPDATE menu_item SET name=?, category=?, price=?, kitchen=? WHERE id=?",
		params![name, category, dish.price, dish.kitchen, id],
	)?;
	if old != dish.price {
		db::log(tx, "Counter", &format!("Price of {name}: {old} to {}", dish.price))?;
	}
	Ok(())
}

/// Takes a dish off the menu; old bills keep it.
pub fn remove_dish(conn: &Connection, id: i64) -> Result<()> {
	conn.execute("UPDATE menu_item SET active = 0 WHERE id = ?", [id])?;
	Ok(())
}

/// Marks a dish as sold out, or as available again.
pub fn set_available(conn: &Connection, id: i64, available: bool) -> Result<()> {
	let changed = conn.execute(
		"UPDATE menu_item SET available = ? WHERE id = ? AND active",
		params![available, id],
	)?;
	if changed == 0 {
		return refuse("This dish is no longer on the menu.");
	}
	Ok(())
}

/// Adds a table, or gives the table `id` another name.
pub fn save_table(conn: &Connection, id: Option<i64>, name: &str) -> Result<()> {
	let name = name.trim();
	if name.is_empty() {
		return refuse("Please give the table a name or number.");
	}
	let same: i64 = conn.query_row(
		"SELECT count(*) FROM dining_table WHERE active AND name = ? AND id IS NOT ?",
		params![name, id],
		|r| r.get(0),
	)?;
	if same > 0 {
		return refuse(format!("There is already a table called {name}."));
	}
	let changed = match id {
		Some(id) => conn.execute(
			"UPDATE dining_table SET name = ? WHERE id = ? AND active",
			params![name, id],
		)?,
		None => conn.execute("INSERT INTO dining_table (name) VALUES (?)", [name])?,
	};
	if changed == 0 {
		return refuse("This table no longer exists.");
	}
	Ok(())
}

/// Takes a table out of the room, unless guests are still sitting there.
pub fn remove_table(conn: &Connection, id: i64) -> Result<()> {
	let changed = conn.execute(
		"UPDATE dining_table SET active = 0 WHERE id = ?1
		 AND NOT EXISTS (SELECT 1 FROM bill WHERE table_id = ?1 AND status = 'open')",
		[id],
	)?;
	if changed == 0 {
		return refuse("This table still has an open bill.");
	}
	Ok(())
}
