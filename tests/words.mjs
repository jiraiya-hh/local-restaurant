// Finds texts without Burmese, words nobody uses, and lost {0} places.
import fs from "node:fs";
import vm from "node:vm";

const read = (name) => fs.readFileSync(name, "utf8");
const words = vm.runInNewContext(
	read("web/words.js") + "\n;({ STOCK, SCREEN, MESSAGES, tr, said, noteText })",
	{
		localStorage: { getItem: () => "my" },
		navigator: {},
		document: { documentElement: {}, querySelectorAll: () => [] },
	},
);
const problems = [];
const places = (text) => (text.match(/\{\d\}/g) || []).sort().join();
for (const list of [words.STOCK, words.SCREEN, words.MESSAGES]) {
	for (const [english, burmese] of Object.entries(list)) {
		if (places(english) !== places(burmese)) problems.push(`places differ: ${english}`);
		if (!/[\u1000-\u109f]/.test(burmese)) problems.push(`not Burmese: ${english}`);
	}
}

const screens = fs
	.readdirSync("web")
	.filter((f) => f !== "words.js")
	.map((f) => read("web/" + f))
	.join("\n");
const used = new Set(
	[...screens.matchAll(/\btr\(\s*"([^"]+)"|data-tr="([^"]+)"/g)].map((m) => m[1] || m[2]),
);
for (const name of ["Tables", "Menu", "Today", "Reports", "Set-up"]) used.add(name);
for (const text of used)
	if (!(text in words.SCREEN)) problems.push(`no Burmese on the screen: ${text}`);
for (const text of Object.keys(words.SCREEN))
	if (!used.has(text)) problems.push(`not used any more: ${text}`);
// A text child or placeholder that was never given to tr().
for (const [, text] of screens.matchAll(
	/(?:\}, |placeholder: |toast\(|say\()["`]([A-Z][a-z]+[^"`]*)["`]/g,
)) {
	problems.push(`not translated: ${text}`);
}

const rust = fs
	.readdirSync("src")
	.filter((f) => !f.includes("test"))
	.map((f) => read("src/" + f).split("#[cfg(test)]")[0])
	.join("\n")
	.replaceAll('\\"', "'");
const plain = (text) => text.replaceAll('"', "'").replace(/\{\w*\}/g, "{}");
const known = new Set(Object.keys(words.MESSAGES).map(plain));
// Where the program speaks to people: these stand directly before the text.
const SPEAKERS = ["refuse", "NotAllowed", "Refused", "write!\\(f, ", "format!"];
const said = new RegExp(`(?:${SPEAKERS.join("|")})\\(?\\s*"([^"\\n]+)"`, "g");
const spoken = [...rust.matchAll(said)]
	.map((m) => plain(m[1]))
	.filter(
		(m) =>
			/^([A-Z]|\{\} (is|for|already))/.test(m) &&
			m.includes(" ") &&
			!/^(Port|Please open this|ALTER|DELETE|SELECT|Cancelled)/.test(m),
	);
for (const text of new Set(spoken))
	if (!known.has(text)) problems.push(`message without Burmese: ${text}`);
const all = plain(rust);
for (const text of known)
	if (!all.includes(text) && !text.startsWith("Cancelled"))
		problems.push(`message not used: ${text}`);

const examples = [
	["Su already took Shan noodles to table 5.", "Su", "Shan noodles", "5"],
	["Cancelled 1 x Tea, table 2 (Too slow)", "Tea", words.STOCK["Too slow"]],
	["Fried rice for table 2 is already served.", words.STOCK.served],
	['Row 7: Crab, price "ask" is not clear', "Crab", "ask", "7"],
];
for (const [english, ...parts] of examples) {
	const text = words.said(english);
	if (text === english || !parts.every((p) => text.includes(p)))
		problems.push(`wrong: ${english} -> ${text}`);
}
if (words.noteText("No chilli, extra lime") !== `${words.STOCK["No chilli"]}, extra lime`)
	problems.push("notes");
console.log(
	problems.length
		? problems.join("\n")
		: `WORDS OK (${used.size} on the screens, ${known.size} messages)`,
);
process.exit(problems.length ? 1 : 0);
