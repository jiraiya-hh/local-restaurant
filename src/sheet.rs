//! The menu from a spreadsheet (Excel, LibreOffice or CSV), and back to one.

use crate::error::{refuse, Error, Result};
use crate::menu::{save_dish_in, Dish};
use calamine::{open_workbook_auto_from_rs, Data, Reader};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::Cursor;

const MOST_ROWS: usize = 3000;

#[derive(Serialize)]
pub struct Found {
	#[serde(flatten)]
	dish: Dish,
	/// "new", "changed" or "same", compared with the menu now.
	what: &'static str,
	old_price: Option<i64>,
}

#[derive(Serialize, Default)]
pub struct Preview {
	dishes: Vec<Found>,
	/// Rows that cannot be used, with the row number as the spreadsheet shows it.
	problems: Vec<String>,
}

/// Which column holds what.
struct Columns {
	name: usize,
	group: Option<usize>,
	price: usize,
	kitchen: Option<usize>,
}

type Row = (usize, Vec<String>);

/// Reads the file and compares it with the menu. Nothing is saved.
pub fn preview(conn: &Connection, bytes: &[u8]) -> Result<Preview> {
	let rows = if bytes.starts_with(b"PK") || bytes.starts_with(&[0xD0, 0xCF]) {
		workbook_rows(bytes)?
	} else {
		text_rows(bytes)?
	};
	if rows.len() > MOST_ROWS {
		return refuse("This file is too long to be a menu.");
	}
	let (columns, first) = find_columns(&rows)?;
	let menu = current(conn)?;
	let mut seen = HashSet::new();
	let mut group = String::new();
	let mut result = Preview::default();
	for (number, cells) in &rows[first..] {
		let cell = |i: usize| cells.get(i).map_or("", |c| c.trim());
		let name = cell(columns.name);
		// A group written once counts for the rows below it.
		if let Some(text) = columns.group.map(cell).filter(|t| !t.is_empty()) {
			group = text.to_string();
		}
		if cells.iter().all(|c| c.trim().is_empty()) {
			continue;
		}
		if name.is_empty() {
			result.problems.push(format!("Row {number}: no dish name"));
			continue;
		}
		let Some(price) = read_price(cell(columns.price)) else {
			let text = cell(columns.price);
			result.problems.push(format!(
				"Row {number}: {name}, price \"{text}\" is not clear"
			));
			continue;
		};
		if !seen.insert(key(name)) {
			result.problems
				.push(format!("Row {number}: {name} is in the file twice"));
			continue;
		}
		let old = menu.get(&key(name));
		let kitchen = columns.kitchen.map_or("", cell);
		result.dishes
			.push(compare(name, &group, price, kitchen, old));
	}
	if result.dishes.is_empty() && result.problems.is_empty() {
		return refuse("There are no dishes in this file.");
	}
	Ok(result)
}

fn compare(name: &str, group: &str, price: i64, kitchen: &str, old: Option<&Dish>) -> Found {
	let kitchen = match kitchen.to_lowercase().as_str() {
		"" => old.is_none_or(|o| o.kitchen),
		"no" | "n" | "0" | "false" => false,
		_ => true,
	};
	let category = match (group, old) {
		("", Some(o)) => o.category.clone(),
		("", None) => "Other".to_string(),
		(text, _) => text.to_string(),
	};
	let what = match old {
		None => "new",
		Some(o) if o.price == price && o.category == category && o.kitchen == kitchen => {
			"same"
		}
		Some(_) => "changed",
	};
	let dish = Dish {
		id: None,
		name: name.to_string(),
		category,
		price,
		kitchen,
	};
	Found {
		dish,
		what,
		old_price: old.map(|o| o.price),
	}
}

/// Saves the dishes of a preview, all or none. A dish already on the menu is changed,
/// not added twice; dishes missing from the file stay as they are.
pub fn save(conn: &mut Connection, mut dishes: Vec<Dish>) -> Result<()> {
	let tx = conn.transaction()?;
	let menu = current(&tx)?;
	for dish in &mut dishes {
		dish.id = menu.get(&key(&dish.name)).and_then(|old| old.id);
		save_dish_in(&tx, dish)?;
	}
	tx.commit()?;
	Ok(())
}

/// The menu as CSV. The mark at the start tells Excel that the text is Unicode.
pub fn export(conn: &Connection) -> Result<Vec<u8>> {
	let mut query = conn.prepare(
		"SELECT name, category, price, kitchen FROM menu_item WHERE active ORDER BY category, id",
	)?;
	let mut out = csv::Writer::from_writer("\u{feff}".as_bytes().to_vec());
	let failed = |e: csv::Error| Error::Refused(format!("The file could not be made: {e}"));
	out.write_record(["Dish", "Group", "Price", "Kitchen"])
		.map_err(failed)?;
	let mut rows = query.query([])?;
	while let Some(r) = rows.next()? {
		let kitchen = if r.get(3)? { "yes" } else { "no" };
		let price = r.get::<_, i64>(2)?.to_string();
		let (name, group): (String, String) = (r.get(0)?, r.get(1)?);
		out.write_record([name.as_str(), &group, &price, kitchen])
			.map_err(failed)?;
	}
	out.into_inner()
		.map_err(|e| Error::Refused(format!("The file could not be made: {e}")))
}

fn key(name: &str) -> String {
	name.trim().to_lowercase()
}

fn current(conn: &Connection) -> Result<HashMap<String, Dish>> {
	let mut query = conn
		.prepare("SELECT id, name, category, price, kitchen FROM menu_item WHERE active")?;
	let rows = query.query_map([], |r| {
		Ok(Dish {
			id: r.get(0)?,
			name: r.get(1)?,
			category: r.get(2)?,
			price: r.get(3)?,
			kitchen: r.get(4)?,
		})
	})?;
	let mut menu = HashMap::new();
	for dish in rows {
		let dish = dish?;
		menu.insert(key(&dish.name), dish);
	}
	Ok(menu)
}

/// The first sheet that is not empty.
fn workbook_rows(bytes: &[u8]) -> Result<Vec<Row>> {
	let unreadable = |e: calamine::Error| {
		Error::Refused(format!("This spreadsheet cannot be read: {e}"))
	};
	let mut book = open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(unreadable)?;
	for name in book.sheet_names() {
		let range = book.worksheet_range(&name).map_err(unreadable)?;
		let Some((top, _)) = range.start() else {
			continue;
		};
		let text = |cell: &Data| cell.to_string();
		return Ok(range
			.rows()
			.enumerate()
			.map(|(i, row)| (top as usize + i + 1, row.iter().map(text).collect()))
			.collect());
	}
	refuse("This spreadsheet is empty.")
}

fn text_rows(bytes: &[u8]) -> Result<Vec<Row>> {
	let Ok(text) = std::str::from_utf8(bytes) else {
		return refuse(
			"The letters in this CSV file cannot be read. Please save it as Excel (.xlsx) instead.",
		);
	};
	let text = text.trim_start_matches('\u{feff}');
	let line = text.lines().next().unwrap_or("");
	let count = |c: u8| line.bytes().filter(|&b| b == c).count();
	let separator = b",;\t"
		.iter()
		.copied()
		.max_by_key(|&c| (count(c), c == b','))
		.unwrap_or(b',');
	let mut reader = csv::ReaderBuilder::new()
		.has_headers(false)
		.flexible(true)
		.delimiter(separator)
		.from_reader(text.as_bytes());
	let mut rows = Vec::new();
	for record in reader.records() {
		let record = record.map_err(|e| {
			Error::Refused(format!("This CSV file cannot be read: {e}"))
		})?;
		let number = record.position().map_or(0, |p| p.line() as usize);
		rows.push((number, record.iter().map(String::from).collect()));
	}
	Ok(rows)
}

/// Finds the heading row and its columns. Without headings the order is
/// dish, price - or dish, group, price, kitchen when there are more columns.
fn find_columns(rows: &[Row]) -> Result<(Columns, usize)> {
	const PRICE: [&str; 5] = ["price", "cost", "ဈေးနှုန်း", "စျေးနှုန်း", "ဈေး"];
	const NAME: [&str; 6] = ["dish", "name", "item", "food", "menu", "အမည်"];
	const GROUP: [&str; 4] = ["group", "category", "type", "အမျိုးအစား"];
	for (i, (_, cells)) in rows.iter().enumerate().take(10) {
		let find = |words: &[&str]| {
			cells.iter().position(|c| {
				words.iter().any(|w| c.trim().to_lowercase().starts_with(w))
			})
		};
		let Some(price) = find(&PRICE) else { continue };
		let group = find(&GROUP);
		let name = find(&NAME)
			.or_else(|| (0..cells.len()).find(|&c| c != price && Some(c) != group));
		let Some(name) = name.filter(|&n| n != price) else {
			continue;
		};
		return Ok((
			Columns {
				name,
				group,
				price,
				kitchen: find(&["kitchen"]),
			},
			i + 1,
		));
	}
	match rows.iter().map(|(_, cells)| cells.len()).max() {
		Some(2) => Ok((
			Columns {
				name: 0,
				group: None,
				price: 1,
				kitchen: None,
			},
			0,
		)),
		Some(n) if n > 2 => Ok((
			Columns {
				name: 0,
				group: Some(1),
				price: 2,
				kitchen: Some(3),
			},
			0,
		)),
		_ => refuse("Please use the columns Dish, Group and Price."),
	}
}

/// Reads "2500", "2,500 Ks", "2500.00" and "၂၅၀၀". Anything unclear is None, never a guess.
fn read_price(text: &str) -> Option<i64> {
	let plain: String = text
		.chars()
		.map(|c| match c {
			'\u{1040}'..='\u{1049}' => char::from(b'0' + (c as u32 - 0x1040) as u8),
			other => other,
		})
		.collect::<String>()
		.to_lowercase();
	let plain = ["mmk", "kyats", "kyat", "ks", "ကျပ်"]
		.iter()
		.fold(plain, |t, unit| t.replace(unit, ""));
	let plain = plain.trim();
	let whole = match plain.split_once('.') {
		Some((whole, rest)) if !rest.is_empty() && rest.chars().all(|c| c == '0') => whole,
		_ => plain,
	};
	// A comma must stand before three digits; "2,5" could mean anything.
	let mut groups = whole.split(',');
	let first = groups.next()?;
	if whole.contains(',')
		&& (first.is_empty() || first.len() > 3 || groups.any(|g| g.len() != 3))
	{
		return None;
	}
	let digits = whole.replace(',', "");
	if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_digit()) {
		return None;
	}
	digits.parse().ok()
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::db;

	fn dishes(p: Preview) -> Vec<Dish> {
		p.dishes.into_iter().map(|f| f.dish).collect()
	}

	#[test]
	fn reads_prices_people_write_and_refuses_unclear_ones() {
		for (text, price) in [
			("2500", 2500),
			("2,500 Ks", 2500),
			("2500.00", 2500),
			("၂၅၀၀", 2500),
			("0", 0),
		] {
			assert_eq!(read_price(text), Some(price), "{text}");
		}
		for text in ["", "2,5", "12.5", "ask", "-100", "2500/3000"] {
			assert_eq!(read_price(text), None, "{text}");
		}
	}

	#[test]
	fn an_excel_file_is_read_with_its_groups_and_problems() {
		let c = db::in_memory();
		let p = preview(&c, include_bytes!("../tests/menu.xlsx")).unwrap();
		assert_eq!(p.problems.len(), 2, "{:?}", p.problems);
		assert!(p.problems[0].starts_with("Row 7:"), "{:?}", p.problems);
		let d = dishes(p);
		assert_eq!(d.len(), 4);
		assert_eq!((d[0].name.as_str(), d[0].price), ("မုန့်ဟင်းခါး", 2500));
		assert_eq!((d[1].category.as_str(), d[1].price), ("Noodles", 3000));
		assert_eq!((d[3].name.as_str(), d[3].kitchen), ("Water", false));
	}

	#[test]
	fn the_saved_menu_can_be_changed_and_read_again() {
		let mut c = db::in_memory();
		let first = preview(&c, "Dish;Price\nTea;1000\nCola;1200".as_bytes()).unwrap();
		save(&mut c, dishes(first)).unwrap();
		let file = String::from_utf8(export(&c).unwrap()).unwrap();
		let again = preview(&c, file.as_bytes()).unwrap();
		assert!(again.dishes.iter().all(|f| f.what == "same"));
		let new = preview(&c, file.replace("1000", "1100").as_bytes()).unwrap();
		assert_eq!(new.dishes.iter().filter(|f| f.what == "changed").count(), 1);
		save(&mut c, dishes(new)).unwrap();
		assert_eq!(current(&c).unwrap().len(), 2);
		assert_eq!(current(&c).unwrap()["tea"].price, 1100);
	}

	#[test]
	fn a_file_that_is_no_spreadsheet_is_refused() {
		let c = db::in_memory();
		for bytes in [&b"PK broken"[..], &[0xff, 0xfe, 0x41], b"hello", b""] {
			assert!(matches!(preview(&c, bytes), Err(Error::Refused(_))));
		}
	}
}
