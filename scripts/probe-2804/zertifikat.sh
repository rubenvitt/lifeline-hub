#!/usr/bin/env bash
set -euo pipefail; cd "$1"; export MSYS_NO_PATHCONV=1
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -keyout ca.key -out ca.pem -subj "/CN=Probe LLH-2804 CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"
openssl req -newkey rsa:2048 -nodes -keyout key.pem -out l.csr -subj "/CN=localhost"
printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > l.ext
openssl x509 -req -in l.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 30 -extfile l.ext -out cert.pem
