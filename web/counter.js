// The counter: tables and payment, the menu, today's takings, set-up.
const newAsking = newcomers(), newLate = newcomers();
let tab = "Tables", tableId = null, dayData = null, shopData = null, wantedDay = null;
let lastCategory = "", lastKitchen = true;

async function printReceipt(bill) {
	let r;
	try { r = await api(`bill/${bill}/receipt`); } catch (err) { toast(err.message); return; }
	$("receipt").replaceChildren(h("h3", {}, r.shop), h("p", {}, `Table ${r.table} · No. ${r.id}`),
		h("p", {}, r.time), h("table", {}, r.lines.map((l) => h("tr", {}, h("td", {}, `${l.qty} ×`),
			h("td", {}, l.name), h("td", {}, (l.qty * l.price).toLocaleString("en-US"))))),
		...(discountRows(r) || []), h("p", { class: "sum" }, `Total ${money(r.total)}`), h("p", {}, "Thank you!"));
	window.print();
}

function payDialog(table) {
	const { id, total } = table.bill;
	dialog(`Table ${table.name}: ${money(total)}`, (close) => {
		const back = h("p", { class: "back" }, " ");
		const given = h("input", { inputMode: "numeric", placeholder: "Cash received (optional)",
			oninput: () => {
				const n = Number(given.value.replace(/\D/g, ""));
				back.textContent = !n ? " " : n < total ? `Still ${money(total - n)} to pay`
					: `Change: ${money(n - total)}`;
			} });
		const pay = (method, print) => async () => {
			if (!await change(`bill/${id}/pay`, { total, method })) return;
			close();
			tableId = null;
			draw();
			toast(`Table ${table.name} is paid.`);
			if (print) printReceipt(id);
		};
		return [given, back,
			h("div", { class: "choices" },
				h("button", { class: "main big", onclick: pay("cash", false) }, "Paid cash"),
				h("button", { class: "main big", onclick: pay("phone", false) }, "Paid by phone")),
			h("div", { class: "choices" },
				h("button", { onclick: pay("cash", true) }, "Cash + receipt"),
				h("button", { onclick: pay("phone", true) }, "Phone + receipt"))];
	});
}

/** A percentage by one tap, or any amount of money typed in. */
function discountDialog(table) {
	const { id, subtotal, percent, discount } = table.bill;
	dialog(`Discount for table ${table.name}`, (close) => {
		const give = (body) => async () => { if (await change(`bill/${id}/discount`, body)) close(); };
		const typed = h("input", { inputMode: "numeric", placeholder: "Amount, or 12%" });
		const save = (e) => {
			e.preventDefault();
			const text = typed.value.replace(/[,\s]/g, "");
			if (!/^\d+%?$/.test(text)) { toast("Please write an amount, or a number with %."); return; }
			give(text.endsWith("%") ? { percent: parseInt(text, 10) } : { amount: Number(text) })();
		};
		return [h("p", { class: "soft" }, `The dishes cost ${money(subtotal)}.`),
			h("div", { class: "choices percents" }, [5, 10, 15, 20].map((n) => h("button", {
				class: n === percent ? "chip on big" : "chip big", onclick: give({ percent: n }) }, `${n}%`))),
			h("form", { class: "inline", onsubmit: save }, typed, h("button", { class: "main" }, "Give")),
			discount > 0 && h("button", { class: "danger wide", onclick: give({}) }, "Remove the discount"),
		].filter(Boolean);
	});
}

const progress = (l) => l.status === "cooking" ? "Cooking" : l.status === "ready" ? "Ready"
	: `Served${l.served_by ? ": " + l.served_by : ""}`;

function billPanel(table) {
	if (!table || !table.bill) {
		return h("aside", {}, h("p", { class: "empty" }, "Choose a table to see its bill"));
	}
	const cooking = table.bill.lines.filter((l) => l.status === "cooking").length;
	return h("aside", {}, h("h2", {}, `Table ${table.name}`),
		h("div", { class: "lines" }, table.bill.lines.map((l) => h("div", { class: "row" },
			h("div", { class: "grow" }, `${l.qty} × ${l.name}`, l.note && h("em", {}, ` ${l.note}`),
				h("small", { class: l.status }, `Order: ${l.waiter} · ${progress(l)}`)),
			h("span", {}, money(l.qty * l.price)),
			h("button", { class: "quiet", onclick: () => cancelDialog(l, "Counter") }, "Cancel")))),
		cooking > 0 && h("p", { class: "soft" }, `Still cooking: ${cooking}`),
		discountRows(table.bill),
		h("div", { class: "total" }, h("span", {}, "Total"), h("b", {}, money(table.bill.total))),
		h("button", { class: "main big wide", onclick: () => payDialog(table) }, "Pay"),
		h("div", { class: "choices" },
			h("button", { onclick: () => discountDialog(table) }, "Discount"),
			h("button", { onclick: () => printReceipt(table.bill.id) }, "Print bill"),
			h("button", { onclick: () => moveDialog(table, "Counter", (id) => { tableId = id; draw(); }) },
				"Move table")));
}

function tablesTab() {
	if (!state.tables.length || !state.menu.length) {
		return h("p", { class: "empty" }, "Welcome! First add your tables in Set-up and your dishes in Menu.");
	}
	return h("div", { class: "split" }, h("div", { class: "tables" }, state.tables.map((t) =>
		h("button", { class: "table" + (t.bill ? " open" : "") + (t.bill && t.bill.asked ? " asked" : "")
			+ (t.id === tableId ? " chosen" : ""), onclick: () => { tableId = t.id; draw(); } },
			t.bill && takenBy(t.bill), h("b", {}, t.name),
			t.bill ? h("span", {}, money(t.bill.total)) : h("span", { class: "soft" }, "Free"),
			t.bill && tableNews(t.bill)))),
		billPanel(state.tables.find((t) => t.id === tableId)));
}

/** The form for a new dish or, with `dish`, for changing one. */
function dishForm(dish, done) {
	const name = h("input", { placeholder: "Dish", value: dish ? dish.name : "", maxLength: 80 });
	const group = h("input", { placeholder: "Group, e.g. Noodles", maxLength: 40,
		value: dish ? dish.category : lastCategory });
	group.setAttribute("list", "groups");
	const price = h("input", { placeholder: "Price", inputMode: "numeric", value: dish ? dish.price : "" });
	const kitchen = h("input", { type: "checkbox", checked: dish ? dish.kitchen : lastKitchen });
	return h("form", { class: "dishform", onsubmit: async (e) => {
		e.preventDefault();
		const digits = price.value.replace(/[,\s]/g, "");
		if (!/^\d+$/.test(digits)) { toast("Please write the price in numbers."); price.focus(); return; }
		const body = { id: dish ? dish.id : null, name: name.value, category: group.value,
			price: Number(digits), kitchen: kitchen.checked };
		if (!await change("dish", body)) return;
		lastCategory = group.value;
		lastKitchen = kitchen.checked;
		done(name, price);
	} }, name, group, price, h("label", { class: "check" }, kitchen, "Goes to the kitchen"),
	h("button", { class: "main" }, dish ? "Save" : "Add"));
}

function editDish(dish) {
	dialog("Change dish", (close) => [dishForm(dish, close),
		h("button", { class: "danger", onclick: async () => {
			if (confirm(`Remove ${dish.name} from the menu?`) && await change(`dish/${dish.id}/remove`)) close();
		} }, "Remove from the menu")]);
}

function sheetButtons() {
	const picker = h("input", { type: "file", accept: ".xlsx,.xls,.ods,.csv", hidden: true,
		onchange: async () => {
			const file = picker.files[0];
			if (!file) return;
			try {
				// A new Blob drops the file's own type, which differs between computers.
				previewDialog(await api("menu/preview", new Blob([file])));
			} catch (err) { toast(err.message); }
			picker.value = "";
		} });
	return h("div", { class: "sheet" }, picker,
		h("button", { onclick: () => picker.click() }, "Add from Excel or CSV…"),
		h("a", { class: "button", href: "/api/menu.csv" }, "Save the menu as a spreadsheet"),
		h("p", { class: "soft" }, "Columns: Dish, Group, Price, and Kitchen (yes or no)."));
}

/** Shows what the spreadsheet would do; nothing is saved before the button is pressed. */
function previewDialog({ dishes, problems }) {
	const changes = dishes.filter((d) => d.what !== "same");
	const count = (what) => dishes.filter((d) => d.what === what).length;
	const priceOf = (d) => d.what === "changed" && d.old_price !== d.price
		? `${money(d.old_price)} → ${money(d.price)}` : money(d.price);
	dialog("Menu from the spreadsheet", (close) => [
		h("p", {}, `${count("new")} new · ${count("changed")} changed · ${count("same")} the same`),
		h("div", { class: "previewlist" },
			problems.length > 0 && h("p", {}, h("em", {}, "These rows are left out:"),
				problems.map((p) => h("small", {}, p))),
			changes.map((d) => h("div", { class: "row" }, h("div", { class: "grow" }, d.name,
				h("small", {}, `${d.category}${d.kitchen ? "" : " · not sent to the kitchen"}`)),
			h("span", {}, priceOf(d))))),
		h("button", { class: "main big wide", disabled: !changes.length, onclick: async () => {
			if (!await change("menu/save", changes)) return;
			close();
			toast("The menu is saved.");
		} }, changes.length ? `Save ${changes.length}` : "Nothing to change"),
	]);
}

let menuPanel = null;
function menuTab() {
	// The form is made once and never moved: an order coming in must not disturb typing.
	menuPanel = menuPanel || h("div", {}, h("h2", {}, "Add a dish"),
		dishForm(null, (name, price) => {
			name.value = price.value = "";
			name.focus();
		}), sheetButtons(), h("div", { class: "dishlist" }));
	const groups = [...new Set(state.menu.map((d) => d.category))];
	menuPanel.lastChild.replaceChildren(
		h("datalist", { id: "groups" }, groups.map((c) => h("option", { value: c }))),
		...groups.map((g) => h("section", {}, h("h2", {}, g),
			state.menu.filter((d) => d.category === g).map(dishRow))));
	return menuPanel;
}

function dishRow(d) {
	return h("div", { class: "row" },
		h("div", { class: "grow" }, d.name, !d.kitchen && h("small", {}, "Not sent to the kitchen")),
		h("span", {}, money(d.price)),
		h("button", { class: d.available ? "" : "gone", onclick: () =>
			change(`dish/${d.id}/available`, { available: !d.available }) },
			d.available ? "Available" : "Sold out"),
		h("button", { onclick: () => editDish(d) }, "Change"));
}

async function loadDay() {
	try {
		dayData = await api("day" + (wantedDay ? `?date=${wantedDay}` : ""));
		if (tab === "Today") draw();
	} catch (err) { toast(err.message); }
}

function dayTab() {
	if (!dayData) return h("p", { class: "empty" }, "One moment…");
	const sum = (method) => dayData.bills.filter((b) => !method || b.method === method)
		.reduce((n, b) => n + b.total, 0);
	return h("div", {},
		h("input", { type: "date", value: dayData.date, onchange: (e) => {
			wantedDay = e.target.value || null;
			e.target.blur();
			loadDay();
		} }),
		h("div", { class: "sums" }, [["Total", sum()], ["Cash", sum("cash")], ["Phone", sum("phone")]]
			.map(([name, n]) => h("div", {}, h("span", {}, name), h("b", {}, money(n)))),
			h("div", {}, h("span", {}, "Discounts given"), h("b", {}, money(
				dayData.bills.reduce((n, b) => n + b.discount, 0)))),
			h("div", {}, h("span", {}, "Bills"), h("b", {}, String(dayData.bills.length)))),
		h("div", { class: "columns" },
			h("section", {}, h("h2", {}, "Paid bills"), dayData.bills.map((b) => h("div", { class: "row" },
				h("div", { class: "grow" }, `${b.time} · Table ${b.table}`), h("span", {}, money(b.total)),
				h("button", { onclick: () => printReceipt(b.id) }, "Print"),
				h("button", { class: "quiet", onclick: async () => {
					if (confirm(`Open the bill of table ${b.table} again?`)) await change(`bill/${b.id}/reopen`);
				} }, "Reopen")))),
			h("section", {}, h("h2", {}, "Dishes sold"), dayData.sold.map((s) => h("div", { class: "row" },
				h("div", { class: "grow" }, `${s.qty} × ${s.name}`), h("span", {}, money(s.amount))))),
			h("section", {}, h("h2", {}, "Changes"), dayData.log.map((l) => h("div", { class: "row" },
				h("div", { class: "grow" }, `${l.time} · ${l.who}`, h("small", {}, l.what)))))));
}

async function loadShop() {
	try {
		shopData = await api("shop");
		setupPanel = null;
		if (tab === "Set-up") draw();
	} catch (err) { toast(err.message); }
}

/** The picture and code for one kind of device. */
function joinCard({ role, code, qr }) {
	const picture = h("div", { class: "qr" });
	// The picture is made by our own server from its own address.
	if (qr) picture.innerHTML = qr;
	const who = role === "waiter" ? "Waiters" : "Kitchen";
	return h("section", { class: "join-" + role }, h("h2", {}, who),
		h("p", {}, role === "waiter" ? "Shows tables, orders and ready food."
			: "Shows only what to cook."),
		picture, h("p", { class: "address" }, shopData.address || "This laptop is not on a network yet."),
		h("p", { class: "code" }, code),
		h("button", { onclick: async () => {
			if (confirm(`Make a new code? ${who} must join again.`)
				&& await change("new-code/" + role)) loadShop();
		} }, "New code"));
}

/** The version, and an update when the person asks for one. */
function versionCard() {
	const news = h("div");
	const say = (text) => news.replaceChildren(h("p", {}, text));
	const look = async () => {
		say("Looking…");
		try {
			const offer = await api("update", undefined, 30);
			if (!offer.newer) { say("This is the newest version."); return; }
			news.replaceChildren(h("p", {}, h("b", {}, `Version ${offer.version} is ready.`)),
				h("p", { class: "soft" }, "Update after closing. It takes a minute or two, "
					+ "your data is backed up first, and the program restarts by itself."),
				h("button", { class: "main", onclick: install }, "Update now"));
		} catch (err) { say(err.message); }
	};
	const install = async () => {
		say("Updating… please do not switch off the laptop.");
		try {
			await api("update", {}, 600);
			say("Done. Starting the new version…");
		} catch (err) { say(err.message); }
	};
	return h("section", {}, h("h2", {}, "Version"), h("p", {}, `This is version ${state.version}.`),
		h("button", { onclick: look }, "Look for an update"), news);
}

let setupPanel = null;
/** Made once per visit, for the same reason as the dish form. */
function buildSetup() {
	const shop = h("input", { value: shopData.shop, maxLength: 60 });
	const late = h("input", { type: "number", min: 1, max: 240, value: shopData.late_after });
	const currency = h("input", { value: shopData.currency, maxLength: 8 });
	const name = h("input", { placeholder: "Table name or number", maxLength: 20 });
	return h("div", { class: "columns" },
		shopData.joins.map(joinCard),
		h("section", {}, h("h2", {}, "Tables"),
			h("form", { class: "inline", onsubmit: async (e) => {
				e.preventDefault();
				if (await change("table", { id: null, name: name.value })) {
					name.value = /^\d+$/.test(name.value.trim()) ? Number(name.value) + 1 : "";
					name.select();
				}
			} }, name, h("button", { class: "main" }, "Add")),
			h("div", { id: "tablelist" })),
		h("section", {}, h("h2", {}, "Restaurant"),
			h("label", {}, "Name", shop), h("label", {}, "Money sign", currency),
			h("label", {}, "Warn when a table waits longer than (minutes)", late),
			h("button", { class: "main", onclick: async () => {
				if (await change("shop", { shop: shop.value, currency: currency.value,
					late_after: Math.round(Number(late.value)) })) toast("Saved.");
			} }, "Save"),
			h("h2", {}, "Backup"), h("p", {}, "Save a copy on a USB stick at the end of each day."),
			h("a", { class: "button", href: "/api/backup" }, "Save a backup")),
		versionCard());
}

function setupTab() {
	if (!shopData) return h("p", { class: "empty" }, "One moment…");
	setupPanel = setupPanel || buildSetup();
	setupPanel.querySelector("#tablelist").replaceChildren(...state.tables.map((t) =>
		h("div", { class: "row" }, h("div", { class: "grow" }, `Table ${t.name}`),
			h("button", { onclick: async () => {
				const name = prompt("New name", t.name);
				if (name) await change("table", { id: t.id, name });
			} }, "Rename"),
			h("button", { class: "quiet", onclick: () => change(`table/${t.id}/remove`) }, "Remove"))));
	return setupPanel;
}

function show(name) {
	tab = name;
	draw();
	if (name === "Today") loadDay();
	if (name === "Set-up") loadShop();
}

const tabs = { Tables: tablesTab, Menu: menuTab, Today: dayTab, "Set-up": setupTab };
const top_ = h("header"), lateBox = h("div"), content = h("div");
$("app").append(top_, lateBox, content);

/** Orders that wait too long, on every tab; it rings once for each order. */
function drawLate() {
	const orders = new Map();
	for (const l of state.waiting.filter((w) => minutes(w.sent_at) >= state.late_after)) {
		orders.set(l.ticket, [...(orders.get(l.ticket) || []), l]);
	}
	if (newLate([...orders.keys()])) ring([440, 440, 440]);
	lateBox.replaceChildren(...[...orders.values()].map((lines) => h("div", { class: "latebar", role: "alert" },
		h("b", {}, `Table ${lines[0].table} has waited ${minutes(lines[0].sent_at)} min`),
		h("span", {}, lines.map((l) => `${l.qty} × ${l.name} (${l.status === "ready"
			? "ready, nobody took it" : "still cooking"})`).join(", ")))));
}

function draw() {
	const asking = state.tables.filter((t) => t.bill && t.bill.asked);
	if (newAsking(asking.map((t) => t.bill.id))) ring([523, 784]);
	top_.replaceChildren(h("h1", {}, state.shop), h("nav", {}, Object.keys(tabs).map((name) =>
		h("button", { class: name === tab ? "chip on" : "chip", onclick: () => show(name) }, name))),
		h("a", { href: "/waiter", target: "_blank" }, "Take an order"));
	drawLate();
	const panel = tabs[tab]();
	// Putting the same form in again would take the cursor out of it.
	if (content.firstChild === panel) return;
	content.replaceChildren(panel);
}

soundReminder();
live(() => {
	if (tab !== "Today" || document.activeElement.type !== "date") draw();
	// While a date is being chosen, the page stays as it is.
	if (tab === "Today" && document.activeElement.type !== "date") loadDay();
});
