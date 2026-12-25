#!/usr/bin/env bash
# Starts the finished program and serves one table: order, cook, discount, pay, receipt.
set -euo pipefail
program=$1
data=$(mktemp -d)
"$program" --folder "$data" --port 18077 --demo --no-browser &
running=$!
trap 'kill $running' EXIT
at=http://localhost:18077/api
send() { curl -fsS -H 'Content-Type: application/json' -d "$2" "$at/$1" > /dev/null; }
for _ in $(seq 50); do curl -fsS "$at/state" > /dev/null 2>&1 && break; sleep 0.2; done
send order '{"table_id":1,"waiter":"Aye","request_key":"k","lines":[{"item_id":1,"qty":2}]}'
send line/1/status '{"status":"ready"}'
send line/1/status '{"status":"served","who":"Su"}'
send bill/1/discount '{"percent":10}'
send bill/1/pay '{"total":4500,"method":"cash"}'
curl -fsS "$at/bill/1/receipt" | grep '"total":4500' > /dev/null
curl -fsS "$at/day" | grep '"total":4500' > /dev/null
curl -fsS "$at/backup" | head -c 15 | grep 'SQLite format 3' > /dev/null
curl -fsS "$at/menu.csv" | grep 'မုန့်ဟင်းခါး' > /dev/null
"$program" --folder "$data" --port 18077 --no-browser | grep 'already running' > /dev/null
echo "The program works."
