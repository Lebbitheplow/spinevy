#!/bin/sh
# Builds Spinevy and installs it in a Proxmox container. Goes back to the last release if the new one won't start.
# Where to is set in config/deploy.env, which is never committed:
#   CT=<container number>
#   PVE_SSH="ssh root@<proxmox host>"
set -eu
cd "$(dirname "$0")/.."
# Settings given on the command line win over the file.
given_ct="${CT:-}"; given_ssh="${PVE_SSH:-}"
[ ! -f config/deploy.env ] || . ./config/deploy.env
CT="${given_ct:-${CT:?Set CT in config/deploy.env}}"
PVE="${given_ssh:-${PVE_SSH:?Set PVE_SSH in config/deploy.env}}"

npm run -s lint
npm test -s
npm run -s build

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/app"
# Named one by one so local keys, certificates and databases can never be shipped.
cp -r package.json package-lock.json src dist "$work/app/"
mkdir "$work/app/scripts" "$work/app/config"
cp scripts/backup.ts scripts/reset-admin.ts "$work/app/scripts/"
cp -r config/server "$work/app/config/"
(cd "$work/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent)

release=$(date +%Y%m%d-%H%M%S)
tar -C "$work/app" --owner=0 --group=0 -czf - . | $PVE "pct exec $CT -- sh -c '
  set -eu
  umask 022
  new=/opt/spinevy/releases/$release
  old=\$(readlink /opt/spinevy/current || true)
  mkdir -p \$new
  tar -C \$new -xzf - --no-same-owner
  chmod -R a+rX \$new
  cp \$new/config/server/spinevy* /etc/systemd/system/
  systemctl daemon-reload
  [ -z \"\$old\" ] || systemctl start spinevy-backup.service
  ln -sfn \$new /opt/spinevy/current
  systemctl enable -q spinevy.service spinevy-backup.timer
  systemctl restart spinevy.service spinevy-backup.timer
  port=\$(sed -n s/^PORT=//p /etc/spinevy.env)
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS -o /dev/null http://127.0.0.1:\$port/api/auth/me 2>/dev/null; then
      ls -1d /opt/spinevy/releases/* | head -n -3 | xargs -r rm -rf
      echo \"Release $release is running on port \$port\"
      exit 0
    fi
    sleep 1
  done
  echo \"Release $release did not start:\" >&2
  journalctl -u spinevy -n 20 --no-pager -o cat | sed \"s/#.*/#[hidden]/\" >&2
  if [ -n \"\$old\" ]; then
    ln -sfn \"\$old\" /opt/spinevy/current
    # The old release runs under its own service files, not the ones that just failed.
    cp \"\$old\"/config/server/spinevy* /etc/systemd/system/ && systemctl daemon-reload || true
    systemctl restart spinevy.service
    echo \"Went back to \$old\" >&2
  fi
  exit 1
'"
