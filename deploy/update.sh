#!/bin/sh
# Run every few minutes from cron. Pulling only downloads anything when GitHub has a new image,
# and `up -d` only restarts the container when the image changed.
set -e
cd "$(dirname "$0")"
# Skip this run while an earlier one is still going: overlapping pulls (and a prune running
# during another pull) corrupt Docker's half-downloaded layers.
exec 9>.update.lock
flock -n 9 || { echo "$(date) previous update still running, skipping"; exit 0; }
# Give up on a pull that hangs, so the next run can try again.
timeout 600 docker pull --quiet ghcr.io/superjosh800/chess-fishbowl:latest
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
