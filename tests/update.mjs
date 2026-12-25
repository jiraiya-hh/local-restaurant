// Lets an old version update itself to a newer one, after everything that can go wrong.
// node tests/update.mjs OLD NEW: test builds made with LOCAL_RESTAURANT_VERSION 0.0.1 and 9.9.9.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const windows = process.platform === "win32";
const [oldBuild, newBuild] = process.argv.slice(2);
const place = fs.mkdtempSync(path.join(os.tmpdir(), "update test "));
const program = path.join(place, windows ? "local-restaurant.exe" : "local-restaurant");
const kept = path.join(place, windows ? "local-restaurant-old.exe" : "local-restaurant-old");
const asset = windows ? "local-restaurant-windows-x64.exe" : "local-restaurant-linux-x64";
const at = "http://localhost:18078/api/";
fs.copyFileSync(oldBuild, program);

const good = fs.readFileSync(newBuild);
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
let offered = { tag: "v9.9.9", bytes: good, sums: `${sum(good)}  ${asset}\n` };
const site = createServer((request, answer) => {
	if (request.url === "/file") answer.end(offered.bytes);
	else if (request.url === "/sums") answer.end(offered.sums);
	else
		answer.end(
			JSON.stringify({
				tag_name: offered.tag,
				body: "News",
				assets: [
					{
						name: asset,
						browser_download_url: "http://127.0.0.1:18079/file",
					},
					{
						name: "SHA256SUMS.txt",
						browser_download_url: "http://127.0.0.1:18079/sums",
					},
				],
			}),
		);
}).listen(18079, "127.0.0.1");

const running = spawn(
	program,
	["--folder", path.join(place, "my data"), "--port", "18078", "--demo", "--no-browser"],
	{
		stdio: "inherit",
		env: { ...process.env, LOCAL_RESTAURANT_UPDATES: "http://127.0.0.1:18079/latest" },
	},
);

let failed = 0;
function check(name, right, seen = "") {
	console.log(right ? "ok  " : "FAIL", name, right ? "" : JSON.stringify(seen));
	if (!right) failed += 1;
}
async function ask(what, body) {
	const answer = await fetch(
		at + what,
		body && {
			method: "POST",
			body: JSON.stringify(body),
			headers: { "Content-Type": "application/json" },
		},
	);
	return { status: answer.status, ...(await answer.json()) };
}
async function until(test) {
	for (let i = 0; i < 150; i += 1) {
		const seen = await test().catch(() => null);
		if (seen) return seen;
		await new Promise((done) => setTimeout(done, 200));
	}
	return null;
}
/** Tries an update that must be refused and must leave the old version working. */
async function refused(name, words) {
	const answer = await ask("update", {});
	const state = await ask("state");
	check(
		name,
		answer.status === 409 &&
			answer.error.includes(words) &&
			state.version === "0.0.1" &&
			!fs.existsSync(kept) &&
			sum(fs.readFileSync(program)) === sum(fs.readFileSync(oldBuild)),
		answer,
	);
}

try {
	check("old version starts", (await until(() => ask("state")))?.version === "0.0.1");
	const offer = await ask("update");
	check("the new version is offered", offer.newer && offer.version === "9.9.9", offer);
	await ask("order", {
		table_id: 1,
		waiter: "Aye",
		request_key: "k",
		lines: [{ item_id: 1, qty: 1 }],
	});
	await refused("not while a table is open", "open bill");
	await ask("bill/1/pay", { total: 2500, method: "cash" });
	const right = offered;
	offered = { ...right, bytes: good.subarray(0, good.length - 9) };
	await refused("a damaged download is refused", "damaged");
	const nonsense = Buffer.from("this is not a program");
	offered = { ...right, bytes: nonsense, sums: `${sum(nonsense)}  ${asset}\n` };
	await refused("a program that does not run is refused", "does not run");
	offered = { ...right, tag: "v0.0.1" };
	await refused("the same version is not installed again", "newest");
	offered = right;
	const done = await ask("update", {});
	check("the update is accepted", done.ok, done);
	const state = await until(async () => {
		const s = await ask("state");
		return s.version === "9.9.9" && s;
	});
	check("the new version runs by itself", Boolean(state));
	check("the menu is still there", state?.menu.length === 9);
	check("yesterday's money is still there", (await ask("day")).bills?.[0]?.total === 2500);
	check(
		"the old version is kept",
		sum(fs.readFileSync(kept)) === sum(fs.readFileSync(oldBuild)),
	);
	check(
		"the data was backed up",
		fs.existsSync(
			path.join(place, "my data", "backups", "before-update-from-0.0.1.db"),
		),
	);
	await ask("order", {
		table_id: 1,
		waiter: "Su",
		request_key: "k2",
		lines: [{ item_id: 1, qty: 1 }],
	});
	check("orders go on", (await ask("state")).tables[0].bill?.total === 2500);
} finally {
	// On Windows the new program is a new process, so it is found by its name.
	if (windows) execFileSync("taskkill", ["/F", "/IM", "local-restaurant.exe"]);
	else running.kill();
	site.close();
}
await new Promise((done) => setTimeout(done, 500));
fs.rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(failed ? `${failed} FAILED` : "UPDATE OK");
process.exit(failed ? 1 : 0);
