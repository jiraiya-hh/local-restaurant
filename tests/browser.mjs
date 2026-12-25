// Drives a real browser (Chromium) for the tests: opens pages, taps, reads and takes pictures.
import { spawn } from "node:child_process";
import fs from "node:fs";

const PORT = 19222;
const PROFILE = `${process.env.HOME}/snap/chromium/common/to-test-${process.pid}`;
const OPTIONS = ["--headless=new", "--no-first-run", "--disable-gpu"];

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Asks again until the answer is true or the time is over; a failed try counts as "not yet". */
export async function until(ask, ms = 6000) {
	const end = Date.now() + ms;
	for (;;) {
		const answer = await Promise.resolve()
			.then(ask)
			.catch(() => null);
		if (answer) return answer;
		if (Date.now() > end) return null;
		await sleep(80);
	}
}

/** One line to the browser: cmd() sends an order and waits for its answer. */
async function connect(url, onEvent = () => {}) {
	const socket = new WebSocket(url);
	await new Promise((done) => (socket.onopen = done));
	const waiting = new Map();
	let last = 0;
	socket.onmessage = (message) => {
		const data = JSON.parse(message.data);
		if (!data.id) return onEvent(data);
		waiting.get(data.id)?.(data);
		waiting.delete(data.id);
	};
	return (method, params = {}) =>
		new Promise((done) => {
			last += 1;
			waiting.set(last, done);
			socket.send(JSON.stringify({ id: last, method, params }));
		});
}

/** Starts the browser. stop() ends it and removes its folder. */
export async function startBrowser() {
	const args = [...OPTIONS, `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`];
	const program = spawn("/snap/bin/chromium", [...args, "about:blank"], { stdio: "ignore" });
	const stop = async () => {
		program.kill();
		await sleep(800);
		fs.rmSync(PROFILE, { recursive: true, force: true });
	};
	const about = async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
	const version = await until(about, 20000);
	if (!version) {
		await stop();
		throw new Error("The browser does not start.");
	}
	return { cmd: await connect(version.webSocketDebuggerUrl), stop };
}

/** Runs in the page: taps the first visible match, inside the open dialog if there is one. */
function tap(text, selector) {
	const root = document.querySelector("dialog[open]") || document;
	const fits = (b) =>
		b.matches(".table")
			? b.querySelector("b").innerText === text
			: b.innerText.includes(text);
	const found = [...root.querySelectorAll(selector)].find(
		(b) => fits(b) && !b.disabled && b.offsetParent,
	);
	found?.click();
	return Boolean(found);
}

/** One device with its own cookies and name. Pictures go to the folder `pictures`. */
export async function openPage(browser, pictures, url, width, height) {
	const context = (await browser.cmd("Target.createBrowserContext")).result;
	const target = { url: "about:blank", browserContextId: context.browserContextId };
	const { targetId } = (await browser.cmd("Target.createTarget", target)).result;
	const errors = [];
	const onEvent = ({ method, params }) => {
		if (method === "Page.javascriptDialogOpening")
			cmd("Page.handleJavaScriptDialog", { accept: true });
		if (method !== "Runtime.exceptionThrown") return;
		const fault = params.exceptionDetails;
		errors.push(fault.exception?.description || fault.text);
	};
	const cmd = await connect(`ws://127.0.0.1:${PORT}/devtools/page/${targetId}`, onEvent);
	const size = { width, height, deviceScaleFactor: 1, mobile: width < 500 };
	await cmd("Page.enable");
	await cmd("Runtime.enable");
	await cmd("Emulation.setDeviceMetricsOverride", size);
	const page = { cmd, errors, ...hands(cmd, pictures) };
	await page.go(url);
	return page;
}

/** What a person does with a page. */
function hands(cmd, pictures) {
	const text = () => ev("document.body.innerText");
	const has = (words, ms) => until(async () => (await text()).includes(words), ms);

	/** Runs code in the page. A function gets the arguments that follow it. */
	async function ev(code, ...args) {
		const expression =
			typeof code === "function" ? `(${code})(...${JSON.stringify(args)})` : code;
		const how = { awaitPromise: true, returnByValue: true, userGesture: true };
		const { result } = await cmd("Runtime.evaluate", { expression, ...how });
		const fault = result.exceptionDetails;
		if (fault) throw new Error(`${expression} -> ${fault.exception?.description}`);
		return result.result.value;
	}

	async function click(words, selector = "button,a") {
		if (await until(() => ev(tap, words, selector))) return;
		throw new Error(`cannot click ${words}\n${(await text()).slice(0, 500)}`);
	}

	async function shot(name) {
		const { result } = await cmd("Page.captureScreenshot", { format: "png" });
		fs.writeFileSync(`${pictures}/${name}.png`, Buffer.from(result.data, "base64"));
	}

	async function go(url) {
		await cmd("Page.navigate", { url });
		await until(() => ev("document.readyState === 'complete'"));
	}

	return { ev, text, has, click, shot, go };
}
