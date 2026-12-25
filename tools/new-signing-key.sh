#!/usr/bin/env bash
# Makes the permanent key that signs the Android app, and prints the two values to
# save as GitHub secrets. Run it once, somewhere private, such as a codespace.
# Whoever has both values can publish updates that phones accept as yours.
set -euo pipefail
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export HOLOCARD_PASS
HOLOCARD_PASS=$(openssl rand -hex 24)
openssl req -x509 -newkey rsa:3072 -sha256 -days 10950 -nodes -subj "/CN=HoloCard" -keyout "$dir/key.pem" -out "$dir/cert.pem" 2> /dev/null
openssl pkcs12 -export -name holocard -inkey "$dir/key.pem" -in "$dir/cert.pem" -out "$dir/key.p12" -passout env:HOLOCARD_PASS
print="$(openssl x509 -in "$dir/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)"
printf '\n1. Secret name: KEYSTORE_PASSWORD\n   Value:\n%s\n' "$HOLOCARD_PASS"
printf '\n2. Secret name: KEYSTORE_BASE64\n   Value (one long line):\n%s\n' "$(base64 < "$dir/key.p12" | tr -d '\n')"
printf '\nAlso save both in your password manager. If they are lost, the app can never be updated in place again.\n'
printf 'Safe to share: the key fingerprint is %s\n\n' "$print"
