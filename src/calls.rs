//! Calling each other: one tap rings another screen, which shows a line until somebody comes.

use crate::db::Role;
use crate::error::{refuse, Error, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

/// A call nobody answered is dropped after half an hour; "is coming" shows for a minute.
const FRESH: &str =
	"((answered_by = '' AND at > unixepoch() - 1800) OR answered_at > unixepoch() - 60)";

#[derive(Deserialize)]
pub struct NewCall {
	from: String,
	to: String,
	/// Where a waiter needs help; none for "please come".
	table_id: Option<i64>,
	#[serde(default)]
	who: String,
}

/// The laptop may open every screen; the other devices speak only for their own.
fn speaks_for(role: Role, screen: &str) -> Result<()> {
	if role == Role::Counter || role.name() == screen {
		return Ok(());
	}
	Err(Error::NotAllowed("This call is for another screen."))
}

/// Calls a screen. Calling again before anybody came rings again instead of adding a line.
pub fn call(conn: &Connection, role: Role, new: &NewCall) -> Result<()> {
	speaks_for(role, &new.from)?;
	let known = [
		("kitchen", "waiter"),
		("counter", "waiter"),
		("counter", "kitchen"),
		("waiter", "counter"),
	];
	if !known.contains(&(new.from.as_str(), new.to.as_str())) {
		return refuse("There is no such screen.");
	}
	let who: String = new.who.trim().chars().take(30).collect();
	if new.from == "waiter" && who.is_empty() {
		return refuse("Please write your name first.");
	}
	conn.execute(&format!("DELETE FROM call WHERE NOT {FRESH}"), [])?;
	let again = conn.execute(
		"UPDATE call SET at = unixepoch(), who = ?4 WHERE caller = ?1 AND called = ?2
		 AND table_id IS ?3 AND answered_by = '' AND (table_id IS NOT NULL OR who = ?4)",
		params![new.from, new.to, new.table_id, who],
	)?;
	if again == 0 {
		conn.execute(
			"INSERT INTO call (caller, called, table_id, who) VALUES (?, ?, ?, ?)",
			params![new.from, new.to, new.table_id, who],
		)?;
	}
	Ok(())
}

/// Somebody says "coming". The first one goes; the next is told so.
pub fn answer(conn: &Connection, role: Role, id: i64, who: &str) -> Result<()> {
	let found: Option<(String, String)> = conn
		.query_row(
			&format!("SELECT called, answered_by FROM call WHERE id = ? AND {FRESH}"),
			[id],
			|r| Ok((r.get(0)?, r.get(1)?)),
		)
		.optional()?;
	let Some((called, by)) = found else {
		return refuse("This call is already over.");
	};
	speaks_for(role, &called)?;
	let who: String = who.trim().chars().take(30).collect();
	if who.is_empty() {
		return refuse("Please write your name first.");
	}
	if !by.is_empty() && by != who {
		return refuse(format!("{by} is already coming."));
	}
	conn.execute(
		"UPDATE call SET answered_by = ?, answered_at = unixepoch() WHERE id = ?",
		params![who, id],
	)?;
	Ok(())
}

/// The caller no longer needs anybody, or has seen who is coming.
pub fn end(conn: &Connection, role: Role, id: i64) -> Result<()> {
	conn.execute(
		"DELETE FROM call WHERE id = ?1 AND (?2 = 'counter' OR caller = ?2)",
		params![id, role.name()],
	)?;
	Ok(())
}

/// The calls one kind of screen made or got.
pub fn list(conn: &Connection, role: Role) -> Result<Vec<Value>> {
	let mut query = conn.prepare_cached(&format!(
		"SELECT c.id, c.caller, c.called, d.name, c.who, c.at, c.answered_by, c.answered_at
		 FROM call c LEFT JOIN dining_table d ON d.id = c.table_id
		 WHERE {FRESH} AND ?1 IN ('counter', c.caller, c.called) ORDER BY c.id"
	))?;
	let found = query
		.query_map([role.name()], |r| {
			Ok(json!({
				"id": r.get::<_, i64>(0)?, "from": r.get::<_, String>(1)?,
				"to": r.get::<_, String>(2)?, "table": r.get::<_, Option<String>>(3)?,
				"who": r.get::<_, String>(4)?, "at": r.get::<_, i64>(5)?,
				"answered_by": r.get::<_, String>(6)?, "answered_at": r.get::<_, Option<i64>>(7)?,
			}))
		})?
		.collect::<rusqlite::Result<_>>()?;
	Ok(found)
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::db;

	fn new(from: &str, to: &str, who: &str) -> NewCall {
		NewCall {
			from: from.into(),
			to: to.into(),
			table_id: None,
			who: who.into(),
		}
	}

	#[test]
	fn first_waiter_goes_and_the_next_is_told() {
		let c = db::in_memory();
		call(&c, Role::Kitchen, &new("kitchen", "waiter", "")).unwrap();
		call(&c, Role::Kitchen, &new("kitchen", "waiter", "")).unwrap();
		let calls = list(&c, Role::Waiter).unwrap();
		assert_eq!(calls.len(), 1, "calling again adds no second line");
		let id = calls[0]["id"].as_i64().unwrap();
		assert!(answer(&c, Role::Kitchen, id, "Kitchen").is_err());
		assert!(answer(&c, Role::Waiter, id, " ").is_err());
		answer(&c, Role::Waiter, id, "Su").unwrap();
		let late = answer(&c, Role::Waiter, id, "Aye").unwrap_err();
		assert_eq!(late.to_string(), "Su is already coming.");
		assert_eq!(list(&c, Role::Kitchen).unwrap()[0]["answered_by"], "Su");
		end(&c, Role::Waiter, id).unwrap();
		assert_eq!(
			list(&c, Role::Kitchen).unwrap().len(),
			1,
			"only the caller ends it"
		);
		end(&c, Role::Kitchen, id).unwrap();
		assert!(answer(&c, Role::Waiter, id, "Su").is_err());
	}

	#[test]
	fn each_screen_calls_only_for_itself() {
		let c = db::in_memory();
		assert!(call(&c, Role::Waiter, &new("kitchen", "waiter", "Su")).is_err());
		assert!(call(&c, Role::Kitchen, &new("kitchen", "counter", "")).is_err());
		assert!(call(&c, Role::Waiter, &new("waiter", "counter", "")).is_err());
		call(&c, Role::Waiter, &new("waiter", "counter", "Su")).unwrap();
		call(&c, Role::Waiter, &new("waiter", "counter", "Aye")).unwrap();
		assert!(list(&c, Role::Kitchen).unwrap().is_empty());
		assert_eq!(list(&c, Role::Counter).unwrap().len(), 2);
	}

	#[test]
	fn old_calls_disappear() {
		let c = db::in_memory();
		call(&c, Role::Counter, &new("counter", "kitchen", "")).unwrap();
		c.execute("UPDATE call SET at = at - 1801", []).unwrap();
		assert!(list(&c, Role::Kitchen).unwrap().is_empty());
	}
}
