// The Set-up tab of the counter: joining, tables, the restaurant, backup and updates.
let shopData = null;
let setupPanel = null;

async function loadShop() {
	try {
		shopData = await api("shop");
		setupPanel = null;
		if (tab === "Set-up") draw();
	} catch (err) {
		toast(err.message);
	}
}

/** The picture and code for one kind of device. */
function joinCard({ role, code, qr }) {
	const picture = div("qr");
	// The picture is made by our own server from its own address.
	if (qr) picture.innerHTML = qr;
	const waiter = role === "waiter";
	const who = waiter ? tr("Waiters") : tr("Kitchen");
	const renew = async () => {
		if (!confirm(tr("Make a new code? {0} must join again.", who))) return;
		if (await change("new-code/" + role)) loadShop();
	};
	return h(
		"section",
		{ class: "join-" + role },
		h("h2", {}, who),
		h(
			"p",
			{},
			waiter
				? tr("Shows tables, orders and ready food.")
				: tr("Shows only what to cook."),
		),
		picture,
		h(
			"p",
			{ class: "address" },
			shopData.address || tr("This laptop is not on a network yet."),
		),
		h("p", { class: "code" }, code),
		button(tr("New code"), renew),
	);
}

async function installUpdate(say) {
	say(tr("Updating… please do not switch off the laptop."));
	try {
		await api("update", {}, 600);
		say(tr("Done. Starting the new version…"));
	} catch (err) {
		say(err.message);
	}
}

async function lookForUpdate(say) {
	say(tr("Looking…"));
	try {
		const offer = await api("update", undefined, 30);
		if (!offer.newer) {
			say(tr("This is the newest version."));
			return;
		}
		const advice = tr(
			"Update after closing. It takes a minute or two, your data is backed up first, and the program restarts by itself.",
		);
		say(
			h("b", {}, tr("Version {0} is ready.", offer.version)),
			h("p", { class: "soft" }, advice),
			button(tr("Update now"), () => installUpdate(say), "main"),
		);
	} catch (err) {
		say(err.message);
	}
}

/** The version, and an update when the person asks for one. */
function versionCard() {
	const news = div("");
	const say = (first, ...rest) => news.replaceChildren(h("p", {}, first), ...rest);
	return h(
		"section",
		{},
		h("h2", {}, tr("Version")),
		h("p", {}, tr("This is version {0}.", state.version)),
		button(tr("Look for an update"), () => lookForUpdate(say)),
		news,
	);
}

function tablesCard() {
	const name = h("input", { placeholder: tr("Table name or number"), maxLength: 20 });
	const add = async (e) => {
		e.preventDefault();
		if (!(await change("table", { id: null, name: name.value }))) return;
		// After table 7 comes table 8.
		name.value = /^\d+$/.test(name.value.trim()) ? Number(name.value) + 1 : "";
		name.select();
	};
	return h(
		"section",
		{},
		h("h2", {}, tr("Tables")),
		h(
			"form",
			{ class: "inline", onsubmit: add },
			name,
			h("button", { class: "main" }, tr("Add")),
		),
		h("div", { id: "tablelist" }),
	);
}

function shopCard() {
	const shop = h("input", { value: shopData.shop, maxLength: 60 });
	const currency = h("input", { value: shopData.currency, maxLength: 8 });
	const late = h("input", { type: "number", min: 1, max: 240, value: shopData.late_after });
	const save = async () => {
		const body = {
			shop: shop.value,
			currency: currency.value,
			late_after: Math.round(Number(late.value)),
		};
		if (await change("shop", body)) toast(tr("Saved."));
	};
	return h(
		"section",
		{},
		h("h2", {}, tr("Restaurant")),
		h("label", {}, tr("Name"), shop),
		h("label", {}, tr("Money sign"), currency),
		h("label", {}, tr("Warn when a table waits longer than (minutes)"), late),
		button(tr("Save"), save, "main"),
		h("h2", {}, tr("Backup")),
		h("p", {}, tr("Save a copy on a USB stick at the end of each day.")),
		h("a", { class: "button", href: "/api/backup" }, tr("Save a backup")),
	);
}

function tableRow(t) {
	const rename = async () => {
		const name = prompt(tr("New name"), t.name);
		if (name) await change("table", { id: t.id, name });
	};
	return div(
		"row",
		div("grow", tr("Table {0}", t.name)),
		button(tr("Rename"), rename),
		button(tr("Remove"), () => change(`table/${t.id}/remove`), "quiet"),
	);
}

function setupTab() {
	if (!shopData) return h("p", { class: "empty" }, tr("One moment…"));
	// Made once per visit, for the same reason as the dish form.
	setupPanel =
		setupPanel ||
		div(
			"columns",
			shopData.joins.map(joinCard),
			tablesCard(),
			shopCard(),
			versionCard(),
		);
	setupPanel.querySelector("#tablelist").replaceChildren(...state.tables.map(tableRow));
	return setupPanel;
}
