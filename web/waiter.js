// The waiter: choose a table, tap dishes, send. Ready food appears on top.
const NOTES = ["No chilli", "Less spicy", "Extra spicy", "Less oil", "No MSG", "Take away"];
const drafts = JSON.parse(localStorage.getItem("drafts") || "{}");
const newReady = newcomers();
let tableId = null;
let category = null;
let showBill = false;

if (!myName()) location.href = "/";

// randomUUID() is missing on plain http pages, so the key is made by hand.
const newKey = () =>
	[...crypto.getRandomValues(new Uint8Array(16))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
const draftOf = (id) => drafts[id] || { key: newKey(), lines: [], sending: false };

function keep(id, draft) {
	if (draft.lines.length) drafts[id] = draft;
	else delete drafts[id];
	localStorage.setItem("drafts", JSON.stringify(drafts));
	draw();
}

function add(dish) {
	const draft = draftOf(tableId);
	if (draft.sending) return;
	const line = draft.lines.find((l) => l.item_id === dish.id && !l.note);
	if (line) line.qty = Math.min(99, line.qty + 1);
	else draft.lines.push({ item_id: dish.id, qty: 1, note: "" });
	keep(tableId, draft);
	if (!line) $("draftlines").scrollTop = $("draftlines").scrollHeight;
}

function step(line, by) {
	const draft = draftOf(tableId);
	line.qty = Math.min(99, line.qty + by);
	draft.lines = draft.lines.filter((l) => l.qty > 0);
	keep(tableId, draft);
}

const inFlight = new Set();
/**
 * Sends the order. Until the counter answers, the order stays locked and is sent
 * again with the same key, so it can be neither lost nor doubled.
 */
async function send(id) {
	const draft = drafts[id];
	if (!draft || inFlight.has(draft.key)) return;
	inFlight.add(draft.key);
	draft.sending = true;
	keep(id, draft);
	try {
		await api("order", {
			table_id: Number(id),
			waiter: myName(),
			request_key: draft.key,
			lines: draft.lines,
		});
		draft.lines = [];
		toast(tr("Sent to the kitchen."));
		if (tableId === Number(id)) tableId = null;
	} catch (err) {
		if (err.refused) draft.sending = false;
		toast(err.message);
	} finally {
		inFlight.delete(draft.key);
	}
	keep(id, draft);
}
setInterval(() => {
	for (const id of Object.keys(drafts)) if (drafts[id].sending) send(id);
}, 4000);

/** The usual notes to tap and a place for others. read() gives the note as saved. */
function noteFields(note) {
	const words = new Set(note ? note.split(", ") : []);
	const others = [...words].filter((w) => !NOTES.includes(w)).join(", ");
	const own = h("input", { placeholder: tr("Something else"), maxLength: 60, value: others });
	const chip = (n) =>
		button(
			stock(n),
			(e) => {
				if (!words.delete(n)) words.add(n);
				e.target.classList.toggle("on");
			},
			words.has(n) ? "chip on" : "chip",
		);
	const read = () =>
		[...NOTES.filter((n) => words.has(n)), own.value.trim()].filter(Boolean).join(", ");
	return { chips: div("choices", NOTES.map(chip)), own, read };
}

/** Writes a note on a dish that is not sent yet. */
function noteDialog(line, dish) {
	const draft = draftOf(tableId);
	const { chips, own, read } = noteFields(line.note);
	const save = () => {
		const note = read();
		// With several plates, the note belongs to one of them.
		if (line.qty > 1 && note !== line.note) {
			line.qty -= 1;
			draft.lines.push({ ...line, qty: 1, note });
		} else line.note = note;
		keep(tableId, draft);
	};
	dialog(dish.name, (close) => [
		line.qty > 1 && h("p", { class: "soft" }, tr("This note is for one plate.")),
		chips,
		own,
		button(
			tr("Save note"),
			() => {
				save();
				close();
			},
			"main big",
		),
	]);
}

/** Changes a dish that was already sent, as long as it is not ready. */
function changeDialog(line) {
	let qty = line.qty;
	const { chips, own, read } = noteFields(line.note);
	dialog(line.name, (close) => {
		const save = async () => {
			if (
				!(await change(`line/${line.id}/change`, {
					qty,
					note: read(),
					who: myName(),
				}))
			)
				return;
			close();
			toast(tr("The kitchen sees the change."));
		};
		const cancel = () => {
			close();
			cancelDialog(line, myName());
		};
		return [
			stepper(qty, 1, 99, (n) => {
				qty = n;
			}),
			chips,
			own,
			button(tr("Save the change"), save, "main big"),
			button(tr("Cancel the dish"), cancel, "danger"),
		];
	});
}

function showTables() {
	tableId = null;
	draw();
	scrollTo(0, 0);
}

/** While ordering, calls and ready food share one line of fixed height: the dishes never move. */
function readyLine(calls, ready) {
	const tables = [...new Set(ready.map((l) => l.table))].join(", ");
	let line = h("p", {}, tr("No food waiting"));
	if (calls.length) line = button(`${callText(calls[0])} ›`, showTables, "call");
	else if (ready.length) line = button(tr("Food ready: table {0} ›", tables), showTables);
	return h("section", { class: "readyline" }, line);
}

function callButtonRow(call) {
	const answer = () => change(`call/${call.id}/answer`, { who: myName() });
	return h(
		"button",
		{ class: "call", onclick: answer },
		h("b", { class: "grow" }, callText(call)),
		h("i", {}, tr("Coming")),
	);
}

function readyDish(l) {
	const take = () => change(`line/${l.id}/status`, { status: "served", who: myName() });
	return h(
		"button",
		{ onclick: take },
		h("b", {}, tr("Table {0}", l.table)),
		h(
			"span",
			{},
			`${l.qty} × ${l.name}`,
			noteOf(l),
			h("small", {}, tr("Order: {0}", l.waiter)),
		),
		h("i", {}, tr("I take it")),
	);
}

function readyBar() {
	const ready = state.waiting.filter((l) => l.status === "ready");
	if (newReady(ready.map((l) => l.id))) ring([660, 880, 1100]);
	const calls = callsHere();
	ringCalls();
	if (tableId !== null) return readyLine(calls, ready);
	if (!calls.length && !ready.length) return null;
	return h("section", { class: "readybar" }, calls.map(callButtonRow), ready.map(readyDish));
}

/** Calls the counter; the button tells that the call is out. */
function callButton(table) {
	const same = (c) => (table ? c.table === table.name : !c.table && c.who === myName());
	const out = state.calls.some((c) => c.from === "waiter" && !c.answered_by && same(c));
	return button(out ? tr("Counter called") : tr("Call the counter"), () =>
		sendCall("counter", table),
	);
}

function openTable(id) {
	tableId = id;
	category = null;
	showBill = false;
	draw();
	scrollTo(0, 0);
}

function tableTile(t) {
	const draft = drafts[t.id];
	const words = () => (draft.sending ? tr("Sending…") : tr("Not sent yet"));
	const unsent = draft && h("small", {}, words());
	return h(
		"button",
		{ class: tableClass(t), onclick: () => openTable(t.id) },
		tableFace(t),
		unsent || (t.bill && tableNews(t.bill)),
	);
}

function tablesView() {
	return [
		h(
			"header",
			{},
			h("h1", {}, tr("Tables")),
			callButton(null),
			h("a", { href: "/" }, myName()),
		),
		div("tables", state.tables.map(tableTile)),
		!state.tables.length &&
			h("p", { class: "soft" }, tr("The counter has not added any tables yet.")),
	];
}

function dishButton(dish, draft) {
	const count = draft.lines.reduce((n, l) => n + (l.item_id === dish.id ? l.qty : 0), 0);
	const props = {
		class: "dish",
		disabled: !dish.available || draft.sending,
		onclick: () => add(dish),
	};
	return h(
		"button",
		props,
		h("b", {}, dish.name),
		h("span", {}, dish.available ? money(dish.price) : tr("Sold out")),
		count > 0 && h("i", {}, String(count)),
	);
}

function menuView() {
	const categories = [...new Set(state.menu.map((d) => d.category))];
	if (!categories.includes(category)) category = categories[0];
	const draft = draftOf(tableId);
	const choose = (c) => () => {
		category = c;
		draw();
	};
	const shown = state.menu.filter((d) => d.category === category);
	return [
		h(
			"nav",
			{},
			categories.map((c) =>
				button(c, choose(c), c === category ? "chip on" : "chip"),
			),
		),
		div(
			"dishes",
			shown.map((d) => dishButton(d, draft)),
		),
		draft.lines.length > 0 && draftView(draft),
	];
}

/** One dish of the order being made; while it is being sent it cannot be changed. */
function draftLine(l, dish, sending) {
	const square = (sign, name, by) =>
		h(
			"button",
			{ class: "square", "aria-label": name, onclick: () => step(l, by) },
			sign,
		);
	return div(
		"row",
		div(
			"grow",
			dish.name,
			!dish.available && h("em", {}, ` ${tr("Sold out")}`),
			noteOf(l),
		),
		!sending && [
			button(tr("Note"), () => noteDialog(l, dish)),
			square("−", tr("One less"), -1),
		],
		h("b", {}, String(l.qty)),
		!sending && square("+", tr("One more"), 1),
	);
}

function draftView(draft) {
	const dishes = new Map(state.menu.map((d) => [d.id, d]));
	const gone = { name: tr("No longer on the menu"), price: 0, available: false };
	const dishOf = (l) => dishes.get(l.item_id) || gone;
	const total = draft.lines.reduce((n, l) => n + l.qty * dishOf(l).price, 0);
	const items = draft.lines.reduce((n, l) => n + l.qty, 0);
	const lines = draft.lines.map((l) => draftLine(l, dishOf(l), draft.sending));
	const text = draft.sending
		? tr("Sending… please wait")
		: tr("Send {0} · {1}", items, money(total));
	return h(
		"section",
		{ class: "draft" },
		h("div", { class: "draftlines", id: "draftlines" }, lines),
		h(
			"button",
			{
				class: "main big",
				disabled: draft.sending,
				onclick: () => send(tableId),
			},
			text,
		),
	);
}

function progress(line) {
	if (line.status === "cooking") return tr("Cooking");
	if (line.status === "ready") return tr("Ready");
	return line.served_by ? tr("Served by {0}", line.served_by) : tr("Served");
}

function billLine(l) {
	return div(
		"row",
		div(
			"grow",
			`${l.qty} × ${l.name}`,
			noteOf(l),
			h("small", { class: l.status }, progress(l)),
		),
		h("span", {}, money(l.qty * l.price)),
		l.status === "cooking" && button(tr("Change"), () => changeDialog(l)),
	);
}

function billView(table) {
	const { bill } = table;
	const moved = (id) => {
		tableId = id;
		draw();
	};
	const ask = {
		class: "main big",
		disabled: bill.asked,
		onclick: () => change(`bill/${bill.id}/ask`),
	};
	return [
		div("lines", bill.lines.map(billLine)),
		discountRows(bill),
		totalRow(bill),
		div(
			"choices",
			h("button", ask, bill.asked ? tr("The counter knows") : tr("Wants to pay")),
			button(tr("Move table"), () => moveDialog(table, myName(), moved), "big"),
			callButton(table),
		),
	];
}

function tableView(table) {
	const turn = () => {
		showBill = !showBill;
		draw();
	};
	const back = () => {
		tableId = null;
		draw();
	};
	const other = () => (showBill ? tr("Add food") : tr("Bill {0}", money(table.bill.total)));
	return [
		h(
			"header",
			{},
			button(tr("‹ Tables"), back),
			h("h1", {}, tr("Table {0}", table.name)),
			table.bill ? button(other(), turn) : h("span", {}),
		),
		showBill ? billView(table) : menuView(),
	];
}

function draw() {
	if (!state) return;
	const table = state.tables.find((t) => t.id === tableId);
	if (table && !table.bill) showBill = false;
	const scrolled = $("draftlines") ? $("draftlines").scrollTop : 0;
	const parts = [readyBar(), table ? tableView(table) : tablesView()];
	$("app").replaceChildren(...parts.flat(4).filter(Boolean));
	if ($("draftlines")) $("draftlines").scrollTop = scrolled;
}

soundReminder();
live(draw);
