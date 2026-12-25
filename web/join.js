// The first page: the code from the counter, a name, and on to the right screen.
// The code decides which screen this device gets. Scanning a picture fills it in.
let role = null;
$("code").value = location.hash.slice(1);
$("name").value = myName();
function show() {
	$("choices").hidden = role !== "counter";
	$("start").hidden = role === "counter";
	$("codebox").hidden = role !== null || location.hash.length > 1;
	$("namebox").hidden = role === "kitchen";
}
async function begin() {
	try {
		const now = await api("state");
		$("shop").textContent = now.shop;
		// A freshly scanned picture counts more than what the device was before.
		if (now.role === "counter" || location.hash.length < 2) role = now.role;
	} catch (err) {
		if (err.status !== 403) toast(err.message);
	}
	show();
}
$("form").onsubmit = async (e) => {
	e.preventDefault();
	try {
		if (!role) role = (await api("join", { code: $("code").value })).role;
	} catch (err) {
		$("codebox").hidden = false;
		toast(err.message);
		return;
	}
	const page = (e.submitter && e.submitter.value) || "/" + role;
	const name = $("name").value.trim();
	if (page === "/waiter" && !name) {
		show();
		toast(tr("Please write your name."));
		return;
	}
	if (name) localStorage.setItem("name", name);
	location.replace(page);
};
document.querySelector("main").prepend(languageButton());
begin();
