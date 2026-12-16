#!/usr/bin/env bash
# Use a disposable macOS runner with a GUI login and no existing company.
set -euo pipefail

launchctl print "gui/$(id -u)" >/dev/null
scratch=$(mktemp -d "$(cd "$HOME" && pwd -P)/pk.XXXXXX")
instance_id=paper-kit-ci
root="$scratch/Paper Kit"
plist="$HOME/Library/LaunchAgents/ing.paperclip.paperclipai.$instance_id.plist"
service_target="gui/$(id -u)/ing.paperclip.paperclipai.$instance_id"
cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    launchctl print "$service_target" || true
    for log in "$root/data/instances/$instance_id/logs/service.log" "$root/data/instances/$instance_id/logs/service.err.log"; do
      if [ -f "$log" ]; then tail -n 50 "$log"; fi
    done
  fi
  launchctl bootout "$service_target" 2>/dev/null || true
}
trap cleanup EXIT

umask 022
npm install --prefix "$scratch/bootstrap" paperclipai
config="$scratch/host.json"
node --input-type=module - "$config" "$scratch/bootstrap" "$root" "$instance_id" <<'JS'
import { realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { unusedPorts } from './tests/helpers/ports.mjs';
const [file, bootstrap, root, instanceId] = process.argv.slice(2);
const [port, databasePort] = await unusedPorts(2);
await writeFile(file, JSON.stringify({
  root, instanceId, port, databasePort,
  bootstrapCli: join(bootstrap, 'node_modules/paperclipai/dist/index.js'),
  nodePath: await realpath(process.execPath),
  userHomeDir: await realpath(homedir()),
}), { mode: 0o600 });
JS

host() {
  node scripts/host.mjs "$1" --config "$config"
}
wait_for_state() {
  for attempt in {1..60}; do
    if host host-status >"$scratch/status.json" 2>"$scratch/status.err" &&
      jq -e --arg state "$1" '.state == $state and .service.enabled == true' "$scratch/status.json" >/dev/null; then
      cat "$scratch/status.json"
      return
    fi
    sleep 1
  done
  cat "$scratch/status.err" >&2
  return 1
}
service() {
  "$root/paperclip" service "$1" --instance "$instance_id" --json
}

host host-prepare | jq -e '.state == "running" and .health.ok'
plutil -lint "$plist"
wait_for_state running
api=$(jq -r '.apiOrigin' "$scratch/status.json")
pid=$(jq -r '.service.pid' "$scratch/status.json")
jq -e '.health.ok and .service.active and .service.pid == .health.pid' "$scratch/status.json"
host host-prepare | jq -e --argjson pid "$pid" '.state == "running" and .service.pid == $pid'
service status | jq -e --argjson pid "$pid" '.active and .pid == $pid and .health.ok'

company_id=$(curl -fsS "$api/api/companies" -H 'Content-Type: application/json' \
  --data '{"name":"Paper Kit smoke test"}' | jq -er '.id')
service restart
wait_for_state running
jq -e --argjson pid "$pid" '.service.pid != $pid' "$scratch/status.json"
service stop
wait_for_state prepared
jq -e '.service.active == false and .health.ok == false' "$scratch/status.json"
database_port=$(jq -r '.databasePort' "$config")
for attempt in {1..60}; do
  if ! /usr/sbin/lsof -nP -a "-iTCP@127.0.0.1:$database_port" -sTCP:LISTEN > /dev/null; then
    break
  fi
  if [ "$attempt" -eq 60 ]; then
    echo 'Embedded PostgreSQL did not stop' >&2
    exit 1
  fi
  sleep 1
done
service start
wait_for_state running
curl -fsS "$api/api/companies/$company_id" | jq -e --arg id "$company_id" '.id == $id'
