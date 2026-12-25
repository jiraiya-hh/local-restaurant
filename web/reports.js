// The Reports tab of the counter: a month or a year of takings.
const two = (n) => String(n).padStart(2, "0");
const now_ = new Date();
let span = "Month", shown = { year: now_.getFullYear(), month: now_.getMonth() + 1 };
let reportPanel = null;

const periodName = () => span === "Year" ? String(shown.year) : `${shown.year}-${two(shown.month)}`;

function movePeriod(by) {
	if (span === "Year") shown.year += by;
	else {
		const months = shown.year * 12 + shown.month - 1 + by;
		shown = { year: Math.floor(months / 12), month: months % 12 + 1 };
	}
	loadReport();
}

async function loadReport() {
	const asked = periodName();
	try {
		const report = await api("report?period=" + asked);
		// A quicker click may already have asked for another month.
		if (asked !== periodName()) return;
		reportPanel = buildReport(report);
		if (tab === "Reports") draw();
	} catch (err) { toast(err.message); }
}

function reportsTab() {
	return reportPanel || h("p", { class: "empty" }, tr("One moment…"));
}

/** A round number at or above the highest value, so that the axis has clean steps. */
function roundUp(n) {
	const power = 10 ** Math.floor(Math.log10(n));
	return [1, 2, 4, 5, 10].map((step) => step * power).find((top) => top >= n);
}

const short = (n) => n >= 1e6 ? `${n / 1e6}M` : n >= 1e4 ? `${n / 1e3}K` : n.toLocaleString("en-US");

/**
 * Columns from one baseline. Only the highest carries its number; every other tells it
 * on hover or focus, and the table below has them all.
 * items: { name, value, tell }; `every` thins out the names under the columns.
 */
function columns(title, items, every, say) {
	const highest = Math.max(...items.map((i) => i.value));
	const top = roundUp(Math.max(highest, 4));
	const tip = h("div", { class: "tip", hidden: true });
	const peak = items.findIndex((i) => i.value === highest);
	const bars = items.map((item, i) => {
		const show = () => {
			tip.replaceChildren(h("b", {}, say(item.value)), h("span", {}, item.tell));
			tip.style.left = `${Math.min(88, Math.max(12, (i + 0.5) / items.length * 100))}%`;
			tip.hidden = false;
		};
		const hide = () => { tip.hidden = true; };
		return h("div", { class: "column", tabIndex: 0, role: "img",
			"aria-label": `${item.tell}: ${say(item.value)}`,
			onpointerenter: show, onpointerleave: hide, onfocus: show, onblur: hide },
			h("div", { class: "bar", style: `height: ${item.value / top * 100}%` },
				i === peak && h("span", { class: "peak" }, short(item.value))),
			h("small", {}, i % every === 0 ? item.name : ""));
	});
	return h("section", { class: "chart" }, h("h2", {}, title),
		h("div", { class: "plot" }, [1, 0.5].map((part) => h("div", { class: "grid",
			style: `bottom: calc(${part} * (100% - 26px) + 26px)` }, h("small", {}, short(top * part)))),
			h("div", { class: "bars" }, bars), tip),
		h("details", {}, h("summary", {}, tr("Show as a table")), h("table", {}, items.filter((i) => i.value)
			.map((i) => h("tr", {}, h("td", {}, i.tell), h("td", {}, say(i.value)))))));
}

function dishList(dishes) {
	const most = dishes[0].qty;
	return h("section", { class: "chart" }, h("h2", {}, tr("Best-selling dishes")),
		h("div", { class: "ranking" }, dishes.slice(0, 15).map((d) => [h("span", {}, d.name),
			h("div", {}, h("div", { class: "lying", style: `width: ${d.qty / most * 82}%` }), h("b", {}, String(d.qty))),
			h("span", { class: "amount" }, money(d.amount))])));
}

function buildReport({ sums, before, parts, hours, dishes }) {
	const yearly = span === "Year";
	const choose = (name) => () => { span = name; loadReport(); };
	const tile = (name, value) => h("div", {}, h("span", {}, name), h("b", {}, value));
	const controls = h("div", { class: "period" },
		h("button", { class: yearly ? "chip" : "chip on", onclick: choose("Month") }, tr("Month")),
		h("button", { class: yearly ? "chip on" : "chip", onclick: choose("Year") }, tr("Year")),
		h("button", { "aria-label": tr("Earlier"), onclick: () => movePeriod(-1) }, "‹"),
		h("b", {}, periodName()),
		h("button", { "aria-label": tr("Later"), onclick: () => movePeriod(1) }, "›"),
		h("a", { class: "button", href: "/api/report.csv?period=" + periodName() }, tr("Save as a spreadsheet")));
	const tiles = h("div", { class: "sums" }, tile(tr("Total"), money(sums.total)),
		tile(yearly ? tr("Year before") : tr("Month before"), money(before)),
		tile(tr("Cash"), money(sums.cash)), tile(tr("Phone"), money(sums.phone)),
		tile(tr("Discounts given"), money(sums.discounts)), tile(tr("Bills"), sums.bills.toLocaleString("en-US")),
		tile(tr("Average bill"), money(sums.bills ? Math.round(sums.total / sums.bills) : 0)));
	if (!sums.bills) {
		return h("div", {}, controls, tiles, h("p", { class: "empty" }, tr("Nothing was sold in this time.")));
	}
	const days = parts.map((p) => ({ name: String(p.part), value: p.total,
		tell: `${periodName()}-${two(p.part)} · ${tr("{0} bills", p.bills)}` }));
	// The quiet hours before opening and after closing are left out.
	const first = hours.findIndex(Boolean), last = hours.findLastIndex(Boolean);
	const busy = hours.map((n, hour) => ({ name: `${hour}:00`, value: n, tell: `${hour}:00 – ${hour + 1}:00` }))
		.slice(first, last + 1);
	return h("div", {}, controls, tiles,
		columns(yearly ? tr("Takings per month") : tr("Takings per day"), days, yearly ? 1 : 3, money),
		h("div", { class: "columns" },
			columns(tr("Tables by the hour they sat down"), busy, busy.length > 9 ? 2 : 1, (n) => tr("{0} tables", n)),
			dishList(dishes)));
}
