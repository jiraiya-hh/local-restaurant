//! Takings of a month or a year, and the same bills as a spreadsheet.

use crate::error::{refuse, Error, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

/// A month "2026-12" or a year "2026", in the laptop's own time.
pub struct Period {
	first_day: String,
	/// The SQLite step to the next period, and back to the one before.
	step: &'static str,
	back: &'static str,
}

impl Period {
	pub fn read(text: &str) -> Result<Period> {
		let bytes = text.as_bytes();
		let digits = |part: &[u8]| part.iter().all(u8::is_ascii_digit);
		if bytes.len() == 4 && digits(bytes) {
			let first_day = format!("{text}-01-01");
			return Ok(Period { first_day, step: "+1 year", back: "-1 year" });
		}
		let month = text.get(5..).and_then(|m| m.parse::<u8>().ok()).unwrap_or(0);
		let shaped = bytes.len() == 7 && digits(&bytes[..4]) && bytes[4] == b'-';
		if shaped && (1..=12).contains(&month) {
			let first_day = format!("{text}-01");
			return Ok(Period { first_day, step: "+1 month", back: "-1 month" });
		}
		refuse("Please choose a month or a year.")
	}
}

/// Paid bills of the period with their dishes before discount. ?1 is the first day and
/// ?2 the step; the limits are plain numbers, so the index on closed_at is used.
const PAID: &str = "WITH paid AS (SELECT b.*, (SELECT coalesce(sum(l.price * l.qty), 0)
	FROM order_line l JOIN ticket t ON t.id = l.ticket_id
	WHERE t.bill_id = b.id AND l.status <> 'cancelled') AS dishes
	FROM bill b WHERE b.status = 'paid'
	AND b.closed_at >= CAST(strftime('%s', ?1, 'utc') AS INTEGER)
	AND b.closed_at < CAST(strftime('%s', ?1, ?2, 'utc') AS INTEGER)) ";

/// Amounts by a part of the date: the day of a month, or the month of a year.
fn by_part(conn: &Connection, period: &Period, format: &str, parts: usize) -> Result<Vec<Value>> {
	let mut found = vec![(0_i64, 0_i64); parts];
	let sql = format!(
		"{PAID} SELECT CAST(strftime(?3, closed_at, 'unixepoch', 'localtime') AS INTEGER),
		 sum(total), count(*) FROM paid GROUP BY 1"
	);
	let mut query = conn.prepare(&sql)?;
	let mut rows = query.query(params![period.first_day, period.step, format])?;
	while let Some(r) = rows.next()? {
		if let Some(slot) = found.get_mut((r.get::<_, i64>(0)? - 1).max(0) as usize) {
			*slot = (r.get(1)?, r.get(2)?);
		}
	}
	let numbered = found.iter().enumerate();
	Ok(numbered
		.map(|(i, (total, bills))| json!({ "part": i + 1, "total": total, "bills": bills }))
		.collect())
}

/// How many tables sat down in each hour of the day.
fn by_hour(conn: &Connection, period: &Period) -> Result<Vec<i64>> {
	let mut hours = vec![0; 24];
	let sql = format!(
		"{PAID} SELECT CAST(strftime('%H', opened_at, 'unixepoch', 'localtime') AS INTEGER),
		 count(*) FROM paid GROUP BY 1"
	);
	let mut query = conn.prepare(&sql)?;
	let mut rows = query.query(params![period.first_day, period.step])?;
	while let Some(r) = rows.next()? {
		hours[usize::from(r.get::<_, u8>(0)?.min(23))] = r.get(1)?;
	}
	Ok(hours)
}

fn dishes(conn: &Connection, period: &Period) -> Result<Vec<Value>> {
	let sql = format!("{PAID} SELECT l.name, sum(l.qty), sum(l.qty * l.price) FROM paid
		 JOIN ticket t ON t.bill_id = paid.id JOIN order_line l ON l.ticket_id = t.id
		 WHERE l.status <> 'cancelled' GROUP BY l.name ORDER BY 2 DESC, 3 DESC, 1");
	let mut query = conn.prepare(&sql)?;
	let rows = query.query_map(params![period.first_day, period.step], |r| {
		Ok(json!({ "name": r.get::<_, String>(0)?, "qty": r.get::<_, i64>(1)?,
			"amount": r.get::<_, i64>(2)? }))
	})?;
	Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// What the Reports tab shows: sums, the period before, days or months, hours and dishes.
pub fn report(conn: &Connection, period: &Period) -> Result<Value> {
	let sql = format!("{PAID} SELECT coalesce(sum(total), 0),
		 coalesce(sum(total) FILTER (WHERE method = 'cash'), 0),
		 coalesce(sum(dishes - total), 0), count(*) FROM paid");
	let sums = conn.query_row(&sql, params![period.first_day, period.step], |r| {
		let (total, cash): (i64, i64) = (r.get(0)?, r.get(1)?);
		Ok(json!({ "total": total, "cash": cash, "phone": total - cash,
			"discounts": r.get::<_, i64>(2)?, "bills": r.get::<_, i64>(3)? }))
	})?;
	let before: String =
		conn.query_row("SELECT date(?, ?)", [&period.first_day, period.back], |r| {
			r.get(0)
		})?;
	let earlier: i64 = conn.query_row(
		&format!("{PAID} SELECT coalesce(sum(total), 0) FROM paid"),
		params![before, period.step],
		|r| r.get(0),
	)?;
	let parts = if period.step == "+1 year" {
		by_part(conn, period, "%m", 12)?
	} else {
		let days: u8 = conn.query_row(
			"SELECT CAST(strftime('%d', ?, '+1 month', '-1 day') AS INTEGER)",
			[&period.first_day],
			|r| r.get(0),
		)?;
		by_part(conn, period, "%d", days.into())?
	};
	Ok(json!({ "sums": sums, "before": earlier, "parts": parts,
		"hours": by_hour(conn, period)?, "dishes": dishes(conn, period)? }))
}

/// Every paid bill of the period, one per row, for the owner's accounts.
pub fn spreadsheet(conn: &Connection, period: &Period) -> Result<Vec<u8>> {
	let failed = |e: csv::Error| Error::Refused(format!("The file could not be made: {e}"));
	let mut out = csv::Writer::from_writer("\u{feff}".as_bytes().to_vec());
	out.write_record([
		"Bill", "Date", "Time", "Table", "Dishes", "Discount", "Total", "Paid by",
	])
	.map_err(failed)?;
	let sql = format!(
		"{PAID} SELECT CAST(paid.id AS TEXT), date(closed_at, 'unixepoch', 'localtime'),
		 strftime('%H:%M', closed_at, 'unixepoch', 'localtime'), d.name,
		 CAST(dishes AS TEXT), CAST(dishes - total AS TEXT), CAST(total AS TEXT), method
		 FROM paid JOIN dining_table d ON d.id = paid.table_id ORDER BY closed_at, paid.id"
	);
	let mut query = conn.prepare(&sql)?;
	let mut rows = query.query(params![period.first_day, period.step])?;
	while let Some(r) = rows.next()? {
		let cells = (0..8)
			.map(|i| r.get::<_, String>(i))
			.collect::<rusqlite::Result<Vec<_>>>()?;
		out.write_record(cells).map_err(failed)?;
	}
	out.into_inner().map_err(|e| Error::Refused(format!("The file could not be made: {e}")))
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::{db, discount, menu, orders};

	/// Bills of 1,000 each, paid at the given local times; the first has 10% off.
	fn paid_at(times: &[&str]) -> Connection {
		let mut c = db::in_memory();
		menu::save_table(&c, None, "1").unwrap();
		let tea = menu::Dish {
			id: None,
			name: "Tea".into(),
			category: "".into(),
			price: 1000,
			kitchen: true,
		};
		menu::save_dish(&mut c, &tea).unwrap();
		for (i, time) in times.iter().enumerate() {
			let id = i as i64 + 1;
			let lines =
				vec![orders::NewLine { item_id: 1, qty: 1, note: String::new() }];
			let order = orders::NewOrder {
				table_id: 1,
				waiter: "Aye".into(),
				request_key: id.to_string(),
				lines,
			};
			orders::place(&mut c, &order).unwrap();
			if i == 0 {
				discount::set(
					&mut c,
					id,
					discount::Discount { percent: 10, amount: 0 },
				)
				.unwrap();
			}
			let owed = orders::total(&c, id).unwrap();
			orders::pay(&mut c, id, owed, if i == 0 { "cash" } else { "phone" })
				.unwrap();
			c.execute(
				"UPDATE bill SET
				 closed_at = CAST(strftime('%s', ?1, 'utc') AS INTEGER),
				 opened_at = CAST(strftime('%s', ?1, 'utc') AS INTEGER)
				 WHERE id = ?2",
				params![time, id],
			)
			.unwrap();
		}
		c
	}

	#[test]
	fn a_month_starts_and_ends_at_midnight() {
		let c = paid_at(&[
			"2026-02-01 00:00:00",
			"2026-02-28 23:59:59",
			"2026-01-31 23:59:59",
			"2026-03-01 00:00:00",
		]);
		let r = report(&c, &Period::read("2026-02").unwrap()).unwrap();
		assert_eq!(
			r["sums"],
			json!({ "total": 1900, "cash": 900, "phone": 1000,
				"discounts": 100, "bills": 2 })
		);
		assert_eq!(r["before"], 1000);
		let parts = r["parts"].as_array().unwrap();
		assert_eq!(
			(parts.len(), &parts[0]["total"], &parts[27]["total"]),
			(28, &json!(900), &json!(1000))
		);
		assert_eq!((&r["hours"][0], &r["hours"][23]), (&json!(1), &json!(1)));
		assert_eq!(r["dishes"][0], json!({ "name": "Tea", "qty": 2, "amount": 2000 }));
	}

	#[test]
	fn a_year_adds_up_its_months_and_the_spreadsheet_agrees() {
		let c = paid_at(&[
			"2026-01-15 12:00:00",
			"2026-12-31 23:00:00",
			"2027-01-01 01:00:00",
		]);
		let year = Period::read("2026").unwrap();
		let r = report(&c, &year).unwrap();
		assert_eq!(r["parts"].as_array().unwrap().len(), 12);
		assert_eq!(
			(&r["parts"][0]["total"], &r["parts"][11]["total"]),
			(&json!(900), &json!(1000))
		);
		let file = String::from_utf8(spreadsheet(&c, &year).unwrap()).unwrap();
		assert_eq!(file.lines().count(), 3);
		assert!(file.contains("1,2026-01-15,12:00,1,1000,100,900,cash"), "{file}");
	}

	#[test]
	fn strange_periods_are_refused() {
		for text in [
			"",
			"26",
			"2026-13",
			"2026-00",
			"2026-1",
			"2026-12-01",
			"abcd",
			"၂၀၂၆",
			"2026/12",
		] {
			assert!(Period::read(text).is_err(), "{text}");
		}
	}
}
