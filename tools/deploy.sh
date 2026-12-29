#!/bin/bash
# Puts this version on a TrueNAS server: builds the image there, takes a snapshot of the data and switches the app over.
# The first time it creates the app. The settings are in deploy.env, see docs/running.md.
# Raise the version first: npm version patch --no-git-tag-version
set -euo pipefail
set +x # not even with "bash -x": the token must not be shown
cd "$(dirname "$0")/.."

[ -f deploy.env ] || { echo "There is no deploy.env yet. Copy deploy.env.example and fill it in."; exit 1; }
APP=piano-teacher PORT=30080 TZ=UTC NODE_TOKEN=
. ./deploy.env
V=$(node -p 'require("./package.json").version')

nas() { ssh "$NAS" "$@"; }
running() { nas "sudo docker ps --filter name=ix-$APP- --format '{{.Image}} {{.Status}}'"; }

if [[ $(running) == "piano-teacher:$V "* ]]; then
  echo "Version $V is already running. Raise it, so that the old one stays there to go back to."
  exit 1
fi
npm run --silent typecheck
npm test --silent

echo "piano-teacher $V: build"
git ls-files -z --cached --others --exclude-standard | tar -cz --null -T - | nas "sudo docker build -q -t piano-teacher:$V -"

echo "piano-teacher $V: snapshot of the data"
nas "sudo zfs list -t snapshot $DATASET@before-v$V >/dev/null 2>&1 || sudo zfs snapshot $DATASET@before-v$V"

echo "piano-teacher $V: switch over"
# The compose file goes through stdin: the log on TrueNAS keeps every command line, and this one has the token in it.
switch_over='
import sys
from truenas_api_client import Client
name, compose = sys.argv[1], sys.stdin.read()
with Client() as nas:
    if nas.call("app.query", [["id", "=", name]]):
        nas.call("app.update", name, {"custom_compose_config_string": compose}, job=True)
    else:
        nas.call("app.create", {"app_name": name, "custom_app": True, "custom_compose_config_string": compose}, job=True)
'
nas "sudo python3 -I -c $(printf %q "$switch_over") $APP" <<YAML
services:
  piano-teacher:
    image: piano-teacher:$V
    pull_policy: never
    restart: unless-stopped
    user: "568:568"
    ports: ["$PORT:8080"]
    environment:
      NODE_TOKEN: "$NODE_TOKEN"
      TZ: $TZ
    volumes: ["/mnt/$DATASET:/data"]
YAML

nas "for _ in \$(seq 40); do curl -sf -m 3 http://localhost:$PORT/api/health && break; sleep 0.5; done"
echo
running
[[ $(running) == "piano-teacher:$V "* ]]
