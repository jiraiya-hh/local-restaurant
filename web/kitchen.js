// The kitchen: oldest order first; tap a dish when it is ready.
const newTickets = newcomers();
const newNews = newcomers();
let lastTap = 0;

const setStatus = (line, status) => change(`line/${line.id}/status`, { status });
const isCooking = (l) => l.status === "cooking" && l.news !== "cancelled";

/** A wet finger often taps twice; the second tap is ignored. */
function tap(work) {
	return () => {
		if (Date.now() - lastTap < 350) return;
		lastTap = Date.now();
		work();
	};
}

function stoppedDish(l) {
	return h(
		"button",
		{ class: "cook stopped", onclick: tap(() => change(`line/${l.id}/seen`)) },
		h("b", {}, `${l.qty} ×`),
		h("span", {}, h("s", {}, l.name), h("em", {}, tr("Cancelled - tap when seen"))),
	);
}

function dishButton(l) {
	if (l.news === "cancelled") return stoppedDish(l);
	const done = l.status === "ready";
	const turn = tap(() => setStatus(l, done ? "cooking" : "ready"));
	return h(
		"button",
		{ class: done ? "cook done" : "cook", onclick: turn },
		h("b", {}, done ? "✓" : `${l.qty} ×`),
		h(
			"span",
			{},
			l.name,
			l.note && h("em", {}, noteText(l.note)),
			l.news === "changed" && h("strong", {}, tr("Changed")),
		),
	);
}

/** Dishes stay in their place and turn green, so nothing moves under the cook's finger. */
function ticketCard(lines) {
	const { table, waiter, sent_at } = lines[0];
	const age = minutes(sent_at);
	const cooking = lines.filter(isCooking);
	const allReady = tap(async () => {
		for (const l of cooking) if (!(await setStatus(l, "ready"))) return;
	});
	return h(
		"article",
		{ class: age >= state.late_after ? "late" : "" },
		h(
			"header",
			{},
			h("h2", {}, tr("Table {0}", table)),
			h("span", {}, tr("{0} min · {1}", age, waiter)),
		),
		lines.map(dishButton),
		cooking.length > 1 && button(tr("All ready"), allReady, "quiet"),
	);
}

function soldOutDialog() {
	const toggle = (d) => {
		let available = d.available;
		const el = button(
			d.name,
			async () => {
				if (
					!(await change(`dish/${d.id}/available`, {
						available: !available,
					}))
				)
					return;
				available = !available;
				el.className = available ? "chip" : "chip gone";
			},
			available ? "chip" : "chip gone",
		);
		return el;
	};
	dialog(tr("Sold out today"), () => [
		h(
			"p",
			{ class: "soft" },
			tr("Tap a dish to mark it as sold out, or as available again."),
		),
		div("choices", state.menu.map(toggle)),
	]);
}

/** Lines by order, as they were sent; cancelled ones stay until seen. */
function byTicket(lines) {
	const tickets = new Map();
	for (const l of [...lines].sort((a, b) => a.ticket - b.ticket || a.id - b.id)) {
		tickets.set(l.ticket, [...(tickets.get(l.ticket) || []), l]);
	}
	return tickets;
}

/** The dishes to cook more than once, added up over all orders. */
function togetherBar(lines) {
	const count = new Map();
	for (const l of lines.filter(isCooking))
		count.set(l.name, (count.get(l.name) || 0) + l.qty);
	const several = [...count].filter(([, n]) => n > 1);
	return div(
		"together",
		several.map(([name, n]) => h("span", {}, `${name} × ${n}`)),
	);
}

function ringNews(tickets, lines) {
	if (newTickets([...tickets.keys()])) ring([880, 660, 880, 660]);
	const news = lines.filter((l) => l.news);
	if (newNews(news.map((l) => `${l.id} ${l.news} ${l.qty} ${l.note}`))) ring([330, 330, 330]);
}

/** Finished orders that no waiter has taken yet. */
function readyList(lines) {
	return h(
		"section",
		{ class: "taken" },
		h("p", {}, tr("Waiting for the waiter (tap to take back)")),
		lines.map((l) =>
			button(
				`${tr("Table {0}", l.table)}: ${l.qty} × ${l.name}`,
				tap(() => setStatus(l, "cooking")),
			),
		),
	);
}

function draw() {
	const lines = [...state.waiting, ...state.stopped];
	const tickets = byTicket(lines);
	ringNews(tickets, lines);
	const unfinished = (ticket) =>
		ticket.some((l) => l.status === "cooking" || l.news === "cancelled");
	const open = [...tickets.values()].filter(unfinished);
	const ready = [...tickets.values()].filter((ticket) => !unfinished(ticket)).flat();
	$("app").replaceChildren(
		h(
			"header",
			{},
			h("h1", {}, tr("Kitchen")),
			togetherBar(lines),
			button(tr("Sold out…"), soldOutDialog),
			button(
				tr("Call a waiter"),
				tap(() => sendCall("waiter")),
			),
			languageButton(),
		),
		open.length
			? div("tickets", open.map(ticketCard))
			: h("p", { class: "empty" }, tr("Nothing to cook")),
		...(ready.length ? [readyList(ready)] : []),
	);
	drawCalls();
}

soundReminder();
live(draw);
