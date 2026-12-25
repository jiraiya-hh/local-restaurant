// The Today tab of the counter: the bills, dishes and changes of one day.
let dayData = null;
let wantedDay = null;

async function loadDay() {
	try {
		dayData = await api("day" + (wantedDay ? `?date=${wantedDay}` : ""));
		if (tab === "Today") draw();
	} catch (err) {
		toast(err.message);
	}
}

function paidBill(b) {
	const reopen = async () => {
		if (confirm(tr("Open the bill of table {0} again?", b.table)))
			await change(`bill/${b.id}/reopen`);
	};
	return div(
		"row",
		div("grow", `${b.time} · ${tr("Table {0}", b.table)}`),
		h("span", {}, money(b.total)),
		button(tr("Print"), () => printReceipt(b.id)),
		button(tr("Reopen"), reopen, "quiet"),
	);
}

/** A number with its name; also used in Reports. */
const sumTile = (name, value) => div("", h("span", {}, name), h("b", {}, value));

function daySums(bills) {
	const sum = (method) =>
		bills
			.filter((b) => !method || b.method === method)
			.reduce((n, b) => n + b.total, 0);
	const discounts = bills.reduce((n, b) => n + b.discount, 0);
	return div(
		"sums",
		sumTile(tr("Total"), money(sum())),
		sumTile(tr("Cash"), money(sum("cash"))),
		sumTile(tr("Phone"), money(sum("phone"))),
		sumTile(tr("Discounts given"), money(discounts)),
		sumTile(tr("Bills"), String(bills.length)),
	);
}

function dayTab() {
	if (!dayData) return h("p", { class: "empty" }, tr("One moment…"));
	const choose = (e) => {
		wantedDay = e.target.value || null;
		e.target.blur();
		loadDay();
	};
	const sold = (s) =>
		div("row", div("grow", `${s.qty} × ${s.name}`), h("span", {}, money(s.amount)));
	const logged = (l) =>
		div(
			"row",
			div("grow", `${l.time} · ${stock(l.who)}`, h("small", {}, said(l.what))),
		);
	const part = (title, rows) => h("section", {}, h("h2", {}, title), rows);
	return div(
		"",
		h("input", { type: "date", value: dayData.date, onchange: choose }),
		daySums(dayData.bills),
		div(
			"columns",
			part(tr("Paid bills"), dayData.bills.map(paidBill)),
			part(tr("Dishes sold"), dayData.sold.map(sold)),
			part(tr("Changes"), dayData.log.map(logged)),
		),
	);
}
