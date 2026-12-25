// Plays one evening: join, order, cook, serve, pay, power cut, and who may do what.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:http";
import { openPage, sleep, startBrowser, until } from "./browser.mjs";

const START = Date.now();
const OUT = "/tmp/table-order-test";
const HOME = "http://localhost:18080";
const UPDATES = 18081;
const PROGRAM = "./target/debug/local-restaurant";
const JSON_POST = { method: "POST", headers: { "Content-Type": "application/json" } };

fs.mkdirSync(OUT, { recursive: true });
const data = fs.mkdtempSync(`${OUT}/data-`);
// Stands in for GitHub, so the test needs no internet. At first there is nothing new.
let newest = "v0.0.1";
const github = createServer((_, answer) =>
	answer.end(JSON.stringify({ tag_name: newest, assets: [] })),
).listen(UPDATES, "127.0.0.1");
let server = startServer();
let fails = 0;

function startServer() {
	const args = ["--folder", data, "--port", "18080", "--demo", "--no-browser"];
	const env = { ...process.env, LOCAL_RESTAURANT_UPDATES: `http://127.0.0.1:${UPDATES}` };
	return spawn(PROGRAM, args, { stdio: "inherit", env });
}

function ok(name, good, found = "") {
	const time = ((Date.now() - START) / 1000).toFixed(1).padStart(5);
	console.log(time, good ? "ok  " : "FAIL", name, good ? "" : found);
	if (!good) fails += 1;
}

const get = async (path) => (await fetch(`${HOME}/api/${path}`)).json();
const oldOrders = (what) =>
	execFileSync("python3", ["tests/old_orders.py", what, `${data}/table-order.db`]).toString();

/** What the counter answers a device: only the number, such as 403 for "not allowed". */
const post = (device, path, body) =>
	device.ev((url, options) => fetch(url, options).then((r) => r.status), `/api/${path}`, {
		...JSON_POST,
		body: JSON.stringify(body),
	});
const statusOf = (device, path) =>
	device.ev((url) => fetch(url).then((r) => r.status), `/api/${path}`);
const gone = (device, words) => until(async () => !(await device.text()).includes(words));

/** Runs in the page: types into the first field that fits. */
function fillFirst(selector, value) {
	const input = document.querySelector(selector);
	input.value = value;
	input.dispatchEvent(new Event("input"));
}

/** Everybody comes in: Aye types the code, Su and the kitchen scan theirs. */
async function join(browser) {
	const shop = await until(() => get("shop"));
	const lan = shop.address;
	ok("lan address", !!lan, JSON.stringify(shop).slice(0, 100));
	const [waiterCode, kitchenCode] = shop.joins.map((j) => j.code);
	const open = (...where) => openPage(browser, OUT, ...where);
	const [aye, su, kitchen, counter] = await Promise.all([
		open(`${lan}/`, 390, 780),
		open(`${lan}/#${waiterCode}`, 390, 780),
		open(`${lan}/#${kitchenCode}`, 1100, 750),
		open(`${HOME}/counter`, 1280, 800),
	]);
	ok("code asked", await aye.has("Code from the counter"));
	await aye.shot("0-join");
	await aye.ev(`$("code").value = "abc"; $("name").value = "Aye"`);
	await aye.click("Start");
	ok("wrong code refused", await aye.has("not right"));
	await aye.ev(`$("code").value = "${waiterCode}"`);
	await aye.click("Start");
	ok("waiter in", await aye.has("Free"));
	await kitchen.click("Start");
	await su.click("Start");
	ok("scanned waiter must give a name", await su.has("write your name"));
	await su.ev(`$("name").value = "Su"`);
	await su.click("Start");
	ok("scan needs no typing of the code", await su.has("Free"));
	ok("kitchen in", await kitchen.has("Nothing to cook"));
	return { lan, aye, su, kitchen, counter };
}

async function order({ aye, kitchen }) {
	await aye.click("5", ".table");
	await aye.click("ရှမ်းခေါက်ဆွဲ");
	await aye.click("ရှမ်းခေါက်ဆွဲ");
	await aye.click("မုန့်ဟင်းခါး");
	await aye.click("Note");
	await aye.click("No chilli");
	await aye.click("Save note");
	await aye.click("Drinks", ".chip");
	await aye.click("Water");
	ok("total before sending", await aye.has("Send 4 · 9,000 Ks"), await aye.text());
	await aye.shot("1-order");
	const sent = Date.now();
	await aye.click("Send 4");
	ok("kitchen sees it", await kitchen.has("No chilli"));
	console.log("     order to kitchen ms:", Date.now() - sent);
	ok("water not in kitchen", !(await kitchen.text()).includes("Water"));
	await aye.click("2", ".table");
	await aye.click("ရှမ်းခေါက်ဆွဲ");
	await aye.click("Send 1");
	const together = await kitchen.has("ရှမ်းခေါက်ဆွဲ × 3", 4000);
	ok("same dish added together", together, await kitchen.text());
	ok("waiter name on ticket", await kitchen.has("· Aye"));
}

/** Food becomes ready, and one of the two waiters takes it. */
async function serve({ aye, su, kitchen }) {
	await kitchen.click("မုန့်ဟင်းခါး", ".cook");
	const inPlace = () => {
		const first = document.querySelector("article").querySelectorAll(".cook");
		return first.length === 3 && document.querySelectorAll(".cook.done").length === 1;
	};
	ok("dish stays in place, green", await until(() => kitchen.ev(inPlace)));
	await kitchen.shot("2-kitchen");
	ok("waiter told ready", await aye.has("I take it"));
	ok("order shows its waiter", await su.has("Order: Aye"));
	const corner = await su.ev(
		() => document.querySelectorAll(".table")[4].querySelector(".who").innerText,
	);
	ok("name in the table corner", corner === "Aye");
	await su.shot("3-ready");
	const line = (await get("state")).waiting.find((l) => l.status === "ready").id;
	const status = (device, body) => post(device, `line/${line}/status`, body);
	const byKitchen = await status(kitchen, { status: "served", who: "x" });
	ok("kitchen cannot take food out", byKitchen === 403);
	await su.click("I take it");
	ok("bar gone", await gone(aye, "I take it"));
	const second = await status(aye, { status: "served", who: "Aye" });
	ok("second waiter is refused", second === 409);
	ok("waiter cannot say ready", (await status(aye, { status: "ready" })) === 403);
}

async function rolesAreApart({ aye, kitchen }) {
	const soldOut = await post(aye, "dish/1/available", { available: false });
	ok("waiter cannot mark sold out", soldOut === 403);
	const lines = [{ item_id: 1, qty: 1 }];
	const wanted = { table_id: 1, waiter: "x", request_key: "x", lines };
	ok("kitchen cannot order", (await post(kitchen, "order", wanted)) === 403);
	const tables = `fetch("/api/state").then((r) => r.json()).then((s) => s.tables === undefined)`;
	ok("kitchen gets no bills", await kitchen.ev(tables));
}

async function kitchenCalls({ aye, su, kitchen }) {
	// The kitchen screen swallows a second tap within 350 ms.
	await sleep(400);
	await kitchen.click("Call a waiter");
	const words = "Please come to the kitchen";
	ok("waiters are called", (await aye.has(words)) && (await su.has(words)));
	ok("kitchen sees that it called", await kitchen.has("Called: Waiters"));
	await su.shot("31-called");
	await su.click("Coming");
	ok("kitchen sees who comes", await kitchen.has("Su is coming"));
	ok("the others stop ringing", await gone(aye, "Please come"));
	await kitchen.shot("32-coming");
	await kitchen.click("All right");
	ok("the line goes away", await gone(kitchen, "is coming"));
}

async function counterCalls({ aye, su, kitchen, counter }) {
	await su.click("6", ".table");
	await counter.click("Call…");
	await counter.click("Waiters");
	ok("a call shows while ordering", await su.has("Please come to the counter ›"));
	await su.shot("33-call-ordering");
	await su.click("Please come");
	await su.click("Coming");
	ok("counter sees who comes", await counter.has("Su is coming"));
	await counter.click("All right");
	await su.click("Call the counter");
	ok("counter is called", await counter.has("Su needs help"));
	await counter.shot("34-counter-called");
	await counter.click("Coming");
	ok("the waiter is told", await su.has("Counter is coming"));
	await counter.click("Call…");
	await counter.click("Kitchen", ".main");
	ok("kitchen is called", await kitchen.has("Please come to the counter"));
	const call = (await get("state")).calls.at(-1).id;
	const byWaiter = await post(aye, `call/${call}/answer`, { who: "Aye" });
	ok("waiter cannot answer for the kitchen", byWaiter === 403);
	await kitchen.click("Coming");
	ok("counter hears of it", await counter.has("Kitchen is coming"));
	await counter.click("All right");
}

/** The guests of table 6 change their minds after sending. */
async function changeSentOrder({ su, kitchen, counter }) {
	await su.click("6", ".table");
	await su.click("ရှမ်းခေါက်ဆွဲ");
	await su.click("မုန့်ဟင်းခါး");
	await su.click("Send 2");
	await su.has("Aye");
	await su.click("6", ".table");
	await su.click("Bill 5,500");
	await su.click("Change");
	await su.shot("29-change");
	await su.click("+");
	await su.click("Extra spicy");
	await su.click("Save the change");
	const told =
		(await kitchen.has("Changed")) &&
		(await kitchen.has("Extra spicy")) &&
		(await kitchen.has("2 ×"));
	ok("kitchen sees the change", told);
	ok("bill follows", await su.has("8,500 Ks"));
	await su.ev(() => [...document.querySelectorAll(".lines .row button")].at(-1).click());
	await su.click("Cancel the dish");
	await su.click("Changed mind");
	ok("kitchen sees the cancelled dish", await kitchen.has("Cancelled - tap when seen"));
	await kitchen.shot("30-news");
	const toCook = await kitchen.ev(`document.querySelector(".together").innerText`);
	ok("kitchen counts only what to cook", !toCook.includes("မုန့်ဟင်းခါး"));
	await kitchen.click("Cancelled", ".cook");
	ok("gone when seen", await gone(kitchen, "Cancelled"));
	await counter.click("6", ".table");
	await counter.click("Cancel");
	await counter.click("+");
	await counter.click("Wrong order");
	await gone(counter, "6,000 Ks");
	await kitchen.click("Cancelled", ".cook");
	await gone(kitchen, "Table 6");
	if ((await su.text()).includes("‹ Tables")) await su.click("‹ Tables");
}

async function askForBill({ aye, counter }) {
	await aye.click("5", ".table");
	await aye.click("Bill 9,000");
	ok("bill view", await aye.has("Total"));
	await aye.shot("4-bill");
	await aye.click("Wants to pay");
	ok("counter sees wants to pay", await counter.has("Wants to pay"));
	await counter.click("5", ".table");
	ok("counter sees who served", await counter.has("Served: Su"));
	await counter.shot("5-counter");
}

/** Runs in the page: gives the file field an Excel file, as if somebody chose it. */
function chooseFile(content) {
	const file = Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0));
	const chosen = new DataTransfer();
	chosen.items.add(new File([file], "menu.xlsx"));
	const field = document.querySelector("input[type=file]");
	field.files = chosen.files;
	field.dispatchEvent(new Event("change"));
}

/** New dishes, by hand and from Excel, while a bill is open. */
async function changeMenu({ aye, counter }) {
	await counter.click("Menu", ".chip");
	await counter.has("Add a dish");
	await counter.ev(() => {
		const fields = document.querySelectorAll(".dishform input");
		["Fish soup", "Soup", "4,500"].forEach((text, i) => (fields[i].value = text));
	});
	await counter.click("Add", "form button");
	await aye.click("Add food");
	ok("new dish on waiter", await aye.has("Soup"));
	await counter.shot("6-menu");
	await counter.ev(chooseFile, fs.readFileSync("tests/menu.xlsx").toString("base64"));
	const preview = await counter.has("1 new · 0 changed · 3 the same");
	ok("excel preview", preview, await counter.text());
	await counter.shot("6b-excel");
	await counter.click("Save 1");
	await aye.click("Rice", ".chip");
	ok("excel dish on waiter", await aye.has("Fried rice"));
}

/** What is half typed stays when an order or a sold-out dish comes in. */
async function typeOn({ aye, kitchen, counter }) {
	await counter.ev(() => {
		const field = document.querySelector(".dishform input");
		field.focus();
		field.value = "half typ";
	});
	await kitchen.click("Sold out");
	await kitchen.click("ရှမ်းခေါက်ဆွဲ");
	await kitchen.click("Close");
	await aye.click("Noodles", ".chip");
	ok("sold out on waiter", await aye.has("Sold out"));
	await sleep(400);
	const same = await counter.ev(() => {
		const field = document.querySelector(".dishform input");
		return field.value === "half typ" && document.activeElement === field;
	});
	ok("typing and focus survive", same);
}

async function discount({ aye, su, counter }) {
	await counter.click("Tables", ".chip");
	await counter.click("5", ".table");
	await counter.click("Discount");
	await counter.shot("7a-discount");
	await counter.click("10%");
	const taken = (await counter.has("Discount 10%")) && (await counter.has("8,100 Ks"));
	ok("discount on counter", taken);
	ok("discount reaches the waiter's table", await su.has("8,100 Ks"));
	const byWaiter = await post(aye, "bill/1/discount", { percent: 50 });
	ok("waiter cannot give a discount", byWaiter === 403);
	await counter.click("Discount");
	await counter.ev(fillFirst, "dialog input", "1,000");
	await counter.ev(`document.querySelector("dialog input").form.requestSubmit()`);
	ok("amount discount", await counter.has("8,000 Ks"));
	await counter.shot("7b-discounted");
}

async function pay({ counter }) {
	const paper = () => counter.ev(`document.getElementById("receipt").textContent`);
	const printed = () => until(() => counter.ev("window.printed"));
	await counter.click("Pay");
	await counter.ev(fillFirst, "dialog input", "10000");
	ok("change shown", await counter.has("Change: 2,000 Ks"));
	await counter.shot("7-pay");
	await counter.ev("window.print = () => { window.printed = true }");
	await counter.click("Cash + receipt");
	ok("printed", await printed());
	const reduced = /Subtotal9,000 KsDiscount−1,000 KsTotal 8,000 Ks/;
	ok("receipt shows the discount", reduced.test(await paper()), await paper());
	await counter.click("2", ".table");
	await counter.ev("window.printed = false");
	await counter.click("Print bill");
	await printed();
	const plain = /3,000Total 3,000 KsThank you!$/;
	ok("receipt without discount is plain", plain.test(await paper()), await paper());
	await counter.ev("window.printed = false");
	await counter.click("Today", ".chip");
	await counter.click("Print");
	await printed();
	await counter.cmd("Emulation.setEmulatedMedia", { media: "print" });
	await counter.shot("8-receipt");
	await counter.cmd("Emulation.setEmulatedMedia", { media: "" });
}

async function lookAtToday({ counter }) {
	await counter.click("Today", ".chip");
	const sums = (await counter.has("8,000 Ks")) && (await counter.has("Discounts given"));
	ok("today total", sums);
	await counter.shot("9-today");
	await counter.click("Set-up", ".chip");
	await counter.has("Shows only what to cook");
	await counter.shot("10-setup");
	ok("version is shown", /This is version \d+\.\d+\.\d+/.test(await counter.text()));
}

async function longWait({ su, kitchen, counter }) {
	ok("no warning too early", !(await counter.text()).includes("has waited"));
	ok("wait shown on the waiter's table", await su.has("Waits 0 min"));
	oldOrders("late");
	await counter.ev("window.rings = 0; ring = () => { window.rings++ }");
	await kitchen.click("Sold out");
	await kitchen.click("Tomato");
	await kitchen.click("Close");
	const warned =
		(await counter.has("Table 2 has waited 26 min")) &&
		(await counter.has("still cooking"));
	ok("counter is warned on any tab", warned);
	const rings = await counter.ev("draw(), draw(), window.rings");
	ok("counter rings once", rings === 1, rings);
	ok("late on the waiter's table", await su.has("Waits 26 min"));
	await counter.click("Tables", ".chip");
	await counter.shot("12-late");
	await counter.click("Set-up", ".chip");
	const limit = (n) =>
		post(counter, "shop", { shop: "My Restaurant", currency: "Ks", late_after: n });
	const longer = (await limit(30)) === 200 && (await gone(counter, "has waited"));
	ok("limit can be changed", longer);
	ok("strange limit refused", (await limit(0)) === 409);
	await limit(25);
}

/** The laptop dies while Aye orders; the order arrives by itself after the restart. */
async function powerCut({ aye, kitchen }) {
	await aye.click("‹ Tables");
	await aye.click("3", ".table");
	await aye.click("Rice", ".chip");
	await aye.click("ထမင်းကြော်");
	server.kill("SIGKILL");
	await sleep(300);
	await aye.click("Send 1");
	ok("waiter told offline", await aye.has("No connection"));
	await aye.shot("11-offline");
	server = startServer();
	const arrived = await kitchen.has("Table 3", 15000);
	ok("order arrives by itself after restart", arrived, await kitchen.text());
	const { tables } = await get("state");
	ok("saved once", tables[2].bill?.total === 3500, JSON.stringify(tables[2]));
	ok("older order survived kill", tables[1].bill?.total === 3000);
}

async function changeCode({ lan, aye, kitchen, counter }) {
	await aye.go(`${lan}/kitchen`);
	const sentBack = await until(async () => (await aye.ev("location.pathname")) === "/");
	ok("waiter phone cannot stay on the kitchen page", sentBack);
	await counter.click("New code");
	const out = await until(async () => (await statusOf(aye, "state")) === 403);
	ok("old waiter code no longer works", out);
	ok("kitchen still joined", (await statusOf(kitchen, "state")) === 200);
}

async function reports({ su, counter }) {
	const lastMonth = `${Number(oldOrders("month")).toLocaleString("en-US")} Ks`;
	await counter.click("Reports", ".chip");
	ok("this month", await counter.has("8,000 Ks"));
	await counter.click("‹");
	ok("last month's total", await counter.has(lastMonth), await counter.text());
	await counter.ev(`document.querySelectorAll(".column")[9].focus()`);
	ok("a bar tells its amount", await counter.has("bills"));
	await counter.shot("13-reports");
	await counter.click("›");
	ok("this month is compared with it", await counter.has(lastMonth));
	await counter.click("Year", ".chip");
	ok("year adds up", await counter.has("Takings per month"));
	await counter.shot("14-year");
	ok("waiter sees no reports", (await statusOf(su, "report?period=2026")) === 403);
}

/** A new version comes out during the evening. */
async function updateAppears({ su, counter }) {
	const shown = () => counter.ev(`!!document.querySelector("header .news")`);
	ok("no update button without a new version", !(await shown()));
	newest = "v9.9.9";
	await counter.go(`${HOME}/counter`);
	ok("the update button appears by itself", await until(shown));
	await counter.click("Update", ".news");
	ok("it says which version", await counter.has("Version 9.9.9 is ready."));
	await counter.shot("35-update");
	await counter.click("Update now");
	ok("no update while guests are here", await counter.has("still have an open bill"));
	await counter.click("Close");
	ok("waiters see no update button", !(await su.ev(`!!document.querySelector(".news")`)));
}

async function burmeseCounter({ counter }) {
	await counter.go(`${HOME}/counter`);
	await counter.click("မြန်မာ");
	ok("counter in Burmese", await counter.has("စားပွဲများ"));
	await counter.click("2", ".table");
	await counter.has("စုစုပေါင်း");
	await counter.shot("20-my-counter");
	await counter.click("မီနူး", ".chip");
	await sleep(200);
	await counter.shot("21-my-menu");
	await counter.click("ယနေ့", ".chip");
	await counter.has("ရောင်းရသောဟင်း");
	await counter.shot("22-my-today");
	await counter.click("အစီရင်ခံစာ", ".chip");
	await counter.click("‹");
	await counter.has("အရောင်းရဆုံး");
	await sleep(200);
	await counter.shot("28-my-reports");
	await counter.click("ပြင်ဆင်ရန်", ".chip");
	await counter.has("ဗားရှင်း");
	await counter.shot("23-my-setup");
}

async function burmeseOrder({ lan, su, kitchen }) {
	await kitchen.click("မြန်မာ");
	ok("kitchen in Burmese", await kitchen.has("မီးဖိုချောင်"));
	const newCode = (await get("shop")).joins[0].code;
	await su.go(`${lan}/#${newCode}`);
	await su.click("မြန်မာ");
	await su.has("စတင်ရန်");
	await su.shot("24-my-join");
	await su.click("စတင်ရန်");
	ok("waiter in Burmese", await su.has("လွတ်"));
	await su.click("4", ".table");
	await su.click("မုန့်ဟင်းခါး");
	await su.click("မှတ်ချက်");
	await su.click("ငရုတ်သီးမပါ");
	await su.click("မှတ်ချက် သိမ်းရန်");
	await su.shot("25-my-order");
	await su.click("ပို့ရန်");
	const arrived = (await kitchen.has("စားပွဲ 4")) && (await kitchen.has("ငရုတ်သီးမပါ"));
	ok("a Burmese note reaches the kitchen", arrived);
	await kitchen.shot("26-my-kitchen");
	const { note } = (await get("state")).tables[3].bill.lines[0];
	ok("the note is saved once for all languages", note === "No chilli", note);
	await su.click("4", ".table");
	await su.click("ကျသင့်ငွေ");
	await su.has("ငွေရှင်းမည်");
	await su.shot("27-my-bill");
	const refusal = `api("bill/999/move", { table_id: 1, who: "Su" }).catch((e) => e.message)`;
	ok("a refusal comes in Burmese", (await su.ev(refusal)) === "ဤဘောက်ချာ ပိတ်ပြီး");
}

/** Without joining, every address of the program is closed, now and for new ones. */
async function everyDoorIsClosed({ lan }) {
	const found = fs.readFileSync("src/api.rs", "utf8").matchAll(/"(\/api\/[^"]+)"/g);
	const paths = [...found].map((m) => m[1].replace("{id}", "1").replace("{role}", "waiter"));
	const doors = [...new Set(paths)].filter(
		(path) => path !== "/api/" && path !== "/api/join",
	);
	const open = [];
	for (const path of doors) {
		const read = await fetch(lan + path);
		const write = await fetch(lan + path, { ...JSON_POST, body: "{}" });
		if (read.status !== 403 || write.status !== 403) open.push(path);
	}
	ok("a stranger finds every door closed", doors.length > 25 && !open.length, open.join(" "));
}

/** Another website, open in a browser on the laptop, can neither ask nor show our pages. */
async function otherSites() {
	const site = { headers: { "Sec-Fetch-Site": "cross-site" } };
	const asked = await fetch(`${HOME}/api/backup`, site);
	ok("another website cannot ask the counter", asked.status === 403);
	const page = await fetch(`${HOME}/counter`);
	const rules = page.headers.get("content-security-policy") || "";
	ok("another website cannot show the counter", rules.includes("frame-ancestors 'none'"));
}

async function namesAreOwn({ su }) {
	const order = { table_id: 1, waiter: "Counter", request_key: "forged", lines: [] };
	ok("a phone cannot sign as the counter", (await post(su, "order", order)) === 409);
	const long = { ...order, waiter: "x".repeat(100_000) };
	ok("a huge message is refused", (await post(su, "order", long)) === 413);
}

/** Devices that never joined, or whose code is old, get nothing. */
async function strangers({ lan, aye }) {
	const status = async (...request) => (await fetch(...request)).status;
	const empty = { ...JSON_POST, body: "{}" };
	ok("stranger cannot read", (await status(`${lan}/api/state`)) === 403);
	ok("stranger cannot order", (await status(`${lan}/api/order`, empty)) === 403);
	const paid = await post(aye, "bill/2/pay", { total: 3000, method: "cash" });
	ok("joined tablet cannot pay", paid === 403);
	const dish = await post(aye, "dish", { name: "x", price: 1, kitchen: true });
	ok("joined tablet cannot change prices", dish === 403);
	const form = await status(`${HOME}/api/new-code/waiter`, { method: "POST" });
	ok("form post without json refused", form >= 400);
}

async function backup() {
	const answer = await fetch(`${HOME}/api/backup`);
	const copy = Buffer.from(await answer.arrayBuffer());
	fs.writeFileSync(`${OUT}/backup.db`, copy);
	ok("backup is a database", copy.subarray(0, 15).toString() === "SQLite format 3");
}

async function pagesAreSound({ aye, su, kitchen, counter }) {
	const devices = { waiter: aye, "waiter 2": su, kitchen, counter };
	for (const [name, device] of Object.entries(devices)) {
		ok(`${name} no script errors`, !device.errors.length, device.errors.join("\n"));
		const fits = await device.ev("document.documentElement.scrollWidth <= innerWidth");
		ok(`${name} fits the width`, fits);
	}
}

// Every scene goes on from the one before.
const SCENES = [
	order,
	serve,
	rolesAreApart,
	kitchenCalls,
	counterCalls,
	changeSentOrder,
	askForBill,
	changeMenu,
	typeOn,
	discount,
	pay,
	lookAtToday,
	longWait,
	powerCut,
	changeCode,
	reports,
	updateAppears,
	burmeseCounter,
	burmeseOrder,
	strangers,
	everyDoorIsClosed,
	otherSites,
	namesAreOwn,
	backup,
	pagesAreSound,
];

let browser;
try {
	browser = await startBrowser();
	const everybody = await join(browser);
	for (const scene of SCENES) await scene(everybody);
} catch (err) {
	console.log("FAIL", err);
	fails += 1;
} finally {
	server.kill();
	github.close();
	await browser?.stop();
	fs.rmSync(data, { recursive: true, force: true });
}
console.log(fails ? `${fails} FAILED` : "ALL OK", `${(Date.now() - START) / 1000}s`);
process.exit(fails ? 1 : 0);
