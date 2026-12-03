#!/bin/bash
# Imports Caddy's local root CA (caddy-root.crt, see `make caddy-cert`) into the NSS database
# that Chrome/Chromium read on Linux, so https://localhost is trusted without a warning.
# Safe to repeat: a previous import under the same nickname is replaced, which is needed
# whenever the caddy_data volume was recreated and Caddy generated a new CA.
set -e

CERT="${1:-./caddy-root.crt}"
NSSDB="$HOME/.pki/nssdb"
NICKNAME="Caddy Local CA (ft_transcendence)"

if [ ! -f "$CERT" ]; then
	echo "Missing $CERT: run 'make caddy-cert' first." >&2
	exit 1
fi

CERTUTIL="$(command -v certutil || true)"
if [ -z "$CERTUTIL" ]; then
	# No root needed: unpack the package into a temporary directory and run it from there
	TMP="$(mktemp -d)"
	trap 'rm -rf "$TMP"' EXIT
	echo "certutil not found, downloading libnss3-tools to a temporary directory..."
	(cd "$TMP" && apt download libnss3-tools >/dev/null 2>&1 && dpkg -x libnss3-tools_*.deb .) || {
		echo "Could not get certutil. Install it (sudo apt install libnss3-tools) and rerun." >&2
		exit 1
	}
	CERTUTIL="$TMP/usr/bin/certutil"
fi

mkdir -p "$NSSDB"
[ -f "$NSSDB/cert9.db" ] || "$CERTUTIL" -d "sql:$NSSDB" -N --empty-password

"$CERTUTIL" -d "sql:$NSSDB" -D -n "$NICKNAME" 2>/dev/null || true
"$CERTUTIL" -d "sql:$NSSDB" -A -t "C,," -n "$NICKNAME" -i "$CERT"

printf '\033[0;36mTrusted "%s". Quit Chrome completely (chrome://quit) and reopen it.\033[0m\n' "$NICKNAME"
