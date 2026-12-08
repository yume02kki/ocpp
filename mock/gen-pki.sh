#!/usr/bin/env bash
# PKI + static tokens for the mock control plane (idempotent).
set -euo pipefail
P=$(cd "$(dirname "$0")" && pwd)/pki; mkdir -p "$P"; cd "$P"
kubelet_cert() { # serving cert for the fake kubelet (the apiserver reaches it as "sno" for logs / exec)
  [[ -f kubelet.crt ]] && return
  openssl req -newkey rsa:2048 -nodes -keyout kubelet.key -out kubelet.csr -subj "/CN=fake-kubelet" 2>/dev/null
  printf "subjectAltName=DNS:fake-kubelet,DNS:sno,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n" > kubelet.ext
  openssl x509 -req -in kubelet.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3650 -extfile kubelet.ext -out kubelet.crt 2>/dev/null
}
[[ -f ca.crt ]] && { kubelet_cert; echo "pki exists"; exit 0; }
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout ca.key -out ca.crt -subj "/CN=kube-apiserver-mock-ca" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout apiserver.key -out apiserver.csr -subj "/CN=kube-apiserver" 2>/dev/null
printf "subjectAltName=DNS:kube-apiserver,DNS:localhost,DNS:kubernetes,DNS:kubernetes.default,DNS:kubernetes.default.svc,DNS:api.ocp.lab.local,IP:127.0.0.1,IP:172.30.0.1\nextendedKeyUsage=serverAuth\n" > san.ext
openssl x509 -req -in apiserver.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3650 -extfile san.ext -out apiserver.crt 2>/dev/null
kubelet_cert
openssl genrsa -out sa.key 2048 2>/dev/null && openssl rsa -in sa.key -pubout -out sa.pub 2>/dev/null
tok() { head -c 24 /dev/urandom | base64 | tr -d "/+="; }
A=$(tok); K=$(tok); S=$(tok)
cat > tokens.csv <<T
$A,kube:admin,uid-kubeadmin,"system:masters"
$K,system:kube-controller-manager,uid-kcm
$S,system:kube-scheduler,uid-scheduler
T
echo -n "$A" > admin.token
kc() { cat > $1.kubeconfig <<K
apiVersion: v1
kind: Config
clusters: [{name: ocp, cluster: {server: "$3", certificate-authority: $4}}]
users: [{name: u, user: {token: "$2"}}]
contexts: [{name: admin, context: {cluster: ocp, user: u}}]
current-context: admin
K
}
kc kcm "$K" https://kube-apiserver:6443 /pki/ca.crt
kc scheduler "$S" https://kube-apiserver:6443 /pki/ca.crt
kc admin "$A" https://127.0.0.1:6443 "$P/ca.crt"
chmod 600 *.key tokens.csv admin.token *.kubeconfig
echo "pki generated"
