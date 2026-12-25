use super::*;
use crate::error::Error;
use crate::menu::{save_dish, save_table, set_available, Dish};

/// Two tables; dish 1 is cooked (2500), dish 2 is a bottled drink (1000).
fn room() -> Connection {
	let mut c = db::in_memory();
	save_table(&c, None, "1").unwrap();
	save_table(&c, None, "2").unwrap();
	dish(&mut c, None, "Fried rice", 2500, true);
	dish(&mut c, None, "Water", 1000, false);
	c
}

fn dish(c: &mut Connection, id: Option<i64>, name: &str, price: i64, kitchen: bool) {
	let d = Dish {
		id,
		name: name.into(),
		category: "".into(),
		price,
		kitchen,
	};
	save_dish(c, &d).unwrap();
}

fn order(c: &mut Connection, table: i64, key: &str, lines: &[(i64, i64)]) -> Result<()> {
	let lines = lines
		.iter()
		.map(|&(item_id, qty)| NewLine {
			item_id,
			qty,
			note: String::new(),
		})
		.collect();
	place(
		c,
		&NewOrder {
			table_id: table,
			waiter: "Aye".into(),
			request_key: key.into(),
			lines,
		},
	)
}

fn count(c: &Connection, sql: &str) -> i64 {
	c.query_row(sql, [], |r| r.get(0)).unwrap()
}

fn refused(r: Result<()>) -> bool {
	matches!(r, Err(Error::Refused(_)))
}

#[test]
fn an_order_sent_twice_is_saved_once() {
	let mut c = room();
	order(&mut c, 1, "k", &[(1, 2), (2, 1)]).unwrap();
	order(&mut c, 1, "k", &[(1, 2), (2, 1)]).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 6000);
	assert_eq!(
		count(&c, "SELECT count(*) FROM order_line WHERE status='cooking'"),
		1
	);
}

#[test]
fn a_new_price_does_not_touch_old_orders() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	dish(&mut c, Some(1), "Fried rice", 3000, true);
	assert_eq!(total(&c, 1).unwrap(), 2500);
	order(&mut c, 1, "b", &[(1, 1)]).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 5500);
}

#[test]
fn a_sold_out_dish_stops_the_whole_order() {
	let mut c = room();
	set_available(&c, 1, false).unwrap();
	assert!(refused(order(&mut c, 1, "a", &[(2, 1), (1, 1)])));
	assert_eq!(count(&c, "SELECT count(*) FROM bill"), 0);
	assert_eq!(count(&c, "SELECT count(*) FROM order_line"), 0);
}

#[test]
fn payment_is_refused_when_the_bill_has_changed() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	order(&mut c, 1, "b", &[(2, 1)]).unwrap();
	assert!(refused(pay(&mut c, 1, 2500, "cash")));
	pay(&mut c, 1, 3500, "cash").unwrap();
	assert!(refused(pay(&mut c, 1, 3500, "cash")));
	order(&mut c, 1, "c", &[(2, 1)]).unwrap();
	assert_eq!(total(&c, 2).unwrap(), 1000);
}

#[test]
fn cancelling_part_of_a_dish_lowers_the_bill_and_is_logged() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 3)]).unwrap();
	cancel(&mut c, 1, 1, "Aye", "changed mind", false).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 5000);
	assert!(refused(cancel(&mut c, 1, 3, "Aye", "", false)));
	assert_eq!(count(&c, "SELECT count(*) FROM log"), 1);
}

#[test]
fn only_the_counter_cancels_food_that_is_made() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	set_status(&mut c, 1, "ready", "Su").unwrap();
	assert!(refused(cancel(&mut c, 1, 1, "Aye", "", false)));
	cancel(&mut c, 1, 1, "Counter", "", true).unwrap();
	assert_eq!(
		count(&c, "SELECT count(*) FROM bill WHERE status='open'"),
		0
	);
}

#[test]
fn moving_to_a_busy_table_joins_the_bills() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	order(&mut c, 2, "b", &[(2, 1)]).unwrap();
	move_bill(&mut c, 1, 2, "Aye").unwrap();
	assert_eq!(total(&c, 2).unwrap(), 3500);
	assert_eq!(
		count(&c, "SELECT count(*) FROM bill WHERE status='open'"),
		1
	);
}

#[test]
fn food_of_a_paid_table_stays_in_the_kitchen() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	pay(&mut c, 1, 2500, "phone").unwrap();
	assert_eq!(
		count(&c, "SELECT count(*) FROM order_line WHERE status='cooking'"),
		1
	);
	set_status(&mut c, 1, "ready", "Su").unwrap();
	set_status(&mut c, 1, "served", "Su").unwrap();
}

#[test]
fn a_paid_bill_can_be_reopened_only_on_a_free_table() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	pay(&mut c, 1, 2500, "cash").unwrap();
	order(&mut c, 1, "b", &[(2, 1)]).unwrap();
	assert!(refused(reopen(&mut c, 1)));
	move_bill(&mut c, 2, 2, "Counter").unwrap();
	reopen(&mut c, 1).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 2500);
}

#[test]
fn the_first_waiter_to_take_a_dish_has_it() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	assert!(
		refused(set_status(&mut c, 1, "served", "Su")),
		"not cooked yet"
	);
	set_status(&mut c, 1, "ready", "").unwrap();
	set_status(&mut c, 1, "served", "Su").unwrap();
	set_status(&mut c, 1, "served", "Su").unwrap();
	assert!(refused(set_status(&mut c, 1, "served", "Aye")));
	assert_eq!(
		count(&c, "SELECT count(*) FROM order_line WHERE served_by='Su'"),
		1
	);
}

#[test]
fn an_order_needs_a_waiter_name() {
	let mut c = room();
	let lines = vec![NewLine {
		item_id: 1,
		qty: 1,
		note: String::new(),
	}];
	let nameless = NewOrder {
		table_id: 1,
		waiter: " ".into(),
		request_key: "k".into(),
		lines,
	};
	assert!(refused(place(&mut c, &nameless)));
}

fn off(c: &mut Connection, bill: i64, percent: i64, amount: i64) -> Result<()> {
	discount::set(c, bill, Discount { percent, amount })
}

#[test]
fn a_percentage_follows_the_bill_and_an_amount_never_goes_below_zero() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1), (2, 1)]).unwrap();
	off(&mut c, 1, 10, 0).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 3150);
	order(&mut c, 1, "b", &[(2, 1)]).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 4050);
	off(&mut c, 1, 0, 2500).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 2000);
	cancel(&mut c, 1, 1, "Counter", "", true).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 0);
	off(&mut c, 1, 0, 0).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 2000);
}

#[test]
fn strange_discounts_are_refused() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	for (percent, amount) in [(101, 0), (-1, 0), (0, -5), (0, 2501), (10, 100)] {
		assert!(
			refused(off(&mut c, 1, percent, amount)),
			"{percent} {amount}"
		);
	}
	pay(&mut c, 1, 2500, "cash").unwrap();
	assert!(refused(off(&mut c, 1, 10, 0)));
}

#[test]
fn the_discounted_amount_is_what_is_paid_and_reported() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	off(&mut c, 1, 10, 0).unwrap();
	assert!(
		refused(pay(&mut c, 1, 2500, "cash")),
		"the amount before the discount"
	);
	pay(&mut c, 1, 2250, "cash").unwrap();
	let day = crate::view::day(&c, None).unwrap();
	assert_eq!(
		(
			day["bills"][0]["total"].as_i64(),
			day["bills"][0]["discount"].as_i64()
		),
		(Some(2250), Some(250))
	);
	let paper = crate::view::receipt(&c, 1).unwrap();
	assert_eq!(paper["subtotal"].as_i64(), Some(2500));
	assert_eq!(paper["total"].as_i64(), Some(2250));
	reopen(&mut c, 1).unwrap();
	assert_eq!(total(&c, 1).unwrap(), 2250);
}

#[test]
fn a_discount_moves_along_but_stops_two_bills_from_joining() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 1)]).unwrap();
	off(&mut c, 1, 10, 0).unwrap();
	move_bill(&mut c, 1, 2, "Aye").unwrap();
	assert_eq!(total(&c, 2).unwrap(), 2250);
	order(&mut c, 1, "b", &[(2, 1)]).unwrap();
	assert!(refused(move_bill(&mut c, 3, 2, "Aye")));
	assert_eq!(total(&c, 3).unwrap(), 1000);
	assert_eq!(total(&c, 2).unwrap(), 2250);
}

fn news(c: &Connection) -> Vec<(i64, String, String)> {
	let mut query = c
		.prepare("SELECT qty, status, news FROM order_line ORDER BY id")
		.unwrap();
	let rows = query
		.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
		.unwrap();
	rows.map(|r| r.unwrap()).collect()
}

#[test]
fn a_sent_dish_can_be_changed_until_it_is_ready() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 3)]).unwrap();
	dish(&mut c, Some(1), "Fried rice", 3000, true);
	change_line(&mut c, 1, 2, "No chilli", "Aye").unwrap();
	assert_eq!(total(&c, 1).unwrap(), 5000, "the old price stays");
	assert_eq!(news(&c), [(2, "cooking".into(), "changed".into())]);
	assert_eq!(
		count(
			&c,
			"SELECT count(*) FROM log WHERE what LIKE 'Changed%3 to 2'"
		),
		1
	);
	set_available(&c, 1, false).unwrap();
	assert!(refused(change_line(&mut c, 1, 4, "", "Aye")), "sold out");
	assert!(refused(change_line(&mut c, 1, 0, "", "Aye")));
	set_status(&mut c, 1, "ready", "").unwrap();
	assert!(refused(change_line(&mut c, 1, 1, "", "Aye")));
	assert_eq!(news(&c), [(2, "ready".into(), "".into())]);
}

#[test]
fn the_kitchen_hears_of_a_cancelled_dish_until_it_has_seen_it() {
	let mut c = room();
	order(&mut c, 1, "a", &[(1, 3)]).unwrap();
	cancel(&mut c, 1, 1, "Aye", "", false).unwrap();
	let stopped = |c: &Connection| {
		let state = crate::view::state(c, db::Role::Kitchen).unwrap();
		state["stopped"].as_array().unwrap().len()
	};
	assert_eq!(stopped(&c), 1);
	seen(&c, 3).unwrap();
	assert_eq!(stopped(&c), 1, "another dish");
	seen(&c, 2).unwrap();
	assert_eq!(stopped(&c), 0);
	set_status(&mut c, 1, "ready", "").unwrap();
	cancel(&mut c, 1, 2, "Counter", "", true).unwrap();
	assert_eq!(stopped(&c), 0, "it was no longer cooking");
}
