# Local Restaurant

Orders for a small restaurant. One program runs on the counter laptop; waiters and
the kitchen open a page in the browser of any phone or tablet. It needs a Wi-Fi
router, but no internet.

## Start

    cargo build --release
    ./target/release/table-order            # add --demo to try it with sample dishes

Open http://localhost:8080/counter on the laptop. In **Set-up**, add the tables; in
**Menu**, the dishes. Set-up shows two pictures: one for
waiters, one for the kitchen. Scan the right one, write your name, and start.

The menu can also come from Excel, LibreOffice or CSV: **Menu → Add from Excel or CSV**, with
the columns Dish, Group, Price and Kitchen (yes or no). It shows the changes before saving.
Dishes that are not in the file stay on the menu.

## In use

- **Waiter:** tap the table, tap the dishes, Send. Ready food appears on top; any free waiter taps **I take it**,
  and it leaves the other phones. The table shows who took the order.
- **Kitchen:** oldest order first. Tap a dish when it is ready; tap again to take it back.
- **Counter:** tap a table, Pay. A receipt is optional. **Discount** takes off a
  percentage or an amount, and is logged. Cancelling, prices and reopening are logged in Today.

## Good to know

- A waiter's phone cannot open the kitchen screen, and the kitchen sees no bills.
- Only the laptop itself can take payment, change prices or edit the menu.
- Data is in `~/table-order-data`, with one automatic copy per day in `backups`. That
  folder is on the same disk, so also use **Save a backup** with a USB stick.
- Set tablets to keep the screen on while charging: a sleeping screen makes no sound.
- Give the laptop a fixed address in the router, or the tablets must scan again when it changes.
- The Wi-Fi traffic is not encrypted. Keep staff on their own Wi-Fi, apart from guests.

## Check

    cargo test                              # orders, bills and payment
    cargo build && node tests/evening.mjs   # a whole evening in a real browser (needs Chromium)

## Licence

MIT, see [LICENSE](LICENSE). Free to use, change and share.
