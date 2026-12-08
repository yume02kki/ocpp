"""UI/UX and robustness tests (Playwright). Complements test/e2e.py, which checks each feature's
effect through the API; these look at layout, responsiveness, keyboard use, stress and leaks."""
import json, re, time

import pytest
from conftest import BASE, NS, THEME, WORKLOADS, click_node, k8s, node, rects_overlap, shot, topo

PAGES = [f"/k8s/ns/{NS}/pods", f"/k8s/ns/{NS}/deployments", f"/k8s/ns/{NS}/configmaps", f"/k8s/ns/{NS}/routes",
         f"/k8s/ns/{NS}/deployments/storefront-frontend", f"/topology/ns/{NS}?view=list", "/k8s/all-namespaces/pods"]


# ── loading ──────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("path", PAGES)
def test_pages_load_cleanly(page, path):
    """Every console page: extension active, no horizontal scrollbar added, no errors."""
    page.goto(BASE + path)
    page.wait_for_selector("html[data-ocp-qol]")
    page.wait_for_timeout(2500)
    assert page.evaluate("document.documentElement.dataset.ocpQol") != "loading"
    over = page.evaluate("document.scrollingElement.scrollWidth - innerWidth")
    assert over <= 0, f"page scrolls sideways by {over}px"


def test_not_injected_outside_console(page):
    page.goto(BASE + "/api/kubernetes/version")
    page.wait_for_timeout(1000)
    assert page.evaluate("document.documentElement.dataset.ocpQol") is None


# ── topology layout ──────────────────────────────────────────────────────────
@pytest.mark.parametrize("vp", [(1280, 720), (1600, 1000), (1920, 1080)])
def test_labels_never_overlap_nodes_or_each_other(page, vp):
    page.set_viewport_size({"width": vp[0], "height": vp[1]})
    topo(page)
    boxes = page.evaluate("""[...document.querySelectorAll('g[data-kind=node][data-type=workload]')].map(g => {
        const l = g.querySelector('g.pf-topology__node__label > rect'), b = g.querySelector('.qol-shape, .pf-topology__node__background');
        return [l && l.getBoundingClientRect().toJSON(), b && b.getBoundingClientRect().toJSON()] }).filter(x => x[0] && x[1])""")
    hits = [(i, j) for i in range(len(boxes)) for j in range(i + 1, len(boxes))
            if any(rects_overlap(a, b, 1) for a in boxes[i] for b in boxes[j])]
    assert not hits
    labels = page.locator("g.pf-topology__node__label > text").all_text_contents()
    assert labels and not any("…" in t for t in labels), labels
    shot(page, f"topology-{vp[0]}")


def test_group_boxes_do_not_cover_each_other(page):
    topo(page)
    gs = page.evaluate("""[...document.querySelectorAll('g[data-type=part-of] path.pf-topology__group__background')].map(p => p.getBoundingClientRect().toJSON())""")
    assert len(gs) == 3
    assert not [(i, j) for i in range(3) for j in range(i + 1, 3) if rects_overlap(gs[i], gs[j], 2)]


# ── side-panel quick actions ─────────────────────────────────────────────────
SF = "storefront-frontend"
SF_DEP = f"/apis/apps/v1/namespaces/{NS}/deployments/{SF}"


def blur(page):
    page.evaluate("document.activeElement && document.activeElement.blur()")


def wait_replicas(page, dep, want, t=8):
    t0 = time.time()
    while k8s(page, dep)["spec"]["replicas"] != want:
        assert time.time() - t0 < t, f"replicas never became {want}"; page.wait_for_timeout(200)


def test_no_ring_and_actions_in_panel(page):
    topo(page)
    t0 = time.time(); node(page, SF).click()
    page.wait_for_selector(f'[data-qol=topo-workload][title$=" {SF}"]', state="attached"); dt = time.time() - t0
    assert dt < 3, f"panel actions took {dt:.2f}s"
    page.wait_for_timeout(800)
    assert page.locator(".qol-ring, [data-qol=ring]").count() == 0
    card = page.locator("[data-qol=topo-card]")
    assert "Routes" not in card.inner_text() and page.locator("[data-qol=topo-routes]").count() == 0
    # the console's header and tabs stay where they were: Details → card right below the pod circle,
    # Resources → card right under the tabs. Switching tabs keeps the same card (log stream not restarted).
    tab = lambda t: page.locator("[data-test=topology-sidepane] .co-m-horizontal-nav__menu-item button", has_text=t).first
    tab("Details").click(); page.wait_for_timeout(700)
    page.evaluate("window.__term = document.querySelector('[data-qol=topo-card] .qol-term')")
    assert card.evaluate("c => !!c.previousElementSibling && c.previousElementSibling.matches('.resource-overview__pod-counts')"), "Details: below the pod circle"
    ring = page.locator("[data-test=topology-sidepane] .resource-overview__pod-counts").bounding_box()
    assert card.bounding_box()["y"] >= ring["y"] + ring["height"]
    tab("Resources").click(); page.wait_for_timeout(700)
    assert card.evaluate("c => !!c.previousElementSibling && c.previousElementSibling.matches('.co-m-horizontal-nav__menu')"), "Resources: under the tabs"
    tab("Details").click(); page.wait_for_timeout(700)
    assert page.evaluate("window.__term === document.querySelector('[data-qol=topo-card] .qol-term')"), "same terminal after switching tabs"
    assert page.locator("[data-qol=topo-card]").count() == 1
    for tid in ["topo-restart", "topo-toggle", "topo-logs", "topo-copy", "topo-cm", "term-expand"]:
        assert card.locator(f"[data-qol={tid}]").count() >= 1, tid
    # buttons, not links; no accent stripe on the card
    assert page.locator("[data-qol=topo-count]").count() == 0 and "Pod count" not in card.inner_text(), "no pod-count row of our own"
    # laid out like the console's Details: a description list, PatternFly link buttons, no box
    assert card.locator("dl.qol-dl > .qol-dl__pair > dt").all_inner_texts()[:2] == ["Quick actions", "ConfigMaps"]
    assert card.evaluate("e => getComputedStyle(e).borderTopWidth + ' ' + getComputedStyle(e).backgroundColor") in ("0px rgba(0, 0, 0, 0)", "0px transparent")
    for tid in ["topo-restart", "topo-toggle", "topo-logs", "topo-copy"]:
        assert "pf-m-link" in card.locator(f"[data-qol={tid}]").get_attribute("class")
    assert "(R)" in card.locator("[data-qol=topo-restart]").get_attribute("title") and "(T)" in card.locator("[data-qol=topo-toggle]").get_attribute("title")
    assert "(C)" in card.locator("[data-qol=topo-cm]").first.get_attribute("title")
    # dt labels look like the console's own (same weight and size as "Name")
    mine = card.locator("dt").first.evaluate("e => [getComputedStyle(e).fontWeight, getComputedStyle(e).fontSize].join()")
    theirs = page.evaluate("(() => { const d = [...document.querySelectorAll('[data-test=topology-sidepane] dt')].find(x => !x.closest('.qol-topo')); return d && [getComputedStyle(d).fontWeight, getComputedStyle(d).fontSize].join(); })()")
    assert theirs is None or mine == theirs, (mine, theirs)
    shot(page, "panel-actions")


def test_panel_copy_button(page):
    topo(page); click_node(page, SF)
    page.locator("[data-qol=topo-copy]").click()
    # the mock console is plain http (no navigator.clipboard), so the copy uses the fallback; the toast says what was copied
    page.wait_for_selector(f".qol-toast:has-text('{SF}')")


def test_panel_is_keyboard_usable(page):
    topo(page); click_node(page, SF)
    page.locator("[data-qol=topo-restart]").focus()
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.dataset.qol") == "topo-toggle"
    names = page.evaluate("[...document.querySelectorAll('[data-qol=topo-card] .qol-dl__btn')].map(b => b.title)")
    assert all(names), names


def test_rapid_node_switching_leaves_one_of_everything(page):
    topo(page); click_node(page, SF)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    for _ in range(4 * len(WORKLOADS) + 1):
        page.keyboard.press("l"); page.wait_for_timeout(120)
    page.wait_for_timeout(2500)
    assert page.locator(".qol-term").count() == 1
    assert page.locator("[data-qol=topo-card]").count() == 1
    assert page.locator("[data-qol=topo-restart]").count() == 1
    sel = page.evaluate("new URLSearchParams(location.search).get('selectId')")
    name = page.evaluate(f"document.querySelector('g[data-kind=node][data-id=\"{sel}\"] > g[data-test-id]').dataset.testId")
    assert page.locator("[data-qol=topo-workload]").get_attribute("title").endswith(" " + name)


def test_selected_node_is_never_left_under_the_panel(page):
    topo(page)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    for _ in range(len(WORKLOADS)):
        page.keyboard.press("l"); page.wait_for_timeout(1400)
        pane = page.locator("[data-test=topology-sidepane]").bounding_box()
        sel = page.evaluate("new URLSearchParams(location.search).get('selectId')")
        nb = page.locator(f'g[data-kind=node][data-id="{sel}"]').first.bounding_box()
        assert nb["x"] + nb["width"] <= pane["x"] + 1, f"{sel} sits under the side panel"


def edit_count(page, value):
    blur(page); page.keyboard.press("e")
    ed = page.locator("[data-qol=count-edit]"); ed.wait_for()
    ed.fill(""); ed.type(value); ed.press("Enter")
    return ed


def test_count_typed_in_one_go(page):
    topo(page); click_node(page, SF)
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        edit_count(page, str(before + 1))
        wait_replicas(page, SF_DEP, before + 1)
        assert page.locator(".pf-v5-c-modal-box, .qol-modal-back").count() == 0, "no confirmation dialog"
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_count_big_jump_needs_second_enter(page):
    topo(page); click_node(page, SF)
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    ed = edit_count(page, "5000"); page.wait_for_timeout(800)
    assert k8s(page, SF_DEP)["spec"]["replicas"] == before
    assert "Enter again" in page.locator("[data-qol=count-edit-hint]").inner_text()
    shot(page, "scale-big-jump")
    ed.press("Escape")  # don't actually do it


@pytest.mark.parametrize("bad", ["-1", "abc", "", "1.5", "99999"])
def test_count_rejects_bad_input(page, bad):
    topo(page); click_node(page, SF)
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    ed = edit_count(page, bad)
    page.wait_for_timeout(1200)
    assert k8s(page, SF_DEP)["spec"]["replicas"] == before
    if page.locator("[data-qol=count-edit]").count(): ed.press("Escape")


def test_k_j_change_pod_count(page):
    topo(page); click_node(page, SF)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        page.keyboard.press("k"); page.keyboard.press("k"); page.keyboard.press("j")
        wait_replicas(page, SF_DEP, before + 1)
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_k_j_update_the_side_panel_circle_instantly(page):
    topo(page); click_node(page, SF)
    page.locator("[data-test=topology-sidepane] .co-m-horizontal-nav__menu-item button", has_text="Details").first.click(); page.wait_for_timeout(600)
    ring = "[data-test=topology-sidepane] .resource-overview__pod-counts text.pod-ring__center-text tspan"
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    page.wait_for_function(f"document.querySelector('{ring}')?.textContent === '{before}'")
    page.evaluate("window.__term = document.querySelector('[data-qol=topo-card] .qol-term')")
    try:
        blur(page)
        t0 = time.time(); page.keyboard.press("k")
        page.wait_for_function(f"document.querySelector('{ring}').textContent === '{before + 1}'", timeout=1000)
        assert time.time() - t0 < 0.5, "circle updates right away"
        page.keyboard.press("k")
        page.wait_for_function(f"document.querySelector('{ring}').textContent === '{before + 2}'", timeout=1000)
        wait_replicas(page, SF_DEP, before + 2)
        page.wait_for_timeout(2500)
        assert page.locator(ring).first.text_content() == str(before + 2), "keeps showing the new count"
        assert page.evaluate("window.__term === document.querySelector('[data-qol=topo-card] .qol-term')"), "log stream not restarted by scaling"
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_h_l_walk_all_nodes_and_wrap(page):
    topo(page); click_node(page, SF)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    order = page.evaluate("""[...new Map([...document.querySelectorAll('g[data-kind=node][data-type=workload]')]
        .filter(g => g.querySelector(':scope > g[data-test-id]') && g.querySelector('.pf-topology__node__background')).map(g => [g.dataset.id, g])).values()]
        .map(g => { const r = g.querySelector('.pf-topology__node__background').getBoundingClientRect(); return [g.dataset.id, r.left + r.width / 2, r.top + r.height / 2]; })
        .sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0])""")
    sel = lambda: page.evaluate("new URLSearchParams(location.search).get('selectId')")
    start = sel(); i = order.index(start); seen = []
    for _ in range(len(order)):
        page.keyboard.press("l"); page.wait_for_timeout(350); seen.append(sel())
    assert seen[0] == order[(i + 1) % len(order)]
    assert seen[-1] == start, "wraps back to where it started"
    assert set(seen) == set(order), "visits every workload"
    page.keyboard.press("h"); page.wait_for_timeout(350)
    assert sel() == order[(i - 1) % len(order)]


def test_arrow_keys_work_like_hjkl(page):
    topo(page); click_node(page, SF)
    page.evaluate("document.activeElement && document.activeElement.blur()")
    sel = lambda: page.evaluate("new URLSearchParams(location.search).get('selectId')")
    start = sel()
    page.keyboard.press("l"); page.wait_for_timeout(350); after_l = sel()
    page.keyboard.press("h"); page.wait_for_timeout(350)
    page.keyboard.press("ArrowRight"); page.wait_for_timeout(350)
    assert sel() == after_l != start, "→ moves like L"
    page.keyboard.press("ArrowLeft"); page.wait_for_timeout(350)
    assert sel() == start, "← moves like H"
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        page.keyboard.press("ArrowUp"); wait_replicas(page, SF_DEP, before + 1)
        page.keyboard.press("ArrowDown"); wait_replicas(page, SF_DEP, before)
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_h_l_cycle_search_matches(page):
    topo(page)
    inp = page.locator(".odc-topology-filter-bar input[type=text]:not([aria-autocomplete]), .odc-topology-filter-bar input[type=search]").first
    page.keyboard.press("/"); inp.type("o"); page.wait_for_timeout(500)
    ids = page.evaluate("[...new Set(window.__ocpQol.search.entries.map(e => e.id))]")
    assert len(ids) >= 2
    page.keyboard.press("Enter"); page.wait_for_timeout(700)
    assert inp.input_value() == "o", "query stays after Enter"
    sel = lambda: page.evaluate("new URLSearchParams(location.search).get('selectId')")
    first = sel(); seen = [first]
    for _ in range(len(ids) - 1):
        page.keyboard.press("l"); page.wait_for_timeout(500); seen.append(sel())
    assert set(seen) == set(ids) and len(seen) == len(set(seen)), f"each L goes to a new matching node: {seen}"
    page.keyboard.press("l"); page.wait_for_timeout(500)
    assert sel() == first, "wraps"
    page.keyboard.press("h"); page.wait_for_timeout(500)
    assert sel() == seen[-1], "H goes back"
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    assert inp.input_value() == "", "Esc clears the held search"


# ── side panel ───────────────────────────────────────────────────────────────
@pytest.mark.parametrize("w", WORKLOADS)
def test_side_panel_fits_without_sideways_scroll(page, w):
    topo(page); click_node(page, w)
    page.wait_for_selector("[data-qol=topo-card]"); page.wait_for_timeout(1200)
    clipped = page.evaluate("""() => { const p = document.querySelector('[data-test=topology-sidepane] .overview__sidebar-pane') || document.querySelector('[data-test=topology-sidepane]');
        const pr = p.getBoundingClientRect(); const bad = [];
        for (const e of p.querySelectorAll('[data-qol=topo-card] *')) { const r = e.getBoundingClientRect();
          if (r.width && r.right > pr.right + 1 && getComputedStyle(e).overflow !== 'hidden' && !e.closest('.qol-term__out')) bad.push(e.className || e.tagName); }
        return [p.scrollWidth - p.clientWidth, bad.slice(0, 5)] }""")
    assert clipped[0] <= 0 and not clipped[1], clipped


def test_logs_window_open_close_does_not_leak_streams(page):
    page.add_init_script("""(() => { const W = window.WebSocket; window.__ws = new Set();
        window.WebSocket = class extends W { constructor(...a) { super(...a); window.__ws.add(this); this.addEventListener('close', () => window.__ws.delete(this)); } };
        window.__wsOpen = () => [...window.__ws].filter(s => s.readyState < 2).length; })()""")
    topo(page); click_node(page, "storefront-frontend")
    page.wait_for_selector("[data-qol=term-expand]"); page.wait_for_timeout(1500)
    base = page.evaluate("window.__wsOpen()")
    for _ in range(6):
        page.locator("[data-qol=term-expand]").click()
        page.wait_for_selector("[data-qol=lmodal] [data-qol=term-tab]")
        page.wait_for_timeout(400)
        page.keyboard.press("Escape")
        page.wait_for_selector("[data-qol=lmodal]", state="detached")
    page.wait_for_timeout(1500)
    assert page.evaluate("window.__wsOpen()") <= base, f"open log sockets grew from {base}"
    assert page.locator(".qol-term").count() == 1


def test_logs_window_bad_regex_is_harmless(page):
    topo(page); click_node(page, "storefront-frontend")
    page.locator("[data-qol=term-expand]").click()
    f = page.locator("[data-qol=lmodal] [data-qol=term-filter]")
    f.fill("/[unclosed/"); page.wait_for_timeout(600)
    f.fill("/ERROR|WARN/"); page.wait_for_timeout(800)
    shown = page.evaluate("[...document.querySelectorAll('[data-qol=lmodal] .qol-term__line:not(.is-sys)')].filter(n => n.offsetParent).map(n => n.textContent)")
    hidden = page.evaluate("[...document.querySelectorAll('[data-qol=lmodal] .qol-term__line:not(.is-sys)')].filter(n => !n.offsetParent).length")
    assert shown and hidden and all(re.search("ERROR|WARN", l) for l in shown), (len(shown), hidden, shown[:3])
    f.fill("/WARN/g"); page.wait_for_timeout(500)  # a g flag must not make every other line vanish
    warn = page.evaluate("[...document.querySelectorAll('[data-qol=lmodal] .qol-term__line:not(.is-sys)')].filter(n => /WARN/.test(n.textContent))")
    assert page.evaluate("[...document.querySelectorAll('[data-qol=lmodal] .qol-term__line:not(.is-sys)')].filter(n => /WARN/.test(n.textContent) && !n.offsetParent).length") == 0
    shot(page, "logs-window")


def test_logs_window_keyboard(page):
    topo(page); click_node(page, "storefront-frontend")
    page.locator("[data-qol=term-expand]").click()
    tabs = page.locator("[data-qol=lmodal] [data-qol=term-tab]")
    page.wait_for_function("document.querySelectorAll('[data-qol=lmodal] [data-qol=term-tab]').length >= 2")
    first = page.evaluate("document.querySelector('[data-qol=lmodal] [data-qol=term-out]').dataset.pod")
    page.locator("[data-qol=lmodal] [data-qol=term-out]").click()
    page.keyboard.press("ArrowRight"); page.wait_for_timeout(500)
    assert page.evaluate("document.querySelector('[data-qol=lmodal] [data-qol=term-out]').dataset.pod") != first
    assert page.evaluate("document.querySelector('[data-qol=lmodal]').contains(document.activeElement)"), "focus stays in the window"


def test_cm_editor_unsaved_changes_are_not_lost_silently(page):
    topo(page); click_node(page, "storefront-frontend")
    page.locator("[data-qol=topo-cm]").first.click()
    ta = page.locator("[data-qol=cm-text]"); ta.wait_for()
    ta.press("Control+End"); ta.type("\n# draft")
    page.once("dialog", lambda d: d.dismiss())  # say "keep editing"
    page.locator("[data-qol=cm-back]").click()
    assert page.locator("[data-qol=cm-editor]").count() == 1 and ta.input_value().endswith("# draft")
    page.locator("[data-qol=cm-revert]").click()
    page.locator("[data-qol=cm-back]").click()
    assert page.locator("[data-qol=cm-editor]").count() == 0


def test_cm_editor_tab_key_indents_not_escapes(page):
    topo(page); click_node(page, "storefront-frontend")
    page.locator("[data-qol=topo-cm]").first.click()
    ta = page.locator("[data-qol=cm-text]"); ta.wait_for()
    ta.press("Control+Home"); ta.press("Tab")
    assert ta.evaluate("e => e === document.activeElement") and ta.input_value().startswith("  ")
    page.locator("[data-qol=cm-revert]").click()
    assert not page.locator("[data-qol=cm-save]").is_enabled()


def test_cm_editor_ctrl_f_finds_text(page):
    topo(page); click_node(page, "storefront-frontend")
    page.locator("[data-qol=topo-cm]").first.click()
    ta = page.locator("[data-qol=cm-text]"); ta.wait_for()
    text = ta.input_value()
    word = next(w for w in re.findall(r"[A-Za-z_]{3,}", text))
    n = text.lower().count(word.lower())
    ta.press("Control+Home"); ta.press("Control+f")
    fin = page.locator("[data-qol=cm-find-input]")
    assert fin.evaluate("e => e === document.activeElement"), "Ctrl+F in the editor opens its own find, not topology search"
    fin.type(word)
    count = page.locator("[data-qol=cm-find-count]")
    assert count.inner_text() == f"1 / {n}"
    assert page.locator(".qol-cmed__hl mark").count() == n
    if n > 1:
        fin.press("Enter"); assert count.inner_text() == f"2 / {n}"
        fin.press("Shift+Enter"); assert count.inner_text() == f"1 / {n}"
    shot(page, "cm-find")
    fin.fill("zz-no-such-text-zz"); assert count.inner_text() == "No results"
    fin.fill(word); fin.press("Escape")
    assert page.locator("[data-qol=cm-find]").is_hidden() and page.locator("[data-qol=cm-editor]").count() == 1, "Esc closes find, not the editor"
    assert ta.evaluate("e => e === document.activeElement && e.value.slice(e.selectionStart, e.selectionEnd).toLowerCase()") == word.lower()


# ── topology search ──────────────────────────────────────────────────────────
def test_search_is_quick_and_cycles(page):
    topo(page)
    page.keyboard.press("Control+f")
    inp = page.locator(".odc-topology-filter-bar input[type=text]:not([aria-autocomplete]), .odc-topology-filter-bar input[type=search]").first
    assert inp.evaluate("e => e === document.activeElement"), "Ctrl+F focuses the search"
    t0 = time.time(); inp.type("pay", delay=40)
    page.wait_for_function("document.querySelector('[data-qol=topo-search-count]')?.textContent.includes('/')")
    assert time.time() - t0 < 1.5
    first = page.locator("[data-qol=topo-search-count]").inner_text()
    page.keyboard.press("ArrowRight"); page.wait_for_timeout(250)
    assert page.locator("[data-qol=topo-search-count]").inner_text() != first or first.endswith("/ 1")
    page.keyboard.press("Escape")
    assert inp.input_value() == "" and not page.locator("[data-qol=topo-search]").is_visible()


def test_search_bar_hides_when_clicking_away(page):
    topo(page)
    page.keyboard.press("Control+f"); page.keyboard.type("postgres")
    page.wait_for_selector("[data-qol=topo-search]:not([hidden])")
    page.mouse.click(400, 900)  # empty graph area
    page.wait_for_timeout(400)
    assert not page.locator("[data-qol=topo-search]").is_visible()


def test_search_no_match_says_so(page):
    topo(page)
    page.keyboard.press("Control+f"); page.keyboard.type("zzz-nothing")
    page.wait_for_timeout(1500)
    t = page.locator("[data-qol=topo-search]").inner_text()
    assert re.search(r"no match|0 /|0 of", t, re.I), t


# ── idle / performance ───────────────────────────────────────────────────────
def test_idle_topology_does_not_churn_the_dom(page):
    topo(page); click_node(page, "storefront-frontend"); page.wait_for_timeout(2000)
    n = page.evaluate("""() => new Promise(res => { let n = 0; const mo = new MutationObserver(ms => {
        for (const m of ms) if (!(m.target.closest && m.target.closest('.qol-term, .pf-topology-side-bar, .co-m-pane__body, .qol-toasts'))) n++; });
        mo.observe(document.querySelector('g[data-kind=graph]'), { subtree: true, childList: true, attributes: true, characterData: true });
        setTimeout(() => { mo.disconnect(); res(n); }, 4000); })""")
    assert n < 40, f"{n} graph mutations in 4s while idle"


def test_long_frames_while_hovering(page):
    topo(page)
    page.evaluate("window.__long = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 120) window.__long++; }).observe({ type: 'longtask', buffered: false })")
    for _ in range(3):
        for w in WORKLOADS:
            b = node(page, w).bounding_box(); page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=4); page.wait_for_timeout(120)
    page.wait_for_timeout(500)
    assert page.evaluate("window.__long") <= 2


# ── group colours ────────────────────────────────────────────────────────────
def hues(page):
    return page.evaluate("""() => { const m = {}; for (const g of document.querySelectorAll('g[data-type=part-of][data-qol-hue]'))
        if (g.querySelector('path.pf-topology__group__background')) m[g.dataset.id.slice(6)] = +g.dataset.qolHue; return m }""")


def test_group_colors_are_pastel_and_distinct(page):
    topo(page)
    h = hues(page); assert sorted(h) == ["backend", "payments", "shop"]
    v = list(h.values())
    assert all(min(abs(a - b) % 360, 360 - abs(a - b) % 360) >= 40 for i, a in enumerate(v) for b in v[i + 1:]), h
    fills = page.evaluate("[...document.querySelectorAll('g[data-type=part-of] path.pf-topology__group__background')].map(p => getComputedStyle(p).fill)")
    for f in fills:
        m = re.match(r"oklch\(([\d.]+) ([\d.]+)", f); assert m, f
        L, C = float(m[1]), float(m[2])
        assert C <= 0.08 and (L >= 0.85 if THEME == "light" else L <= 0.45), f
    shot(page, "group-colors")


def test_group_color_row_minimal_at_bottom(page):
    topo(page, "&selectId=group:backend")
    row = page.locator("[data-qol=gcolor]"); row.wait_for()
    assert row.evaluate("r => r.parentNode.lastElementChild === r")
    box = row.bounding_box(); assert box["height"] < 40, box
    assert page.locator("[data-qol=gcolor-swatch]").count() == 12
    assert page.locator("[data-qol=gcolor-swatch][aria-checked=true]").count() == 1
    sw = page.locator("[data-qol=gcolor-swatch]").first.bounding_box(); assert sw["width"] >= 16
    shot(page, "group-color-row")


def test_recolor_persists_and_popup_lists_and_resets(page, popup):
    topo(page, "&selectId=group:shop")
    auto = hues(page)["shop"]
    page.locator("[data-qol=gcolor-swatch]").nth(9).click()  # hue 285
    page.wait_for_function("document.querySelector('g[data-type=part-of][data-id=\"group:shop\"]').dataset.qolHue === '285'")
    popup.reload(); popup.wait_for_selector(".hue")
    assert "shop" in popup.locator("#hues").inner_text()
    shot(popup, "popup-recolored")
    page.reload(); page.wait_for_selector("g[data-type=part-of][data-qol-hue]")
    assert hues(page)["shop"] == 285
    popup.locator(".hue button").first.click()  # Reset in the popup: open tab updates live
    page.wait_for_function(f"document.querySelector('g[data-type=part-of][data-id=\"group:shop\"]').dataset.qolHue === '{auto}'")


def test_popup_toggle_group_colors_live(page, popup):
    topo(page)
    assert hues(page)
    popup.locator("#groupColors").uncheck()
    try:
        page.wait_for_function("!document.querySelector('g[data-type=part-of][data-qol-hue]')")
    finally:
        popup.locator("#groupColors").check()
    page.wait_for_selector("g[data-type=part-of][data-qol-hue]")


def test_popup_shape_change_live(page, popup):
    topo(page)
    popup.locator("input[name=podShape][value=hexagon]").check(force=True)
    try:
        page.wait_for_function("document.documentElement.dataset.qolShape === 'hexagon' && document.querySelectorAll('.qol-shape').length >= 4")
        shot(page, "hexagon")
    finally:
        popup.locator("input[name=podShape][value=circle]").check(force=True)
    page.wait_for_function("document.documentElement.dataset.qolShape === 'circle'")
    assert page.locator(".qol-ring-shape, .qol-inner-shape").count() == 0, "circle mode puts the console's donut back"


@pytest.mark.parametrize("shape", ["square", "hexagon"])
def test_shape_outline_is_the_status_ring(page, popup, shape):
    """The shape is the pod: its outline carries the status colours (same proportions as the
    hidden round donut), and the round donut and white disc are gone."""
    topo(page)
    popup.locator(f"input[name=podShape][value={shape}]").check(force=True)
    try:
        page.wait_for_function("document.querySelectorAll('g[data-kind=node][data-type=workload] .qol-ring-shape path').length >= 4")
        page.wait_for_timeout(600)
        res = page.evaluate("""[...document.querySelectorAll('g[data-kind=node][data-type=workload]')].filter(g => g.querySelector(':scope > g[data-test-id]')).map(g => {
            const h = g.querySelector('g[data-test-id=base-node-handler]');
            const donut = [...h.querySelectorAll(':scope > g:not(.qol-ring-shape) path[role=presentation]')].filter(p => /A/.test(p.getAttribute('d')));
            const segs = [...h.querySelectorAll('.qol-ring-shape path')];
            const total = segs.reduce((a, p) => a + parseFloat(p.getAttribute('stroke-dasharray')), 0);
            return { name: g.querySelector(':scope > g[data-test-id]').dataset.testId,
              donutColors: [...new Set(donut.map(p => p.style.fill))].sort(), segColors: [...new Set(segs.map(p => p.getAttribute('stroke')))].sort(),
              total, donutVisible: donut.some(p => getComputedStyle(p).visibility !== 'hidden'),
              discVisible: getComputedStyle(h.querySelector(':scope > circle')).visibility !== 'hidden', inner: !!h.querySelector('.qol-inner-shape') }; })""")
        assert len(res) == 4, res
        for r in res:
            assert r["segColors"] == r["donutColors"], r
            assert abs(r["total"] - 1000) < 5, f"outline covers the whole shape: {r}"
            assert not r["donutVisible"] and not r["discVisible"] and r["inner"], r
        shot(page, f"shape-{shape}")
    finally:
        popup.locator("input[name=podShape][value=circle]").check(force=True)
    page.wait_for_function("document.documentElement.dataset.qolShape === 'circle'")


def test_popup_layout(popup):
    over = popup.evaluate("document.scrollingElement.scrollWidth - innerWidth")
    assert over <= 0
    unlabeled = popup.evaluate("[...document.querySelectorAll('input')].filter(i => !i.closest('label') && !i.getAttribute('aria-label')).length")
    assert unlabeled == 0
    shot(popup, "popup")


# ── lists ────────────────────────────────────────────────────────────────────
def test_list_find_and_selection_hotbar(page):
    page.goto(f"{BASE}/k8s/ns/{NS}/pods")
    page.wait_for_selector("tr[data-test-rows=resource-row] input.qol-select")
    page.keyboard.press("Control+f")
    page.locator("[data-qol=find-input]").type("storefront")
    page.wait_for_function("document.querySelectorAll('[data-qol=find-item]').length >= 3")
    page.keyboard.press("Escape")
    assert page.locator("[data-qol=find]").count() == 0 or not page.locator("[data-qol=find]").is_visible()
    boxes = page.locator("tr[data-test-rows=resource-row] input.qol-select")
    boxes.nth(0).check(); boxes.nth(1).check()
    hb = page.locator("[data-qol=hotbar]"); hb.wait_for()
    assert "2" in page.locator("[data-qol=hotbar-summary]").inner_text()
    hb_box = hb.bounding_box()
    assert hb_box["y"] + hb_box["height"] <= page.viewport_size["height"] and hb_box["x"] >= 0
    page.locator("[data-qol=clear-selection]").click()
    page.wait_for_selector("[data-qol=hotbar]", state="detached")


# ── dead pods: keep the log, offer "Reload dead pod" ─────────────────────────
TERM = "[data-qol=topo-card] [data-qol=term]"


def term_lines(page):
    return page.evaluate(f"document.querySelectorAll('{TERM} .qol-term__line:not(.is-sys)').length")


def test_crashed_container_keeps_log_and_offers_reload(page):
    topo(page); click_node(page, "inventory-sync-cronless-batch-processor")  # crash-looping in the mock
    page.wait_for_selector(f"{TERM} [data-qol=term-dead]:not([hidden])", timeout=30000)
    txt = page.locator(f"{TERM} [data-qol=term-dead-text]").inner_text()
    assert re.search(r"crashed|restarted|exited", txt), txt
    n = term_lines(page)
    assert n > 0, "log kept"
    page.wait_for_timeout(7000)  # further restarts must not clear or append
    assert term_lines(page) == n
    assert "is-dead" in page.locator(f"{TERM} .qol-term__dot").get_attribute("class")
    shot(page, "term-crashed")
    page.locator(f"{TERM} [data-qol=term-reload]").click()
    page.wait_for_selector(f"{TERM} [data-qol=term-dead]", state="hidden")
    assert "is-dead" not in page.locator(f"{TERM} .qol-term__dot").get_attribute("class")


def test_deleted_pod_keeps_log_until_reload(page):
    topo(page); click_node(page, "storefront-frontend")
    page.wait_for_function(f"document.querySelectorAll('{TERM} .qol-term__line:not(.is-sys)').length > 3")
    victim = page.evaluate(f"document.querySelector('{TERM} [data-qol=term-out]').dataset.pod")
    before = {p["metadata"]["name"] for p in k8s(page, f"/api/v1/namespaces/{NS}/pods?labelSelector=app%3Dstorefront-frontend")["items"]}
    k8s(page, f"/api/v1/namespaces/{NS}/pods/{victim}", "DELETE")
    page.wait_for_selector(f"{TERM} [data-qol=term-dead]:not([hidden])", timeout=20000)
    assert "was deleted" in page.locator(f"{TERM} [data-qol=term-dead-text]").inner_text()
    assert page.evaluate(f"document.querySelector('{TERM} [data-qol=term-out]').dataset.pod") == victim
    assert term_lines(page) > 3, "log of the dead pod is still there"
    shot(page, "term-deleted")
    page.wait_for_timeout(3000)
    page.locator(f"{TERM} [data-qol=term-reload]").click()
    page.wait_for_function(f"document.querySelector('{TERM} [data-qol=term-out]').dataset.pod !== '{victim}'")
    now = page.evaluate(f"document.querySelector('{TERM} [data-qol=term-out]').dataset.pod")
    assert now not in before or now != victim
    page.wait_for_selector(f"{TERM} [data-qol=term-dead]", state="hidden")


# ── toggle (off / on) ────────────────────────────────────────────────────────
PAY = "payment-gateway-settlement-reconciliation-worker-eu-west"
PAY_DEP = f"/apis/apps/v1/namespaces/{NS}/deployments/{PAY}"


def _restore_pay(page, n):
    k8s(page, PAY_DEP, "PATCH", {"metadata": {"annotations": {"qol.ocp/paused-replicas": None}}, "spec": {"replicas": n}})


def test_toggle_off_and_back_on(page):
    topo(page); click_node(page, PAY)
    n = k8s(page, PAY_DEP)["spec"]["replicas"]
    try:
        page.locator("[data-qol=topo-toggle]").click()
        page.wait_for_selector("[data-qol=modal-confirm]")
        assert "Turn off" in page.locator(".qol-modal").inner_text()
        page.keyboard.press("Enter")
        page.wait_for_function(f"document.querySelector('g[data-kind=node][data-qol-off=\"{n}\"]')", timeout=15000)
        d = k8s(page, PAY_DEP)
        assert d["spec"]["replicas"] == 0 and d["metadata"]["annotations"]["qol.ocp/paused-replicas"] == str(n)
        assert f"off · {n}" in page.locator("[data-qol=node-off]").first.text_content()
        shot(page, "toggled-off")
        # the side panel offers to turn it back on, with the saved count
        page.wait_for_selector(f"[data-qol=topo-toggle]:has-text('Turn on ({n})')", timeout=10000)
        page.reload(); page.wait_for_selector(f"g[data-kind=node][data-qol-off='{n}']", timeout=20000)  # survives reload
        page.evaluate("document.activeElement && document.activeElement.blur()")  # after a reload the console focuses its search box; keys go there until you leave it
        page.keyboard.press("t")
        page.wait_for_selector("[data-qol=modal-confirm]")
        page.keyboard.press("Escape")  # cancel: nothing changes
        page.wait_for_timeout(800)
        assert k8s(page, PAY_DEP)["spec"]["replicas"] == 0
        page.keyboard.press("t"); page.wait_for_selector("[data-qol=modal-confirm]"); page.keyboard.press("Enter")
        page.wait_for_function("!document.querySelector('g[data-kind=node][data-qol-off]')", timeout=15000)
        d = k8s(page, PAY_DEP)
        assert d["spec"]["replicas"] == n and "qol.ocp/paused-replicas" not in (d["metadata"].get("annotations") or {})
    finally:
        _restore_pay(page, n)


# ── single-key shortcuts ─────────────────────────────────────────────────────
def test_keys_need_a_selection_and_ignore_typing(page):
    topo(page)
    page.keyboard.press("e")
    page.wait_for_selector(".qol-toast:has-text('Select a workload first')")
    page.keyboard.press("/")
    inp = page.locator(".odc-topology-filter-bar input[type=text]:not([aria-autocomplete]), .odc-topology-filter-bar input[type=search]").first
    assert inp.evaluate("e => e === document.activeElement"), "/ focuses search"
    page.keyboard.type("rect")  # typing r/e/c/t into the search box must not trigger anything
    page.wait_for_timeout(400)
    assert page.locator("[data-qol=confirm-bar], [data-qol=count-editor], .qol-modal-back").count() == 0
    assert inp.input_value() == "rect"


def test_slash_search_enter_selects(page):
    topo(page)
    page.keyboard.press("/"); page.keyboard.type("postgres"); page.wait_for_timeout(300); page.keyboard.press("Enter")
    page.wait_for_function("new URLSearchParams(location.search).get('selectId')")
    page.wait_for_selector('[data-qol=topo-workload][title$=" postgres-db"]', state="attached")


def test_R_confirm_bar_enter_and_esc(page):
    topo(page); click_node(page, "storefront-frontend")
    dep = f"/apis/apps/v1/namespaces/{NS}/deployments/storefront-frontend"
    stamp = lambda: (k8s(page, dep)["spec"]["template"]["metadata"].get("annotations") or {}).get("kubectl.kubernetes.io/restartedAt")
    before = stamp()
    page.keyboard.press("r")
    bar = page.locator("[data-qol=confirm-bar]"); bar.wait_for()
    assert "storefront-frontend" in bar.inner_text()
    box = bar.bounding_box(); assert box["y"] < 300, "bar sits at the top of the graph"
    shot(page, "confirm-bar")
    page.keyboard.press("Escape")
    assert bar.count() == 0 and stamp() == before
    assert page.locator("[data-qol=topo-card]").count() == 1, "Esc on the bar doesn't also close the side panel"
    page.keyboard.press("R"); bar.wait_for(); page.keyboard.press("Enter")
    page.wait_for_selector(".qol-toast--success")
    t0 = time.time()
    while stamp() == before:
        assert time.time() - t0 < 5; page.wait_for_timeout(200)


def test_E_edits_count_on_the_node(page):
    topo(page)
    dep = f"/apis/apps/v1/namespaces/{NS}/deployments/storefront-frontend"
    n = k8s(page, dep)["spec"]["replicas"]
    try:
        node(page, "storefront-frontend").click()
        page.keyboard.press("e")  # straight after selecting
        page.wait_for_timeout(900)
        ed = page.locator("[data-qol=count-edit]"); ed.wait_for()
        assert ed.evaluate("e => e === document.activeElement") and ed.input_value() == str(n)
        eb, nb = ed.bounding_box(), node(page, "storefront-frontend").bounding_box()
        cx, cy = eb["x"] + eb["width"] / 2, eb["y"] + eb["height"] / 2
        assert nb["x"] < cx < nb["x"] + nb["width"] and nb["y"] < cy < nb["y"] + nb["height"], "editor sits on the node"
        shot(page, "count-edit")
        ed.fill("abc"); ed.press("Enter")
        assert "Whole number" in page.locator("[data-qol=count-edit-hint]").inner_text()
        ed.press("Escape")
        assert page.locator("[data-qol=count-editor]").count() == 0
        page.wait_for_timeout(500); assert k8s(page, dep)["spec"]["replicas"] == n
        page.keyboard.press("E"); ed.wait_for()
        ed.press("ArrowUp"); assert ed.input_value() == str(n + 1)
        ed.press("Enter")
        t0 = time.time()
        while k8s(page, dep)["spec"]["replicas"] != n + 1:
            assert time.time() - t0 < 5; page.wait_for_timeout(200)
        assert page.locator("[data-qol=count-editor]").count() == 0
    finally:
        k8s(page, dep, "PATCH", {"spec": {"replicas": n}})


def test_C_opens_configmap(page):
    topo(page); click_node(page, "postgres-db")  # exactly one ConfigMap
    page.keyboard.press("c")
    page.wait_for_selector("[data-qol=cm-editor]")
    assert "postgres-init-scripts" in page.locator("[data-qol=cm-editor]").inner_text()
    page.locator("[data-qol=cm-back]").click()
    topo(page); click_node(page, "storefront-frontend")  # two: a picker
    page.wait_for_timeout(500)
    page.keyboard.press("c")
    page.wait_for_selector("[data-qol=cm-pick]")


# ── multi-select: Ctrl+click nodes / groups ──────────────────────────────────
SF_DEP = f"/apis/apps/v1/namespaces/{NS}/deployments/storefront-frontend"


def msel_ids(page):
    return page.evaluate("[...document.querySelectorAll('g[data-qol-msel]')].map(g => g.querySelector(':scope > g[data-test-id]').getAttribute('data-test-id')).sort()")


def group_label(page, name):
    return page.locator(f'g[data-type=part-of][data-id="group:{name}"] [data-test=group-label-text]').first


def test_ctrl_click_nodes_and_groups(page):
    topo(page)
    node(page, "storefront-frontend").click(modifiers=["Control"])
    node(page, PAY).click(modifiers=["Control"])
    bar = page.locator("[data-qol=msel-bar]"); bar.wait_for()
    assert msel_ids(page) == sorted(["storefront-frontend", PAY])
    assert "2 selected" in bar.inner_text()
    assert not page.evaluate("new URLSearchParams(location.search).get('selectId')"), "Ctrl+click doesn't select the node"
    group_label(page, "backend").click(modifiers=["Control"], force=True)
    page.wait_for_function("document.querySelectorAll('g[data-qol-msel]').length === 4")
    assert "4 selected" in bar.inner_text()
    shot(page, "multi-select")
    group_label(page, "backend").click(modifiers=["Control"], force=True)  # again: unselects that group
    page.wait_for_function("document.querySelectorAll('g[data-qol-msel]').length === 2")
    node(page, PAY).click(modifiers=["Control"])  # a node again: unselects it
    assert msel_ids(page) == ["storefront-frontend"]
    page.keyboard.press("Escape")
    page.wait_for_selector("[data-qol=msel-bar]", state="detached")
    assert not msel_ids(page)


def test_ctrl_click_starts_from_current_selection_and_plain_click_clears(page):
    topo(page); click_node(page, "postgres-db")
    node(page, PAY).click(modifiers=["Control"])
    assert msel_ids(page) == sorted([PAY, "postgres-db"])
    node(page, PAY).click()  # plain click
    page.wait_for_selector("[data-qol=msel-bar]", state="detached")
    page.wait_for_selector(f'[data-qol=topo-workload][title$=" {PAY}"]', state="attached")


def test_shift_click_and_modifier_arrows_extend_selection(page):
    topo(page)
    node(page, "storefront-frontend").click(modifiers=["Shift"])
    node(page, PAY).click(modifiers=["Shift"])
    page.locator("[data-qol=msel-bar]").wait_for()
    assert msel_ids(page) == sorted(["storefront-frontend", PAY]), "Shift+click works like Ctrl+click"
    page.keyboard.press("Escape"); page.wait_for_selector("[data-qol=msel-bar]", state="detached")
    click_node(page, "postgres-db"); page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("Shift+ArrowRight"); page.wait_for_timeout(400)
    assert len(msel_ids(page)) == 2 and "postgres-db" in msel_ids(page), "Shift+→ adds the next node"
    page.keyboard.press("Control+ArrowRight"); page.wait_for_timeout(400)
    assert len(msel_ids(page)) == 3, "Ctrl+→ adds one more"
    page.keyboard.press("Shift+L"); page.wait_for_timeout(400)
    assert len(msel_ids(page)) == 4, "Shift+L too"
    page.keyboard.press("Escape"); page.wait_for_selector("[data-qol=msel-bar]", state="detached")


def test_multi_count_up_down(page):
    topo(page)
    a, b = k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]
    try:
        node(page, "storefront-frontend").click(modifiers=["Control"]); node(page, PAY).click(modifiers=["Control"])
        page.locator("[data-qol=msel-up]").click(); page.locator("[data-qol=msel-up]").click()
        assert "+2 each" in page.locator("[data-qol=msel-meta]").inner_text()
        t0 = time.time()
        while (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) != (a + 2, b + 2):
            assert time.time() - t0 < 8; page.wait_for_timeout(250)
        page.mouse.move(5, 500)
        page.keyboard.press("ArrowDown"); page.keyboard.press("-")
        t0 = time.time()
        while (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) != (a, b):
            assert time.time() - t0 < 8; page.wait_for_timeout(250)
        page.locator("[data-qol=msel-set]").fill("1"); page.locator("[data-qol=msel-set]").press("Enter")
        t0 = time.time()
        while (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) != (1, 1):
            assert time.time() - t0 < 8; page.wait_for_timeout(250)
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": a}}); k8s(page, PAY_DEP, "PATCH", {"spec": {"replicas": b}})


def test_multi_toggle(page):
    topo(page)
    a, b = k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]
    try:
        node(page, "storefront-frontend").click(modifiers=["Control"]); node(page, PAY).click(modifiers=["Control"])
        page.keyboard.press("t")
        page.wait_for_selector("[data-qol=modal-confirm]")
        txt = page.locator(".qol-modal").inner_text()
        assert "Turn 2 workloads off" in txt and f"{a} → off" in txt
        page.keyboard.press("Enter")
        page.wait_for_function("document.querySelectorAll('g[data-qol-off]').length === 2", timeout=15000)
        assert "Turn on" in page.locator("[data-qol=msel-toggle]").inner_text()
        shot(page, "multi-toggled-off")
        page.keyboard.press("t"); page.wait_for_selector("[data-qol=modal-confirm]")
        assert "Turn 2 workloads on" in page.locator(".qol-modal").inner_text()
        page.keyboard.press("Enter")
        page.wait_for_function("document.querySelectorAll('g[data-qol-off]').length === 0", timeout=15000)
        assert (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) == (a, b)
    finally:
        for dep, n in [(SF_DEP, a), (PAY_DEP, b)]:
            k8s(page, dep, "PATCH", {"metadata": {"annotations": {"qol.ocp/paused-replicas": None}}, "spec": {"replicas": n}})


@pytest.mark.parametrize("w", WORKLOADS)
def test_side_panel_has_no_stray_text(page, w):
    topo(page); click_node(page, w)
    page.wait_for_selector("[data-qol=topo-card] [data-qol=term]")
    stray = page.evaluate("[...document.querySelector('[data-qol=topo-card]').childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent)")
    assert not stray, stray


# ── session history: undo / redo ─────────────────────────────────────────────
def test_history_undo_redo_scale(page):
    topo(page); click_node(page, SF)
    assert page.locator("[data-qol=hist]").count() == 0, "no pill before any change"
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        blur(page); page.keyboard.press("k")
        wait_replicas(page, SF_DEP, before + 1)
        pill = page.locator("[data-qol=hist]"); pill.wait_for()
        assert page.locator("[data-qol=hist-count]").inner_text() == "1"
        assert f"{before} → {before + 1}" in page.locator("[data-qol=hist-undo]").get_attribute("title")
        # the pill sits next to the zoom controls, not on top of them or the side panel
        bar = page.locator(".pf-topology-control-bar").bounding_box(); pb = pill.bounding_box()
        assert pb["x"] >= bar["x"] + bar["width"] and abs((pb["y"] + pb["height"]) - (bar["y"] + bar["height"])) < 4, (bar, pb)
        blur(page); page.keyboard.press("u")
        wait_replicas(page, SF_DEP, before)
        page.wait_for_selector(".qol-toast:has-text('Undid')")
        assert page.locator("[data-qol=hist-redo]").is_enabled() and not page.locator("[data-qol=hist-undo]").is_enabled()
        page.keyboard.press("Shift+U")
        wait_replicas(page, SF_DEP, before + 1)
        page.locator("[data-qol=hist-undo]").click()
        wait_replicas(page, SF_DEP, before)
        page.locator("[data-qol=hist-open]").click()
        items = page.locator("[data-qol=hist-item]")
        assert items.count() == 1 and "undone" in items.first.inner_text()
        shot(page, "history-panel")
        page.keyboard.press("Escape")
        assert page.locator("[data-qol=hist-panel]").count() == 0
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_history_undo_toggle_off_and_survives_reload(page):
    topo(page); click_node(page, PAY)
    n = k8s(page, PAY_DEP)["spec"]["replicas"]
    try:
        page.locator("[data-qol=topo-toggle]").click()
        page.wait_for_selector("[data-qol=modal-confirm]"); page.keyboard.press("Enter")
        wait_replicas(page, PAY_DEP, 0)
        page.reload(); page.wait_for_selector("[data-qol=hist]", timeout=20000)
        assert "Turned" in page.locator("[data-qol=hist-undo]").get_attribute("title") and "off" in page.locator("[data-qol=hist-undo]").get_attribute("title")
        page.goto(f"{BASE}/k8s/ns/{NS}/deployments"); page.wait_for_selector("[data-qol=hist]", timeout=20000)
        page.mouse.click(5, 500); blur(page)
        page.keyboard.press("Control+z")  # Ctrl+Z works outside topology too
        wait_replicas(page, PAY_DEP, n)
        assert "qol.ocp/paused-replicas" not in (k8s(page, PAY_DEP)["metadata"].get("annotations") or {}), "the off marker is removed too"
    finally:
        _restore_pay(page, n)


def test_history_new_change_drops_redo(page):
    topo(page); click_node(page, SF)
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        blur(page); page.keyboard.press("k"); wait_replicas(page, SF_DEP, before + 1)
        blur(page); page.keyboard.press("u"); wait_replicas(page, SF_DEP, before)
        page.wait_for_function("!document.querySelector('[data-qol=hist-redo]').disabled")
        page.wait_for_timeout(600)
        blur(page); page.keyboard.press("k"); page.keyboard.press("k")
        wait_replicas(page, SF_DEP, before + 2)
        page.wait_for_function("document.querySelector('[data-qol=hist-redo]').disabled")
        page.locator("[data-qol=hist-open]").click()
        txt = page.locator("[data-qol=hist-list]").inner_text()
        assert "dropped" in txt and f"{before} → {before + 2}" in txt, txt
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_history_undo_asks_when_changed_since(page):
    topo(page); click_node(page, SF)
    before = k8s(page, SF_DEP)["spec"]["replicas"]
    try:
        blur(page); page.keyboard.press("k"); wait_replicas(page, SF_DEP, before + 1)
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before + 3}})  # someone else scales it
        blur(page); page.keyboard.press("u")
        page.wait_for_selector("[data-qol=modal-confirm]")
        assert "changed since" in page.locator(".qol-modal").inner_text()
        page.keyboard.press("Escape"); page.wait_for_timeout(800)
        assert k8s(page, SF_DEP)["spec"]["replicas"] == before + 3, "cancel leaves it alone"
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": before}})


def test_history_multi_select_is_one_entry(page):
    topo(page)
    a, b = k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]
    try:
        node(page, SF).click(modifiers=["Control"]); node(page, PAY).click(modifiers=["Control"])
        page.locator("[data-qol=msel-up]").click()
        t0 = time.time()
        while (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) != (a + 1, b + 1):
            assert time.time() - t0 < 8; page.wait_for_timeout(250)
        page.wait_for_function("document.querySelector('[data-qol=hist-count]')?.textContent === '1'")
        page.keyboard.press("Escape")  # clear the selection
        blur(page); page.keyboard.press("u")
        t0 = time.time()
        while (k8s(page, SF_DEP)["spec"]["replicas"], k8s(page, PAY_DEP)["spec"]["replicas"]) != (a, b):
            assert time.time() - t0 < 8; page.wait_for_timeout(250)
    finally:
        k8s(page, SF_DEP, "PATCH", {"spec": {"replicas": a}}); _restore_pay(page, b)


def test_history_undo_configmap_save(page):
    topo(page); click_node(page, "postgres-db")
    path = f"/api/v1/namespaces/{NS}/configmaps/postgres-init-scripts"
    orig = k8s(page, path)["data"]
    try:
        page.locator("[data-qol=topo-cm]").first.click()
        ta = page.locator("[data-qol=cm-text]"); ta.wait_for()
        ta.press("Control+End"); ta.type("\n-- hist")
        page.locator("[data-qol=cm-save]").click()
        page.wait_for_selector(".qol-toast:has-text('Saved ConfigMap')")
        assert k8s(page, path)["data"] != orig
        page.locator("[data-qol=cm-back]").click()
        page.locator("[data-qol=hist-undo]").click()
        t0 = time.time()
        while k8s(page, path)["data"] != orig:
            assert time.time() - t0 < 6; page.wait_for_timeout(200)
    finally:
        cur = k8s(page, path); cur["data"] = orig
        page.evaluate("""async ([p, b]) => fetch('/api/kubernetes' + p, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json',
            'X-CSRFToken': (document.cookie.match(/csrf-token=([^;]+)/) || [])[1] || '' }, body: JSON.stringify(b) })""", [path, cur])


def test_history_restart_is_listed_but_not_undoable(page):
    topo(page); click_node(page, SF)
    page.locator("[data-qol=topo-restart]").click()
    page.wait_for_selector("[data-qol=modal-confirm]"); page.keyboard.press("Enter")
    page.wait_for_selector("[data-qol=hist]")
    assert not page.locator("[data-qol=hist-undo]").is_enabled()
    page.locator("[data-qol=hist-open]").click()
    assert "can't undo" in page.locator("[data-qol=hist-list]").inner_text()
