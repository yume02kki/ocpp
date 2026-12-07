"""Playwright (pytest) fixtures: one Chromium with the extension loaded unpacked, shared by
all tests; every test gets a fresh tab and fails on any page error from the extension.

Env: QOL_BASE (console URL), QOL_EXT (extension dir, default /ext), QOL_THEME (light|dark),
QOL_OUT (screenshot dir, default /out)."""
import hashlib, os, re, tempfile, time

import pytest
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QOL_BASE", "http://localhost:9000").rstrip("/")
EXT = os.path.abspath(os.environ.get("QOL_EXT", "/ext"))
THEME = os.environ.get("QOL_THEME", "light")
OUT = os.environ.get("QOL_OUT", "/out")
NS = "demo-shop"
WORKLOADS = ["storefront-frontend", "payment-gateway-settlement-reconciliation-worker-eu-west",
             "inventory-sync-cronless-batch-processor", "postgres-db"]
BASELINE = {"storefront-frontend": ("deployments", 3), "payment-gateway-settlement-reconciliation-worker-eu-west": ("deployments", 2),
            "inventory-sync-cronless-batch-processor": ("deployments", 1), "postgres-db": ("statefulsets", 1)}


def extension_id(path):
    # Chrome derives an unpacked extension's id from its absolute path: sha256, first 16 bytes, hex digits 0-f -> a-p
    return "".join(chr(ord("a") + int(c, 16)) for c in hashlib.sha256(path.encode()).hexdigest()[:32])


@pytest.fixture(scope="session")
def ctx():
    with sync_playwright() as p:
        c = p.chromium.launch_persistent_context(
            tempfile.mkdtemp(prefix="qol-pw-"), executable_path="/usr/bin/chromium", headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}",
                  "--disable-features=DisableLoadExtensionCommandLineSwitch"],
            viewport={"width": 1600, "height": 1000}, color_scheme=THEME,
            permissions=["clipboard-read", "clipboard-write"])
        c.set_default_timeout(15000)
        pg = c.new_page()
        pg.goto(BASE + "/"); pg.wait_for_timeout(5000)  # first load: console session
        pg.close()
        yield c
        c.close()


@pytest.fixture
def page(ctx, request):
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and re.search(r"qol|chrome-extension", m.text, re.I) and errors.append(m.text))
    pg.qol_errors = errors
    yield pg
    if request.node.rep_call.failed if hasattr(request.node, "rep_call") else False:
        os.makedirs(OUT, exist_ok=True)
        pg.screenshot(path=f"{OUT}/pw-{THEME}-FAIL-{request.node.name}.png")
    # every test must leave the cluster as it found it: catch (and undo) stray scale-downs
    drift = []
    try:
        if pg.url.startswith(BASE):
            for name, (kind, want) in BASELINE.items():
                path = f"/apis/apps/v1/namespaces/{NS}/{kind}/{name}"
                d = k8s(pg, path)
                ann = (d.get("metadata", {}).get("annotations") or {})
                if d.get("spec", {}).get("replicas") != want or "qol.ocp/paused-replicas" in ann:
                    drift.append(f"{name}={d.get('spec', {}).get('replicas')}")
                    k8s(pg, path, "PATCH", {"metadata": {"annotations": {"qol.ocp/paused-replicas": None}}, "spec": {"replicas": want}})
    except Exception as e:  # page already gone etc.
        pass
    pg.close()
    assert not errors, f"page errors from the extension: {errors[:3]}"
    assert not drift, f"test left workloads changed (restored): {drift}"


@pytest.fixture
def popup(ctx):
    pg = ctx.new_page()
    pg.set_viewport_size({"width": 340, "height": 900})
    pg.goto(f"chrome-extension://{extension_id(EXT)}/popup.html")
    pg.wait_for_selector("#opts input")
    yield pg
    pg.close()


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    rep = (yield).get_result()
    setattr(item, "rep_" + rep.when, rep)


# ── helpers shared by the tests ──────────────────────────────────────────────
def shot(pg, name):
    os.makedirs(OUT, exist_ok=True)
    pg.bring_to_front(); pg.wait_for_timeout(300)  # background tabs don't paint
    pg.screenshot(path=f"{OUT}/pw-{THEME}-{name}.png")


def topo(pg, query=""):
    pg.goto(f"{BASE}/topology/ns/{NS}?view=graph{query}")
    pg.wait_for_function("document.querySelectorAll('g[data-kind=node] > g[data-test-id]').length >= 4", timeout=25000)
    pg.wait_for_timeout(1200)
    fit = pg.locator("#fit-to-screen, [data-test-id=fit-to-screen]")
    (fit.first if fit.count() else pg.locator(".pf-topology-control-bar button").nth(2)).click()
    pg.wait_for_timeout(900)


def node(pg, name):
    return pg.locator(f'g[data-kind="node"] > g[data-test-id="{name}"] g[data-test-id="base-node-handler"]').first


def click_node(pg, name):
    node(pg, name).click()
    pg.wait_for_selector(f'[data-qol=topo-workload][title$=" {name}"]', state="attached", timeout=8000)
    pg.wait_for_timeout(600)  # side panel slides in


def k8s(pg, path, method="GET", body=None):
    return pg.evaluate("""async ([p, m, b]) => { const r = await fetch('/api/kubernetes' + p, { method: m, credentials: 'include',
        headers: { 'Content-Type': m === 'PATCH' ? 'application/merge-patch+json' : 'application/json',
                   'X-CSRFToken': (document.cookie.match(/csrf-token=([^;]+)/) || [])[1] || '' }, body: b ? JSON.stringify(b) : undefined });
        return r.json(); }""", [path, method, body])


def rects_overlap(a, b, pad=0):
    return a["x"] < b["x"] + b["width"] - pad and b["x"] < a["x"] + a["width"] - pad and a["y"] < b["y"] + b["height"] - pad and b["y"] < a["y"] + a["height"] - pad
