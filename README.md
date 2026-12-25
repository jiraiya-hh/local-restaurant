# Local Restaurant

Orders for a small restaurant. One program runs on the counter laptop; waiters and
the kitchen open a page in the browser of any phone or tablet. It needs a Wi-Fi
router, but no internet.

**Website with pictures: https://jiraiya-hh.github.io/local-restaurant/**

## Start

Download it from [Releases](https://github.com/jiraiya-hh/local-restaurant/releases) and
unpack it anywhere. There is nothing to install, and nothing else is needed.

- **Windows:** double-click `local-restaurant.exe`. Windows may say "Windows protected your
  PC", because the program is not signed: choose *More info*, then *Run anyway*. When the
  firewall asks, allow **private networks**, or the phones cannot connect.
- **Linux:** run `./local-restaurant` in a terminal. It works on any 64-bit (x86) Linux.

The counter page opens by itself. Keep the program's window open while you work. To try it
with sample dishes, start it with `--demo`.

If it does not open, go to http://localhost:8080/counter on the laptop. In **Set-up**, add the tables; in
**Menu**, the dishes. Set-up shows two pictures: one for
waiters, one for the kitchen. Scan the right one, write your name, and start.

The menu can also come from Excel, LibreOffice or CSV: **Menu → Add from Excel or CSV**, with
the columns Dish, Group, Price and Kitchen (yes or no). It shows the changes before saving.
Dishes that are not in the file stay on the menu.

## In use

- **Waiter:** tap the table, tap the dishes, Send. Ready food appears on top; any free waiter taps **I take it**,
  and it leaves the other phones. The table shows who took the order.
- **Kitchen:** oldest order first. Tap a dish when it is ready; tap again to take it back.
- **Changes:** a sent dish can be changed or cancelled until it is ready. The kitchen hears a
  low tone and sees "Changed", or the crossed-out dish until the cook taps it.
- **Waiting:** every table shows how long its guests wait for food. After 25 minutes (change
  it in Set-up) the counter rings and shows the table in red.
- **Counter:** tap a table, Pay. A receipt is optional. **Discount** takes off a
  percentage or an amount, and is logged. Cancelling, prices and reopening are logged in Today.
- **Calling:** the kitchen can call a waiter, a waiter the counter (also for one table), and the
  counter calls waiters or the kitchen. The other screen rings and shows the message until
  somebody taps **Coming**; the caller then sees who comes.
- **Reports:** a month or a year at a time: takings, busiest hours, best-selling dishes, and
  all bills as a spreadsheet.
- **Language:** each device switches between English and Burmese (မြန်မာ) by itself. The words
  are in `web/words.js`.

## Good to know

- A waiter's phone cannot open the kitchen screen, and the kitchen sees no bills.
- Only the laptop itself can take payment, change prices or edit the menu.
- Data is in the folder `local-restaurant-data` in your home folder, so a new version finds
  it again. To carry program and data together on a USB stick, make a folder called `data`
  next to the program before the first start.
- There is one automatic copy per day in `backups`. That
  folder is on the same disk, so also use **Save a backup** with a USB stick.
- Set tablets to keep the screen on while charging: a sleeping screen makes no sound.
- Give the laptop a fixed address in the router, or the tablets must scan again when it changes.

## Safety

- **Use a staff Wi-Fi with its own password, apart from guests.** This matters most: the traffic
  between phones and laptop is not encrypted, so somebody on the same Wi-Fi could listen in.
- Whoever sits at the laptop is the counter. Lock its screen when nobody is there.
- When a waiter leaves or loses a phone, press **New code** in Set-up; the others scan again.
- Names are taken on trust: a waiter could write a colleague's name.
- A backup holds all sales and the join codes, so keep the USB stick safe.
- Without the code a device gets nothing, and other websites cannot reach the counter page.

## Update

When a new version is out, a yellow **Update** button appears on the counter. Tap it after
all bills are paid. The data is backed up, the download is checked and tried out, and the program restarts by itself. The
earlier version stays in the same folder as `local-restaurant-old`. For this the
counter asks GitHub every six hours, if there is internet; it sends nothing about your
restaurant and installs nothing without your tap. **Set-up → Look for an update** asks at once.

## Build and check

    cargo build --release

    cargo test                              # orders, bills and payment
    node tests/words.mjs                    # every text has its Burmese
    tests/update.sh                         # an old version updates itself to a new one
    cargo build && node tests/evening.mjs   # a whole evening in a real browser (needs Chromium)

The coding style, which follows the Linux kernel, is in [DEVELOPING.md](DEVELOPING.md).

## Licence

Made by [Hein Htet Linn Nyan](https://www.linkedin.com/in/hein-htet-linn-nyan).

MIT, see [LICENSE](LICENSE). Free to use, change and share; keep the name in the licence.
