#!/usr/bin/env bash
# Load OpenShift 4.16 API types + mock cluster state reporting OCP 4.16.27.
set -euo pipefail
M=$(cd "$(dirname "$0")" && pwd); O=$(dirname "$M"); API=$O/src/api
export KUBECONFIG=$M/pki/admin.kubeconfig
k() { "$O/bin/kubectl" "$@"; }
until k get --raw /readyz >/dev/null 2>&1; do sleep 2; done
for f in $API/config/v1/zz_generated.crd-manifests/*.yaml $API/console/v1/zz_generated.crd-manifests/*.yaml \
         $API/quota/v1/zz_generated.crd-manifests/*.yaml $API/route/v1/zz_generated.crd-manifests/*.yaml $API/operator/v1/zz_generated.crd-manifests/*consoles*.yaml; do
  [[ $f =~ (CustomNoUpgrade|DevPreviewNoUpgrade|TechPreviewNoUpgrade) ]] && continue
  k apply --server-side -f "$f" >/dev/null
done
k apply -f "$M/project-crd.yaml" >/dev/null
k wait --for=condition=Established crd --all --timeout=60s >/dev/null
NOW=$(date -u +%FT%TZ)
IMG=quay.io/openshift-release-dev/ocp-release@sha256:efc3a4f3db634bc6733dcad71cd57040da05c5f203df9447fa7f7a1a9067fa39
k apply --server-side -f - >/dev/null <<Y
apiVersion: config.openshift.io/v1
kind: ClusterVersion
metadata: {name: version}
spec: {clusterID: $(cat /proc/sys/kernel/random/uuid), channel: stable-4.16}
---
apiVersion: config.openshift.io/v1
kind: Infrastructure
metadata: {name: cluster}
spec: {platformSpec: {type: None}}
---
apiVersion: config.openshift.io/v1
kind: Console
metadata: {name: cluster}
spec: {}
---
apiVersion: v1
kind: Node
metadata:
  name: sno
  labels: {kubernetes.io/hostname: sno, kubernetes.io/os: linux, kubernetes.io/arch: amd64,
           node-role.kubernetes.io/master: "", node-role.kubernetes.io/control-plane: "", node-role.kubernetes.io/worker: "",
           node.openshift.io/os_id: rhcos}
Y
k patch clusterversion version --subresource=status --type=merge -p "$(cat <<J
{"status":{"desired":{"version":"4.16.27","image":"$IMG","channels":["stable-4.16","fast-4.16","eus-4.16"]},
 "history":[{"state":"Completed","version":"4.16.27","image":"$IMG","verified":false,"startedTime":"$NOW","completionTime":"$NOW"}],
 "observedGeneration":1,"versionHash":"mock","availableUpdates":[],
 "capabilities":{"enabledCapabilities":["Console"],"knownCapabilities":["Console"]},
 "conditions":[{"type":"Available","status":"True","lastTransitionTime":"$NOW","message":"Done applying 4.16.27"},
  {"type":"Failing","status":"False","lastTransitionTime":"$NOW"},
  {"type":"Progressing","status":"False","lastTransitionTime":"$NOW","message":"Cluster version is 4.16.27"},
  {"type":"RetrievedUpdates","status":"False","lastTransitionTime":"$NOW","reason":"NoChannel","message":"Air-gapped mock"}]}}
J
)" >/dev/null
k patch infrastructure cluster --subresource=status --type=merge -p '{"status":{"infrastructureName":"ocp-mock","platform":"None","platformStatus":{"type":"None"},"apiServerURL":"https://api.ocp.lab.local:6443","apiServerInternalURI":"https://api-int.ocp.lab.local:6443","controlPlaneTopology":"SingleReplica","infrastructureTopology":"SingleReplica","cpuPartitioning":"None","etcdDiscoveryDomain":""}}' >/dev/null
k patch node sno --subresource=status --type=merge -p "{\"status\":{\"capacity\":{\"cpu\":\"8\",\"memory\":\"20Gi\",\"pods\":\"250\"},\"allocatable\":{\"cpu\":\"7500m\",\"memory\":\"19Gi\",\"pods\":\"250\"},\"addresses\":[{\"type\":\"InternalIP\",\"address\":\"10.0.2.15\"},{\"type\":\"Hostname\",\"address\":\"fake-kubelet\"}],\"daemonEndpoints\":{\"kubeletEndpoint\":{\"Port\":10250}},\"conditions\":[{\"type\":\"Ready\",\"status\":\"True\",\"reason\":\"KubeletReady\",\"message\":\"kubelet is posting ready status\",\"lastHeartbeatTime\":\"$NOW\",\"lastTransitionTime\":\"$NOW\"}],\"nodeInfo\":{\"kubeletVersion\":\"v1.29.10+67d3387\",\"kubeProxyVersion\":\"v1.29.10+67d3387\",\"osImage\":\"Red Hat Enterprise Linux CoreOS 416.94.202412041402-0 (Plow)\",\"containerRuntimeVersion\":\"cri-o://1.29.10-3.rhaos4.16.git7b1ea3a.el9\",\"kernelVersion\":\"5.14.0-427.47.1.el9_4.x86_64\",\"operatingSystem\":\"linux\",\"architecture\":\"amd64\",\"machineID\":\"mock\",\"systemUUID\":\"mock\",\"bootID\":\"mock\"}}}" >/dev/null
for co in authentication baremetal cloud-controller-manager cloud-credential cluster-autoscaler config-operator console control-plane-machine-set csi-snapshot-controller dns etcd image-registry ingress insights kube-apiserver kube-controller-manager kube-scheduler kube-storage-version-migrator machine-api machine-approver machine-config marketplace monitoring network node-tuning openshift-apiserver openshift-controller-manager openshift-samples operator-lifecycle-manager operator-lifecycle-manager-catalog operator-lifecycle-manager-packageserver service-ca storage; do
  k create namespace openshift-$co --dry-run=client -o yaml | k apply -f - >/dev/null
  echo "{\"apiVersion\":\"config.openshift.io/v1\",\"kind\":\"ClusterOperator\",\"metadata\":{\"name\":\"$co\"},\"spec\":{}}" | k apply --server-side -f - >/dev/null
  k patch clusteroperator $co --subresource=status --type=merge -p "{\"status\":{\"versions\":[{\"name\":\"operator\",\"version\":\"4.16.27\"}],\"conditions\":[{\"type\":\"Available\",\"status\":\"True\",\"lastTransitionTime\":\"$NOW\"},{\"type\":\"Progressing\",\"status\":\"False\",\"lastTransitionTime\":\"$NOW\"},{\"type\":\"Degraded\",\"status\":\"False\",\"lastTransitionTime\":\"$NOW\"},{\"type\":\"Upgradeable\",\"status\":\"True\",\"lastTransitionTime\":\"$NOW\"}]}}" >/dev/null
done
k create namespace openshift-console-user-settings --dry-run=client -o yaml | k apply -f - >/dev/null
k create namespace openshift-console --dry-run=client -o yaml | k apply -f - >/dev/null
for t in not-ready unreachable; do k taint node sno node.kubernetes.io/$t- >/dev/null 2>&1 || true; done  # one by one: a missing taint fails the whole call
k apply -f "$M/workloads.yaml" >/dev/null
# admitted routes (no router in the mock)
for r in $(k get routes.route.openshift.io -n demo-shop -o jsonpath="{.items[*].metadata.name}"); do
  h=$(k get routes.route.openshift.io -n demo-shop $r -o jsonpath="{.spec.host}")
  k patch routes.route.openshift.io -n demo-shop $r --subresource=status --type=merge -p "{\"status\":{\"ingress\":[{\"host\":\"$h\",\"routerName\":\"default\",\"routerCanonicalHostname\":\"router-default.apps.ocp.lab.local\",\"wildcardPolicy\":\"None\",\"conditions\":[{\"type\":\"Admitted\",\"status\":\"True\",\"lastTransitionTime\":\"$NOW\"}]}]}}" >/dev/null
done
echo "seeded: $(k get clusterversion version -o jsonpath='{.status.desired.version}') / server $(k version -o json | python3 -c 'import json,sys;print(json.load(sys.stdin)["serverVersion"]["gitVersion"])')"
