# OpenShift Console QOL (Chrome extension)

Quality-of-life additions for the OpenShift 4.16 web console. It works on any console URL:
it activates only on pages that serve the console (`window.SERVER_FLAGS`) and calls the
cluster through the console's own `/api/kubernetes` proxy, so it has exactly your permissions.

## Features

| Feature | Where |
|---|---|
| **Full names**: removes ellipsis truncation; Name/Owner columns are sized to fit (optional single-line mode) | all list tables, dropdowns, breadcrumbs |
| **Ctrl+F find**: lists are virtualized, so browser find misses off-screen rows; this searches every row via the API. Enter opens the resource, Shift+Enter applies the query as the table's name filter, Ctrl+F twice opens the browser's own find. | any list page |
| **Pod selection + hotbar**: checkboxes on pod rows, header "select all" (respects the name filter). Hotbar: **Restart rollout**, **Scale to 0**, **Scale to N**, **Combined logs**, **Delete pod**, **Copy names**, ConfigMap links | pods lists; pod details page (current pod) |
| **Pod menu additions** (row kebab and details "Actions"): ConfigMap shortcuts (volumes, projected, envFrom, env valueFrom), combined logs of the workload, select for hotbar, copy name | pods |
| **Workload menu additions**: combined logs, Scale to 0, Scale to… | Deployments, StatefulSets, DaemonSets, DeploymentConfigs, ReplicaSets |
| **Combined log stream**: all pods (and containers) in one live view with colour-coded sources, text or `/regex/` filter, per-pod mute chips, timestamps, wrap, follow, pause, download, resizable/maximisable. New pods join automatically after restarts and scaling. | hotbar, menus, "Project logs" button, Alt+Shift+L |
| **Unhealthy pod highlighting**: CrashLoopBackOff/error rows red, pending rows amber, restarts > 0 in red | pods lists |
| **Copy-name buttons** | next to names in lists and page titles |
| **Topology graph view**: one click on a node puts a QOL card at the top of the side panel: laid out like the console's own Details (label / value rows, PatternFly link buttons), right below the pod circle (under the tabs on Resources): **Quick actions** (Restart rollout, Turn off / on, All pod logs, Copy name), **ConfigMaps** (links that open the in-panel editor; Ctrl+click opens the page) and **Logs**. Selecting a node that would sit under the side panel pans the graph just enough to show it. Node labels show the full name, wrapping at `-` only past ~220 px (two lines instead of four), re-applied before the browser paints so hovering never flashes the truncated look; with *Display options → Pod count* on, the centre shows just the number, large (no "pods" / "Scaled to 0" subtext; switch off in the popup: *Pod count as one big number*). If a label still overlaps another node or label, the node is moved apart (via the topology model, so links follow; never while you drag). | Topology → graph view |
| **Pod logs in the side panel**: a small read-only black terminal streams **one pod** (←/→ with it focused switch pods). The single **Expand** button next to "Logs" opens a large logs window: a tab per pod, container picker, text or `/regex/` filter, Follow, Wrap, Download, ←/→ to switch pods, Esc closes. | Topology → graph view, side panel |
| **ConfigMap editor**: ConfigMaps open inside the side panel as an editable code view (tab per key, line numbers, changed lines marked, Tab indents) with **Save** / **Revert** underneath (Ctrl+S saves). **Ctrl+F** inside the editor opens its own find bar (plain text, case-insensitive): every match is highlighted, the current one stronger, with a `n / N` count; Enter / Shift+Enter (or ‹ ›, F3) step through them, Esc closes it and leaves the match selected in the text. Below, **Changes** lists a VS Code-style red/green diff for every save made here and every change noticed on the server while it is open, newest first, each with **Restore before**. If someone else saves meanwhile, a banner says so before you overwrite. History is kept in the browser (ConfigMaps have none). | Topology → graph view, side panel |
| **Pod shape**: circle (default), hexagon or square, picked in the toolbar popup; the shape is the pod and its outline shows the status colours; selection/hover styling and the search halo follow the shape. Workloads inside Helm releases get it too. | Topology → graph view |
| **Turn off / on (toggle)**: scales a workload to 0 and remembers its count in a `qol.ocp/paused-replicas` annotation; the node greys out with an "off · 14" pill and toggling again restores the 14. Side-panel button or **T**, always confirmed. | Topology → graph view |
| **Single-key shortcuts** (select a node first): **/** search (Enter selects the match and keeps the query), **H / L** previous / next node (by position, wrapping round all workloads; with a search set, previous / next match; Esc clears the search), **K / J** one pod more / fewer (quick presses add up; the node and the side panel show the new count at once and keep it until the pods have caught up), **R** restart (confirm bar: Enter yes / Esc no), **E** edit the pod count right on the node (Enter / Esc), **T** turn off/on, **C** ConfigMap (filebeat ConfigMaps are never offered). The arrow keys do the same as H J K L (← ↓ ↑ →), except in the pod-log terminal (where ←/→ switch pods). Ignored while typing in a field; can be switched off in the popup. | Topology → graph view |
| **Multi-select**: Ctrl/⌘+click or Shift+click nodes to select several; **Shift/Ctrl + ← →** (or **Shift + H / L**) moves to the next node and adds it to the selection. Ctrl/Shift+click an application group or Helm release selects all its workloads (again: unselects them). A bar offers −1 / +1 (also K J ↑ ↓ + −), "set all to", Toggle (T, one confirmation listing each) and Clear (Esc); E jumps to "set all", R restarts them all. A plain click on the graph clears it. | Topology → graph view |
| **Dead pod logs**: when the pod you are watching is deleted or its container crashes, the log stays as it was and a footer offers **Reload dead pod** (moves to the replacement / restarted container). | Topology side panel, logs window |
| **Application group colors**: each group (`app.kubernetes.io/part-of`) gets its own pastel color from a hash of its name, kept at least ~40° of hue apart from the others. **Helm releases** are coloured the same way (by release name; their dashed outline stays). Click a group or release to recolor it (a row of 12 dots at the bottom of its side panel, **Auto** to reset); recolors are saved per group name and listed in the popup (Helm releases as "name (Helm)"). Toggle in the popup. | Topology → graph view |
| **Topology search jumps to matches**: **Ctrl+F** jumps into "Find by name", which also matches **pod names** (a pod focuses its workload's node). Workload matches appear instantly; pod names come from a small metadata-only index loaded when the field gets focus (cached 30 s). The current match is centred and gets a gold halo; with several matches use **‹ n / N ›** next to the field or **←/→** (cursor at the end). Enter opens the match and ends the search, Esc clears it; clicking out hides the results until you come back to the field. | Topology → graph view |
| **Session history with undo / redo**: every change made through the extension (scale, ± / K / J, set count, turn off / on, restart, ConfigMap save; multi-select and hotbar batches as one entry) is listed in a small History pill (↶ ↷ and the list; next to the zoom controls in topology, bottom-left elsewhere). Undo puts back exactly what was there (replicas, the off marker, ConfigMap data), redo re-applies it; if the object changed since, it asks first. Restarts are listed but can't be undone; a new change drops the redo branch. **U** / **⇧U** in topology, **Ctrl+Z** / **Ctrl+Shift+Z** anywhere outside text fields. Kept per tab in `sessionStorage` (survives reloads). | everywhere |
| **Dark theme**: follows the console theme (User Preferences → Theme, or System default) | everywhere |

Restart rollout uses the right mechanism per owner: Deployment/StatefulSet/DaemonSet get the
`kubectl.kubernetes.io/restartedAt` annotation (same as `oc rollout restart`), DeploymentConfigs are
re-instantiated, and bare ReplicaSets/RCs/pods have their pods deleted. Every destructive action asks
for confirmation first.

Shortcuts: `Ctrl+F` find (topology: search field) · `Alt+Shift+L` combined logs for the current pod/workload/project · `Esc` close.
Toolbar popup: toggle each feature, pick the topology pod shape.

## Install

Chrome / Chromium / Edge (Manifest V3, Chrome 110+):

* **Develop:** `chrome://extensions` → enable *Developer mode* → *Load unpacked* → pick this folder.
  After editing a file, press the reload icon on the extension card and refresh the console tab.
* **Package:** `python3 build.py` → `dist/openshift-console-qol-<version>.zip` (Chrome Web Store upload,
  or unzip and *Load unpacked* on another machine).

## Test

`test/e2e.py` drives real Chromium (Selenium, the extension loaded unpacked) against a console and checks every
feature, verifying effects through the API, plus 4.5:1 text-contrast checks (160 checks per theme, light and dark).

It runs against the mock console in `mock/`: a real OpenShift 4.16 console image backed by a plain kube-apiserver,
etcd and a fake kubelet, seeded with the `demo-shop` workloads from `mock/workloads.yaml`
(`mock/up.sh` starts it on port 9000; keys and tokens are generated on first start into `mock/pki/`, which is git-ignored).
It needs Docker Compose, Kubernetes control-plane binaries in `bin/` (`kube-apiserver`, `kube-controller-manager`,
`kube-scheduler`, `kubectl`; upstream **v1.31+** works, older ones reject CEL rules in the OpenShift CRDs) and the
OpenShift 4.16 CRDs in `src/api` (`git clone -b release-4.16 https://github.com/openshift/api src/api`; a sparse
checkout of `config`, `console`, `quota`, `route` and `operator/v1` is enough).

```sh
mock/up.sh
docker build -t qol-chrome-test test/
docker run --rm --network host --shm-size 1g -v $PWD:/ext:ro -v $PWD/test/out:/out \
  qol-chrome-test python3 /ext/test/e2e.py http://<console-host>:9000 /ext /out [light|dark]
```

`test/playwright/` is a Playwright (pytest) suite for UI/UX and robustness: every page loads without errors
or sideways scrolling, labels and group boxes never overlap at 1280/1600/1920 widths, the side-panel actions are
complete and keyboard-usable, the selected node is never left under the panel, rapid node switching leaves
exactly one card/terminal, H/L walk every node and every search match, K/J and the stepper batch presses,
stepping to 0 asks first, the count field rejects bad input, undo / redo (scale, toggle, multi-select,
ConfigMap save, drift prompt, dropped redo branch, Ctrl+Z off-topology, survives reload), every test leaves the
cluster as it found it, the logs window doesn't leak sockets, unsaved
ConfigMap edits aren't dropped silently, search latency, idle DOM churn, long frames, group colors, and the popup
(77 tests per theme):

```sh
docker run --rm --network host --shm-size 1g -v $PWD:/ext:ro -v $PWD/test/out:/out \
  -e QOL_BASE=http://<console-host>:9000 -e QOL_THEME=light -w /ext/test/playwright \
  qol-chrome-test python3 -m pytest -q
```

The run scales `storefront-frontend` and edits/restores one ConfigMap key; it leaves the cluster as it found it
(except node positions, which the console remembers).

## Layout

| Path | What |
|---|---|
| `manifest.json`, `content.js` | MV3 manifest; content script that detects the console and injects `page.js` / `page.css` |
| `page.js`, `page.css` | everything that runs in the console page (uses the console's own API proxy and session) |
| `popup.html`, `popup.js` | toolbar popup: feature toggles, pod shape |
| `build.py` | packages `dist/openshift-console-qol-<version>.zip` |
| `test/` | Selenium e2e suite + Chromium test image |
| `mock/` | mock OpenShift console stack used by the tests |
