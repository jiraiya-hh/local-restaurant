// The kitchen: oldest order first; tap a dish when it is ready.
const newTickets = newcomers(), newNews = newcomers();
const setStatus = (line, status) => change(`line/${line.id}/status`, { status });

let lastTap = 0;
/** A wet finger often taps twice; the second tap is ignored. */
function tap(work) {
	return () => {
		if (Date.now() - lastTap < 350) return;
		lastTap = Date.now();
		work();
	};
}

/** Dishes stay in their place and turn green, so nothing moves under the cook's finger. */
function ticketCard(lines) {
	const first = lines[0], age = minutes(first.sent_at);
	const cooking = lines.filter((l) => l.status === "cooking" && l.news !== "cancelled");
	return h("article", { class: age >= state.late_after ? "late" : "" },
		h("header", {}, h("h2", {}, tr("Table {0}", first.table)),
			h("span", {}, tr("{0} min · {1}", age, first.waiter))),
		lines.map((l) => {
			const done = l.status === "ready";
			if (l.news === "cancelled") {
				return h("button", { class: "cook stopped", onclick: tap(() => change(`line/${l.id}/seen`)) },
					h("b", {}, `${l.qty} ×`), h("span", {}, h("s", {}, l.name), h("em", {}, tr("Cancelled - tap when seen"))));
			}
			return h("button", { class: done ? "cook done" : "cook",
				onclick: tap(() => setStatus(l, done ? "cooking" : "ready")) },
				h("b", {}, done ? "✓" : `${l.qty} ×`),
				h("span", {}, l.name, l.note && h("em", {}, noteText(l.note)),
					l.news === "changed" && h("strong", {}, tr("Changed"))));
		}),
		cooking.length > 1 && h("button", { class: "quiet", onclick: tap(async () => {
			for (const l of cooking) if (!await setStatus(l, "ready")) return;
		}) }, tr("All ready")));
}

function soldOutDialog() {
	dialog(tr("Sold out today"), () => [
		h("p", { class: "soft" }, tr("Tap a dish to mark it as sold out, or as available again.")),
		h("div", { class: "choices" }, state.menu.map((d) => {
			let available = d.available;
			return h("button", { class: available ? "chip" : "chip gone", onclick: async (e) => {
				const button = e.currentTarget;
				if (!await change(`dish/${d.id}/available`, { available: !available })) return;
				available = !available;
				button.className = available ? "chip" : "chip gone";
			} }, d.name);
		})),
	]);
}

function draw() {
	const all = new Map(), together = new Map();
	// Lines keep the order in which they were sent; cancelled ones stay until seen.
	for (const l of [...state.waiting, ...state.stopped].sort((a, b) => a.ticket - b.ticket || a.id - b.id)) {
		all.set(l.ticket, [...(all.get(l.ticket) || []), l]);
		if (l.status === "cooking" && l.news !== "cancelled") together.set(l.name, (together.get(l.name) || 0) + l.qty);
	}
	if (newTickets([...all.keys()])) ring([880, 660, 880, 660]);
	const news = [...state.waiting, ...state.stopped].filter((l) => l.news);
	if (newNews(news.map((l) => `${l.id} ${l.news} ${l.qty} ${l.note}`))) ring([330, 330, 330]);
	const isCooking = (lines) => lines.some((l) => l.status === "cooking" || l.news === "cancelled");
	const tickets = [...all.values()].filter(isCooking);
	const ready = [...all.values()].filter((lines) => !isCooking(lines)).flat();
	$("app").replaceChildren(...[
		h("header", {}, h("h1", {}, tr("Kitchen")), h("div", { class: "together" },
			[...together].filter(([, n]) => n > 1).map(([name, n]) => h("span", {}, `${name} × ${n}`))),
			h("button", { onclick: soldOutDialog }, tr("Sold out…")),
			h("button", { onclick: tap(() => sendCall("waiter")) }, tr("Call a waiter")), languageButton()),
		tickets.length ? h("div", { class: "tickets" }, tickets.map(ticketCard))
			: h("p", { class: "empty" }, tr("Nothing to cook")),
		ready.length > 0 && h("section", { class: "taken" },
			h("p", {}, tr("Waiting for the waiter (tap to take back)")),
			ready.map((l) => h("button", { onclick: tap(() => setStatus(l, "cooking")) },
				`${tr("Table {0}", l.table)}: ${l.qty} × ${l.name}`))),
	].filter(Boolean));
	drawCalls();
}

soundReminder();
live(draw);
