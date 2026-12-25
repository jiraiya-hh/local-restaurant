// Calling each other: one tap rings another screen until somebody answers "Coming".
const here = document.body.className;
const newCalls = newcomers();
const newAnswers = newcomers();
let lastCallRing = 0;

const callsHere = () => state.calls.filter((c) => c.to === here && !c.answered_by);

function sendCall(to, table) {
	return change("call", { from: here, to, table_id: table ? table.id : null, who: myName() });
}

/** What a call says to the screen that is called. */
function callText(call) {
	if (call.table) return tr("Help needed at table {0}", call.table);
	if (call.from === "waiter") return tr("{0} needs help", call.who);
	return call.from === "kitchen"
		? tr("Please come to the kitchen")
		: tr("Please come to the counter");
}

/** Rings for a new call, and again every 15 s in its first two minutes until somebody comes. */
function ringCalls() {
	const open = callsHere();
	const fresh = newCalls(open.map((c) => `${c.id} ${c.at}`));
	const again = open.some((c) => minutes(c.at) < 2) && Date.now() - lastCallRing > 15000;
	if (fresh || again) {
		lastCallRing = Date.now();
		ring([784, 622, 784, 622]);
	}
	ringAnswers();
}

/** Tells the caller that somebody comes. A waiter hears only of their own calls. */
function ringAnswers() {
	const mine = (c) => c.from === here && (here !== "waiter" || c.who === myName());
	const answered = state.calls.filter((c) => mine(c) && c.answered_by);
	if (!newAnswers(answered.map((c) => c.id))) return;
	ring([622, 784]);
	if (here === "waiter") toast(tr("{0} is coming", tr("Counter")));
}

const callLine = (text, answer, work) => div("", h("b", {}, text), button(answer, work));

function incomingCall(call) {
	const who = here === "kitchen" ? "Kitchen" : "Counter";
	return callLine(callText(call), tr("Coming"), () =>
		change(`call/${call.id}/answer`, { who }),
	);
}

function outgoingCall(call) {
	const called = call.to === "waiter" ? tr("Waiters") : tr("Kitchen");
	const end = () => change(`call/${call.id}/end`);
	if (!call.answered_by) return callLine(tr("Called: {0}", called), tr("Stop"), end);
	const who = call.to === "waiter" ? call.answered_by : called;
	return callLine(tr("{0} is coming", who), tr("All right"), end);
}

/** The calls of the kitchen and the counter: over the page at the bottom, so nothing moves. */
function drawCalls() {
	ringCalls();
	const outgoing = state.calls.filter((c) => c.from === here);
	const lines = [...callsHere().map(incomingCall), ...outgoing.map(outgoingCall)];
	const box =
		$("calls") ||
		document.body.appendChild(h("section", { id: "calls", role: "alert" }));
	box.replaceChildren(...lines);
	box.hidden = lines.length === 0;
	document.body.style.paddingBottom = lines.length ? `${box.offsetHeight + 16}px` : "";
}
