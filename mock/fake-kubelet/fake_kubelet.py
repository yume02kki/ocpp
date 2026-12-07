#!/usr/bin/env python3
"""Fake kubelet for the mock console.

- Marks pods bound to node `sno` as Running (or CrashLoopBackOff if the pod has
  annotation mock.qol/state=crashloop), finalizes terminating pods.
- Serves /containerLogs/... on :10250 (TLS) so `oc logs` / console log streaming works.
"""
import json, os, random, ssl, threading, time, urllib.request, datetime
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

API = os.environ.get("API", "https://kube-apiserver:6443")
TOKEN = open("/pki/admin.token").read().strip()
CTX = ssl.create_default_context(cafile="/pki/ca.crt")
NODE = "sno"

def api(method, path, body=None, ctype="application/merge-patch+json"):
    req = urllib.request.Request(API + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": ctype})
    with urllib.request.urlopen(req, context=CTX, timeout=15) as r:
        return json.loads(r.read() or b"{}")

def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def reconcile():
    pods = api("GET", f"/api/v1/pods?fieldSelector=spec.nodeName%3D{NODE}")["items"]
    for i, p in enumerate(pods):
        md, ns, name = p["metadata"], p["metadata"]["namespace"], p["metadata"]["name"]
        path = f"/api/v1/namespaces/{ns}/pods/{name}"
        if md.get("deletionTimestamp"):
            try: api("DELETE", path, {"gracePeriodSeconds": 0}, "application/json")
            except Exception: pass
            continue
        crash = md.get("annotations", {}).get("mock.qol/state") == "crashloop"
        st = p.get("status", {})
        if st.get("phase") == "Running" and not crash:
            continue
        started = st.get("startTime") or now()
        restarts = (st.get("containerStatuses") or [{}])[0].get("restartCount", 0)
        cs = []
        for c in p["spec"]["containers"]:
            if crash:
                state = {"waiting": {"reason": "CrashLoopBackOff",
                         "message": f"back-off 5m0s restarting failed container={c['name']} pod={name}"}}
            else:
                state = {"running": {"startedAt": started}}
            cs.append({"name": c["name"], "image": c["image"], "imageID": c["image"] + "@sha256:" + "0" * 64,
                       "containerID": "cri-o://" + format(random.getrandbits(256), "064x"),
                       "ready": not crash, "started": not crash, "restartCount": restarts + (1 if crash else 0),
                       "state": state,
                       **({"lastState": {"terminated": {"exitCode": 1, "reason": "Error", "finishedAt": now()}}} if crash else {})})
        ready = "False" if crash else "True"
        status = {"phase": "Running", "hostIP": "10.0.2.15", "podIP": f"10.128.0.{10 + (hash(name) % 240)}",
                  "podIPs": [{"ip": f"10.128.0.{10 + (hash(name) % 240)}"}], "startTime": started, "qosClass": "BestEffort",
                  "conditions": [{"type": t, "status": "True" if t in ("Initialized", "PodScheduled") else ready,
                                  "lastTransitionTime": started} for t in ("Initialized", "Ready", "ContainersReady", "PodScheduled")],
                  "containerStatuses": cs}
        try: api("PATCH", path + "/status", {"status": status})
        except Exception as e: print("status patch failed", name, e, flush=True)

def sync_projects():
    """Mirror Namespaces into the mock project.openshift.io Projects CRD."""
    nss = {n["metadata"]["name"]: n for n in api("GET", "/api/v1/namespaces")["items"]}
    prs = {p["metadata"]["name"] for p in api("GET", "/apis/project.openshift.io/v1/projects")["items"]}
    for name, n in nss.items():
        if name in prs:
            continue
        api("POST", "/apis/project.openshift.io/v1/projects",
            {"apiVersion": "project.openshift.io/v1", "kind": "Project",
             "metadata": {"name": name, "labels": n["metadata"].get("labels", {}),
                          "annotations": {"openshift.io/requester": "kube:admin"}},
             "spec": {"finalizers": ["kubernetes"]}}, "application/json")
        api("PATCH", f"/apis/project.openshift.io/v1/projects/{name}/status", {"status": {"phase": "Active"}})
    for name in prs - set(nss):
        api("DELETE", f"/apis/project.openshift.io/v1/projects/{name}")

def loop():
    while True:
        try: sync_projects()
        except Exception as e: print("project sync error:", e, flush=True)
        try: reconcile()
        except Exception as e: print("reconcile error:", e, flush=True)
        time.sleep(2 if os.environ.get("FAST") else 1.5)

MSGS = ["GET /healthz 200 0.4ms", "GET /api/v1/items?page={n} 200 {ms}ms", "POST /api/v1/orders 201 {ms}ms",
        "cache hit ratio=0.{n}", "processed batch id={hex} records={n}", "connected to db pool size=10",
        "WARN slow query took {ms}ms", "ERROR upstream timeout after 3000ms retrying", "reconciling config generation={n}"]

def line(pod, container, ts):
    m = random.choice(MSGS).format(n=random.randint(1, 999), ms=random.randint(1, 900), hex=format(random.getrandbits(32), "08x"))
    lvl = "ERROR" if m.startswith("ERROR") else "WARN " if m.startswith("WARN") else "INFO "
    m = m.split(" ", 1)[1] if m.startswith(("ERROR", "WARN")) else m
    body = f"{lvl} [{container}] {m}"
    stamp = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")
    return (f"{stamp} {body}\n" if ts else f"{body}\n").encode()

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query); parts = u.path.strip("/").split("/")
        if parts[0] == "healthz":
            self.send_response(200); self.send_header("Content-Length", "2"); self.end_headers(); self.wfile.write(b"ok"); return
        if parts[0] != "containerLogs" or len(parts) < 4:
            self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
        _, ns, pod, container = parts[:4]
        ts = q.get("timestamps", ["false"])[0] == "true"
        follow = q.get("follow", ["false"])[0] == "true"
        tail = int(q.get("tailLines", ["40"])[0] or 40)
        self.send_response(200); self.send_header("Content-Type", "text/plain")
        self.send_header("Transfer-Encoding", "chunked"); self.end_headers()
        def chunk(b):
            self.wfile.write(b"%x\r\n%s\r\n" % (len(b), b)); self.wfile.flush()
        try:
            chunk(b"".join(line(pod, container, ts) for _ in range(min(tail, 200))))
            while follow:
                time.sleep(random.uniform(0.4, 2.0)); chunk(line(pod, container, ts))
            self.wfile.write(b"0\r\n\r\n")
        except (BrokenPipeError, ConnectionResetError):
            pass

if __name__ == "__main__":
    threading.Thread(target=loop, daemon=True).start()
    srv = ThreadingHTTPServer(("0.0.0.0", 10250), H)
    sctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); sctx.load_cert_chain("/pki/kubelet.crt", "/pki/kubelet.key")
    srv.socket = sctx.wrap_socket(srv.socket, server_side=True)
    print("fake kubelet up", flush=True); srv.serve_forever()
