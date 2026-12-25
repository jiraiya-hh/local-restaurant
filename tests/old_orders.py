"""Changes the test database behind the program's back, for what would take days to happen.

    old_orders.py late DATABASE     makes the order of table 2 26 minutes older
    old_orders.py month DATABASE    fills last month with bills and prints their sum
"""

import datetime
import random
import sqlite3
import sys

HOURS = [8, 11, 12, 12, 13, 17, 18, 18, 18, 19, 19, 20]
DISHES = [
	(1, "မုန့်ဟင်းခါး", 2500),
	(1, "မုန့်ဟင်းခါး", 2500),
	(3, "ထမင်းကြော်", 3500),
	(4, "Chicken curry with rice", 5000),
	(7, "လက်ဖက်ရည်", 1000),
]


def make_late(db):
	db.execute(
		"""UPDATE ticket SET sent_at = sent_at - 26 * 60 WHERE bill_id =
		   (SELECT b.id FROM bill b JOIN dining_table d ON d.id = b.table_id
		    WHERE d.name = '2' AND b.status = 'open')"""
	)


def add_bill(db, number, at):
	"""One paid bill with one dish, closed 40 minutes after it was opened."""
	item, name, price = random.choice(DISHES)
	qty = random.randint(1, 4)
	method = random.choice(["cash", "cash", "phone"])
	bill = db.execute(
		"""INSERT INTO bill (table_id, status, opened_at, closed_at, total, method)
		   VALUES (1, 'paid', ?, ?, ?, ?)""",
		(at, at + 2400, qty * price, method),
	).lastrowid
	ticket = db.execute(
		"INSERT INTO ticket (bill_id, waiter, request_key, sent_at) VALUES (?, 'Aye', ?, ?)",
		(bill, f"seed{number}", at),
	).lastrowid
	db.execute(
		"""INSERT INTO order_line (ticket_id, item_id, name, price, qty, status)
		   VALUES (?, ?, ?, ?, ?, 'served')""",
		(ticket, item, name, price, qty),
	)
	return qty * price


def fill_last_month(db):
	"""28 days with 3 to 14 bills, and 9 more on Saturdays and Sundays."""
	random.seed(4)
	last_day = datetime.date.today().replace(day=1) - datetime.timedelta(days=1)
	total = 0
	number = 0
	for i in range(28):
		day = last_day.replace(day=i + 1)
		for _ in range(random.randint(3, 14) + (9 if day.weekday() > 4 else 0)):
			time = datetime.time(random.choice(HOURS), random.randint(0, 59))
			at = int(datetime.datetime.combine(day, time).timestamp())
			number += 1
			total += add_bill(db, number, at)
	return total


what, path = sys.argv[1:]
with sqlite3.connect(path, timeout=5) as database:
	if what == "late":
		make_late(database)
	else:
		print(fill_last_month(database))
