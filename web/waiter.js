// The waiter: choose a table, tap dishes, send. Ready food appears on top.
const NOTES = ["No chilli", "Less spicy", "Extra spicy", "Less oil", "No MSG", "Take away"];
const drafts = JSON.parse(localStorage.getItem("drafts") || "{}");
const newReady = newcomers();
let tableId = null, category = null, showBill = false;

if (!myName()) location.href = "/";

// randomUUID() is missing on plain http pages, so the key is made by hand.
const newKey = () => [...crypto.getRandomValues(new Uint8Array(16))]
	.map((b) => b.toString(16).padStart(2, "0")).join("");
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
		await api("order", { table_id: Number(id), waiter: myName(), request_key: draft.key,
			lines: draft.lines });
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
	const own = h("input", { placeholder: tr("Something else"), maxLength: 60,
		value: [...words].filter((w) => !NOTES.includes(w)).join(", ") });
	const chips = h("div", { class: "choices" }, NOTES.map((n) => h("button", {
		class: words.has(n) ? "chip on" : "chip",
		onclick: (e) => {
			if (!words.delete(n)) words.add(n);
			e.target.classList.toggle("on");
		} }, stock(n))));
	const read = () => [...NOTES.filter((n) => words.has(n)), own.value.trim()].filter(Boolean).join(", ");
	return { chips, own, read };
}

function noteDialog(line, dish) {
	const draft = draftOf(tableId);
	dialog(dish.name, (close) => {
		const { chips, own, read } = noteFields(line.note);
		const save = () => {
			const note = read();
			// With several plates, the note belongs to one of them.
			if (line.qty > 1 && note !== line.note) {
				line.qty -= 1;
				draft.lines.push({ ...line, qty: 1, note });
			} else line.note = note;
			keep(tableId, draft);
			close();
		};
		return [line.qty > 1 && h("p", { class: "soft" }, tr("This note is for one plate.")), chips, own,
			h("button", { class: "main big", onclick: save }, tr("Save note"))].filter(Boolean);
	});
}

/** Changes a dish that was already sent, as long as it is not ready. */
function changeDialog(line) {
	let qty = line.qty;
	dialog(line.name, (close) => {
		const { chips, own, read } = noteFields(line.note);
		const number = h("b", {}, String(qty));
		const by = (n) => () => { qty = Math.min(99, Math.max(1, qty + n)); number.textContent = qty; };
		const save = async () => {
			if (await change(`line/${line.id}/change`, { qty, note: read(), who: myName() })) {
				close();
				toast(tr("The kitchen sees the change."));
			}
		};
		return [h("div", { class: "stepper" }, h("button", { onclick: by(-1) }, "−"), number,
			h("button", { onclick: by(1) }, "+")), chips, own,
		h("button", { class: "main big", onclick: save }, tr("Save the change")),
		h("button", { class: "danger", onclick: () => { close(); cancelDialog(line, myName()); } }, tr("Cancel the dish"))];
	});
}

function readyBar() {
	const ready = state.waiting.filter((l) => l.status === "ready");
	if (newReady(ready.map((l) => l.id))) ring([660, 880, 1100]);
	const calls = callsHere();
	ringCalls();
	if (tableId !== null) {
		// While ordering, the bar keeps one fixed height so that the dishes never move.
		const names = [...new Set(ready.map((l) => l.table))].join(", ");
		const back = () => { tableId = null; draw(); scrollTo(0, 0); };
		if (calls.length) {
			return h("section", { class: "readyline" }, h("button", { class: "call", onclick: back }, `${callText(calls[0])} ›`));
		}
		return h("section", { class: "readyline" }, ready.length === 0
			? h("p", {}, tr("No food waiting")) : h("button", { onclick: back },
				tr("Food ready: table {0} ›", names)));
	}
	return calls.length + ready.length > 0 && h("section", { class: "readybar" }, calls.map((c) =>
		h("button", { class: "call", onclick: () => change(`call/${c.id}/answer`, { who: myName() }) },
			h("b", { class: "grow" }, callText(c)), h("i", {}, tr("Coming")))), ready.map((l) =>
		h("button", { onclick: () => change(`line/${l.id}/status`, { status: "served", who: myName() }) },
			h("b", {}, tr("Table {0}", l.table)), h("span", {}, `${l.qty} × ${l.name}`,
				l.note && h("em", {}, ` ${noteText(l.note)}`),
				h("small", {}, tr("Order: {0}", l.waiter))), h("i", {}, tr("I take it")))));
}

/** Calls the counter; the button tells that the call is out. */
function callButton(table) {
	const out = state.calls.some((c) => c.from === "waiter" && !c.answered_by
		&& (table ? c.table === table.name : !c.table && c.who === myName()));
	return h("button", { onclick: () => sendCall("counter", table) }, out ? tr("Counter called") : tr("Call the counter"));
}

function tablesView() {
	return [
		h("header", {}, h("h1", {}, tr("Tables")), callButton(null), h("a", { href: "/" }, myName())),
		h("div", { class: "tables" }, state.tables.map((t) => h("button", {
			class: "table" + (t.bill ? " open" : "") + (t.bill && t.bill.asked ? " asked" : ""),
			onclick: () => { tableId = t.id; category = null; showBill = false; draw(); scrollTo(0, 0); } },
			t.bill && takenBy(t.bill), h("b", {}, t.name),
			t.bill ? h("span", {}, money(t.bill.total)) : h("span", { class: "soft" }, tr("Free")),
			drafts[t.id] ? h("small", {}, drafts[t.id].sending ? tr("Sending…") : tr("Not sent yet"))
				: t.bill && tableNews(t.bill)))),
		!state.tables.length && h("p", { class: "soft" }, tr("The counter has not added any tables yet.")),
	];
}

function menuView() {
	const categories = [...new Set(state.menu.map((d) => d.category))];
	if (!categories.includes(category)) category = categories[0];
	const draft = draftOf(tableId);
	const count = (id) => draft.lines.reduce((n, l) => n + (l.item_id === id ? l.qty : 0), 0);
	return [
		h("nav", {}, categories.map((c) => h("button", { class: c === category ? "chip on" : "chip",
			onclick: () => { category = c; draw(); } }, c))),
		h("div", { class: "dishes" }, state.menu.filter((d) => d.category === category).map((d) =>
			h("button", { class: "dish", disabled: !d.available || draft.sending,
				onclick: () => add(d) }, h("b", {}, d.name),
				h("span", {}, d.available ? money(d.price) : tr("Sold out")),
				count(d.id) > 0 && h("i", {}, String(count(d.id)))))),
		draft.lines.length > 0 && draftView(draft),
	];
}

function draftView(draft) {
	const dishes = new Map(state.menu.map((d) => [d.id, d]));
	const gone = { name: tr("No longer on the menu"), price: 0, available: false };
	const total = draft.lines.reduce((n, l) => n + l.qty * (dishes.get(l.item_id) || gone).price, 0);
	const items = draft.lines.reduce((n, l) => n + l.qty, 0);
	return h("section", { class: "draft" },
		h("div", { class: "draftlines", id: "draftlines" }, draft.lines.map((l) => {
			const dish = dishes.get(l.item_id) || gone;
			return h("div", { class: "row" },
				h("div", { class: "grow" }, dish.name, !dish.available && h("em", {}, ` ${tr("Sold out")}`),
					l.note && h("em", {}, ` ${noteText(l.note)}`)),
				!draft.sending && [
					h("button", { onclick: () => noteDialog(l, dish) }, tr("Note")),
					h("button", { class: "square", "aria-label": tr("One less"), onclick: () => step(l, -1) }, "−")],
				h("b", {}, String(l.qty)),
				!draft.sending && h("button", { class: "square", "aria-label": tr("One more"),
					onclick: () => step(l, 1) }, "+"));
		})),
		h("button", { class: "main big", disabled: draft.sending, onclick: () => send(tableId) },
			draft.sending ? tr("Sending… please wait") : tr("Send {0} · {1}", items, money(total))));
}

function billView(table) {
	const words = { cooking: tr("Cooking"), ready: tr("Ready"), served: tr("Served") };
	return [
		h("div", { class: "lines" }, table.bill.lines.map((l) => h("div", { class: "row" },
			h("div", { class: "grow" }, `${l.qty} × ${l.name}`, l.note && h("em", {}, ` ${noteText(l.note)}`),
				h("small", { class: l.status }, l.status === "served" && l.served_by
					? tr("Served by {0}", l.served_by) : words[l.status])),
			h("span", {}, money(l.qty * l.price)),
			l.status === "cooking" && h("button", { onclick: () => changeDialog(l) }, tr("Change"))))),
		discountRows(table.bill),
		h("div", { class: "total" }, h("span", {}, tr("Total")), h("b", {}, money(table.bill.total))),
		h("div", { class: "choices" },
			h("button", { class: "main big", disabled: table.bill.asked,
				onclick: () => change(`bill/${table.bill.id}/ask`) },
				table.bill.asked ? tr("The counter knows") : tr("Wants to pay")),
			h("button", { class: "big", onclick: () => moveDialog(table, myName(), (id) => {
				tableId = id;
				draw();
			}) }, tr("Move table")), callButton(table)),
	];
}

function draw() {
	if (!state) return;
	const table = state.tables.find((t) => t.id === tableId);
	if (table && !table.bill) showBill = false;
	const scrolled = $("draftlines") ? $("draftlines").scrollTop : 0;
	const parts = !table ? tablesView() : [
		h("header", {}, h("button", { onclick: () => { tableId = null; draw(); } }, tr("‹ Tables")),
			h("h1", {}, tr("Table {0}", table.name)),
			table.bill ? h("button", { onclick: () => { showBill = !showBill; draw(); } },
				showBill ? tr("Add food") : tr("Bill {0}", money(table.bill.total))) : h("span", {})),
		showBill ? billView(table) : menuView(),
	];
	$("app").replaceChildren(...[readyBar(), ...parts].flat(3).filter(Boolean));
	if ($("draftlines")) $("draftlines").scrollTop = scrolled;
}

soundReminder();
live(draw);
