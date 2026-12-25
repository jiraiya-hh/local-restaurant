// The counter: tables, bills and payment, and the frame around all its tabs.
const newAsking = newcomers();
const newLate = newcomers();
let tab = "Tables";
let tableId = null;

async function printReceipt(bill) {
	let r;
	try {
		r = await api(`bill/${bill}/receipt`);
	} catch (err) {
		toast(err.message);
		return;
	}
	const line = (l) =>
		h(
			"tr",
			{},
			h("td", {}, `${l.qty} ×`),
			h("td", {}, l.name),
			h("td", {}, (l.qty * l.price).toLocaleString("en-US")),
		);
	$("receipt").replaceChildren(
		h("h3", {}, r.shop),
		h("p", {}, tr("Table {0} · No. {1}", r.table, r.id)),
		h("p", {}, r.time),
		h("table", {}, r.lines.map(line)),
		...discountRows(r),
		h("p", { class: "sum" }, tr("Total {0}", money(r.total))),
		h("p", {}, tr("Thank you!")),
	);
	window.print();
}

/** What to say about the cash received: the change, or what is still missing. */
function changeText(given, total) {
	if (!given) return " ";
	return given < total
		? tr("Still {0} to pay", money(total - given))
		: tr("Change: {0}", money(given - total));
}

function payDialog(table) {
	const { id, total } = table.bill;
	const pay = (method, print, close) => async () => {
		if (!(await change(`bill/${id}/pay`, { total, method }))) return;
		close();
		tableId = null;
		draw();
		toast(tr("Table {0} is paid.", table.name));
		if (print) printReceipt(id);
	};
	dialog(`${tr("Table {0}", table.name)}: ${money(total)}`, (close) => {
		const back = h("p", { class: "back" }, " ");
		const given = h("input", {
			inputMode: "numeric",
			placeholder: tr("Cash received (optional)"),
		});
		given.oninput = () => {
			back.textContent = changeText(
				Number(given.value.replace(/\D/g, "")),
				total,
			);
		};
		return [
			given,
			back,
			div(
				"choices",
				button(tr("Paid cash"), pay("cash", false, close), "main big"),
				button(tr("Paid by phone"), pay("phone", false, close), "main big"),
			),
			div(
				"choices",
				button(tr("Cash + receipt"), pay("cash", true, close)),
				button(tr("Phone + receipt"), pay("phone", true, close)),
			),
		];
	});
}

/** "1,000" is an amount and "12%" a percentage; anything else is null. */
function readDiscount(text) {
	const plain = text.replace(/[,\s]/g, "");
	if (!/^\d+%?$/.test(plain)) return null;
	return plain.endsWith("%") ? { percent: parseInt(plain, 10) } : { amount: Number(plain) };
}

/** A percentage by one tap, or any amount of money typed in. */
function discountDialog(table) {
	const { id, subtotal, percent, discount } = table.bill;
	dialog(tr("Discount for table {0}", table.name), (close) => {
		const give = async (body) => {
			if (await change(`bill/${id}/discount`, body)) close();
		};
		const typed = h("input", {
			inputMode: "numeric",
			placeholder: tr("Amount, or 12%"),
		});
		const save = (e) => {
			e.preventDefault();
			const body = readDiscount(typed.value);
			if (body) give(body);
			else toast(tr("Please write an amount, or a number with %."));
		};
		return [
			h("p", { class: "soft" }, tr("The dishes cost {0}.", money(subtotal))),
			div(
				"choices percents",
				[5, 10, 15, 20].map((n) =>
					button(
						`${n}%`,
						() => give({ percent: n }),
						n === percent ? "chip on big" : "chip big",
					),
				),
			),
			h(
				"form",
				{ class: "inline", onsubmit: save },
				typed,
				h("button", { class: "main" }, tr("Give")),
			),
			discount > 0 &&
				button(tr("Remove the discount"), () => give({}), "danger wide"),
		];
	});
}

function progress(line) {
	if (line.status === "cooking") return tr("Cooking");
	if (line.status === "ready") return tr("Ready");
	return line.served_by ? tr("Served: {0}", line.served_by) : tr("Served");
}

function billLine(l) {
	return div(
		"row",
		div(
			"grow",
			`${l.qty} × ${l.name}`,
			noteOf(l),
			h(
				"small",
				{ class: l.status },
				`${tr("Order: {0}", l.waiter)} · ${progress(l)}`,
			),
		),
		h("span", {}, money(l.qty * l.price)),
		button(tr("Cancel"), () => cancelDialog(l, "Counter"), "quiet"),
	);
}

function billPanel(table) {
	if (!table || !table.bill) {
		return h(
			"aside",
			{},
			h("p", { class: "empty" }, tr("Choose a table to see its bill")),
		);
	}
	const { id, lines } = table.bill;
	const cooking = lines.filter((l) => l.status === "cooking").length;
	const moved = (to) => {
		tableId = to;
		draw();
	};
	return h(
		"aside",
		{},
		h("h2", {}, tr("Table {0}", table.name)),
		div("lines", lines.map(billLine)),
		cooking > 0 && h("p", { class: "soft" }, tr("Still cooking: {0}", cooking)),
		discountRows(table.bill),
		totalRow(table.bill),
		button(tr("Pay"), () => payDialog(table), "main big wide"),
		div(
			"choices",
			button(tr("Discount"), () => discountDialog(table)),
			button(tr("Print bill"), () => printReceipt(id)),
			button(tr("Move table"), () => moveDialog(table, "Counter", moved)),
		),
	);
}

function tablesTab() {
	if (!state.tables.length || !state.menu.length) {
		const welcome = tr(
			"Welcome! First add your tables in Set-up and your dishes in Menu.",
		);
		return h("p", { class: "empty" }, welcome);
	}
	const choose = (t) => () => {
		tableId = t.id;
		draw();
	};
	const tile = (t) =>
		h(
			"button",
			{
				class: tableClass(t) + (t.id === tableId ? " chosen" : ""),
				onclick: choose(t),
			},
			tableFace(t),
			t.bill && tableNews(t.bill),
		);
	return div(
		"split",
		div("tables", state.tables.map(tile)),
		billPanel(state.tables.find((t) => t.id === tableId)),
	);
}

const tabs = {
	Tables: tablesTab,
	Menu: menuTab,
	Today: dayTab,
	Reports: reportsTab,
	"Set-up": setupTab,
};
const loadTab = { Today: loadDay, Reports: loadReport, "Set-up": loadShop };
const topBar = h("header");
const lateBox = h("div");
const content = h("div");
$("app").append(topBar, lateBox, content);

function show(name) {
	tab = name;
	draw();
	if (loadTab[name]) loadTab[name]();
}

function lateBar(lines) {
	const { table, sent_at } = lines[0];
	const reason = (l) =>
		l.status === "ready" ? tr("ready, nobody took it") : tr("still cooking");
	const dish = (l) => `${l.qty} × ${l.name} (${reason(l)})`;
	return h(
		"div",
		{ class: "latebar", role: "alert" },
		h("b", {}, tr("Table {0} has waited {1} min", table, minutes(sent_at))),
		h("span", {}, lines.map(dish).join(", ")),
	);
}

/** Orders that wait too long, on every tab; it rings once for each order. */
function drawLate() {
	const orders = new Map();
	for (const l of state.waiting.filter((w) => minutes(w.sent_at) >= state.late_after)) {
		orders.set(l.ticket, [...(orders.get(l.ticket) || []), l]);
	}
	if (newLate([...orders.keys()])) ring([440, 440, 440]);
	lateBox.replaceChildren(...[...orders.values()].map(lateBar));
}

function callDialog() {
	dialog(tr("Who should come?"), (close) => {
		const send = (to) => async () => {
			if (await sendCall(to)) close();
		};
		return [
			div(
				"choices",
				button(tr("Waiters"), send("waiter"), "main big"),
				button(tr("Kitchen"), send("kitchen"), "main big"),
			),
		];
	});
}

/** The blue band. */
function drawTop() {
	topBar.replaceChildren(
		h("h1", {}, state.shop),
		h(
			"nav",
			{},
			Object.keys(tabs).map((name) =>
				button(
					tr(name),
					() => show(name),
					name === tab ? "chip on" : "chip",
				),
			),
		),
		h("a", { href: "/waiter", target: "_blank" }, tr("Take an order")),
		button(tr("Call…"), callDialog),
		updateButton() || "",
		languageButton(),
	);
}

function draw() {
	const asking = state.tables.filter((t) => t.bill && t.bill.asked);
	if (newAsking(asking.map((t) => t.bill.id))) ring([523, 784]);
	drawTop();
	drawLate();
	drawCalls();
	const panel = tabs[tab]();
	// Putting the same form in again would take the cursor out of it.
	if (content.firstChild !== panel) content.replaceChildren(panel);
}

soundReminder();
live(() => {
	// While a date is being chosen, the page stays as it is.
	const choosingDate = tab === "Today" && document.activeElement.type === "date";
	if (choosingDate) return;
	draw();
	if (tab === "Today") loadDay();
});
watchForUpdates();
