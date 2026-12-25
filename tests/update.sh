#!/usr/bin/env bash
# Builds an old and a new version and runs the update test. Extra words go to cargo.
set -euo pipefail
builds=$(mktemp -d)
for version in 0.0.1 9.9.9; do
	program=$(LOCAL_RESTAURANT_VERSION=$version cargo build --locked --message-format=json "$@" \
		| node -e 'let last; require("fs").readFileSync(0, "utf8").split("\n").forEach((l) => {
			if (l.includes("\"executable\":\"")) last = JSON.parse(l).executable; }); console.log(last)')
	cp "$program" "$builds/$version.exe"
done
node tests/update.mjs "$builds/0.0.1.exe" "$builds/9.9.9.exe"
rm -rf "$builds"
