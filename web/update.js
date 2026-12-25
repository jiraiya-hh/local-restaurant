// New versions: the button in the blue band, and the part in Set-up.
const LOOK_AGAIN = 6 * 60 * 60 * 1000;
const TRY_AGAIN = 30 * 60 * 1000;
let newVersion = null;

/** The number of a newer version, or null when this one is the newest. */
async function askForVersion() {
	const offer = await api("update", undefined, 30);
	const found = offer.newer ? offer.version : null;
	const news = found !== newVersion;
	newVersion = found;
	// Before the first state there is no page yet; it will show the button when it comes.
	if (news && state) drawWhenFree(draw);
	return found;
}

/** Looks by itself while the counter is open. It only looks; installing takes a tap. */
async function watchForUpdates() {
	let pause = LOOK_AGAIN;
	try {
		await askForVersion();
	} catch {
		// No internet is normal in a restaurant, so nobody is told.
		pause = TRY_AGAIN;
	}
	setTimeout(watchForUpdates, pause);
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

/** A place for messages; say() replaces what stands there. */
function messagePlace() {
	const place = div("");
	const say = (first, ...rest) => place.replaceChildren(h("p", {}, first), ...rest);
	return { place, say };
}

function offerVersion(say, number) {
	const advice = tr(
		"Update after closing. It takes a minute or two, your data is backed up first, and the program restarts by itself.",
	);
	say(
		h("b", {}, tr("Version {0} is ready.", number)),
		h("p", { class: "soft" }, advice),
		button(tr("Update now"), () => installUpdate(say), "main big"),
	);
}

/** Stands in the blue band only while a newer version waits. */
function updateButton() {
	if (!newVersion) return null;
	const open = () =>
		dialog(tr("Update"), () => {
			const { place, say } = messagePlace();
			offerVersion(say, newVersion);
			return [place];
		});
	return button(tr("Update"), open, "news");
}

async function lookForUpdate(say) {
	say(tr("Looking…"));
	try {
		const number = await askForVersion();
		if (number) offerVersion(say, number);
		else say(tr("This is the newest version."));
	} catch (err) {
		say(err.message);
	}
}

/** The part in Set-up: the version, and looking right now. */
function versionCard() {
	const { place, say } = messagePlace();
	return h(
		"section",
		{},
		h("h2", {}, tr("Version")),
		h("p", {}, tr("This is version {0}.", state.version)),
		button(tr("Look for an update"), () => lookForUpdate(say)),
		place,
	);
}
