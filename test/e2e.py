#!/usr/bin/env python3
"""End-to-end test of the QOL extension in real Chrome (Chromium) against the mock console.

Usage (inside qol-ff-test container): python3 e2e.py <console-url> <extension-dir> <out-dir>
Each check prints PASS/FAIL; screenshots go to <out-dir>.
"""
import json, sys, time, traceback
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service

BASE, EXT, OUT = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
THEME = sys.argv[4] if len(sys.argv) > 4 else "light"
NS = "demo-shop"
results = []

o = Options()
for a in ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--window-size=1600,1000", f"--load-extension={EXT}",
          f"--disable-extensions-except={EXT}", "--disable-features=DisableLoadExtensionCommandLineSwitch"]:
    o.add_argument(a)
# "System default" theme: the console follows the OS preference, which we set here.
if THEME == "dark": o.add_argument("--force-dark-mode")
o.binary_location = "/usr/bin/chromium"
d = webdriver.Chrome(options=o, service=Service("/usr/bin/chromedriver")); d.set_window_size(1600, 1000)
d.execute_cdp_cmd("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": THEME}]})

def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(f"{'PASS' if cond else 'FAIL'}  {name}{('  — ' + str(detail)) if detail else ''}", flush=True)

def shot(n): d.save_screenshot(f"{OUT}/{THEME}-{n}.png")
CONTRAST_JS = """
const lum = c => { const [r,g,b] = c.map(v => { v /= 255; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4); }); return .2126*r+.7152*g+.0722*b; };
const parse = s => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { c: p.slice(0,3), a: p.length > 3 ? p[3] : 1 }; };
const bgOf = el => { let layers = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const b = parse(getComputedStyle(n).backgroundColor); if (b && b.a > 0) { layers.push(b); if (b.a >= 1) break; } }
  let c = [255,255,255]; if (!layers.length || layers[layers.length-1].a < 1) c = document.documentElement.classList.contains('pf-v5-theme-dark') ? [27,29,33] : [255,255,255];
  for (const l of layers.reverse()) c = c.map((v,i) => v*(1-l.a) + l.c[i]*l.a); return c; };
const bad = [];
for (const el of document.querySelectorAll(arguments[0])) {
  if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
  if (!el.textContent.trim() || el.closest('[disabled]')) continue;
  const fg = parse(getComputedStyle(el).color); const bg = bgOf(el); if (!fg) continue;
  const f = fg.c.map((v,i) => v*fg.a + bg[i]*(1-fg.a)); const L1 = lum(f), L2 = lum(bg);
  const ratio = (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
  if (ratio < 4.5) bad.push(el.className + ' "' + el.textContent.trim().slice(0,30) + '" ' + ratio.toFixed(2));
}
return bad;"""
def contrast(sel): return d.execute_script(CONTRAST_JS, sel)
def css(sel): return d.find_elements(By.CSS_SELECTOR, sel)
def wait(fn, timeout=12, step=0.25):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception:
            pass
        time.sleep(step)
    return None
def k8s(path):
    """GET through the console proxy from the page (same auth as the extension)."""
    return d.execute_async_script(
        "const cb=arguments[arguments.length-1]; fetch('/api/kubernetes'+arguments[0],{credentials:'include'})"
        ".then(r=>r.json()).then(cb, e=>cb({error:String(e)}))", path)
def replicas(dep): return k8s(f"/apis/apps/v1/namespaces/{NS}/deployments/{dep}").get("spec", {}).get("replicas")
page_errors = []
def collect_errors():
    try: page_errors.extend(d.execute_script("const e=window.__qolErrs||[]; window.__qolErrs=[]; return e") or [])
    except Exception: pass
def go(path):
    collect_errors()
    d.get(BASE + path)
    wait(lambda: d.execute_script("return document.documentElement.dataset.ocpQol") == "ready", 15)
    d.execute_script("""if(!window.__qolHook){window.__qolHook=1;window.__qolErrs=[];
      const keep=m=>{m=String(m); if(/qol|chrome-extension/i.test(m)) window.__qolErrs.push(m)};
      addEventListener('error',e=>keep((e.message||'')+' @'+(e.filename||'')+':'+e.lineno));
      addEventListener('unhandledrejection',e=>keep(e.reason&&e.reason.stack||e.reason));}""")
    time.sleep(1.5)
def row_of(pod_prefix):
    for tr in css('tr[data-test-rows="resource-row"]'):
        a = tr.find_elements(By.CSS_SELECTOR, "td a.co-resource-item__resource-name")
        if a and a[0].text.startswith(pod_prefix): return tr
    return None
def click(elm):
    d.execute_script("arguments[0].scrollIntoView({block:'center'})", elm); time.sleep(0.2); elm.click()
def open_kebab(tr):
    click(tr.find_element(By.CSS_SELECTOR, '[data-test-id="kebab-button"]'))
    return wait(lambda: tr.find_element(By.CSS_SELECTOR, '[data-test-id="action-items"] ul[role=menu]'), 5)
def confirm_modal():
    b = wait(lambda: css("[data-qol=modal-confirm]"), 5); b[0].click(); time.sleep(0.5)

try:
    # ── load ──────────────────────────────────────────────────────────────────
    d.get(BASE + "/"); time.sleep(6)                       # first load lands on Projects (fresh profile)
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    wait(lambda: len(css('tr[data-test-rows="resource-row"]')) >= 7, 15)
    check("extension injected into console", d.execute_script("return document.documentElement.dataset.ocpQol") == "ready")
    is_dark = d.execute_script("return document.documentElement.classList.contains('pf-v5-theme-dark')")
    check(f"console is in {THEME} theme", is_dark == (THEME == "dark"), is_dark)
    time.sleep(1); shot("01-pods-list")

    rows = css('tr[data-test-rows="resource-row"]')
    check("checkbox on every pod row", len(css("input.qol-select")) == len(rows), f"{len(css('input.qol-select'))}/{len(rows)}")
    check("select-all checkbox in Name header", len(css("th[data-label=Name] input.qol-select-all")) == 1)
    check("copy-name button on every row", len(css("button.qol-copy")) >= len(rows))
    crash = row_of("inventory-sync")
    check("CrashLoopBackOff row highlighted", crash and crash.get_attribute("data-qol-state") == "bad")
    check("restart count highlighted", len(css("td#restarts[data-qol-restarts]")) >= 1)
    check("Project logs + Find buttons in toolbar", len(css("[data-qol=ns-logs]")) == 1 and len(css("[data-qol=open-find]")) == 1)

    # full names: every name link shows its full text (no clipping)
    clipped = d.execute_script("""return [...document.querySelectorAll('td a.co-resource-item__resource-name')]
        .filter(a => a.scrollWidth > a.clientWidth + 1 || getComputedStyle(a).textOverflow === 'ellipsis').map(a => a.textContent)""")
    check("no pod/owner name is clipped or ellipsized", not clipped, clipped)
    spill = d.execute_script("""return [...document.querySelectorAll('tr[data-test-rows=resource-row] > td')]
        .filter(td => { const r = td.getBoundingClientRect(); return [...td.querySelectorAll('a, [data-test=status-text]')].some(x => x.getBoundingClientRect().right > r.right + 1); })
        .map(td => td.id + ':' + td.textContent.slice(0, 40))""")
    check("default: no cell content spills into the next column", not spill, spill[:4])
    mid_breaks = d.execute_script("""return [...document.querySelectorAll('td#name a.co-resource-item__resource-name')].filter(a => {
        const rng = document.createRange(); rng.selectNodeContents(a); const rects=[...rng.getClientRects()];
        return rects.length > 1 && a.textContent.split('-').some(tok => tok.length > 3 && false); }).length""")

    # single-line option
    d.execute_script("document.dispatchEvent(new CustomEvent('ocp-qol-settings',{detail:JSON.stringify({fullNames:true,singleLineNames:true,findOverlay:true,highlightRows:true,copyButtons:true,selection:true})}))")
    time.sleep(1); shot("02-single-line-names")
    one_line = d.execute_script("""return [...document.querySelectorAll('td#name a.co-resource-item__resource-name')]
        .every(a => a.getClientRects().length === 1 && a.getBoundingClientRect().height < 30)""")
    check("single-line option keeps each pod name on one line", one_line)
    overlap = d.execute_script("""return [...document.querySelectorAll('tr[data-test-rows=resource-row] > td')]
        .filter(td => { const r = td.getBoundingClientRect(); return [...td.querySelectorAll('a, [data-test=status-text]')].some(x => x.getBoundingClientRect().right > r.right + 1); })
        .map(td => td.id + ':' + td.textContent.slice(0, 40))""")
    check("single-line: no cell content spills into the next column", not overlap, overlap[:4])
    d.execute_script("document.dispatchEvent(new CustomEvent('ocp-qol-settings',{detail:JSON.stringify({fullNames:true,singleLineNames:false,findOverlay:true,highlightRows:true,copyButtons:true,selection:true})}))")
    time.sleep(0.5)

    # ── Ctrl+F find overlay ───────────────────────────────────────────────────
    d.find_element(By.CSS_SELECTOR, ".co-m-pane__heading").click()
    ActionChains(d).key_down(Keys.CONTROL).send_keys("f").key_up(Keys.CONTROL).perform()
    check("Ctrl+F opens QOL find overlay", wait(lambda: css("[data-qol=find]"), 5))
    css("[data-qol=find-input]")[0].send_keys("payment")
    wait(lambda: len(css("[data-qol=find-item]")) == 2, 5)
    items = css("[data-qol=find-item]")
    check("find matches both payment pods (via API)", len(items) == 2, [i.text for i in items])
    shot("03-find-overlay")
    low = contrast(".qol-find__name, .qol-find__info, .qol-find__st, .qol-find__input")
    check("find overlay text meets 4.5:1 contrast", not low, low[:5])
    css("[data-qol=find-input]")[0].send_keys(Keys.SHIFT, Keys.ENTER)
    time.sleep(1.5)
    flt = css('[data-test-id="item-filter"]')[0].get_attribute("value")
    vis = [r for r in css('tr[data-test-rows="resource-row"]')]
    check("Shift+Enter applies query to console's table filter", flt == "payment" and len(vis) == 2, f"filter={flt!r} rows={len(vis)}")
    # second Ctrl+F closes overlay (native find takes over)
    ActionChains(d).key_down(Keys.CONTROL).send_keys("f").key_up(Keys.CONTROL).perform(); time.sleep(0.5)
    ActionChains(d).key_down(Keys.CONTROL).send_keys("f").key_up(Keys.CONTROL).perform(); time.sleep(0.5)
    check("Ctrl+F twice closes overlay (falls back to browser find)", not css("[data-qol=find]"))
    # Enter opens the pod
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    wait(lambda: len(css('tr[data-test-rows="resource-row"]')) >= 7, 15)
    d.find_element(By.CSS_SELECTOR, ".co-m-pane__heading").click()
    ActionChains(d).key_down(Keys.CONTROL).send_keys("f").key_up(Keys.CONTROL).perform()
    inp = wait(lambda: css("[data-qol=find-input]"), 5)[0]
    for ch in "postgres": inp.send_keys(ch)
    wait(lambda: len(css("[data-qol=find-item]")) == 1, 5); inp.send_keys(Keys.ENTER)
    check("Enter in find opens the resource", wait(lambda: d.current_url.endswith(f"/k8s/ns/{NS}/pods/postgres-db-0"), 8), d.current_url)

    # ── pod details page: hotbar in page mode + Actions menu ──────────────────
    time.sleep(2)
    hb = wait(lambda: css("[data-qol=hotbar]"), 6)
    check("pod details page shows hotbar for that pod", hb)
    wl = wait(lambda: "StatefulSet postgres-db" in css("[data-qol=hotbar-workloads]")[0].text and css("[data-qol=hotbar-workloads]")[0].text, 8)
    check("hotbar resolves owning workload (StatefulSet)", wl, wl)
    cms = [c.text for c in css("[data-qol=hotbar-cm]")]
    check("hotbar shows pod's ConfigMap (projected volume)", cms == ["postgres-init-scripts"], cms)
    check("copy button next to page title", len(css(".qol-copy--title")) == 1)
    shot("04-pod-details-hotbar")
    css('[data-test-id="actions-menu-button"]')[0].click()
    wait(lambda: css("[data-qol=menu-configmap]"), 6)
    labels = [e.text for e in css('[data-test-id="action-items"] .pf-v5-c-menu__item-text')]
    check("details Actions menu gets QOL items + ConfigMap shortcut", "ConfigMap: postgres-init-scripts" in labels and "Combined logs (workload)" in labels, labels)
    shot("05-pod-details-actions-menu")
    css("[data-qol=menu-configmap]")[0].click()
    check("ConfigMap shortcut navigates to the ConfigMap",
          wait(lambda: d.current_url.endswith(f"/k8s/ns/{NS}/configmaps/postgres-init-scripts"), 8), d.current_url)
    time.sleep(2); shot("06-configmap-page")

    # ── row kebab: ConfigMaps (env + envFrom across containers) + combined logs ─
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    wait(lambda: row_of("payment-gateway"), 15)
    menu = open_kebab(row_of("payment-gateway"))
    wait(lambda: css("[data-qol=menu-configmap]"), 6)
    cm_labels = sorted(e.text for e in css("[data-qol=menu-configmap]"))
    check("pod kebab lists all referenced ConfigMaps", cm_labels == ["ConfigMap: payment-gateway-settlement-reconciliation-config", "ConfigMap: shared-logging-config"], cm_labels)
    shot("07-pod-kebab-menu")
    time.sleep(0.5)
    off = d.execute_script("""const m=document.querySelector('[data-test-id=action-items]').closest('.pf-v5-c-menu').getBoundingClientRect(); return [m.right, innerWidth - (innerWidth - document.documentElement.clientWidth)]""")
    check("kebab menu with QOL items stays inside the viewport", off[0] <= off[1] + 1, off)
    css("[data-qol=menu-combined-logs]")[0].click()
    panel = wait(lambda: css("[data-qol=logs-panel]"), 6)
    check("combined logs panel opens from kebab", panel)
    wait(lambda: len(css(".qol-logs__line")) > 20, 15)
    srcs = set(d.execute_script("return [...document.querySelectorAll('.qol-logs__src')].map(s=>s.textContent)"))
    pods_in_stream = {s.split("/")[0] for s in srcs}
    check("log stream merges both pods", len(pods_in_stream) == 2, sorted(srcs))
    check("multi-container pod lines tagged with container", any(s.endswith("/worker") for s in srcs) and any(s.endswith("/metrics-sidecar") for s in srcs), sorted(srcs))
    n1 = len(css(".qol-logs__line")); time.sleep(4); n2 = len(css(".qol-logs__line"))
    check("logs keep streaming (follow)", n2 > n1, f"{n1} → {n2}")
    check("status shows live streams", wait(lambda: "4/4 streams live" in css("[data-qol=logs-status]")[0].text, 5), css("[data-qol=logs-status]")[0].text)
    shot("08-combined-logs")
    low = contrast(".qol-logs__msg, .qol-logs__title, .qol-logs__toggle, .qol-btn--dark, .qol-logs__chip")
    check("logs panel text meets 4.5:1 contrast", not low, low[:5])
    css("[data-qol=logs-filter]")[0].send_keys("ERROR"); time.sleep(0.5)
    shown = d.execute_script("return [...document.querySelectorAll('.qol-logs__line:not(.is-filtered):not(.is-muted)')].map(l=>l.textContent)")
    check("log filter shows only matching lines", shown and all("ERROR" in s for s in shown), f"{len(shown)} shown")
    shot("09-combined-logs-filtered")
    css("[data-qol=logs-filter]")[0].clear(); css("[data-qol=logs-filter]")[0].send_keys(" "); css("[data-qol=logs-filter]")[0].clear()
    chip = css(".qol-logs__chip")[0]; muted_pod = chip.get_attribute("data-pod"); chip.click(); time.sleep(0.3)
    vis_pods = set(d.execute_script("return [...document.querySelectorAll('.qol-logs__line:not(.is-filtered):not(.is-muted)')].map(l=>l.dataset.pod)"))
    check("clicking a pod chip hides that pod's lines", muted_pod not in vis_pods and vis_pods, f"muted {muted_pod}")
    d.find_element(By.TAG_NAME, "body").send_keys(Keys.ESCAPE); time.sleep(0.5)
    check("Esc closes logs panel", not css("[data-qol=logs-panel]"))

    # ── selection hotbar: scale N, scale 0, restart ───────────────────────────
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    wait(lambda: row_of("storefront-frontend"), 15)
    click(row_of("storefront-frontend").find_element(By.CSS_SELECTOR, "input.qol-select"))
    hb = wait(lambda: css("[data-qol=hotbar]"), 5)
    check("selecting a pod shows hotbar", hb)
    wl = wait(lambda: "Deployment storefront-frontend (3 replicas)" in css("[data-qol=hotbar-workloads]")[0].text, 8)
    check("hotbar shows owning Deployment + replica count", wl, css("[data-qol=hotbar-workloads]")[0].text)
    check("selected row highlighted (survives React re-render)", wait(lambda: row_of("storefront-frontend").get_attribute("data-qol-selected") == "1", 5))
    shot("10-selection-hotbar")
    wait(lambda: css("[data-qol=hotbar-cm]"), 5)
    low = contrast(".qol-hotbar .qol-btn:not(:disabled), .qol-hotbar__summary strong, .qol-hotbar__wl, .qol-chip, .qol-hotbar__scale, .qol-hotbar__cmlabel, td#name a.co-resource-item__resource-name")
    check("hotbar + selected row text meets 4.5:1 contrast", not low, low[:5])

    n = css("[data-qol=scale-count]")[0]; n.clear(); n.send_keys("2")
    css("[data-qol=scale-set]")[0].click(); shot("11-scale-confirm")
    low = contrast(".qol-modal__title, .qol-modal__body, .qol-modal .qol-btn")
    check("confirm dialog text meets 4.5:1 contrast", not low, low[:5])
    confirm_modal()
    check("hotbar 'Scale to N' sets replicas=2", wait(lambda: replicas("storefront-frontend") == 2, 8), replicas("storefront-frontend"))
    check("pods follow the new scale",
          wait(lambda: len([p for p in k8s(f"/api/v1/namespaces/{NS}/pods?labelSelector=app%3Dstorefront-frontend")["items"] if not p["metadata"].get("deletionTimestamp")]) == 2, 15))

    # re-select a surviving pod (the selected one may have been removed)
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    for cb in css("input.qol-select:checked"): click(cb)
    wait(lambda: row_of("storefront-frontend"), 10)
    click(row_of("storefront-frontend").find_element(By.CSS_SELECTOR, "input.qol-select"))
    wait(lambda: "Deployment storefront-frontend" in css("[data-qol=hotbar-workloads]")[0].text, 8)
    css("[data-qol=scale-zero]")[0].click(); confirm_modal()
    check("hotbar 'Scale to 0' sets replicas=0", wait(lambda: replicas("storefront-frontend") == 0, 8), replicas("storefront-frontend"))
    check("selection cleared after scale to 0", wait(lambda: not css("[data-qol=hotbar]"), 5))

    # restart rollout of the payment Deployment via hotbar
    before = k8s(f"/apis/apps/v1/namespaces/{NS}/deployments/payment-gateway-settlement-reconciliation-worker-eu-west")
    old_ann = (before["spec"]["template"]["metadata"].get("annotations") or {}).get("kubectl.kubernetes.io/restartedAt")
    click(row_of("payment-gateway").find_element(By.CSS_SELECTOR, "input.qol-select"))
    wait(lambda: "Deployment payment-gateway" in css("[data-qol=hotbar-workloads]")[0].text, 8)
    css("[data-qol=restart]")[0].click(); shot("12-restart-confirm"); confirm_modal()
    def restarted():
        dep = k8s(f"/apis/apps/v1/namespaces/{NS}/deployments/payment-gateway-settlement-reconciliation-worker-eu-west")
        a = (dep["spec"]["template"]["metadata"].get("annotations") or {}).get("kubectl.kubernetes.io/restartedAt")
        return a and a != old_ann and a
    check("hotbar 'Restart rollout' patches restartedAt", wait(restarted, 8), restarted())
    check("success toast shown", wait(lambda: any("restarted rollout" in t.text for t in css(".qol-toast")), 5))
    shot("13-restart-toast")
    css("[data-qol=clear-selection]")[0].click()

    # select-all honours the name filter
    f = css('[data-test-id="item-filter"]')[0]; f.send_keys("payment"); time.sleep(1)
    expected = len([p for p in k8s(f"/api/v1/namespaces/{NS}/pods")["items"] if "payment" in p["metadata"]["name"] and not p["metadata"].get("deletionTimestamp")])
    css("input.qol-select-all")[0].click()
    check(f"select-all selects every pod matching the filter ({expected} live)", wait(lambda: css("[data-qol=hotbar-summary]") and f"{expected} pods selected" in css("[data-qol=hotbar-summary]")[0].text, 8),
          css("[data-qol=hotbar-summary]")[0].text if css("[data-qol=hotbar-summary]") else None)
    css("[data-qol=clear-selection]")[0].click()

    # ── deployments list: workload kebab 'Scale to…' restores replicas ────────
    go(f"/k8s/ns/{NS}/deployments")
    wait(lambda: row_of("storefront-frontend"), 15)
    open_kebab(row_of("storefront-frontend"))
    wait(lambda: css("[data-qol=menu-scale]"), 5)
    shot("14-deployment-kebab")
    css("[data-qol=menu-scale]")[0].click()
    inp = wait(lambda: css(".qol-modal input"), 5)[0]; inp.clear(); inp.send_keys("3"); confirm_modal()
    check("deployment kebab 'Scale to…' restores replicas=3", wait(lambda: replicas("storefront-frontend") == 3, 8), replicas("storefront-frontend"))

    # ── Alt+Shift+L: project-wide logs ────────────────────────────────────────
    go(f"/k8s/ns/{NS}/core~v1~Pod")
    wait(lambda: len(css('tr[data-test-rows="resource-row"]')) >= 5, 15)
    d.find_element(By.CSS_SELECTOR, ".co-m-pane__heading").click()
    ActionChains(d).key_down(Keys.ALT).key_down(Keys.SHIFT).send_keys("l").key_up(Keys.SHIFT).key_up(Keys.ALT).perform()
    wait(lambda: len(css(".qol-logs__chip")) >= 6, 15); time.sleep(3)
    pods = set(d.execute_script("return [...document.querySelectorAll('.qol-logs__line')].map(l=>l.dataset.pod)"))
    check("Alt+Shift+L streams every running pod in the project", len(pods) >= 6, f"{len(pods)} pods in stream")
    shot("15-project-logs")

    # ── topology (graph view) ─────────────────────────────────────────────────
    def fit():
        # application groups make the graph bigger than the viewport: fit it so every node is reachable
        b = css('#fit-to-screen, [data-test-id="fit-to-screen"]') or css(".pf-topology-control-bar button")[2:3]
        if b: b[0].click(); time.sleep(1.2)
    def topo():
        go(f"/topology/ns/{NS}?view=graph")
        wait(lambda: len(css('g[data-kind="node"][data-type="workload"]')) >= 4, 20); time.sleep(2); fit()
    def node_named(name):
        return d.find_element(By.CSS_SELECTOR, f'g[data-kind="node"] > g[data-test-id="{name}"]')
    def click_node(name):
        for b in css('[data-test-id="sidebar-close-button"]'):
            b.click(); time.sleep(1)
        circ = node_named(name).find_element(By.CSS_SELECTOR, 'g[data-test-id="base-node-handler"]')
        ActionChains(d).move_to_element(circ).click().perform()
        return wait(lambda: css('[data-test="topology-sidepane"] [data-qol=topo-card] [data-qol=topo-workload]'), 12)
    topo()
    LABELS_JS = """return [...document.querySelectorAll('g[data-kind=node] > g[data-test-id]')].map(g => [g.getAttribute('data-test-id'),
        (g.querySelector('g.pf-topology__node__label > text') || {}).textContent])"""
    labels = d.execute_script(LABELS_JS)
    check("graph node labels show full names (no …)", labels and all(a == b for a, b in labels), labels)
    PILL_JS = """const l = document.querySelector('g[data-test-id="payment-gateway-settlement-reconciliation-worker-eu-west"] g.pf-topology__node__label');
        const t = l.querySelector(':scope > text').getBBox(), r = l.querySelector(':scope > rect').getBBox(), a = l.querySelector('.pf-topology__node__action-icon rect').getBBox();
        return [t.x >= r.x, t.x + t.width <= a.x + 1, t.y >= r.y - 1, t.y + t.height <= r.y + r.height + 1, a.x + a.width <= r.x + r.width + 1]"""
    pill = d.execute_script(PILL_JS)
    check("long label wraps inside its pill (text + kebab inside)", pill == [True] * 5, pill)
    OVERLAP_JS = """const ls = [...document.querySelectorAll('g.pf-topology__node__label > rect.pf-topology__node__label__background')].map(r => r.getBoundingClientRect());
        const hits = []; for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const a = ls[i], b = ls[j];
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hits.push([i, j]); } return hits"""
    check("no two node labels overlap", not d.execute_script(OVERLAP_JS), d.execute_script(OVERLAP_JS))
    # force a collision: drop postgres-db right on top of inventory-sync (same application group), then see it get pushed away
    MOVE_JS = """const g = document.querySelector('g[data-kind=node] > g[data-test-id="' + arguments[0] + '"]').parentNode;
        const t = document.querySelector('g[data-kind=node] > g[data-test-id="' + arguments[1] + '"]').parentNode;
        const fib = n => { const k = Object.keys(n).find(k => k.startsWith('__reactFiber')); for (let f = n[k], i = 0; f && i < 12; i++, f = f.return) { const e = f.memoizedProps && f.memoizedProps.element; if (e && e.setPosition) return e; } };
        const e = fib(g), p = fib(t).getPosition(); e.setPosition(p.clone().translate(30, 20)); return true"""
    d.execute_script(MOVE_JS, "postgres-db", "inventory-sync-cronless-batch-processor")
    time.sleep(2.5)
    ALL_OVERLAP_JS = """const ns = [...document.querySelectorAll('g[data-kind=node]')].map(g => [g.querySelector('g.pf-topology__node__label > rect'), g.querySelector('.pf-topology__node__background')].map(r => r && r.getBoundingClientRect()));
        const ov = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; const hits = [];
        for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) if (ov(ns[i][0], ns[j][0]) || ov(ns[i][0], ns[j][1]) || ov(ns[i][1], ns[j][0]) || ov(ns[i][1], ns[j][1])) hits.push([i, j]);
        return hits"""
    check("overlapping node is moved apart automatically", not d.execute_script(ALL_OVERLAP_JS), d.execute_script(ALL_OVERLAP_JS))
    shot("25-topology-collision-resolved")
    d.refresh(); wait(lambda: len(css('g[data-kind="node"][data-type="workload"]')) >= 4, 20); time.sleep(3); fit()
    check("no always-on node bars any more", not css(".qol-nodebar"))
    # ── hover must not flash the console's own (truncated / round) look ──
    SETTINGS = {"fullNames": True, "singleLineNames": False, "findOverlay": True, "highlightRows": True, "copyButtons": True, "selection": True, "radialMenu": True}
    def set_shape(shape):
        d.execute_script("document.dispatchEvent(new CustomEvent('ocp-qol-settings', {detail: arguments[0]}))", json.dumps({**SETTINGS, "podShape": shape}))
        time.sleep(1)
    FLICKER_START = """window.__flk = {frames: 0, trunc: 0, round: 0, on: true}; const shape = arguments[0];
        const tick = () => { if (!window.__flk.on) return; window.__flk.frames++;
          if ([...document.querySelectorAll('g[data-kind=node] g.pf-topology__node__label > text')].some(t => t.textContent.includes('…'))) window.__flk.trunc++;
          if (shape !== 'circle' && [...document.querySelectorAll('g[data-kind=node][data-type=workload] ellipse.pf-topology__node__background')].some(e => !e.hasAttribute('data-qol-hidden'))) window.__flk.round++;
          requestAnimationFrame(tick); }; requestAnimationFrame(tick);"""
    def hover_cycle(shape):
        d.execute_script(FLICKER_START, shape)
        names = ["payment-gateway-settlement-reconciliation-worker-eu-west", "inventory-sync-cronless-batch-processor", "storefront-frontend", "postgres-db"]
        for _ in range(2):
            for nm in names:
                ActionChains(d).move_to_element(node_named(nm).find_element(By.CSS_SELECTOR, 'g[data-test-id="base-node-handler"]')).perform(); time.sleep(0.35)
                ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).perform(); time.sleep(0.25)
        return d.execute_script("window.__flk.on = false; return window.__flk")
    flk = hover_cycle("circle")
    check("hovering nodes never flashes a truncated label", flk["frames"] > 20 and flk["trunc"] == 0, flk)
    # ── pod shape setting ──
    for shape, tag in [("hexagon", "polygon"), ("square", "rect")]:
        set_shape(shape)
        n_shape = d.execute_script("return [...document.querySelectorAll('g[data-kind=node][data-type=workload] > g[data-test-id]')].filter(g => g.querySelector('.qol-shape')?.tagName === arguments[0]).length", tag)
        check(f"pod shape '{shape}' applies to every node", n_shape == 4, n_shape)
        flk = hover_cycle(shape)
        check(f"hovering never flashes the round/truncated look ({shape})", flk["frames"] > 20 and flk["trunc"] == 0 and flk["round"] == 0, flk)
        check(f"labels don't overlap with {shape} nodes", not d.execute_script(OVERLAP_JS))
        shot(f"30-topology-shape-{shape}")
    set_shape("hexagon")
    card = click_node("storefront-frontend")
    ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).perform(); time.sleep(0.6)
    check("selected hexagon keeps the console's selected styling", d.execute_script("const s = document.querySelector('g[data-kind=node] > g[data-test-id=\"storefront-frontend\"] .qol-shape'); return getComputedStyle(s).stroke") != d.execute_script("const s = document.querySelector('g[data-kind=node] > g[data-test-id=\"postgres-db\"] .qol-shape'); return getComputedStyle(s).stroke"))
    shot("31-topology-ring-hexagon")
    set_shape("circle")
    check("back to circle removes our shapes", not css(".qol-shape") and not css("ellipse[data-qol-hidden]"))
    for b in css('[data-test-id="sidebar-close-button"]'):
        b.click(); time.sleep(1)
    # ── pod count: big number only ──
    btn = [b for b in css("button") if "Display options" in b.text][0]; btn.click(); time.sleep(0.6)
    pc = [x for x in css("input[type=checkbox]") if (x.get_attribute("id") or "").endswith("show-pod-count")]
    if pc and not pc[0].is_selected(): d.execute_script("arguments[0].click()", pc[0])
    time.sleep(0.6); d.find_element(By.TAG_NAME, "body").send_keys(Keys.ESCAPE); ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).click().perform(); time.sleep(1.5)
    counts = d.execute_script("""return [...document.querySelectorAll('g[data-kind=node] > g[data-test-id]')].map(g => { const c = g.querySelector('.qol-count'), t = g.querySelector('text.pod-ring__center-text');
        return [g.dataset.testId, c && c.textContent, c && parseFloat(getComputedStyle(c).fontSize), t && getComputedStyle(t).visibility]; })""")
    check("pod count shows just a big number in the centre", counts and all(c[1] and c[1].isdigit() and c[2] >= 26 and c[3] == "hidden" for c in counts), counts)
    check("pod count matches the workload", dict((c[0], c[1]) for c in counts).get("storefront-frontend") == "3", counts)
    shot("35-topology-pod-count")
    lines_pay = d.execute_script("return document.querySelectorAll('g[data-test-id=\"payment-gateway-settlement-reconciliation-worker-eu-west\"] g.pf-topology__node__label > text > tspan').length")
    check("long names use longer lines (2 instead of 4)", lines_pay == 2, lines_pay)
    # ── quick-action ring ──
    check("no ring until a node is clicked", not css("[data-qol=ring]"))
    click_node("storefront-frontend"); time.sleep(0.8)
    ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).perform(); time.sleep(0.6)
    ring = css("[data-qol=ring]")
    check("clicking a node opens the quick-action ring", len(ring) == 1 and ring[0].get_attribute("data-name") == "storefront-frontend")
    RING_GEOM = """const r = document.querySelector('[data-qol=ring]'), node = [...document.querySelectorAll('g[data-kind=node]')].find(g => g.dataset.id === r.dataset.node && g.querySelector(':scope > g[data-test-id]')); r.parentNode2 = node;
        const n = node.querySelector('.pf-topology__node__background').getBoundingClientRect();
        const bs = [...r.querySelectorAll('.qol-ring__bg')].map(c => c.getBoundingClientRect()); const lab = node.querySelector('g.pf-topology__node__label > rect').getBoundingClientRect();
        const ov = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const decos = [...node.querySelectorAll('.pf-topology__node__decorator__bg')].map(c => c.getBoundingClientRect());
        const top = bs.every(b => { const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e && e.closest('.qol-ring'); });
        return [bs.length, bs.every(b => b.bottom < n.top + n.height / 2), bs.every(b => !ov(b, lab) && decos.every(dd => !ov(b, dd))), bs.every((b, i) => bs.every((c, j) => i === j || !ov(b, c))), top]"""
    g = d.execute_script(RING_GEOM)
    check("ring: 5 buttons above the node, clear of label/decorators/each other, on top of everything", g == [5, True, True, True, True], g)
    labels_ring = [b.get_attribute("aria-label") for b in css("[data-qol=ring] .qol-ring__btn")]
    check("ring offers restart, scale, toggle, ConfigMaps, copy name (with their keys)", labels_ring == ["Restart rollout (R)", "Scale… (E)", "Turn off (T)", "ConfigMaps (2) (C)", "Copy name"], labels_ring)
    # scale in one go: field, number, Enter — no confirmation dialog
    ActionChains(d).move_to_element(css("[data-qol=ring-scale] .qol-ring__bg")[0]).click().perform(); time.sleep(0.4)
    si = css("[data-qol=ring-scale-input]")
    check("ring Scale opens a focused number field", si and d.execute_script("return document.activeElement === arguments[0]", si[0]) and si[0].get_attribute("value") == "3",
          si[0].get_attribute("value") if si else None)
    shot("34-topology-ring-scale")
    if si:
        si[0].send_keys(Keys.CONTROL, "a"); si[0].send_keys("2"); si[0].send_keys(Keys.ENTER)
        check("Enter scales right away (no confirm dialog)", wait(lambda: replicas("storefront-frontend") == 2, 8) and not css("[data-qol=modal-cancel]"), replicas("storefront-frontend"))
        check("scale field closes after Enter", not css("[data-qol=ring-scale-pop]"))
        wait(lambda: css("[data-qol=ring-scale]"), 5); time.sleep(0.5)
        ActionChains(d).move_to_element(css("[data-qol=ring-scale] .qol-ring__bg")[0]).click().perform(); time.sleep(0.4)
        si = css("[data-qol=ring-scale-input]")
        si[0].send_keys(Keys.CONTROL, "a"); si[0].send_keys("3"); si[0].send_keys(Keys.ENTER)
        check("…and back to 3", wait(lambda: replicas("storefront-frontend") == 3, 8), replicas("storefront-frontend"))
        ActionChains(d).move_to_element(css("[data-qol=ring-scale] .qol-ring__bg")[0]).click().perform(); time.sleep(0.4)
        ActionChains(d).send_keys(Keys.ESCAPE).perform(); time.sleep(0.4)
        check("Esc closes the scale field, ring stays", not css("[data-qol=ring-scale-pop]") and css("[data-qol=ring]"))
    ActionChains(d).move_to_element(css("[data-qol=ring-copy] .qol-ring__bg")[0]).perform(); time.sleep(0.4)
    check("hovering a ring button shows its caption", d.execute_script("return getComputedStyle(document.querySelector('[data-qol=ring-copy] .qol-ring__cap')).opacity") == "1")
    shot("32-topology-ring")
    RING_OFF = """const r = document.querySelector('[data-qol=ring] .qol-ring__bg').getBoundingClientRect(); const node = [...document.querySelectorAll('g[data-kind=node]')].find(g => g.dataset.id === document.querySelector('[data-qol=ring]').dataset.node && g.querySelector(':scope > g[data-test-id]'));
        const n = node.querySelector('.pf-topology__node__background').getBoundingClientRect(); return [Math.round(r.left - n.left), Math.round(r.top - n.top)]"""
    off0 = d.execute_script(RING_OFF)
    d.execute_script(MOVE_JS, "storefront-frontend", "storefront-frontend"); time.sleep(0.6)
    check("ring follows its node when it moves", d.execute_script(RING_OFF) == off0, [off0, d.execute_script(RING_OFF)])
    ActionChains(d).move_to_element(css("[data-qol=ring-copy] .qol-ring__bg")[0]).perform(); time.sleep(0.4)
    ActionChains(d).click().perform(); time.sleep(0.6)
    check("ring 'Copy name' copies and keeps the selection", wait(lambda: any("storefront-frontend" in t.text for t in css(".qol-toast")), 4) and "selectId" in d.current_url and css("[data-qol=ring]"),
          [t.text for t in css(".qol-toast")])
    css("[data-qol=ring-restart]")[0].send_keys(Keys.ENTER)
    check("ring restart is keyboard-operable and asks first", wait(lambda: css("[data-qol=modal-cancel]"), 5))
    css("[data-qol=modal-cancel]")[0].click(); time.sleep(0.5)
    ActionChains(d).move_to_element(css("[data-qol=ring-cm] .qol-ring__bg")[0]).click().perform(); time.sleep(0.5)
    pop = [b.text for b in css("[data-qol=ring-pop] .qol-pop__item")]
    check("several ConfigMaps → ring opens a picker", sorted(pop) == ["shared-logging-config", "storefront-frontend-config"], pop)
    shot("33-topology-ring-configmaps")
    ActionChains(d).send_keys(Keys.ESCAPE).perform(); time.sleep(0.4)
    check("Esc closes the picker but keeps the ring", not css("[data-qol=ring-pop]") and css("[data-qol=ring]"))
    ActionChains(d).send_keys(Keys.ESCAPE).perform(); time.sleep(0.6)
    check("Esc closes the ring, node stays selected", not css("[data-qol=ring]") and "selectId" in d.current_url)
    click_node("postgres-db"); time.sleep(0.8)
    check("single ConfigMap is named on its ring button", css("[data-qol=ring-cm]") and css("[data-qol=ring-cm]")[0].get_attribute("aria-label") == "ConfigMap postgres-init-scripts (C)", css("[data-qol=ring-cm]")[0].get_attribute("aria-label") if css("[data-qol=ring-cm]") else None)
    for b in css('[data-test-id="sidebar-close-button"]'):
        b.click(); time.sleep(1)
    check("closing the side panel removes the ring", wait(lambda: not css("[data-qol=ring]"), 4))
    shot("20-topology-graph")
    # ── topology search: focus + cycle ──
    SEARCH = '.odc-topology-filter-bar input[type="text"]:not([aria-autocomplete])'
    def search(q):
        i = css(SEARCH)[0]; i.click(); i.send_keys(Keys.CONTROL, "a"); i.send_keys(Keys.BACKSPACE); time.sleep(0.6)
        if q: i.send_keys(q)
        time.sleep(1.5); return i
    def count_txt(): return css("[data-qol=topo-search-count]")[0].text
    def focused(): return d.execute_script("const g = document.querySelector('g[data-qol-search=focus] > g[data-test-id]'); return g && g.getAttribute('data-test-id')")
    CENTER_JS = """const g = document.querySelector('g[data-qol-search=focus] .pf-topology__node__background'); const s = document.querySelector('[data-surface=true], .pf-topology-visualization-surface, svg[data-kind=graph]')?.closest('div') || document.querySelector('.pf-topology-visualization-surface');
        const svg = g.ownerSVGElement.getBoundingClientRect(), r = g.getBoundingClientRect();
        return [Math.round((r.left + r.right) / 2 - (svg.left + svg.right) / 2), Math.round((r.top + r.bottom) / 2 - (svg.top + svg.bottom) / 2)]"""
    ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).perform(); time.sleep(0.3)
    ActionChains(d).key_down(Keys.CONTROL).send_keys("f").key_up(Keys.CONTROL).perform(); time.sleep(0.4)
    check("Ctrl+F jumps into the topology search field", d.execute_script("return document.activeElement === document.querySelector(arguments[0])", SEARCH))
    i = search("st")
    n_exp = sum(1 for p in k8s(f"/api/v1/namespaces/{NS}/pods")["items"] if "st" in p["metadata"]["name"] and not p["metadata"].get("deletionTimestamp")) \
          + sum(1 for w in ["storefront-frontend", "postgres-db", "payment-gateway-settlement-reconciliation-worker-eu-west", "inventory-sync-cronless-batch-processor"] if "st" in w)
    check("search shows ‹ n / N › next to the field", wait(lambda: count_txt() == f"1 / {n_exp}", 6), [count_txt(), n_exp])
    check("first match is focused and centred", focused() and all(abs(x) < 25 for x in d.execute_script(CENTER_JS)), [focused(), d.execute_script(CENTER_JS)])
    shot("26-topology-search")
    seq, kinds, centred = [focused()], [], True
    for k in range(n_exp - 1):
        i.send_keys(Keys.ARROW_RIGHT); time.sleep(0.6)
        seq.append(focused()); kinds.append(bool(css("[data-qol=topo-search-what]:not([hidden])")))
        if seq[-1] != seq[-2]: centred = centred and all(abs(x) < 25 for x in d.execute_script(CENTER_JS))
    runs = [seq[0]] + [b for a, b in zip(seq, seq[1:]) if a != b]
    check("→ cycles through every match", count_txt() == f"{n_exp} / {n_exp}", count_txt())
    check("matches span several nodes, grouped per node", len(set(seq)) >= 2 and len(runs) == len(set(runs)), seq)
    check("pod matches are named next to the field", any(kinds), kinds)
    check("focus moves to and centres each new node", centred)
    i.send_keys(Keys.ARROW_RIGHT); time.sleep(0.6)
    check("→ wraps around to the first", count_txt() == f"1 / {n_exp}", count_txt())
    i.send_keys(Keys.ARROW_LEFT); time.sleep(0.6)
    check("← goes back (wraps to last)", count_txt() == f"{n_exp} / {n_exp}", count_txt())
    css("[data-qol=topo-search-next]")[0].click(); time.sleep(0.6)
    check("› button cycles", count_txt() == f"1 / {n_exp}", count_txt())
    css("[data-qol=topo-search-prev]")[0].click(); time.sleep(0.6)
    check("‹ button cycles", count_txt() == f"{n_exp} / {n_exp}", count_txt())
    halo = d.execute_script("const h = document.querySelector('g[data-qol-search=focus] > .qol-focus-halo'); const b = h && h.getBoundingClientRect(); const n = document.querySelector('g[data-qol-search=focus] .pf-topology__node__background').getBoundingClientRect(); return b ? [Math.round(b.width - n.width), Math.round(b.left + b.width/2 - n.left - n.width/2)] : null")
    check("focused node (only) gets a visible halo around it", len(css(".qol-focus-halo")) == 1 and halo and 15 < halo[0] < 35 and abs(halo[1]) < 2, halo)
    check("other matching nodes get a dashed ring", len(css('g[data-qol-search=match]')) == len(set(seq)) - 1, len(css('g[data-qol-search=match]')))
    i.send_keys(Keys.HOME); i.send_keys(Keys.ARROW_RIGHT); time.sleep(0.3)
    check("← → still move the caret when it isn't at the end", count_txt() == f"{n_exp} / {n_exp}" and d.execute_script("return arguments[0].selectionStart", i) == 1)
    shot("27-topology-search-cycled")
    pod = k8s(f"/api/v1/namespaces/{NS}/pods?labelSelector=app%3Dpayment-gateway")["items"]
    pod = sorted(p["metadata"]["name"] for p in pod if not p["metadata"].get("deletionTimestamp"))[-1] if pod else None
    if pod:
        i = search(pod)
        check("searching a pod name focuses its workload", wait(lambda: focused() == "payment-gateway-settlement-reconciliation-worker-eu-west", 6) and count_txt() == "1 / 1", [focused(), count_txt()])
        check("pod match is named next to the field", pod in css("[data-qol=topo-search-what]")[0].text)
        check("pod-matched node is not faded by the console filter", d.execute_script("return getComputedStyle(document.querySelector('g[data-qol-search=focus] .odc-base-node')).opacity") == "1")
        i.send_keys(Keys.ENTER)
        check("Enter selects the focused node (side panel opens)", wait(lambda: css("[data-qol=topo-card] [data-qol=topo-workload]") and "payment-gateway" in css("[data-qol=topo-card] [data-qol=topo-workload]")[0].get_attribute("title"), 10))
        check("Enter finishes the search: field cleared, nav and halo gone", wait(lambda: i.get_attribute("value") == "" and not css(".qol-topo-search:not([hidden])") and not css(".qol-focus-halo"), 4)
              and d.execute_script("return document.activeElement !== arguments[0]", i))
        ab = css('[data-test="topology-sidepane"] [data-test-id="actions-menu-button"]')[0].rect
        check("long name doesn't squash the Actions button", ab["height"] < 45, ab)
        shot("28-topology-search-pod")
    else:
        check("payment pods exist for pod search test", False)
    i = search("zzz-nothing")
    check("no matches is stated", count_txt() == "No matches", count_txt())
    i = search("storefront")
    check("search shows results while the field is focused", css(".qol-topo-search:not([hidden])") and css(".qol-focus-halo"))
    ActionChains(d).move_to_element(css("[data-test-id=zoom-in], .pf-topology-control-bar")[0]).perform()
    d.execute_script("arguments[0].blur()", i); time.sleep(0.5)
    check("clicking out hides the result controls and halo", not css(".qol-topo-search:not([hidden])") and not css(".qol-focus-halo"))
    i.click(); time.sleep(0.6)
    check("focusing the field again brings them back", css(".qol-topo-search:not([hidden])") and css(".qol-focus-halo") and count_txt().startswith("1 / "), count_txt())
    i.send_keys(Keys.ESCAPE); time.sleep(0.6)
    check("Esc clears the search and leaves the field", i.get_attribute("value") == "" and not css(".qol-topo-search:not([hidden])") and not css("g[data-qol-search]")
          and d.execute_script("return document.activeElement !== arguments[0]", i))
    search("")
    check("clearing search hides the nav and rings", not css(".qol-topo-search:not([hidden])") and not css("g[data-qol-search]"))
    card = click_node("storefront-frontend")
    check("one click on node shows QOL card in side panel", card)
    # the console hides a node's label while the pointer hovers it (connector handle)
    ActionChains(d).move_to_element(css(".pf-topology-control-bar, [data-test-id=zoom-in]")[0]).perform(); time.sleep(1)
    sel_labels = d.execute_script(LABELS_JS)
    check("labels stay full after selecting a node", all(x == y for x, y in sel_labels), sel_labels)
    urls = sorted(a.text for a in css("[data-qol=topo-route] .qol-topo__url"))
    check("routes visible immediately as short addresses", urls == ["shop.apps.ocp.lab.local", "shop.apps.ocp.lab.local/admin"], urls)
    hrefs = sorted(a.get_attribute("href") for a in css("[data-qol=topo-route] .qol-topo__url"))
    check("route links keep the scheme", hrefs == ["http://shop.apps.ocp.lab.local/admin", "https://shop.apps.ocp.lab.local/"], hrefs)
    check("only TLS routes get a lock", len(css("[data-qol=topo-route] .qol-topo__lock")) == 1)
    acts = [b.get_attribute("data-qol") for b in css("[data-qol=topo-card] .qol-topo__actions button")]
    check("card actions: restart / logs / turn off", acts == ["topo-restart", "topo-logs", "topo-toggle"], acts)
    first = d.execute_script("""const p = document.querySelector('[data-test="topology-sidepane"]'); const c = p.querySelector('.qol-topo');
        const nav = p.querySelector('.co-m-horizontal-nav__menu'); return !!(c && nav && (c.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING))""")
    check("QOL card sits above the Details/Resources tabs", first)
    check("route URL opens in a new tab", all(a.get_attribute("target") == "_blank" for a in css("[data-qol=topo-route] .qol-topo__url")))
    check("card shows workload ConfigMaps", sorted(c.text for c in css("[data-qol=topo-cm]")) == ["shared-logging-config", "storefront-frontend-config"])
    # ── pod terminal in the side panel (compact) + logs window ──
    def term_pod(sel="[data-qol=topo-card] [data-qol=term-out]"): return d.execute_script("return document.querySelector(arguments[0])?.dataset.pod || ''", sel)
    def term_lines(sel="[data-qol=topo-card] [data-qol=term-out]"): return len(css(sel + " .qol-term__line:not(.is-sys)"))
    check("side panel shows a pod log terminal", wait(lambda: term_lines() > 3, 15), term_lines())
    sf_pods = sorted(p["metadata"]["name"] for p in k8s(f"/api/v1/namespaces/{NS}/pods?labelSelector=app%3Dstorefront-frontend")["items"] if not p["metadata"].get("deletionTimestamp"))
    check("terminal streams one pod and names it", term_pod() in sf_pods and css("[data-qol=term-pod]")[0].get_attribute("textContent") == term_pod(), [term_pod(), sf_pods])
    check("terminal shows pod position", css("[data-qol=term-pos]")[0].text == f"{sf_pods.index(term_pod()) + 1}/{len(sf_pods)}", css("[data-qol=term-pos]")[0].text)
    check("compact terminal has no buttons of its own", not [b for b in css("[data-qol=topo-card] .qol-term button") if b.is_displayed()])
    check("Logs heading has a single Expand button", len(css("[data-qol=topo-card] .qol-topo__head--logs button")) == 1)
    first_pod = term_pod()
    css("[data-qol=topo-card] [data-qol=term-out]")[0].click(); time.sleep(0.2)
    ActionChains(d).send_keys(Keys.ARROW_RIGHT).perform()
    check("→ in the terminal switches to the next pod", wait(lambda: term_pod() == sf_pods[(sf_pods.index(first_pod) + 1) % len(sf_pods)], 5), term_pod())
    check("new pod's logs stream in", wait(lambda: term_lines() > 3, 12), term_lines())
    ActionChains(d).send_keys(Keys.ARROW_LEFT).perform()
    check("← switches back", wait(lambda: term_pod() == first_pod, 5), term_pod())
    h0 = css("[data-qol=term-out]")[0].rect["height"]
    check("terminal is compact", 150 < h0 < 280, h0)
    low = contrast(".qol-term__line, .qol-term__pod, .qol-term__pos, .qol-term__ts")
    check("terminal text meets 4.5:1 contrast", not low, low[:4])
    time.sleep(1); shot("21-topology-sidepanel")
    css("[data-qol=term-expand]")[0].click(); time.sleep(0.8)
    M = "[data-qol=lmodal] [data-qol=term-out]"
    check("Expand opens the logs window on the same pod", css("[data-qol=lmodal]") and wait(lambda: term_pod(M) == first_pod and term_lines(M) > 3, 10), [term_pod(M), first_pod])
    tabs = css("[data-qol=lmodal] [data-qol=term-tab]")
    check("logs window has one tab per pod", len(tabs) == len(sf_pods), len(tabs))
    big = css(M)[0].rect["height"]
    check("logs window is large", big > 500, big)
    tabs[(sf_pods.index(first_pod) + 1) % len(sf_pods)].click()
    check("clicking a pod tab switches the stream", wait(lambda: term_pod(M) == sf_pods[(sf_pods.index(first_pod) + 1) % len(sf_pods)] and term_lines(M) > 3, 10), term_pod(M))
    f = css("[data-qol=lmodal] [data-qol=term-filter]")[0]; f.send_keys("/cache|batch/"); time.sleep(0.5)
    vis = d.execute_script("return [...document.querySelectorAll(arguments[0] + ' .qol-term__line:not(.is-sys)')].filter(n => !n.hidden).map(n => n.textContent)", M)
    check("regex filter hides other lines", vis and all(("cache" in v or "batch" in v) for v in vis) and len(vis) < term_lines(M), [len(vis), term_lines(M)])
    shot("36-topology-logs-window")
    low = contrast("[data-qol=lmodal] .qol-term__line, [data-qol=lmodal] .qol-term__opt, [data-qol=lmodal] .qol-term__tab, .qol-lmodal__title, .qol-lmodal__head .qol-muted")
    check("logs window text meets 4.5:1 contrast", not low, low[:4])
    ActionChains(d).send_keys(Keys.ESCAPE).perform(); time.sleep(0.5)
    check("Esc closes the logs window (and its stream)", not css("[data-qol=lmodal]") and d.execute_script("return document.querySelectorAll('.qol-term').length") == 1)
    low = contrast(".qol-topo__url, .qol-topo__title, .qol-topo .qol-btn:not(:disabled), .qol-topo .qol-muted, .qol-topo .qol-chip, .qol-badge")
    check("topology card text meets 4.5:1 contrast", not low, low[:6])
    # switching tabs keeps the card
    for b in css('[data-test="topology-sidepane"] .co-m-horizontal-nav__menu-item button'):
        if b.text == "Details": b.click()
    time.sleep(1)
    check("card stays when switching side-panel tabs", css("[data-qol=topo-card] [data-qol=topo-route]"))
    check("card shows the replica count", "3 replicas" in css("[data-qol=topo-workload]")[0].text, css("[data-qol=topo-workload]")[0].text)
    css("[data-qol=topo-logs]")[0].click()
    wait(lambda: len(set(d.execute_script("return [...document.querySelectorAll('.qol-logs__line')].map(l=>l.dataset.pod)"))) >= 3, 15)
    check("card 'All pod logs' streams the workload's pods", len(css(".qol-logs__chip")) == 3, len(css(".qol-logs__chip")))
    time.sleep(2); shot("22-topology-logs")
    check("graph + side panel stay visible with logs open",
          d.execute_script("const g=document.querySelector('[data-type=graph]'); const r=g&&g.getBoundingClientRect(); return !!(r && r.height > 200) && !!document.querySelector('[data-test=topology-sidepane] .qol-topo')"))
    css("[data-qol=logs-close]")[0].click()
    # side-panel Actions menu gets QOL items
    css('[data-test="topology-sidepane"] [data-test-id="actions-menu-button"]')[0].click()
    check("side-panel Actions menu gets QOL items", wait(lambda: css("[data-qol=menu-combined-logs]"), 5))
    shot("23-topology-actions-menu")
    d.find_element(By.TAG_NAME, "body").send_keys(Keys.ESCAPE); time.sleep(0.5)
    # other nodes
    click_node("payment-gateway-settlement-reconciliation-worker-eu-west"); time.sleep(1.5)
    pr = [a.text for a in css("[data-qol=topo-route] .qol-topo__url")]
    check("payment node shows its reencrypt route", pr == ["payments-callbacks.apps.ocp.lab.local"] and "TLS reencrypt" in css("[data-qol=topo-route] .qol-topo__url")[0].get_attribute("title"), pr)
    wait(lambda: term_lines() > 2, 12)
    css("[data-qol=term-expand]")[0].click(); time.sleep(0.8)
    PC = "[data-qol=lmodal] [data-qol=term-container]"
    check("multi-container pod: logs window has a container picker", wait(lambda: css(PC) and css(PC)[0].is_displayed(), 10))
    if css(PC):
        from selenium.webdriver.support.ui import Select
        sel_c = Select(css(PC)[0])
        check("picker lists both containers", [o.text for o in sel_c.options] == ["worker", "metrics-sidecar"], [o.text for o in sel_c.options])
        sel_c.select_by_visible_text("metrics-sidecar")
        check("switching container restarts the stream", wait(lambda: term_lines("[data-qol=lmodal] [data-qol=term-out]") > 2, 12))
    css("[data-qol=lmodal-close]")[0].click(); time.sleep(0.4)
    socks = d.execute_script("return document.querySelectorAll('.qol-term').length")
    check("only one terminal exists after switching nodes", socks == 1, socks)
    hov = d.find_element(By.CSS_SELECTOR, 'g[data-kind="node"] > g[data-test-id="payment-gateway-settlement-reconciliation-worker-eu-west"] g[data-test-id="base-node-handler"]')
    ActionChains(d).move_to_element(hov).perform(); time.sleep(1.5)
    hl = d.execute_script("return [...document.querySelectorAll('g.pf-topology__node__label > text')].map(t => t.textContent)")
    check("hovered node's label (top-layer copy) stays full", not any("…" in x for x in hl), hl)
    shot("24-topology-payment")
    click_node("postgres-db"); time.sleep(1.5)
    check("node without routes says so", "No routes" in css("[data-qol=topo-routes]")[0].text, css("[data-qol=topo-routes]")[0].text)
    # ── ConfigMap editor in the side panel ──
    click_node("storefront-frontend"); time.sleep(0.8)
    d.execute_script("localStorage.removeItem('ocp-qol-cm-history:demo-shop/storefront-frontend-config')")
    ActionChains(d).move_to_element(css("[data-qol=ring-cm] .qol-ring__bg")[0]).click().perform(); time.sleep(0.5)
    [b for b in css("[data-qol=ring-pop] .qol-pop__item") if b.text == "storefront-frontend-config"][0].click()
    check("picking a ConfigMap opens the editor in the side panel (no page change)", wait(lambda: css("[data-qol=cm-editor] [data-qol=cm-text]"), 8) and "/topology/" in d.current_url, d.current_url)
    cm0 = k8s(f"/api/v1/namespaces/{NS}/configmaps/storefront-frontend-config")
    key0 = sorted(cm0["data"])[0] if cm0.get("data") else None
    tabsk = [t.text for t in css("[data-qol=cm-tab]")]
    check("editor has a tab per data key", sorted(tabsk) == sorted(cm0.get("data", {})), tabsk)
    ta = css("[data-qol=cm-text]")[0]
    cur_key = [t.text for t in css("[data-qol=cm-tab].is-on")][0]
    check("editor shows the key's text", ta.get_attribute("value") == cm0["data"][cur_key])
    check("Save is disabled until something changes", not css("[data-qol=cm-save]")[0].is_enabled())
    ta.send_keys(Keys.CONTROL, Keys.END); ta.send_keys("\n# qol-e2e edit")
    check("edited line is marked in the gutter", wait(lambda: css(".qol-cmed__gutter > .is-mod"), 3) and css("[data-qol=cm-save]")[0].is_enabled())
    shot("37-topology-cm-editor-dirty")
    css("[data-qol=cm-save]")[0].click()
    check("Save writes the ConfigMap", wait(lambda: k8s(f"/api/v1/namespaces/{NS}/configmaps/storefront-frontend-config")["data"][cur_key].endswith("# qol-e2e edit"), 8))
    check("the change shows as a diff", wait(lambda: css("[data-qol=cm-diff]") and any("+ # qol-e2e edit" == l.text for l in css("[data-qol=cm-diff] .qol-diff__line.is-add")), 5),
          [l.text for l in css("[data-qol=cm-diff] .qol-diff__line")][:6])
    css("[data-qol=cm-restore]")[0].click(); time.sleep(0.3)
    check("Restore before loads the old text (unsaved)", ta.get_attribute("value") == cm0["data"][cur_key] and css("[data-qol=cm-save]")[0].is_enabled())
    ta.send_keys(Keys.CONTROL, "s")
    check("Ctrl+S saves the restore", wait(lambda: k8s(f"/api/v1/namespaces/{NS}/configmaps/storefront-frontend-config")["data"][cur_key] == cm0["data"][cur_key], 8))
    check("each save is listed, newest first", wait(lambda: len(css("[data-qol=cm-diff]")) == 2, 5) and any(l.text == "- # qol-e2e edit" for l in css("[data-qol=cm-diff]")[0].find_elements(By.CSS_SELECTOR, ".qol-diff__line.is-del")))
    shot("38-topology-cm-editor-diffs")
    low = contrast(".qol-cmed__name, .qol-cmed__tab, .qol-diff__line, .qol-diff__head, .qol-cmed .qol-muted")
    check("ConfigMap editor text meets 4.5:1 contrast", not low, low[:4])
    css("[data-qol=cm-back]")[0].click(); time.sleep(0.4)
    check("back returns to the workload card", not css("[data-qol=cm-editor]") and css("[data-qol=topo-card]"))

    # ── application group colours ──
    print("== group colors")
    HUEQ = "const m={}; for (const g of document.querySelectorAll('g[data-type=part-of][data-qol-hue]')) if (g.querySelector('path.pf-topology__group__background')) m[g.dataset.id.slice(6)] = +g.dataset.qolHue; return m"
    def hues(): return d.execute_script(HUEQ)
    def hue_gap(a, b): x = abs(a - b) % 360; return min(x, 360 - x)
    go("/topology/ns/demo-shop?view=graph"); wait(lambda: len(hues()) == 3, 15)
    h0 = hues()
    check("every application group gets a hue", sorted(h0) == ["backend", "payments", "shop"], h0)
    vals = list(h0.values())
    check("group hues are clearly apart (>= 40 degrees)", all(hue_gap(a, b) >= 40 for i, a in enumerate(vals) for b in vals[i + 1:]), h0)
    fill = d.execute_script("return getComputedStyle(document.querySelector('g[data-id=\"group:backend\"] path.pf-topology__group__background')).fill")
    want_l = "0.34" if THEME == "dark" else "0.9"
    check("group fill is the pastel (theme-matched) tone of its hue", fill.startswith(f"oklch({want_l} "), fill)
    shot("39-topology-group-colors")
    lab = d.execute_script("return [...document.querySelectorAll('g[data-id=\"group:backend\"] text')].find(t => t.textContent.trim() == 'backend')")
    ActionChains(d).move_to_element(lab).click().perform()
    check("selecting a group shows the color row", wait(lambda: css("[data-qol=gcolor]"), 5))
    check("the color row is the last thing in the panel, one compact line", d.execute_script(
        "const r = document.querySelector('[data-qol=gcolor]'); return r.parentNode.lastElementChild === r && r.getBoundingClientRect().height < 40 && r.querySelectorAll('[data-qol=gcolor-swatch]').length === 12"))
    css("[data-qol=gcolor-swatch]")[7].click()
    check("a swatch recolors the group", wait(lambda: hues().get("backend") == 225, 4), hues())
    h1 = hues(); v1 = list(h1.values())
    check("other groups stay distinct from the picked color", all(hue_gap(a, b) >= 40 for i, a in enumerate(v1) for b in v1[i + 1:]), h1)
    shot("40-topology-group-recolor")
    d.refresh(); wait(lambda: len(hues()) == 3, 15)
    check("the recolor is saved across reloads", hues().get("backend") == 225, hues())
    check("a saved color offers Auto", wait(lambda: css("[data-qol=gcolor-auto]"), 5))
    css("[data-qol=gcolor-auto]")[0].click()
    check("Auto returns to the color from the name", wait(lambda: hues() == h0, 4), hues())
    low = contrast(".qol-gcolor__label, .qol-gcolor__hint, .qol-gcolor__auto")
    check("color row text meets 4.5:1 contrast", not low, low[:4])
except Exception:
    traceback.print_exc(); shot("zz-error"); results.append(("no exception", False))
finally:
    collect_errors()
    check("no JS errors from the extension", not page_errors, page_errors[:5])
    d.quit()
    p = sum(ok for _, ok in results)
    print(f"\n{p}/{len(results)} checks passed")
    sys.exit(0 if p == len(results) else 1)
