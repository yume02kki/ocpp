#!/usr/bin/env bash
# Start the mock OpenShift 4.16.27 web console stack.
set -euo pipefail
M=$(cd "$(dirname "$0")" && pwd); cd "$M"
./gen-pki.sh
mkdir -p data/etcd
export TS_IP=$(ip -4 -o addr show tailscale0 2>/dev/null | awk '{print $4}' | cut -d/ -f1); TS_IP=${TS_IP:-127.0.0.1}
export CONSOLE_URL=${CONSOLE_URL:-http://$TS_IP:9000}
docker compose up -d
./seed.sh
echo "Console: $CONSOLE_URL  (also http://localhost:9000 on this host)"
