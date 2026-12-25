// The Reports tab of the counter: a month or a year of takings.
const two = (n) => String(n).padStart(2, "0");
const now_ = new Date();
let span = "Month";
let shown = { year: now_.getFullYear(), month: now_.getMonth() + 1 };
let reportPanel = null;

const periodName = () =>
	span === "Year" ? String(shown.year) : `${shown.year}-${two(shown.month)}`;

function movePeriod(by) {
	if (span === "Year") shown.year += by;
	else {
		const months = shown.year * 12 + shown.month - 1 + by;
		shown = { year: Math.floor(months / 12), month: (months % 12) + 1 };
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
	} catch (err) {
		toast(err.message);
	}
}

function reportsTab() {
	return reportPanel || h("p", { class: "empty" }, tr("One moment…"));
}

/** A round number at or above the highest value, so that the axis has clean steps. */
function roundUp(n) {
	const power = 10 ** Math.floor(Math.log10(n));
	return [1, 2, 4, 5, 10].map((step) => step * power).find((top) => top >= n);
}

function short(n) {
	if (n >= 1e6) return `${n / 1e6}M`;
	return n >= 1e4 ? `${n / 1e3}K` : n.toLocaleString("en-US");
}

/** One column; hover or focus shows its number in the tip. */
function column(item, tip, { top, place, isPeak, named, say }) {
	const show = () => {
		tip.replaceChildren(h("b", {}, say(item.value)), h("span", {}, item.tell));
		tip.style.left = `${Math.min(88, Math.max(12, place * 100))}%`;
		tip.hidden = false;
	};
	const hide = () => {
		tip.hidden = true;
	};
	const props = {
		class: "column",
		tabIndex: 0,
		role: "img",
		"aria-label": `${item.tell}: ${say(item.value)}`,
		onpointerenter: show,
		onpointerleave: hide,
		onfocus: show,
		onblur: hide,
	};
	return h(
		"div",
		props,
		h(
			"div",
			{ class: "bar", style: `height: ${(item.value / top) * 100}%` },
			isPeak && h("span", { class: "peak" }, short(item.value)),
		),
		h("small", {}, named ? item.name : ""),
	);
}

/** The line of a round number across the chart. */
function gridLine(part, top) {
	const style = `bottom: calc(${part} * (100% - 26px) + 26px)`;
	return h("div", { class: "grid", style }, h("small", {}, short(top * part)));
}

/** All the numbers of a chart, for those who cannot hover. */
function numbersTable(items, say) {
	const row = (i) => h("tr", {}, h("td", {}, i.tell), h("td", {}, say(i.value)));
	return h(
		"details",
		{},
		h("summary", {}, tr("Show as a table")),
		h("table", {}, items.filter((i) => i.value).map(row)),
	);
}

/**
 * Columns from one baseline. Only the highest carries its number.
 * items: { name, value, tell }; `every` thins out the names under the columns.
 */
function columns(title, items, every, say) {
	const highest = Math.max(...items.map((i) => i.value));
	const top = roundUp(Math.max(highest, 4));
	const peak = items.findIndex((i) => i.value === highest);
	const tip = h("div", { class: "tip", hidden: true });
	const bars = items.map((item, i) =>
		column(item, tip, {
			top,
			place: (i + 0.5) / items.length,
			isPeak: i === peak,
			named: i % every === 0,
			say,
		}),
	);
	return h(
		"section",
		{ class: "chart" },
		h("h2", {}, title),
		div("plot", gridLine(1, top), gridLine(0.5, top), div("bars", bars), tip),
		numbersTable(items, say),
	);
}

function dishList(dishes) {
	const most = dishes[0].qty;
	const line = (d) => [
		h("span", {}, d.name),
		h(
			"div",
			{},
			h("div", { class: "lying", style: `width: ${(d.qty / most) * 82}%` }),
			h("b", {}, String(d.qty)),
		),
		h("span", { class: "amount" }, money(d.amount)),
	];
	return h(
		"section",
		{ class: "chart" },
		h("h2", {}, tr("Best-selling dishes")),
		div("ranking", dishes.slice(0, 15).map(line)),
	);
}

function periodBar() {
	const yearly = span === "Year";
	const choose = (name) => () => {
		span = name;
		loadReport();
	};
	return div(
		"period",
		button(tr("Month"), choose("Month"), yearly ? "chip" : "chip on"),
		button(tr("Year"), choose("Year"), yearly ? "chip on" : "chip"),
		h("button", { "aria-label": tr("Earlier"), onclick: () => movePeriod(-1) }, "‹"),
		h("b", {}, periodName()),
		h("button", { "aria-label": tr("Later"), onclick: () => movePeriod(1) }, "›"),
		h(
			"a",
			{ class: "button", href: "/api/report.csv?period=" + periodName() },
			tr("Save as a spreadsheet"),
		),
	);
}

function reportSums(sums, before) {
	const average = sums.bills ? Math.round(sums.total / sums.bills) : 0;
	return div(
		"sums",
		sumTile(tr("Total"), money(sums.total)),
		sumTile(span === "Year" ? tr("Year before") : tr("Month before"), money(before)),
		sumTile(tr("Cash"), money(sums.cash)),
		sumTile(tr("Phone"), money(sums.phone)),
		sumTile(tr("Discounts given"), money(sums.discounts)),
		sumTile(tr("Bills"), sums.bills.toLocaleString("en-US")),
		sumTile(tr("Average bill"), money(average)),
	);
}

/** Takings by the day of the month, or by the month of the year. */
function takingsChart(parts) {
	const yearly = span === "Year";
	const items = parts.map((p) => ({
		name: String(p.part),
		value: p.total,
		tell: `${periodName()}-${two(p.part)} · ${tr("{0} bills", p.bills)}`,
	}));
	return columns(
		yearly ? tr("Takings per month") : tr("Takings per day"),
		items,
		yearly ? 1 : 3,
		money,
	);
}

/** The quiet hours before opening and after closing are left out. */
function hoursChart(hours) {
	const items = hours
		.map((n, hour) => ({
			name: `${hour}:00`,
			value: n,
			tell: `${hour}:00 – ${hour + 1}:00`,
		}))
		.slice(hours.findIndex(Boolean), hours.findLastIndex(Boolean) + 1);
	const every = items.length > 9 ? 2 : 1;
	return columns(tr("Tables by the hour they sat down"), items, every, (n) =>
		tr("{0} tables", n),
	);
}

function buildReport({ sums, before, parts, hours, dishes }) {
	const top = [periodBar(), reportSums(sums, before)];
	if (!sums.bills)
		return div(
			"",
			top,
			h("p", { class: "empty" }, tr("Nothing was sold in this time.")),
		);
	return div(
		"",
		top,
		takingsChart(parts),
		div("columns", hoursChart(hours), dishList(dishes)),
	);
}
