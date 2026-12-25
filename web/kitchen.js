// The kitchen: oldest order first; tap a dish when it is ready.
const newTickets = newcomers();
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
	const cooking = lines.filter((l) => l.status === "cooking");
	return h("article", { class: age >= state.late_after ? "late" : "" },
		h("header", {}, h("h2", {}, `Table ${first.table}`),
			h("span", {}, `${age} min · ${first.waiter}`)),
		lines.map((l) => {
			const done = l.status === "ready";
			return h("button", { class: done ? "cook done" : "cook",
				onclick: tap(() => setStatus(l, done ? "cooking" : "ready")) },
				h("b", {}, done ? "✓" : `${l.qty} ×`),
				h("span", {}, l.name, l.note && h("em", {}, l.note)));
		}),
		cooking.length > 1 && h("button", { class: "quiet", onclick: tap(async () => {
			for (const l of cooking) if (!await setStatus(l, "ready")) return;
		}) }, "All ready"));
}

function soldOutDialog() {
	dialog("Sold out today", () => [
		h("p", { class: "soft" }, "Tap a dish to mark it as sold out, or as available again."),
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
	for (const l of state.waiting) {
		all.set(l.ticket, [...(all.get(l.ticket) || []), l]);
		if (l.status === "cooking") together.set(l.name, (together.get(l.name) || 0) + l.qty);
	}
	if (newTickets([...all.keys()])) ring([880, 660, 880, 660]);
	const isCooking = (lines) => lines.some((l) => l.status === "cooking");
	const tickets = [...all.values()].filter(isCooking);
	const ready = [...all.values()].filter((lines) => !isCooking(lines)).flat();
	$("app").replaceChildren(...[
		h("header", {}, h("h1", {}, "Kitchen"), h("div", { class: "together" },
			[...together].filter(([, n]) => n > 1).map(([name, n]) => h("span", {}, `${name} × ${n}`))),
			h("button", { onclick: soldOutDialog }, "Sold out…")),
		tickets.length ? h("div", { class: "tickets" }, tickets.map(ticketCard))
			: h("p", { class: "empty" }, "Nothing to cook"),
		ready.length > 0 && h("section", { class: "taken" },
			h("p", {}, "Waiting for the waiter (tap to take back)"),
			ready.map((l) => h("button", { onclick: tap(() => setStatus(l, "cooking")) },
				`Table ${l.table}: ${l.qty} × ${l.name}`))),
	].filter(Boolean));
}

soundReminder();
live(draw);
