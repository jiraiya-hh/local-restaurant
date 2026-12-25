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

/** Short forms for the elements used most. */
const div = (kind, ...children) => h("div", { class: kind }, ...children);
const button = (text, onclick, kind = "") => h("button", { class: kind, onclick }, text);

const money = (n) => `${n.toLocaleString("en-US")} ${state ? state.currency : ""}`.trim();
const minutes = (at) => Math.max(0, Math.floor((Date.now() / 1000 + clockGap - at) / 60));

/** Asks the counter; with a body it is a change. err.refused: the counter answered no. */
async function api(path, body, seconds = 8) {
	const options = {
		signal: AbortSignal.timeout ? AbortSignal.timeout(seconds * 1000) : undefined,
	};
	if (body !== undefined) {
		options.method = "POST";
		const file = body instanceof Blob;
		options.headers = {
			"Content-Type": file ? "application/octet-stream" : "application/json",
		};
		options.body = file ? body : JSON.stringify(body);
	}
	let answer;
	try {
		answer = await fetch("/api/" + path, options);
	} catch {
		throw new Error(tr("No connection to the counter. Please try again."));
	}
	let data;
	try {
		data = await answer.json();
	} catch {
		throw new Error(tr("The counter gave a strange answer."));
	}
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
const languageButton = () =>
	h(
		"button",
		{ class: "quiet", type: "button", onclick: changeLanguage },
		burmese ? "English" : "မြန်မာ",
	);

let toastTimer;
function toast(text) {
	let box = $("toast");
	if (!box) box = document.body.appendChild(h("div", { id: "toast", role: "alert" }));
	// An open dialog covers the page, so the message goes inside it.
	(document.querySelector("dialog[open]") || document.body).append(box);
	box.textContent = text;
	box.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => {
		box.hidden = true;
	}, 5000);
}

/** Opens a dialog; `build(close)` returns its contents. */
function dialog(title, build) {
	const close = () => box.close();
	const box = h(
		"dialog",
		{},
		h("h2", {}, title),
		build(close),
		button(tr("Close"), close, "quiet"),
	);
	box.onclose = () => {
		if ($("toast")) document.body.append($("toast"));
		box.remove();
	};
	document.body.append(box);
	box.showModal();
}

let pressed = false;
let waitingDraw = null;
/** Draws now, or just after the finger is lifted: a redraw in mid-tap would lose the tap. */
function drawWhenFree(draw) {
	if (pressed) waitingDraw = draw;
	else draw();
}
document.addEventListener("pointerdown", () => {
	pressed = true;
});
for (const end of ["pointerup", "pointercancel"]) {
	document.addEventListener(end, () =>
		setTimeout(() => {
			pressed = false;
			const draw = waitingDraw;
			waitingDraw = null;
			if (draw) draw();
		}, 60),
	);
}

const online = (yes) => {
	$("offline").hidden = yes;
};

/** Each device stays on the screen its code is for, and after an update loads the new pages. */
function mustLeave() {
	if (state.role !== "counter" && !document.body.classList.contains(state.role)) {
		location.replace("/");
		return true;
	}
	if (version && version !== state.version) {
		location.reload();
		return true;
	}
	version = state.version;
	return false;
}

/** Makes a function that fetches the state and draws it; calls during a fetch become one more. */
function refresher(draw) {
	let busy = false;
	let again = false;
	return async function refresh() {
		again = true;
		if (busy) return;
		busy = true;
		try {
			while (again) {
				again = false;
				state = await api("state");
				if (mustLeave()) return;
				clockGap = state.now - Date.now() / 1000;
				online(true);
				drawWhenFree(draw);
			}
		} catch (err) {
			if (err.status === 403) location.href = "/";
			console.error(err);
			online(false);
		} finally {
			busy = false;
		}
	};
}

/** Keeps `state` fresh and calls draw() after every change, and every 20 s for the clocks. */
function live(draw) {
	const refresh = refresher(draw);
	let lastNews;
	let source;
	function connect() {
		if (source) source.close();
		lastNews = Date.now();
		source = new EventSource("/api/events");
		source.onopen = refresh;
		source.addEventListener("changed", () => {
			lastNews = Date.now();
			refresh();
		});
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
	setInterval(() => {
		if (state) drawWhenFree(draw);
	}, 20000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) connect();
	});
}

let audio;
/** Browsers allow sound only after a touch, so the first touch turns it on. */
function unlockSound() {
	audio = audio || new AudioContext();
	audio.resume().then(() => {
		if (!$("soundoff")) return;
		$("soundoff").remove();
		// Heard once, so that everyone knows what it was about.
		ring([660, 880]);
	}, console.error);
}
document.addEventListener("pointerdown", unlockSound);
function soundReminder() {
	document.body.prepend(
		h("button", { id: "soundoff" }, tr("Tap here to turn on the alert bell")),
	);
}

/** Plays the notes one after the other; a phone also buzzes. */
function ring(notes) {
	if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
	if (!audio || audio.state !== "running") return;
	notes.forEach((pitch, i) => {
		const tone = audio.createOscillator();
		const volume = audio.createGain();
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
