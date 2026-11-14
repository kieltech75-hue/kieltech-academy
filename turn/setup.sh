#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this setup script with sudo on the TURN server." >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "Install openssl before generating the TURN secret." >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "Install python3 before validating EC2 instance metadata." >&2
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "Install curl before reading EC2 instance metadata." >&2
  exit 1
fi

if [[ -e turnserver.conf || -e turn_shared_secret ]]; then
  echo "turnserver.conf or turn_shared_secret already exists; refusing to overwrite." >&2
  exit 1
fi

metadata_token="$(curl --noproxy '*' --fail --silent --show-error --max-time 5 \
  -X PUT http://169.254.169.254/latest/api/token \
  -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')"
public_ip="$(curl --noproxy '*' --fail --silent --show-error --max-time 5 \
  -H "X-aws-ec2-metadata-token: ${metadata_token}" \
  http://169.254.169.254/latest/meta-data/public-ipv4)"
private_ip="$(curl --noproxy '*' --fail --silent --show-error --max-time 5 \
  -H "X-aws-ec2-metadata-token: ${metadata_token}" \
  http://169.254.169.254/latest/meta-data/local-ipv4)"

if ! python3 -c 'import ipaddress,sys; address=ipaddress.ip_address(sys.argv[1]); sys.exit(0 if address.version == 4 and address.is_global else 1)' "${public_ip}"; then
  echo "EC2 metadata did not return a valid public IPv4 address." >&2
  exit 1
fi
if ! python3 -c 'import ipaddress,sys; address=ipaddress.ip_address(sys.argv[1]); sys.exit(0 if address.version == 4 and address.is_private else 1)' "${private_ip}"; then
  echo "EC2 metadata did not return a valid private IPv4 address." >&2
  exit 1
fi

shared_secret="$(openssl rand -hex 32)"
umask 077
printf '%s' "${shared_secret}" > turn_shared_secret
cat > turnserver.conf <<EOF
listening-port=3478
min-port=49160
max-port=49259
external-ip=${public_ip}/${private_ip}
relay-ip=${private_ip}
fingerprint
use-auth-secret
static-auth-secret=${shared_secret}
realm=${public_ip}
server-name=kieltech-academy-turn
no-cli
no-multicast-peers
no-loopback-peers
stale-nonce
no-tls
no-dtls
log-file=stdout
EOF

chown 65534:65534 turnserver.conf
chmod 600 turnserver.conf turn_shared_secret
unset shared_secret

echo "TURN configuration and a random shared secret were created for EC2."
echo "The public/private address mapping was read from EC2 instance metadata."
echo "Keep turn_shared_secret private; configure its value in your app backend secret settings."
