// Shared by every screen: building the page, talking to the counter, sound.
const $ = (id) => document.getElementById(id);
const myName = () => localStorage.getItem("name") || "";
let state = null;
let clockGap = 0;
let version = null;

/** Makes an element. Text is always added as text, never as HTML. */
function h(tag, props, ...children) {
	const el = document.createElement(tag);
	for (const [key, value] of Object.entries(props || {})) {
		if (key === "class") el.className = value;
		else if (key in el) el[key] = value;
		else el.setAttribute(key, value);
	}
	el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
	return el;
}

const money = (n) => `${n.toLocaleString("en-US")} ${state ? state.currency : ""}`.trim();
const minutes = (at) => Math.max(0, Math.floor((Date.now() / 1000 + clockGap - at) / 60));

/** Asks the counter; with a body it is a change. err.refused: the counter answered no. */
async function api(path, body, seconds = 8) {
	const options = { signal: AbortSignal.timeout ? AbortSignal.timeout(seconds * 1000) : undefined };
	if (body !== undefined) {
		options.method = "POST";
		const file = body instanceof Blob;
		options.headers = { "Content-Type": file ? "application/octet-stream" : "application/json" };
		options.body = file ? body : JSON.stringify(body);
	}
	let answer;
	try {
		answer = await fetch("/api/" + path, options);
	} catch {
		throw new Error(tr("No connection to the counter. Please try again."));
	}
	const data = await answer.json().catch(() => ({ error: tr("The counter gave a strange answer.") }));
	if (!answer.ok) {
		const err = new Error(said(data.error));
		err.refused = answer.status < 500;
		err.status = answer.status;
		throw err;
	}
	return data;
}

/** Sends a change and says so if it did not work. Returns true when saved. */
async function change(path, body = {}) {
	try {
		await api(path, body);
		return true;
	} catch (err) {
		toast(err.message);
		return false;
	}
}

/** Switches this device between Burmese and English. */
const languageButton = () => h("button", { class: "quiet", type: "button", onclick: changeLanguage },
	burmese ? "English" : "မြန်မာ");

let toastTimer;
function toast(text) {
	let box = $("toast");
	if (!box) box = document.body.appendChild(h("div", { id: "toast", role: "alert" }));
	// An open dialog covers the page, so the message goes inside it.
	(document.querySelector("dialog[open]") || document.body).append(box);
	box.textContent = text;
	box.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

/** Opens a dialog; `build(close)` returns its contents. */
function dialog(title, build) {
	const box = h("dialog");
	const close = () => box.close();
	box.onclose = () => { if ($("toast")) document.body.append($("toast")); box.remove(); };
	box.append(h("h2", {}, title), ...build(close),
		h("button", { class: "quiet", onclick: close }, tr("Close")));
	document.body.append(box);
	box.showModal();
}

let pressed = false, waitingDraw = null;
/** Draws now, or just after the finger is lifted: a redraw in mid-tap would lose the tap. */
function drawWhenFree(draw) {
	if (pressed) waitingDraw = draw;
	else draw();
}
document.addEventListener("pointerdown", () => { pressed = true; });
for (const end of ["pointerup", "pointercancel"]) {
	document.addEventListener(end, () => setTimeout(() => {
		pressed = false;
		const draw = waitingDraw;
		waitingDraw = null;
		if (draw) draw();
	}, 60));
}

/** Keeps `state` fresh and calls draw() after every change, and every 20 s for the clocks. */
function live(draw) {
	let busy = false, again = false, lastNews = Date.now(), source;
	const online = (yes) => { $("offline").hidden = yes; };
	async function refresh() {
		if (busy) { again = true; return; }
		busy = true;
		try {
			do {
				again = false;
				state = await api("state");
				// Each device stays on the screen its code is for.
				if (state.role !== "counter" && !document.body.classList.contains(state.role)) {
					location.replace("/");
					return;
				}
				// After an update every screen loads its new pages.
				if (version && version !== state.version) { location.reload(); return; }
				version = state.version;
				clockGap = state.now - Date.now() / 1000;
				online(true);
				drawWhenFree(draw);
			} while (again);
		} catch (err) {
			if (err.status === 403) location.href = "/";
			console.error(err);
			online(false);
		} finally {
			busy = false;
		}
	}
	function connect() {
		if (source) source.close();
		lastNews = Date.now();
		source = new EventSource("/api/events");
		source.onopen = refresh;
		source.addEventListener("changed", () => { lastNews = Date.now(); refresh(); });
		source.addEventListener("ping", () => {
			lastNews = Date.now();
			if (!$("offline").hidden) refresh();
		});
		source.onerror = () => online(false);
	}
	connect();
	refresh();
	setInterval(() => {
		if (Date.now() - lastNews > 20000 || source.readyState === EventSource.CLOSED) {
			online(false);
			connect();
		}
	}, 4000);
	setInterval(() => { if (state) drawWhenFree(draw); }, 20000);
	document.addEventListener("visibilitychange", () => { if (!document.hidden) connect(); });
}

let audio;
/** Browsers allow sound only after a touch, so the first touch turns it on. */
function unlockSound() {
	audio = audio || new AudioContext();
	audio.resume().then(() => { if (!$("soundoff")) return;
		$("soundoff").remove();
		// Heard once, so that everyone knows what it was about.
		ring([660, 880]);
	});
}
document.addEventListener("pointerdown", unlockSound);
function soundReminder() {
	document.body.prepend(h("button", { id: "soundoff" }, tr("Tap here to turn on the alert bell")));
}
function ring(notes) {
	if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
	if (!audio || audio.state !== "running") return;
	notes.forEach((pitch, i) => {
		const tone = audio.createOscillator(), volume = audio.createGain();
		const start = audio.currentTime + i * 0.22;
		tone.frequency.value = pitch;
		volume.gain.setValueAtTime(0.5, start);
		volume.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
		tone.connect(volume).connect(audio.destination);
		tone.start(start);
		tone.stop(start + 0.4);
	});
}

/** Returns true when the list holds an id that was not there last time. */
function newcomers() {
	let seen = null;
	return (ids) => {
		const fresh = seen !== null && ids.some((id) => !seen.has(id));
		seen = new Set(ids);
		return fresh;
	};
}

const here = document.body.className;
const sendCall = (to, table) => change("call", { from: here, to, table_id: table ? table.id : null, who: myName() });
const callsHere = () => state.calls.filter((c) => c.to === here && !c.answered_by);

/** What a call says to the screen that is called. */
function callText(call) {
	if (call.table) return tr("Help needed at table {0}", call.table);
	if (call.from === "waiter") return tr("{0} needs help", call.who);
	return call.from === "kitchen" ? tr("Please come to the kitchen") : tr("Please come to the counter");
}

const newCalls = newcomers(), newAnswers = newcomers();
let lastCallRing = 0;
/** Rings for a new call, and again every 15 s in its first two minutes until somebody comes. */
function ringCalls() {
	const open = callsHere();
	const fresh = newCalls(open.map((c) => `${c.id} ${c.at}`));
	if (fresh || (open.some((c) => minutes(c.at) < 2) && Date.now() - lastCallRing > 15000)) {
		lastCallRing = Date.now();
		ring([784, 622, 784, 622]);
	}
	const answered = state.calls.filter((c) => c.from === here && c.answered_by
		&& (here !== "waiter" || c.who === myName()));
	if (newAnswers(answered.map((c) => c.id))) {
		ring([622, 784]);
		if (here === "waiter") toast(tr("{0} is coming", tr("Counter")));
	}
}

/** The calls of the kitchen and the counter: over the page at the bottom, so nothing moves. */
function drawCalls() {
	ringCalls();
	const line = (text, button, work) => h("div", {}, h("b", {}, text), h("button", { onclick: work }, button));
	const lines = [
		...callsHere().map((c) => line(callText(c), tr("Coming"),
			() => change(`call/${c.id}/answer`, { who: here === "kitchen" ? "Kitchen" : "Counter" }))),
		...state.calls.filter((c) => c.from === here).map((c) => {
			const called = c.to === "waiter" ? tr("Waiters") : tr("Kitchen");
			const end = () => change(`call/${c.id}/end`);
			if (!c.answered_by) return line(tr("Called: {0}", called), tr("Stop"), end);
			return line(tr("{0} is coming", c.to === "waiter" ? c.answered_by : called), tr("All right"), end);
		})];
	let box = $("calls");
	if (!box) box = document.body.appendChild(h("section", { id: "calls", role: "alert" }));
	box.replaceChildren(...lines);
	box.hidden = lines.length === 0;
	document.body.style.paddingBottom = lines.length ? `${box.offsetHeight + 16}px` : "";
}

/** Who took the order, for the corner of a table: the first waiter, "+1" for others. */
function takenBy(bill) {
	const names = [...new Set(bill.lines.map((l) => l.waiter))];
	return h("i", { class: "who" }, names[0] + (names.length > 1 ? ` +${names.length - 1}` : ""));
}

/** How long the guests have waited for the oldest dish not served yet; null if none. */
function waitOf(bill) {
	const waiting = bill.lines.filter((l) => l.status !== "served");
	return waiting.length ? Math.max(...waiting.map((l) => minutes(l.sent_at))) : null;
}

/** The small line on a table: a long wait comes before everything else. */
function tableNews(bill) {
	const wait = waitOf(bill);
	if (wait !== null && wait >= state.late_after) return h("small", { class: "latewait" }, tr("Waits {0} min", wait));
	if (bill.asked) return h("small", {}, tr("Wants to pay"));
	return h("small", {}, wait === null ? tr("All served") : tr("Waits {0} min", wait));
}

/** Subtotal and discount, shown only when there is a discount. */
function discountRows(bill) {
	if (!bill.discount) return null;
	const name = bill.percent ? tr("Discount {0}%", bill.percent) : tr("Discount");
	return [h("div", { class: "sumrow" }, h("span", {}, tr("Subtotal")), h("span", {}, money(bill.subtotal))),
		h("div", { class: "sumrow" }, h("span", {}, name), h("span", {}, `−${money(bill.discount)}`))];
}

const REASONS = ["Changed mind", "Wrong order", "Too slow", "Sold out"];
/** Asks how many to cancel and why. */
function cancelDialog(line, who) {
	let qty = line.qty;
	dialog(tr("Cancel {0}", line.name), (close) => {
		const number = h("b", {}, String(qty));
		const step = (by) => () => {
			qty = Math.min(line.qty, Math.max(1, qty + by));
			number.textContent = qty;
		};
		const send = (reason) => async () => {
			if (await change(`line/${line.id}/cancel`, { qty, who, reason })) close();
		};
		return [
			line.qty > 1 && h("div", { class: "stepper" }, h("button", { onclick: step(-1) }, "−"),
				number, h("button", { onclick: step(1) }, "+")),
			h("p", {}, tr("Why?")),
			h("div", { class: "choices" }, REASONS
				.map((why) => h("button", { class: "danger", onclick: send(why) }, stock(why)))),
		].filter(Boolean);
	});
}

/** Lets the person choose the table a bill moves to. */
function moveDialog(table, who, done) {
	dialog(tr("Move table {0} to", table.name), (close) => [
		h("p", { class: "soft" }, tr("Choosing a table in use joins the two bills.")),
		h("div", { class: "tables" }, state.tables.filter((t) => t.id !== table.id).map((t) =>
			h("button", { class: "table" + (t.bill ? " open" : ""), onclick: async () => {
				if (!await change(`bill/${table.bill.id}/move`, { table_id: t.id, who })) return;
				close();
				done(t.id);
			} }, h("b", {}, t.name), t.bill && h("span", {}, money(t.bill.total))))),
	]);
}
