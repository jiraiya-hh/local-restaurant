// Tables and bills as both the waiter and the counter show them.
const REASONS = ["Changed mind", "Wrong order", "Too slow", "Sold out"];

const noteOf = (line) => line.note && h("em", {}, ` ${noteText(line.note)}`);

/** Who took the order, for the corner of a table: the first waiter, "+1" for others. */
function takenBy(bill) {
	const names = [...new Set(bill.lines.map((l) => l.waiter))];
	return h(
		"i",
		{ class: "who" },
		names[0] + (names.length > 1 ? ` +${names.length - 1}` : ""),
	);
}

/** How long the guests have waited for the oldest dish not served yet; null if none. */
function waitOf(bill) {
	const waiting = bill.lines.filter((l) => l.status !== "served");
	return waiting.length ? Math.max(...waiting.map((l) => minutes(l.sent_at))) : null;
}

/** The small line on a table: a long wait comes before everything else. */
function tableNews(bill) {
	const wait = waitOf(bill);
	if (wait !== null && wait >= state.late_after) {
		return h("small", { class: "latewait" }, tr("Waits {0} min", wait));
	}
	if (bill.asked) return h("small", {}, tr("Wants to pay"));
	return h("small", {}, wait === null ? tr("All served") : tr("Waits {0} min", wait));
}

const tableClass = ({ bill }) =>
	"table" + (bill ? " open" : "") + (bill && bill.asked ? " asked" : "");

/** What stands on every table: who took the order, the number and the amount. */
function tableFace({ name, bill }) {
	if (!bill) return [h("b", {}, name), h("span", { class: "soft" }, tr("Free"))];
	return [takenBy(bill), h("b", {}, name), h("span", {}, money(bill.total))];
}

/** Subtotal and discount, shown only when there is a discount. */
function discountRows(bill) {
	if (!bill.discount) return [];
	const name = bill.percent ? tr("Discount {0}%", bill.percent) : tr("Discount");
	return [
		div("sumrow", h("span", {}, tr("Subtotal")), h("span", {}, money(bill.subtotal))),
		div("sumrow", h("span", {}, name), h("span", {}, `−${money(bill.discount)}`)),
	];
}

const totalRow = (bill) => div("total", h("span", {}, tr("Total")), h("b", {}, money(bill.total)));

/** A number with − and +; `changed` is told every new number. */
function stepper(start, least, most, changed) {
	let n = start;
	const number = h("b", {}, String(n));
	const step = (by) => () => {
		n = Math.min(most, Math.max(least, n + by));
		number.textContent = n;
		changed(n);
	};
	return div("stepper", button("−", step(-1)), number, button("+", step(1)));
}

/** Asks how many to cancel and why. */
function cancelDialog(line, who) {
	let qty = line.qty;
	dialog(tr("Cancel {0}", line.name), (close) => {
		const send = (reason) => async () => {
			if (await change(`line/${line.id}/cancel`, { qty, who, reason })) close();
		};
		return [
			line.qty > 1 &&
				stepper(qty, 1, line.qty, (n) => {
					qty = n;
				}),
			h("p", {}, tr("Why?")),
			div(
				"choices",
				REASONS.map((why) => button(stock(why), send(why), "danger")),
			),
		];
	});
}

/** Lets the person choose the table a bill moves to. */
function moveDialog(table, who, done) {
	dialog(tr("Move table {0} to", table.name), (close) => {
		const move = (to) => async () => {
			if (!(await change(`bill/${table.bill.id}/move`, { table_id: to.id, who })))
				return;
			close();
			done(to.id);
		};
		const tile = (t) =>
			h(
				"button",
				{ class: "table" + (t.bill ? " open" : ""), onclick: move(t) },
				h("b", {}, t.name),
				t.bill && h("span", {}, money(t.bill.total)),
			);
		return [
			h(
				"p",
				{ class: "soft" },
				tr("Choosing a table in use joins the two bills."),
			),
			div("tables", state.tables.filter((t) => t.id !== table.id).map(tile)),
		];
	});
}
