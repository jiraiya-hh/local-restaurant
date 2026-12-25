// The Menu tab of the counter: dishes, and the menu from a spreadsheet.
let lastCategory = "";
let lastKitchen = true;
let menuPanel = null;

/** The price as a number, or null when it is not written in numbers. */
function readPrice(text) {
	const digits = text.replace(/[,\s]/g, "");
	return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** The form for a new dish or, with `dish`, for changing one. */
function dishForm(dish, done) {
	const now = dish || {
		id: null,
		name: "",
		category: lastCategory,
		price: "",
		kitchen: lastKitchen,
	};
	const name = h("input", { placeholder: tr("Dish"), value: now.name, maxLength: 80 });
	const group = h("input", {
		placeholder: tr("Group, e.g. Noodles"),
		maxLength: 40,
		value: now.category,
	});
	group.setAttribute("list", "groups");
	const price = h("input", {
		placeholder: tr("Price"),
		inputMode: "numeric",
		value: now.price,
	});
	const kitchen = h("input", { type: "checkbox", checked: now.kitchen });
	const save = async (e) => {
		e.preventDefault();
		const amount = readPrice(price.value);
		if (amount === null) {
			toast(tr("Please write the price in numbers."));
			price.focus();
			return;
		}
		const body = {
			id: now.id,
			name: name.value,
			category: group.value,
			price: amount,
			kitchen: kitchen.checked,
		};
		if (!(await change("dish", body))) return;
		lastCategory = group.value;
		lastKitchen = kitchen.checked;
		done(name, price);
	};
	return h(
		"form",
		{ class: "dishform", onsubmit: save },
		name,
		group,
		price,
		h("label", { class: "check" }, kitchen, tr("Goes to the kitchen")),
		h("button", { class: "main" }, dish ? tr("Save") : tr("Add")),
	);
}

function editDish(dish) {
	dialog(tr("Change dish"), (close) => {
		const remove = async () => {
			if (!confirm(tr("Remove {0} from the menu?", dish.name))) return;
			if (await change(`dish/${dish.id}/remove`)) close();
		};
		return [
			dishForm(dish, close),
			button(tr("Remove from the menu"), remove, "danger"),
		];
	});
}

function sheetButtons() {
	const picker = h("input", { type: "file", accept: ".xlsx,.xls,.ods,.csv", hidden: true });
	picker.onchange = async () => {
		const file = picker.files[0];
		if (!file) return;
		try {
			// A new Blob drops the file's own type, which differs between computers.
			previewDialog(await api("menu/preview", new Blob([file])));
		} catch (err) {
			toast(err.message);
		}
		picker.value = "";
	};
	return div(
		"sheet",
		picker,
		button(tr("Add from Excel or CSV…"), () => picker.click()),
		h(
			"a",
			{ class: "button", href: "/api/menu.csv" },
			tr("Save the menu as a spreadsheet"),
		),
		h(
			"p",
			{ class: "soft" },
			tr("Columns: Dish, Group, Price, and Kitchen (yes or no)."),
		),
	);
}

/** One dish that the spreadsheet adds or changes. */
function previewRow(d) {
	const newPrice = d.what === "changed" && d.old_price !== d.price;
	return div(
		"row",
		div(
			"grow",
			d.name,
			h(
				"small",
				{},
				d.category +
					(d.kitchen ? "" : ` · ${tr("Not sent to the kitchen")}`),
			),
		),
		h(
			"span",
			{},
			newPrice ? `${money(d.old_price)} → ${money(d.price)}` : money(d.price),
		),
	);
}

/** Shows what the spreadsheet would do; nothing is saved before the button is pressed. */
function previewDialog({ dishes, problems }) {
	const changes = dishes.filter((d) => d.what !== "same");
	const count = (what) => dishes.filter((d) => d.what === what).length;
	const leftOut =
		problems.length > 0 &&
		h(
			"p",
			{},
			h("em", {}, tr("These rows are left out:")),
			problems.map((p) => h("small", {}, said(p))),
		);
	dialog(tr("Menu from the spreadsheet"), (close) => {
		const save = async () => {
			if (!(await change("menu/save", changes))) return;
			close();
			toast(tr("The menu is saved."));
		};
		const text = changes.length
			? tr("Save {0}", changes.length)
			: tr("Nothing to change");
		return [
			h(
				"p",
				{},
				tr(
					"{0} new · {1} changed · {2} the same",
					count("new"),
					count("changed"),
					count("same"),
				),
			),
			div("previewlist", leftOut, changes.map(previewRow)),
			h(
				"button",
				{
					class: "main big wide",
					disabled: !changes.length,
					onclick: save,
				},
				text,
			),
		];
	});
}

function dishRow(d) {
	const toggle = () => change(`dish/${d.id}/available`, { available: !d.available });
	return div(
		"row",
		div("grow", d.name, !d.kitchen && h("small", {}, tr("Not sent to the kitchen"))),
		h("span", {}, money(d.price)),
		button(
			d.available ? tr("Available") : tr("Sold out"),
			toggle,
			d.available ? "" : "gone",
		),
		button(tr("Change"), () => editDish(d)),
	);
}

/** Made once and never moved: an order coming in must not disturb typing. */
function buildMenu() {
	const next = (name, price) => {
		name.value = price.value = "";
		name.focus();
	};
	return div(
		"",
		h("h2", {}, tr("Add a dish")),
		dishForm(null, next),
		sheetButtons(),
		div("dishlist"),
	);
}

function menuTab() {
	menuPanel = menuPanel || buildMenu();
	const groups = [...new Set(state.menu.map((d) => d.category))];
	const section = (group) =>
		h(
			"section",
			{},
			h("h2", {}, group),
			state.menu.filter((d) => d.category === group).map(dishRow),
		);
	menuPanel.lastChild.replaceChildren(
		h(
			"datalist",
			{ id: "groups" },
			groups.map((c) => h("option", { value: c })),
		),
		...groups.map(section),
	);
	return menuPanel;
}
