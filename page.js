// OpenShift Console QOL — runs in the console's page context (injected by content.js).
// Talks to the cluster through the console's own proxy (/api/kubernetes) with the
// console session cookie + CSRF token, so it has exactly the user's permissions.
(() => {
  'use strict';
  if (window.__ocpQol) return;
  window.__ocpQol = { version: '1.7.6' };

  // ───────────────────────────── settings & utils ─────────────────────────────
  let S = {};
  try { S = JSON.parse(document.documentElement.dataset.ocpQolSettings || '{}'); } catch (e) { S = {}; }
  const applySettingsClasses = () => {
    const c = document.documentElement.classList;
    c.toggle('qol-full-names', !!S.fullNames);
    c.toggle('qol-single-line', !!S.singleLineNames);
    c.toggle('qol-highlight', !!S.highlightRows);
  };
  applySettingsClasses();
  document.addEventListener('ocp-qol-settings', (e) => {
    try { S = JSON.parse(e.detail); } catch (err) { return; }
    applySettingsClasses();
    schedule();
  });

  const BASE = ((window.SERVER_FLAGS && window.SERVER_FLAGS.basePath) || '/').replace(/\/?$/, '/');
  const K8S = BASE + 'api/kubernetes';

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k in n && typeof v !== 'string') n[k] = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : String(kid));
    return n;
  };
  // Inline SVG icons (no dependency on emoji/symbol fonts).
  const ICONS = {
    restart: 'M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
    power: 'M11 2h2v10h-2zM16.6 5.4l1.4-1.4A9 9 0 1 1 6 4l1.4 1.4A7 7 0 1 0 16.6 5.4z',
    logs: 'M4 5h16v2H4zm0 4h16v2H4zm0 4h10v2H4zm0 4h13v2H4z',
    trash: 'M9 3h6l1 1h4v2H4V4h4zM6 8h12l-1 13H7z',
    copy: 'M8 3h11v13h-2V5H8zM5 7h10v14H5z',
    search: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
    close: 'M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z',
    expand: 'M4 4h7v2H7.4l4.3 4.3-1.4 1.4L6 7.4V11H4zm16 16h-7v-2h3.6l-4.3-4.3 1.4-1.4 4.3 4.3V13h2z',
    download: 'M11 3h2v9.2l3.3-3.3 1.4 1.4L12 16l-5.7-5.7 1.4-1.4 3.3 3.3zM4 18h16v2H4z',
    scale: 'M12 2l5 5-1.4 1.4L13 5.8V11h-2V5.8L8.4 8.4 7 7zm0 20l-5-5 1.4-1.4 2.6 2.6V13h2v5.2l2.6-2.6L17 17z',
    minus: 'M5 11h14v2H5z',
    chevLeft: 'M15.4 6.4 14 5l-7 7 7 7 1.4-1.4L9.8 12z',
    chevRight: 'M8.6 6.4 10 5l7 7-7 7-1.4-1.4 5.6-5.6z',
    plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
    configmap: 'M6 2h9l5 5v15H6zm8 1.5V8h4.5zM8.5 11h7v1.6h-7zm0 3.2h7v1.6h-7zm0 3.2h4.5V19H8.5z',
    lock: 'M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10zm2 0h6V7a3 3 0 0 0-6 0z',
    undo: 'M12.5 8c-2.65 0-5.05 1-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z',
    redo: 'M18.4 10.6C16.55 9 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z',
    history: 'M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
  };
  const ico = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'qol-ico');
    const pth = document.createElementNS('http://www.w3.org/2000/svg', 'path'); pth.setAttribute('d', ICONS[name]); pth.setAttribute('fill', 'currentColor'); pth.setAttribute('fill-rule', 'evenodd');
    s.append(pth); return s;
  };
  const typingIn = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const csrf = () => {
    const m = document.cookie.match(/(?:^|;\s*)csrf-token=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  };
  async function api(method, path, body, contentType) {
    const headers = { Accept: 'application/json', 'X-CSRFToken': csrf() };
    if (body !== undefined) headers['Content-Type'] = contentType || 'application/json';
    const r = await fetch(K8S + path, {
      method, headers, credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let json; try { json = text ? JSON.parse(text) : {}; } catch (e) { json = { message: text }; }
    if (!r.ok) throw new Error(json.message || `${method} ${path} → HTTP ${r.status}`);
    return json;
  }
  const enc = encodeURIComponent;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Client-side navigation through the console's react-router history.
  function go(path) {
    const url = BASE + path.replace(/^\//, '');
    history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }

  // ─────────────────────────────── toasts & modal ──────────────────────────────
  let toastBox;
  function toast(msg, kind = 'info', ms = 4500) {
    if (!toastBox || !toastBox.isConnected) toastBox = document.body.appendChild(el('div', { class: 'qol-toasts' }));
    const t = el('div', { class: `qol-toast qol-toast--${kind}`, role: 'status' }, msg);
    toastBox.append(t);
    setTimeout(() => { t.classList.add('qol-toast--out'); setTimeout(() => t.remove(), 300); }, ms);
  }
  function modal({ title, body, confirmLabel = 'Confirm', danger = false, input }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      let field;
      const close = (val) => { back.remove(); document.removeEventListener('keydown', onKey, true); prev && prev.focus && prev.focus(); resolve(val); };
      const ok = () => close(input ? field.value : true);
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); ok(); }
      };
      if (input) field = el('input', { class: 'qol-input', type: input.type || 'text', value: input.value ?? '', min: input.min, 'aria-label': input.label || title });
      const back = el('div', { class: 'qol-modal-back', onclick: (e) => { if (e.target === back) close(null); } },
        el('div', { class: 'qol-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          el('h2', { class: 'qol-modal__title' }, title),
          el('div', { class: 'qol-modal__body' }, body || '', field || ''),
          el('div', { class: 'qol-modal__actions' },
            el('button', { class: `qol-btn ${danger ? 'qol-btn--danger' : 'qol-btn--primary'}`, 'data-qol': 'modal-confirm', onclick: ok }, confirmLabel),
            el('button', { class: 'qol-btn', 'data-qol': 'modal-cancel', onclick: () => close(null) }, 'Cancel'))));
      document.body.append(back);
      document.addEventListener('keydown', onKey, true);
      (field || back.querySelector('[data-qol=modal-confirm]')).focus();
      if (field && field.select) field.select();
    });
  }

  // ─────────────────────────────── models & routes ─────────────────────────────
  const M = (kind, plural, group, version, extra = {}) => ({ kind, plural, group, version, namespaced: true, ...extra });
  const MODELS = [
    M('Pod', 'pods', '', 'v1'),
    M('Deployment', 'deployments', 'apps', 'v1', { scalable: true, restart: 'patch' }),
    M('StatefulSet', 'statefulsets', 'apps', 'v1', { scalable: true, restart: 'patch' }),
    M('DaemonSet', 'daemonsets', 'apps', 'v1', { restart: 'patch' }),
    M('ReplicaSet', 'replicasets', 'apps', 'v1', { scalable: true, restart: 'pods' }),
    M('DeploymentConfig', 'deploymentconfigs', 'apps.openshift.io', 'v1', { scalable: true, restart: 'instantiate' }),
    M('ReplicationController', 'replicationcontrollers', '', 'v1', { scalable: true, restart: 'pods' }),
    M('Job', 'jobs', 'batch', 'v1'),
    M('CronJob', 'cronjobs', 'batch', 'v1'),
    M('Service', 'services', '', 'v1'),
    M('Route', 'routes', 'route.openshift.io', 'v1'),
    M('ConfigMap', 'configmaps', '', 'v1'),
    M('Secret', 'secrets', '', 'v1'),
    M('PersistentVolumeClaim', 'persistentvolumeclaims', '', 'v1'),
    M('BuildConfig', 'buildconfigs', 'build.openshift.io', 'v1'),
    M('Build', 'builds', 'build.openshift.io', 'v1'),
    M('ImageStream', 'imagestreams', 'image.openshift.io', 'v1'),
    M('Namespace', 'namespaces', '', 'v1', { namespaced: false }),
    M('Project', 'projects', 'project.openshift.io', 'v1', { namespaced: false }),
    M('Node', 'nodes', '', 'v1', { namespaced: false }),
  ];
  const BY_PLURAL = Object.fromEntries(MODELS.map((m) => [m.plural, m]));
  const BY_KIND = Object.fromEntries(MODELS.map((m) => [m.kind, m]));
  const modelFromSegment = (seg) => {
    if (!seg) return null;
    if (seg.includes('~')) return BY_KIND[seg.split('~')[2]] || null;
    return BY_PLURAL[seg] || null;
  };
  const collPath = (m, ns) => {
    const prefix = m.group ? `/apis/${m.group}/${m.version}` : '/api/v1';
    return m.namespaced && ns ? `${prefix}/namespaces/${enc(ns)}/${m.plural}` : `${prefix}/${m.plural}`;
  };
  const objPath = (m, ns, name) => `${collPath(m, ns)}/${enc(name)}`;
  const consoleHref = (m, ns, name) => (m.namespaced ? `/k8s/ns/${ns}/${m.plural}/${name}` : `/k8s/cluster/${m.plural}/${name}`);

  function parseConsolePath(pathname) {
    let p = pathname;
    if (BASE !== '/' && p.startsWith(BASE)) p = '/' + p.slice(BASE.length);
    let m = p.match(/^\/k8s\/ns\/([^/]+)\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/);
    if (m) return { ns: decodeURIComponent(m[1]), model: modelFromSegment(m[2]), seg: m[2], name: m[3] && decodeURIComponent(m[3]), tab: m[4] };
    m = p.match(/^\/k8s\/all-namespaces\/([^/]+)/);
    if (m) return { ns: null, allNs: true, model: modelFromSegment(m[1]), seg: m[1] };
    m = p.match(/^\/k8s\/cluster\/([^/]+)(?:\/([^/]+))?/);
    if (m) return { ns: null, model: modelFromSegment(m[1]), seg: m[1], name: m[2] && decodeURIComponent(m[2]) };
    m = p.match(/^\/(?:topology|add|project-details)\/ns\/([^/]+)/);
    if (m) return { ns: decodeURIComponent(m[1]), model: null };
    return {};
  }
  const route = () => parseConsolePath(location.pathname);
  const hrefTarget = (a) => {
    try { return parseConsolePath(new URL(a.getAttribute('href'), location.origin).pathname); } catch (e) { return {}; }
  };

  // ───────────────────────────── pods & workloads ─────────────────────────────
  const podCache = new Map(); // ns/name -> {t, pod}
  async function getPod(ns, name, maxAge = 5000) {
    const k = `${ns}/${name}`; const c = podCache.get(k);
    if (c && Date.now() - c.t < maxAge) return c.pod;
    const pod = await api('GET', objPath(BY_KIND.Pod, ns, name));
    podCache.set(k, { t: Date.now(), pod });
    return pod;
  }
  const controllerRef = (o) => (o.metadata.ownerReferences || []).find((r) => r.controller) || (o.metadata.ownerReferences || [])[0];

  async function workloadOfPod(pod) {
    const ns = pod.metadata.namespace;
    const ref = controllerRef(pod);
    if (!ref) return { kind: 'Pod', name: pod.metadata.name, ns, model: BY_KIND.Pod, bare: true };
    if (ref.kind === 'ReplicaSet' || ref.kind === 'ReplicationController') {
      try {
        const rs = await api('GET', objPath(BY_KIND[ref.kind], ns, ref.name));
        const up = controllerRef(rs);
        const dcName = rs.metadata.annotations && rs.metadata.annotations['openshift.io/deployment-config.name'];
        if (up && BY_KIND[up.kind]) return { kind: up.kind, name: up.name, ns, model: BY_KIND[up.kind] };
        if (dcName) return { kind: 'DeploymentConfig', name: dcName, ns, model: BY_KIND.DeploymentConfig };
      } catch (e) { /* fall through to the RS itself */ }
    }
    if (BY_KIND[ref.kind]) return { kind: ref.kind, name: ref.name, ns, model: BY_KIND[ref.kind] };
    return { kind: ref.kind, name: ref.name, ns, model: null };
  }
  const wlKey = (w) => `${w.ns}/${w.kind}/${w.name}`;

  function selectorString(sel) {
    if (!sel) return '';
    const ml = sel.matchLabels || (sel.matchExpressions ? {} : sel); // DC/RC use a plain map
    const parts = Object.entries(ml).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${v}`);
    for (const e of sel.matchExpressions || []) {
      if (e.operator === 'In') parts.push(`${e.key} in (${e.values.join(',')})`);
      else if (e.operator === 'NotIn') parts.push(`${e.key} notin (${e.values.join(',')})`);
      else if (e.operator === 'Exists') parts.push(e.key);
      else if (e.operator === 'DoesNotExist') parts.push(`!${e.key}`);
    }
    return parts.join(',');
  }
  async function podsOfWorkload(w) {
    if (w.bare) return [await getPod(w.ns, w.name, 0)];
    const obj = await api('GET', objPath(w.model, w.ns, w.name));
    const sel = selectorString(obj.spec.selector);
    if (!sel) return [];
    const list = await api('GET', `${collPath(BY_KIND.Pod, w.ns)}?labelSelector=${enc(sel)}`);
    return list.items;
  }

  async function restartWorkload(w, podsHint = []) {
    const m = w.model;
    if (!m || w.bare || m.restart === 'pods') {
      const pods = w.bare ? podsHint : podsHint.length ? podsHint : await podsOfWorkload(w);
      for (const p of pods) await api('DELETE', objPath(BY_KIND.Pod, p.metadata.namespace, p.metadata.name));
      histOp({ type: 'restart', ns: w.ns, kind: w.kind, name: w.name });
      return `deleted ${pods.length} pod(s) of ${w.kind} ${w.name}`;
    }
    if (m.restart === 'instantiate') {
      await api('POST', `${objPath(m, w.ns, w.name)}/instantiate`,
        { kind: 'DeploymentRequest', apiVersion: 'apps.openshift.io/v1', name: w.name, latest: true, force: true });
      histOp({ type: 'restart', ns: w.ns, kind: w.kind, name: w.name });
      return `rolled out ${w.kind} ${w.name}`;
    }
    await api('PATCH', objPath(m, w.ns, w.name),
      { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } },
      'application/merge-patch+json');
    histOp({ type: 'restart', ns: w.ns, kind: w.kind, name: w.name });
    return `restarted rollout of ${w.kind} ${w.name}`;
  }
  async function scaleWorkload(w, replicas) {
    if (!w.model || !w.model.scalable) throw new Error(`${w.kind} ${w.name} cannot be scaled`);
    const before = await wlState(w).catch(() => null);
    await api('PATCH', `${objPath(w.model, w.ns, w.name)}/scale`, { spec: { replicas } }, 'application/merge-patch+json');
    if (before) histOp({ type: 'state', ns: w.ns, kind: w.kind, name: w.name, before, after: { ...before, replicas } });
    return `scaled ${w.kind} ${w.name} to ${replicas}`;
  }
  // Toggle (pause / resume): scale to 0 but remember the count on the workload itself, so
  // the node shows as "off · 14" for everyone and toggling again brings the 14 back.
  const OFF_ANN = 'qol.ocp/paused-replicas';
  function pausedReplicas(obj) {
    const v = obj && obj.metadata && obj.metadata.annotations && obj.metadata.annotations[OFF_ANN];
    const n = parseInt(v, 10);
    return Number.isInteger(n) && n > 0 && ((obj.spec && obj.spec.replicas) ?? 1) === 0 ? n : null;
  }
  async function toggleWorkload(w) {
    const path = objPath(w.model, w.ns, w.name);
    const cur = await api('GET', path);
    const saved = pausedReplicas(cur), before = stateOf(cur);
    if (saved != null) {
      await api('PATCH', path, { metadata: { annotations: { [OFF_ANN]: null } }, spec: { replicas: saved } }, 'application/merge-patch+json');
      histOp({ type: 'state', ns: w.ns, kind: w.kind, name: w.name, before, after: { replicas: saved, paused: null } });
      return `turned ${w.kind} ${w.name} back on (${saved} pod${saved === 1 ? '' : 's'})`;
    }
    const n = (cur.spec && cur.spec.replicas) ?? 1;
    if (!n) throw new Error('it is already at 0 pods');
    await api('PATCH', path, { metadata: { annotations: { [OFF_ANN]: String(n) } }, spec: { replicas: 0 } }, 'application/merge-patch+json');
    histOp({ type: 'state', ns: w.ns, kind: w.kind, name: w.name, before, after: { replicas: 0, paused: String(n) } });
    return `turned ${w.kind} ${w.name} off (was ${n} pod${n === 1 ? '' : 's'})`;
  }
  async function doToggle(w, obj, after) {
    if (!w.model || !w.model.scalable) return toast(`${w.kind} ${w.name} cannot be scaled`, 'warning');
    if (!obj) { try { obj = await api('GET', objPath(w.model, w.ns, w.name)); } catch (e) { return toast(e.message, 'error'); } }
    const saved = pausedReplicas(obj), n = (obj.spec && obj.spec.replicas) ?? 1;
    if (saved == null && !n) return toast(`${w.name} is already at 0 pods`, 'warning');
    const ok = await modal(saved != null
      ? { title: `Turn ${w.name} on?`, confirmLabel: `Turn on (${saved} pods)`, body: el('div', {}, `Scales 0 → ${saved} pods, the count it had when it was turned off.`) }
      : { title: `Turn ${w.name} off?`, confirmLabel: 'Turn off', danger: true, body: el('div', {}, `Scales ${n} → 0 pods and remembers ${n}. Toggle again (T) to bring all ${n} back.`) });
    if (!ok) return;
    try { toast(await toggleWorkload(w), 'success'); } catch (e) { toast(`Toggle ${w.name} failed: ${e.message}`, 'error'); }
    topoKey = ''; schedule(); refreshSoon(); if (after) after();
  }
  async function workloadReplicas(w) {
    if (!w.model || !w.model.scalable) return null;
    try { return (await api('GET', `${objPath(w.model, w.ns, w.name)}/scale`)).spec.replicas ?? null; } catch (e) { return null; }
  }

  // ─────────────── session history: undo / redo ───────────────
  // Every change the extension makes is recorded (kept in sessionStorage: this tab, survives
  // reloads). Undo puts back exactly what was there before (replicas, the "off" marker,
  // ConfigMap data); redo re-applies it. If the object changed since, it asks first.
  // Restarts are listed but can't be undone. A new change drops whatever was undone.
  const HIST_KEY = 'ocp-qol-history', HIST_MAX = 200;
  const hist = (() => { try { const v = JSON.parse(sessionStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } })();
  let histBatchCur = null, histMute = 0, histBusy = false;
  const histSave = () => { try { sessionStorage.setItem(HIST_KEY, JSON.stringify(hist.slice(-HIST_MAX))); } catch (e) { /* full: keep in memory */ } renderHistory(); };
  const stateOf = (obj) => ({ replicas: (obj.spec && obj.spec.replicas) ?? 1, paused: (obj.metadata.annotations || {})[OFF_ANN] ?? null });
  const wlState = async (w) => stateOf(await api('GET', objPath(w.model, w.ns, w.name)));
  const canUndo = (h) => h.ops.some((o) => o.type !== 'restart');
  function opText(o) {
    if (o.type === 'restart') return `Restarted ${o.name}`;
    if (o.type === 'cm') return `Saved ConfigMap ${o.name}`;
    const b = o.before, a = o.after;
    if (!b.paused && a.paused) return `Turned ${o.name} off (${b.replicas} → 0)`;
    if (b.paused && !a.paused && b.replicas === 0) return `Turned ${o.name} on (0 → ${a.replicas})`;
    return `Scaled ${o.name} ${b.replicas} → ${a.replicas}`;
  }
  const histLabel = (h) => h.label || (h.ops.length === 1 ? opText(h.ops[0]) : `${h.ops.length} changes`);
  function histOp(op) {
    if (histMute) return;
    if (histBatchCur) { histBatchCur.ops.push(op); return; }
    histPush(null, [op]);
  }
  function histPush(label, ops) {
    for (const h of hist) if (h.undone) h.dropped = true; // the redo branch is gone
    if (hist.length >= HIST_MAX) hist.splice(0, hist.length - HIST_MAX + 1);
    hist.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), ns: ops[0] && ops[0].ns, label, ops });
    histSave(); renderHistory(); // the pill reflects the change at once, not on the next pass
  }
  // run several changes as one history entry (multi-select, hotbar on several pods, …)
  async function histBatch(label, fn) {
    if (histMute) return fn();
    const b = { ops: [] }, prev = histBatchCur; histBatchCur = b;
    try { return await fn(); } finally {
      histBatchCur = prev;
      if (b.ops.length) histPush(typeof label === 'function' ? label(b.ops) : label, b.ops);
    }
  }
  const sameState = (x, y) => x.replicas === y.replicas && (x.paused ?? null) === (y.paused ?? null);
  const sameData = (x, y) => JSON.stringify(Object.entries(x || {}).sort()) === JSON.stringify(Object.entries(y || {}).sort());
  async function applyOps(h, dir) { // dir 'undo' → before, 'redo' → after
    const ops = h.ops.filter((o) => o.type !== 'restart');
    const want = (o) => (dir === 'undo' ? o.before : o.after), now = (o) => (dir === 'undo' ? o.after : o.before);
    // 1. what does the cluster look like now?
    const cur = await Promise.all(ops.map(async (o) => {
      const m = o.type === 'cm' ? BY_KIND.ConfigMap : BY_KIND[o.kind];
      try { return await api('GET', objPath(m, o.ns, o.name)); } catch (e) { return { error: e.message }; }
    }));
    const drift = ops.map((o, i) => {
      const c = cur[i]; if (c.error) return `${o.name}: ${c.error}`;
      if (o.type === 'cm') return sameData(c.data, now(o).data) ? null : `ConfigMap ${o.name} was edited since`;
      const s = stateOf(c); return sameState(s, now(o)) ? null : `${o.name} is at ${s.replicas} pod${s.replicas === 1 ? '' : 's'}${s.paused ? ' (off)' : ''} now, not ${now(o).replicas}`;
    }).filter(Boolean);
    if (drift.length) {
      const ok = await modal({ title: `${dir === 'undo' ? 'Undo' : 'Redo'} anyway?`, confirmLabel: dir === 'undo' ? 'Undo' : 'Redo',
        body: el('div', {}, 'Things changed since:', el('ul', { class: 'qol-modal__list' }, drift.map((d) => el('li', {}, d)))) });
      if (!ok) return false;
    }
    // 2. put it back (in reverse order for undo)
    histMute++;
    try {
      for (const [i, o] of (dir === 'undo' ? [...ops.entries()].reverse() : [...ops.entries()])) {
        const c = cur[i]; if (c.error) continue;
        if (o.type === 'cm') await api('PUT', objPath(BY_KIND.ConfigMap, o.ns, o.name), { ...c, data: { ...want(o).data } });
        else await api('PATCH', objPath(BY_KIND[o.kind], o.ns, o.name), { metadata: { annotations: { [OFF_ANN]: want(o).paused ?? null } }, spec: { replicas: want(o).replicas } }, 'application/merge-patch+json');
      }
    } finally { histMute--; }
    return true;
  }
  async function histStep(dir) {
    if (histBusy) return;
    const h = dir === 'undo' ? [...hist].reverse().find((x) => !x.undone && canUndo(x)) : hist.find((x) => x.undone && !x.dropped);
    if (!h) return toast(dir === 'undo' ? 'Nothing to undo' : 'Nothing to redo', 'info', 2000);
    histBusy = true; renderHistory();
    try {
      if (!(await applyOps(h, dir))) return;
      h.undone = dir === 'undo'; histSave(); histBusy = false; renderHistory(); // buttons are right before the toast shows
      const skipped = h.ops.some((o) => o.type === 'restart') ? ' (restarts stay done)' : '';
      toast(`${dir === 'undo' ? 'Undid' : 'Redid'}: ${histLabel(h)}${skipped}`, 'success', 3000);
    } catch (e) { toast(`${dir === 'undo' ? 'Undo' : 'Redo'} failed: ${e.message}`, 'error'); }
    finally { histBusy = false; topoKey = ''; schedule(); refreshSoon(); }
  }

  // History pill: ↶ ↷ and a list, bottom-left of the page (in topology: next to the zoom controls).
  function renderHistory() {
    if (!document.body) return;
    let pill = document.querySelector('.qol-hist');
    if (!hist.length || S.history === false) { if (pill) pill.remove(); closeHistPanel(); return; }
    const undoable = [...hist].reverse().find((x) => !x.undone && canUndo(x)), redoable = hist.find((x) => x.undone && !x.dropped);
    if (!pill) {
      const b = (icon, label, tid, on) => el('button', { class: 'qol-hist__btn', type: 'button', 'aria-label': label, title: label, 'data-qol': tid, onclick: on }, ico(icon));
      pill = el('div', { class: 'qol-hist', role: 'toolbar', 'aria-label': 'Session history', 'data-qol': 'hist' },
        b('undo', 'Undo', 'hist-undo', () => histStep('undo')), b('redo', 'Redo', 'hist-redo', () => histStep('redo')),
        el('button', { class: 'qol-hist__open', type: 'button', 'aria-expanded': 'false', 'data-qol': 'hist-open', onclick: () => (document.querySelector('.qol-histp') ? closeHistPanel() : openHistPanel()) },
          ico('history'), el('span', { class: 'qol-hist__n', 'data-qol': 'hist-count' })));
      document.body.append(pill);
    }
    const u = pill.querySelector('[data-qol=hist-undo]'), r = pill.querySelector('[data-qol=hist-redo]');
    u.disabled = !undoable || histBusy; r.disabled = !redoable || histBusy;
    const keys = S.vimKeys !== false && /\/topology\//.test(location.pathname) ? ['U', '⇧U'] : ['Ctrl+Z', 'Ctrl+Shift+Z'];
    const ut = undoable ? `Undo: ${histLabel(undoable)} (${keys[0]})` : 'Nothing to undo', rt = redoable ? `Redo: ${histLabel(redoable)} (${keys[1]})` : 'Nothing to redo';
    if (u.title !== ut) { u.title = ut; u.setAttribute('aria-label', ut); }
    if (r.title !== rt) { r.title = rt; r.setAttribute('aria-label', rt); }
    const n = pill.querySelector('.qol-hist__n'); if (n.textContent !== String(hist.length)) n.textContent = String(hist.length);
    placeHistory(pill);
    if (document.querySelector('.qol-histp')) fillHistPanel();
  }
  function placeHistory(pill) {
    const bar = /\/topology\//.test(location.pathname) && document.querySelector('.pf-topology-control-bar');
    const main = document.querySelector('.pf-v5-c-page__main, #content-scrollable, main');
    const logs = document.querySelector('.qol-logs');
    let left, bottom;
    if (bar && bar.getBoundingClientRect().width) { const r = bar.getBoundingClientRect(); left = r.right + 12; bottom = innerHeight - r.bottom; }
    else { left = (main ? main.getBoundingClientRect().left : 0) + 16; bottom = 16; }
    if (logs && logs.getBoundingClientRect().height) bottom = Math.max(bottom, innerHeight - logs.getBoundingClientRect().top + 12);
    const l = `${Math.round(left)}px`, b = `${Math.round(bottom)}px`;
    if (pill.style.left !== l) pill.style.left = l;
    if (pill.style.bottom !== b) pill.style.bottom = b;
    const p = document.querySelector('.qol-histp');
    if (p) { const pr = pill.getBoundingClientRect(); p.style.left = `${Math.round(pr.left)}px`; p.style.bottom = `${Math.round(innerHeight - pr.top + 8)}px`; }
  }
  function openHistPanel() {
    closeHistPanel();
    const p = el('div', { class: 'qol-histp', role: 'dialog', 'aria-label': 'Session history', 'data-qol': 'hist-panel' });
    document.body.append(p);
    document.querySelector('[data-qol=hist-open]').setAttribute('aria-expanded', 'true');
    fillHistPanel(); placeHistory(document.querySelector('.qol-hist'));
    const off = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !p.contains(e.target) && !e.target.closest('.qol-hist, .qol-modal-back')) {
        if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } closeHistPanel();
      }
    };
    p.__off = off; document.addEventListener('keydown', off, true); setTimeout(() => document.addEventListener('pointerdown', off, true));
  }
  function closeHistPanel() {
    const p = document.querySelector('.qol-histp'); if (!p) return;
    document.removeEventListener('keydown', p.__off, true); document.removeEventListener('pointerdown', p.__off, true); p.remove();
    const o = document.querySelector('[data-qol=hist-open]'); if (o) o.setAttribute('aria-expanded', 'false');
  }
  function fillHistPanel() {
    const p = document.querySelector('.qol-histp'); if (!p) return;
    const sig = JSON.stringify(hist.map((h) => [h.id, !!h.undone, !!h.dropped])) + histBusy;
    if (p.dataset.sig === sig) return; p.dataset.sig = sig;
    const t = (ms) => new Date(ms).toTimeString().slice(0, 8);
    const status = (h) => (h.dropped ? ['dropped', 'Undone, then replaced by a later change'] : h.undone ? ['undone', 'Undone: Redo puts it back'] : !canUndo(h) ? ['final', "Restarts can't be undone"] : null);
    p.textContent = '';
    p.append(
      el('div', { class: 'qol-histp__head' }, el('h2', { class: 'qol-histp__title' }, 'Session history'),
        el('span', { class: 'qol-muted' }, `${hist.length} change${hist.length === 1 ? '' : 's'} · this tab`),
        el('button', { class: 'qol-btn qol-btn--sm', type: 'button', 'data-qol': 'hist-clear', title: 'Forget the list (changes stay as they are)',
          onclick: async () => { if (await modal({ title: 'Clear session history?', confirmLabel: 'Clear', body: el('div', {}, 'The changes stay; you just can no longer undo them from here.') })) { hist.length = 0; histSave(); } } }, 'Clear')),
      el('ol', { class: 'qol-histp__list', 'data-qol': 'hist-list' }, [...hist].reverse().map((h) => {
        const st = status(h);
        return el('li', { class: `qol-histp__item${st ? ` is-${st[0]}` : ''}`, 'data-qol': 'hist-item' },
          el('span', { class: 'qol-histp__time' }, t(h.t)),
          el('div', { class: 'qol-histp__body' },
            el('div', { class: 'qol-histp__label' }, histLabel(h), st ? el('span', { class: `qol-histp__tag qol-histp__tag--${st[0]}`, title: st[1] }, st[0] === 'final' ? "can't undo" : st[0]) : null),
            h.ops.length > 1 ? el('ul', { class: 'qol-histp__ops' }, h.ops.map((o) => el('li', {}, opText(o)))) : null,
            h.ns && h.ns !== route().ns ? el('div', { class: 'qol-histp__ns' }, `project ${h.ns}`) : null));
      })),
      el('div', { class: 'qol-histp__foot qol-muted' }, S.vimKeys !== false ? 'U undo · ⇧U redo (topology) · Ctrl+Z / Ctrl+Shift+Z anywhere' : 'Ctrl+Z undo · Ctrl+Shift+Z redo'));
  }
  addEventListener('resize', () => { const p = document.querySelector('.qol-hist'); if (p) placeHistory(p); });
  // Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) anywhere outside text fields and dialogs
  document.addEventListener('keydown', (e) => {
    if (S.history === false || !(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
    const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
    if (typingIn(e.target) || document.querySelector('.qol-modal-back, .qol-cmed')) return;
    e.preventDefault(); e.stopPropagation();
    histStep(k === 'y' || e.shiftKey ? 'redo' : 'undo');
  }, true);

  // ConfigMaps referenced by a pod (volumes, projected volumes, envFrom, env valueFrom).
  function configMapsOfPod(pod) {
    const names = new Map();
    const add = (n, how) => { if (n) { if (!names.has(n)) names.set(n, new Set()); names.get(n).add(how); } };
    for (const v of pod.spec.volumes || []) {
      // Skip the auto-injected service-account volume (kube-root-ca.crt / openshift-service-ca.crt).
      if (v.projected && /^kube-api-access-/.test(v.name) && (v.projected.sources || []).some((s) => s.serviceAccountToken)) continue;
      if (v.configMap) add(v.configMap.name, `volume ${v.name}`);
      for (const s of (v.projected && v.projected.sources) || []) if (s.configMap) add(s.configMap.name, `projected ${v.name}`);
    }
    for (const c of [...(pod.spec.initContainers || []), ...(pod.spec.containers || [])]) {
      for (const ef of c.envFrom || []) if (ef.configMapRef) add(ef.configMapRef.name, `envFrom (${c.name})`);
      for (const e of c.env || []) if (e.valueFrom && e.valueFrom.configMapKeyRef) add(e.valueFrom.configMapKeyRef.name, `env ${e.name} (${c.name})`);
    }
    return [...names.entries()].map(([name, how]) => ({ name, how: [...how] }));
  }

  // ─────────────────────────────── selection state ────────────────────────────
  const selection = new Map(); // ns/name -> {ns, name}
  try { for (const x of JSON.parse(sessionStorage.getItem('ocp-qol-selection') || '[]')) selection.set(`${x.ns}/${x.name}`, x); } catch (e) { /* ignore */ }
  const saveSelection = () => { try { sessionStorage.setItem('ocp-qol-selection', JSON.stringify([...selection.values()])); } catch (e) { /* ignore */ } };
  function setSelected(ns, name, on) {
    const k = `${ns}/${name}`;
    if (on) selection.set(k, { ns, name }); else selection.delete(k);
    saveSelection(); renderHotbar(); schedule();
  }
  function clearSelection() { selection.clear(); saveSelection(); renderHotbar(); schedule(); }

  // ─────────────────────────────── full names ─────────────────────────────────
  const CLIP_CANDIDATES = [
    '.co-resource-item__resource-name', '.pf-v5-c-truncate', '.co-truncate', '.co-line-clamp',
    '.pf-v5-c-menu-toggle__text', '.pf-v5-c-breadcrumb__item', '.pf-v5-c-breadcrumb__link',
    '.pf-v5-c-select__toggle-text', '.pf-v5-c-dropdown__toggle-text',
    '.co-namespace-dropdown__menu-toggle', '.pf-topology-side-bar .co-resource-item__resource-name',
    '.pf-v5-c-label__text', '.pf-v5-c-chip__text', '.co-select-to-copy',
  ].join(',');
  // elements already measured and found not clipped (by text): skipped until their text
  // changes, the window is resized or the page changes, so idle passes cost no layout
  let unclipSeen = new WeakMap(), unclipPath = '';
  window.addEventListener('resize', () => { unclipSeen = new WeakMap(); });
  function unclip(root = document) {
    if (location.pathname !== unclipPath) { unclipPath = location.pathname; unclipSeen = new WeakMap(); }
    for (const n of root.querySelectorAll(CLIP_CANDIDATES)) {
      if (n.classList.contains('qol-unclip')) continue;
      const txt = n.textContent;
      if (unclipSeen.get(n) === txt) continue;
      unclipSeen.set(n, txt);
      const cs = getComputedStyle(n);
      const overflowing = n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1;
      const clamps = cs.textOverflow === 'ellipsis' || cs.overflow === 'hidden' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none');
      const clipped = n.classList.contains('pf-v5-c-truncate') || (clamps && overflowing);
      if (clipped) {
        n.classList.add('qol-unclip');
        if (!n.title && n.textContent.trim().length < 300) n.title = n.textContent.trim();
      }
    }
  }

  // ─────────────────────────── column sizing ──────────────────────────────────
  // Console list tables use table-layout:fixed and every virtualized row is its own
  // table, so columns without an explicit width split the space equally. We give the
  // Name / Owner columns a width that fits their longest visible value (header and
  // body get the same CSS, so they stay aligned).
  let colStyle, colSig = '';
  const measureCtx = document.createElement('canvas').getContext('2d');
  function textWidth(node) {
    const cs = getComputedStyle(node);
    measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return measureCtx.measureText(node.textContent.trim()).width;
  }
  function sizeColumns() {
    if (!colStyle || !colStyle.isConnected) colStyle = document.head.appendChild(el('style', { id: 'qol-col-size' }));
    const head = document.querySelector('table.pf-v5-c-table > thead');
    const rows = [...document.querySelectorAll('tr[data-test-rows="resource-row"]')];
    if (S.fullNames === false || !head || !rows.length) { if (colSig) { colStyle.textContent = ''; colSig = ''; } return; }
    const single = !!S.singleLineNames;
    const ths = [...head.querySelectorAll('tr:first-child > th')];
    const nameLinks = rows.map(nameLinkOfRow).filter(Boolean);
    const ownerLinks = rows.map((r) => r.querySelector('td#owner a.co-resource-item__resource-name')).filter(Boolean);
    const inputSig = [single, window.innerWidth, ths.length, S.selection, S.copyButtons,
      nameLinks.map((a) => a.textContent).join(','), ownerLinks.map((a) => a.textContent).join(',')].join('|');
    if (inputSig === colSig) return;
    colSig = inputSig;

    // Measure the console's own layout with our overrides removed.
    colStyle.textContent = '';
    const tableW = head.closest('table').offsetWidth;
    const natural = ths.map((th) => th.offsetWidth);
    const nameIdx = 0, ownerIdx = ths.findIndex((th) => th.dataset.label === 'Owner');
    const isFixed = (th) => /pf-v5-u-w-|__action|__check/.test(th.className);
    const autos = ths.map((th, i) => i !== nameIdx && i !== ownerIdx && !isFixed(th) ? i : -1).filter((i) => i >= 0);
    const fixedSum = ths.reduce((s, th, i) => s + (i !== nameIdx && i !== ownerIdx && isFixed(th) ? natural[i] : 0), 0);

    const td = nameLinks[0] && nameLinks[0].closest('td');
    const pad = td ? parseFloat(getComputedStyle(td).paddingLeft) + parseFloat(getComputedStyle(td).paddingRight) : 32;
    const extra = pad + 30 /* kind badge */ + (S.selection !== false && document.querySelector('input.qol-select') ? 24 : 0) + (S.copyButtons !== false ? 24 : 0) + 4;
    const need = (cells, ex) => Math.ceil(Math.max(0, ...cells.map((a) => textWidth(a))) + ex);
    let nameW = Math.max(need(nameLinks, extra), natural[nameIdx]);
    let ownerW = ownerIdx >= 0 ? Math.max(ownerLinks.length ? need(ownerLinks, pad + 34) : 0, natural[ownerIdx]) : 0;
    const MIN_AUTO = 110;

    if (!single) {
      const budget = tableW - fixedSum - autos.length * MIN_AUTO;
      if (nameW + ownerW > budget) {
        const scale = Math.max(budget, 0) / (nameW + ownerW);
        nameW = Math.max(Math.floor(nameW * scale), natural[nameIdx]);
        if (ownerIdx >= 0) ownerW = Math.max(Math.floor(ownerW * scale), Math.min(natural[ownerIdx], budget - nameW));
      }
    }
    const widths = natural.slice();
    widths[nameIdx] = nameW;
    if (ownerIdx >= 0) widths[ownerIdx] = ownerW;
    const rest = tableW - fixedSum - nameW - (ownerIdx >= 0 ? ownerW : 0);
    const autoW = autos.length ? Math.max(MIN_AUTO, Math.floor(rest / autos.length)) : 0;
    for (const i of autos) widths[i] = autoW;
    const total = widths.reduce((a, b) => a + b, 0);

    const w = (px) => `width: ${px}px !important; min-width: ${px}px !important; max-width: none !important;`;
    let css = widths.map((px, i) =>
      `table.pf-v5-c-table > thead > tr > th:nth-child(${i + 1}), tr[data-test-rows="resource-row"] > td:nth-child(${i + 1}) { ${w(px)} }`).join('\n') + '\n';
    if (total > tableW + 1) {
      css += `table.pf-v5-c-table, tr[data-test-rows="resource-row"] { width: ${total}px !important; min-width: ${total}px !important; }\n` +
        `table.pf-v5-c-table > tbody { min-width: ${total}px !important; }\n` +
        `.co-m-pane__body:has(table.pf-v5-c-table), [data-test="data-view-table"], .pf-v5-c-window-scroller { overflow-x: auto !important; }\n`;
    }
    colStyle.textContent = css;
  }

  // ─────────────────────────── list row decorations ───────────────────────────
  const BAD = /CrashLoopBackOff|ImagePullBackOff|ErrImagePull|Error|OOMKilled|CreateContainer\w*Error|Failed|Evicted|InvalidImageName/;
  const WARN = /Pending|ContainerCreating|PodInitializing|Terminating|Init:|NotReady|Unknown/;
  function nameLinkOfRow(tr) {
    return tr.querySelector('td:first-child a.co-resource-item__resource-name, td#name a.co-resource-item__resource-name');
  }
  function decorateRows() {
    for (const tr of document.querySelectorAll('tr[data-test-rows="resource-row"]')) {
      const a = nameLinkOfRow(tr);
      if (!a) continue;
      const t = hrefTarget(a);
      const isPod = t.model && t.model.kind === 'Pod' && t.name;
      const key = isPod ? `${t.ns}/${t.name}` : '';
      // NB: use data-* attributes, not classes — React rewrites className on re-render.
      if (isPod) tr.dataset.qolPod = key; else delete tr.dataset.qolPod;

      // selection checkbox (pods only)
      let cb = tr.querySelector('input.qol-select');
      if (isPod && S.selection !== false) {
        if (!cb) {
          cb = el('input', { type: 'checkbox', class: 'qol-select', title: 'Select pod (QOL hotbar)', 'aria-label': 'Select pod' });
          cb.addEventListener('click', (e) => e.stopPropagation());
          cb.addEventListener('change', () => { const [ns, ...rest] = cb.dataset.key.split('/'); setSelected(ns, rest.join('/'), cb.checked); });
          a.closest('td').prepend(cb);
        }
        cb.dataset.key = key;
        cb.checked = selection.has(key);
        if (cb.checked) tr.dataset.qolSelected = '1'; else delete tr.dataset.qolSelected;
      } else if (cb) { cb.remove(); delete tr.dataset.qolSelected; }

      // copy-name button
      let cp = tr.querySelector('button.qol-copy');
      if (S.copyButtons !== false) {
        if (!cp) {
          cp = el('button', { class: 'qol-copy', type: 'button', title: 'Copy name', 'aria-label': 'Copy name' }, ico('copy'));
          cp.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); copyText(cp.dataset.name); });
          a.after(cp);
        }
        cp.dataset.name = a.textContent.trim();
      } else if (cp) cp.remove();

      // status highlighting (pods)
      const statusText = (tr.querySelector('td#status [data-test="status-text"], [data-test="status-text"]') || {}).textContent || '';
      const state = !isPod ? '' : BAD.test(statusText) ? 'bad' : WARN.test(statusText) ? 'warn' : '';
      if (state) tr.dataset.qolState = state; else delete tr.dataset.qolState;
      const rc = tr.querySelector('td#restarts');
      if (rc) { if (parseInt(rc.textContent, 10) > 0) rc.dataset.qolRestarts = '1'; else delete rc.dataset.qolRestarts; }
    }
    decorateHeader();
  }
  function decorateHeader() {
    const r = route();
    const th = document.querySelector('table thead th[data-label="Name"]');
    const onPodList = r.model && r.model.kind === 'Pod' && !r.name;
    let box = document.querySelector('input.qol-select-all');
    if (!th || !onPodList || S.selection === false) { if (box) box.remove(); return; }
    if (!box) {
      box = el('input', { type: 'checkbox', class: 'qol-select-all', title: 'Select all pods matching the current name filter (including rows scrolled out of view)', 'aria-label': 'Select all pods' });
      box.addEventListener('click', (e) => e.stopPropagation());
      box.addEventListener('change', () => selectAllMatching(box.checked));
      th.prepend(box);
    }
  }
  async function selectAllMatching(on) {
    const r = route();
    const filter = ((document.querySelector('[data-test-id="item-filter"]') || {}).value || '').toLowerCase();
    try {
      const list = await api('GET', collPath(BY_KIND.Pod, r.ns));
      let n = 0;
      for (const p of list.items) {
        if (filter && !p.metadata.name.toLowerCase().includes(filter)) continue;
        if (on && p.metadata.deletionTimestamp) continue; // skip pods already terminating
        const k = `${p.metadata.namespace}/${p.metadata.name}`;
        if (on) selection.set(k, { ns: p.metadata.namespace, name: p.metadata.name }); else selection.delete(k);
        n++;
      }
      saveSelection(); renderHotbar(); schedule();
      toast(`${on ? 'Selected' : 'Unselected'} ${n} pod(s)`);
    } catch (e) { toast(`Select all failed: ${e.message}`, 'error'); }
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast(`Copied: ${text.length > 80 ? text.slice(0, 77) + '…' : text}`, 'success', 2000); }
    catch (e) {
      const ta = el('textarea', { style: { position: 'fixed', opacity: '0' } }, text);
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
      toast(`Copied: ${text.length > 80 ? text.slice(0, 77) + '…' : text}`, 'success', 2000);
    }
  }

  // ──────────────────────────────── title copy ────────────────────────────────
  function decorateTitle() {
    const r = route();
    const title = document.querySelector('.co-m-pane__heading [data-test-id="resource-title"]');
    if (!title || !r.name || S.copyButtons === false) return;
    if (title.parentElement.querySelector('.qol-copy--title')) return;
    const b = el('button', { class: 'qol-copy qol-copy--title', type: 'button', title: 'Copy name', 'aria-label': 'Copy name' }, ico('copy'));
    b.addEventListener('click', () => copyText(title.textContent.trim()));
    title.after(b);
  }

  // ─────────────────────────────────── hotbar ─────────────────────────────────
  let hotbar, hotbarSig = '', hotbarCtx = null;
  function hotbarTargets() {
    if (selection.size) return { mode: 'selection', pods: [...selection.values()] };
    const r = route();
    if (r.model && r.model.kind === 'Pod' && r.name && r.ns) return { mode: 'page', pods: [{ ns: r.ns, name: r.name }] };
    return null;
  }
  function renderHotbar() {
    const t = hotbarTargets();
    const sig = t ? t.mode + '|' + t.pods.map((p) => `${p.ns}/${p.name}`).sort().join(',') : '';
    if (sig === hotbarSig && (hotbar ? hotbar.isConnected : !t)) return;
    hotbarSig = sig;
    if (hotbar) { hotbar.remove(); hotbar = null; }
    document.documentElement.classList.toggle('qol-has-hotbar', !!t);
    if (!t) return;
    const ctx = (hotbarCtx = { t, pods: [], workloads: [] });

    const summary = el('div', { class: 'qol-hotbar__summary', 'data-qol': 'hotbar-summary' },
      el('strong', {}, t.mode === 'selection' ? `${t.pods.length} pod${t.pods.length > 1 ? 's' : ''} selected` : t.pods[0].name),
      el('span', { class: 'qol-hotbar__wl', 'data-qol': 'hotbar-workloads' }, ' · resolving workload…'));
    const n = el('input', { class: 'qol-input qol-input--num', type: 'number', min: '0', value: '1', 'aria-label': 'Replica count', 'data-qol': 'scale-count' });
    const btn = (label, title, onClick, extra = {}) => el('button', { class: 'qol-btn', type: 'button', title, onclick: onClick, ...extra }, label);
    const cmWrap = el('span', { class: 'qol-hotbar__cms', 'data-qol': 'hotbar-configmaps' });

    hotbar = el('div', { class: 'qol-hotbar', role: 'toolbar', 'aria-label': 'Pod actions', 'data-qol': 'hotbar' },
      summary,
      el('div', { class: 'qol-hotbar__actions' },
        btn([ico('restart'), 'Restart rollout'], 'Rolling restart of the owning workload(s) (Deployment/StatefulSet/DaemonSet/DeploymentConfig). Bare pods / ReplicaSets: pods are deleted and recreated.', () => doRestart(ctx), { 'data-qol': 'restart' }),
        btn([ico('power'), 'Scale to 0'], 'Scale the owning workload(s) to zero replicas', () => doScale(ctx, 0), { class: 'qol-btn qol-btn--danger', 'data-qol': 'scale-zero' }),
        el('span', { class: 'qol-hotbar__scale' }, 'Scale to', n,
          btn('Set', 'Scale the owning workload(s) to this many replicas', () => doScale(ctx, parseCount(n.value)), { 'data-qol': 'scale-set' })),
        btn([ico('logs'), 'Combined logs'], 'Stream logs of all pods of the owning workload(s) in one view', () => openLogsForWorkloads(ctx), { 'data-qol': 'combined-logs' }),
        btn([ico('trash'), 'Delete pod'], 'Delete the selected pod(s) (they get recreated by their controller)', () => doDeletePods(ctx), { 'data-qol': 'delete-pods' }),
        btn([ico('copy'), 'Copy'], 'Copy pod name(s)', () => copyText(t.pods.map((p) => p.name).join('\n')), { 'data-qol': 'copy-names' }),
        cmWrap,
        t.mode === 'selection' ? btn([ico('close'), 'Clear'], 'Clear selection', clearSelection, { 'data-qol': 'clear-selection' }) : null));
    document.body.append(hotbar);

    (async () => {
      const pods = (await Promise.all(t.pods.map((p) => getPod(p.ns, p.name).catch(() => null)))).filter(Boolean);
      if (ctx !== hotbarCtx) return;
      ctx.pods = pods;
      const wls = new Map();
      for (const p of pods) { const w = await workloadOfPod(p); w.pods = (wls.get(wlKey(w)) || { pods: [] }).pods.concat(p); wls.set(wlKey(w), w); }
      ctx.workloads = [...wls.values()];
      for (const w of ctx.workloads) w.replicas = await workloadReplicas(w);
      if (ctx !== hotbarCtx) return;
      const wlText = ctx.workloads.map((w) => `${w.kind} ${w.name}${w.replicas != null ? ` (${w.replicas} replica${w.replicas === 1 ? '' : 's'})` : ''}`).join(', ');
      summary.querySelector('.qol-hotbar__wl').textContent = pods.length ? ` · ${wlText}` : ' · pod not found';
      const first = ctx.workloads.find((w) => w.replicas != null);
      if (first) n.value = String(Math.max(first.replicas, 1));
      const scalable = ctx.workloads.some((w) => w.model && w.model.scalable);
      for (const sel of ['[data-qol=scale-zero]', '[data-qol=scale-set]']) {
        const b = hotbar.querySelector(sel); b.disabled = !scalable;
        if (!scalable) b.title = 'Owning workload is not scalable (e.g. DaemonSet or bare pod)';
      }
      n.disabled = !scalable;
      if (pods.length === 1) {
        const cms = configMapsOfPod(pods[0]);
        cmWrap.append(cms.length
          ? el('span', { class: 'qol-hotbar__cmlabel' }, 'ConfigMaps:')
          : el('span', { class: 'qol-muted' }, 'No ConfigMaps'));
        for (const cm of cms) {
          cmWrap.append(el('a', {
            class: 'qol-chip', href: BASE + `k8s/ns/${pods[0].metadata.namespace}/configmaps/${cm.name}`, title: cm.how.join(', '),
            'data-qol': 'hotbar-cm', onclick: (e) => { e.preventDefault(); go(`/k8s/ns/${pods[0].metadata.namespace}/configmaps/${cm.name}`); },
          }, cm.name));
        }
      }
    })().catch((e) => { summary.querySelector('.qol-hotbar__wl').textContent = ` · ${e.message}`; });
  }
  const refreshHotbar = () => { hotbarSig = ''; podCache.clear(); renderHotbar(); };
  async function waitCtx(ctx) { for (let i = 0; i < 50 && !ctx.workloads.length; i++) await sleep(100); return ctx.workloads; }

  async function doRestart(ctx) {
    const wls = await waitCtx(ctx);
    if (!wls.length) return toast('Nothing to restart', 'warning');
    const ok = await modal({ title: 'Restart rollout?', confirmLabel: 'Restart',
      body: el('div', {}, 'This triggers a rolling restart of:', el('ul', {}, wls.map((w) => el('li', {}, `${w.kind} ${w.name}${w.bare || (w.model && w.model.restart === 'pods') ? ' — pods will be deleted and recreated' : ''}`)))) });
    if (!ok) return;
    await histBatch(wls.length > 1 ? `Restarted ${wls.length} workloads` : null, async () => { for (const w of wls) {
      try { toast(await restartWorkload(w, w.pods), 'success'); } catch (e) { toast(`Restart ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
    } });
    setTimeout(ctx.refresh || refreshHotbar, 1500);
  }
  async function doScale(ctx, replicas) {
    if (!Number.isInteger(replicas) || replicas < 0) return toast('Enter a replica count ≥ 0', 'warning');
    const wls = (await waitCtx(ctx)).filter((w) => w.model && w.model.scalable);
    if (!wls.length) return toast('No scalable workload owns the selected pod(s)', 'warning');
    const ok = await modal({ title: `Scale to ${replicas}?`, confirmLabel: `Scale to ${replicas}`, danger: replicas === 0,
      body: el('div', {}, replicas === 0 ? 'All pods of these workloads will be terminated:' : 'Set replica count for:',
        el('ul', {}, wls.map((w) => el('li', {}, `${w.kind} ${w.name}: ${w.replicas ?? '?'} → ${replicas}`)))) });
    if (!ok) return;
    await histBatch(wls.length > 1 ? `Scaled ${wls.length} workloads to ${replicas}` : null, async () => { for (const w of wls) {
      try { toast(await scaleWorkload(w, replicas), 'success'); } catch (e) { toast(`Scale ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
    } });
    if (replicas === 0 && ctx.t.mode === 'selection') clearSelection(); else setTimeout(ctx.refresh || refreshHotbar, 1500);
  }
  async function doDeletePods(ctx) {
    const pods = ctx.t.pods;
    const ok = await modal({ title: `Delete ${pods.length} pod(s)?`, confirmLabel: 'Delete', danger: true,
      body: el('div', {}, 'Pods owned by a controller are recreated automatically.', el('ul', {}, pods.map((p) => el('li', {}, p.name)))) });
    if (!ok) return;
    let n = 0;
    for (const p of pods) {
      try { await api('DELETE', objPath(BY_KIND.Pod, p.ns, p.name)); n++; } catch (e) { toast(`Delete ${p.name} failed: ${e.message}`, 'error'); }
    }
    if (n) toast(`Deleted ${n} pod(s)`, 'success');
    if (ctx.t.mode === 'selection') clearSelection();
  }
  async function openLogsForWorkloads(ctx) {
    const wls = await waitCtx(ctx);
    if (!wls.length) return toast('No pods to stream', 'warning');
    const ns = wls[0].ns;
    logPanel.open({
      ns: wls.every((w) => w.ns === ns) ? ns : null,
      title: wls.length === 1 ? `${wls[0].kind} ${wls[0].name}` : `${wls.length} workloads`,
      resolve: async () => (await Promise.all(wls.map((w) => podsOfWorkload(w).catch(() => [])))).flat(),
    });
  }

  // ─────────────────────────────── topology (graph) ───────────────────────────
  // of it (pod count, actions, ConfigMaps, logs) so nothing needs a second click.
  // of it — routes first, then workload actions — so nothing needs a second click.
  const WORKLOAD_KINDS = ['Deployment', 'StatefulSet', 'DaemonSet', 'DeploymentConfig', 'ReplicaSet', 'ReplicationController'];
  function topologySelection() {
    const a = document.querySelector('[data-test="topology-sidepane"] .resource-overview__heading a.co-resource-item__resource-name, [data-test="topology-sidepane"] .co-m-pane__heading a.co-resource-item__resource-name');
    if (!a) return null;
    const tgt = hrefTarget(a);
    return tgt.model && tgt.name ? tgt : null;
  }
  const labelsMatch = (sel, labels) => sel && Object.keys(sel).length && Object.entries(sel).every(([k, v]) => labels[k] === v);

  let topoKey = '';
  // Our card sits in the side panel right below the console's pod-count circle (Details tab)
  // or right under the tabs (Resources tab). Switching tabs unmounts the tab content, card
  // included: we keep the element and put it back, so the log stream isn't restarted.
  let topoCard = null;
  function decorateTopology() {
    const pane = document.querySelector('[data-test="topology-sidepane"]');
    const sel = pane && topologySelection();
    const isWl = sel && (WORKLOAD_KINDS.includes(sel.model.kind) || sel.model.kind === 'Pod');
    const drop = (c) => { if (c) { for (const t of c.querySelectorAll('.qol-term')) t.__dispose && t.__dispose(); c.remove(); } };
    const dropAll = () => { if (topoCard) drop(topoCard); for (const c of document.querySelectorAll('.qol-topo')) drop(c); topoCard = null; };
    if (!isWl) { dropAll(); topoKey = ''; const ed = document.querySelector('.qol-cmed'); if (ed) { ed.__dispose && ed.__dispose(); ed.remove(); } return; }
    const key = `${sel.ns}/${sel.model.kind}/${sel.name}`;
    const after = pane.querySelector('.resource-overview__pod-counts') || pane.querySelector('.co-m-horizontal-nav__menu') || pane.querySelector('.resource-overview__heading, .overview__sidebar-pane-head');
    const place = (c) => {
      if (!after) { if (c.parentNode !== pane) pane.prepend(c); return; }
      if (c.previousElementSibling !== after) after.after(c);
      c.classList.toggle('qol-topo--in-body', !!c.parentNode.closest('.resource-overview__body'));
    };
    if (topoCard && topoKey === key && topoCard.dataset.key === key) { place(topoCard); return; }
    dropAll();
    if (topoKey && topoKey !== key) { const ed = document.querySelector('.qol-cmed'); if (ed) { ed.__dispose && ed.__dispose(); ed.parentNode.classList.remove('qol-has-cmed'); ed.remove(); } }
    topoKey = key;
    const card = el('section', { class: 'qol-topo', 'aria-label': 'QOL quick view', 'data-qol': 'topo-card', dataset: { key } },
      el('div', { class: 'qol-muted' }, 'Loading…'));
    topoCard = card; place(card);
    renderTopoCard(card, sel).catch((e) => { card.textContent = `QOL: ${e.message}`; });
  }
  async function renderTopoCard(card, sel) {
    let w;
    if (sel.model.kind === 'Pod') w = await workloadOfPod(await getPod(sel.ns, sel.name, 0));
    else w = { kind: sel.model.kind, name: sel.name, ns: sel.ns, model: sel.model };
    const obj = w.bare ? await getPod(w.ns, w.name, 0) : await api('GET', objPath(w.model, w.ns, w.name));
    const replicas = await workloadReplicas(w);
    w.replicas = replicas; w.pods = [];
    if (card !== topoCard) return;
    const refresh = () => { topoKey = ''; schedule(); };
    const ctx = { t: { mode: 'topology', pods: [] }, pods: [], workloads: [w], refresh };
    const tplSpec = w.bare ? obj.spec : obj.spec.template && obj.spec.template.spec;
    const cms = tplSpec ? configMapsOfPod({ spec: tplSpec }) : [];

    const scalable = !!(w.model && w.model.scalable);
    const saved = pausedReplicas(obj);
    const keys = S.vimKeys !== false;
    const tip = (t, k) => (keys && k ? `${t} (${k})` : t);
    // laid out like the console's own Details: a description list (label / value), PatternFly
    // inline link buttons, so it reads as part of the panel rather than a widget on top of it
    const pair = (label, value, { wide, tid } = {}) => el('div', { class: `qol-dl__pair${wide ? ' qol-dl__pair--wide' : ''}`, 'data-qol': tid },
      el('dt', {}, label), el('dd', {}, value));
    const linkBtn = (icon, label, title, onClick, { tid, danger, disabled } = {}) => el('button', {
      class: `pf-v5-c-button pf-m-link pf-m-inline qol-dl__btn${danger ? ' pf-m-danger' : ''}`, type: 'button', title, onclick: onClick, disabled: !!disabled, 'data-qol': tid,
    }, el('span', { class: 'pf-v5-c-button__icon pf-m-start' }, ico(icon)), label);
    const cmLinks = cms.map((cm, i) => el('div', {}, el('a', { class: 'qol-dl__cm', href: BASE + `k8s/ns/${w.ns}/configmaps/${cm.name}`, title: tip(`Edit ${cm.name} here (${cm.how.join(', ')})`, i === 0 ? 'C' : ''), 'data-qol': 'topo-cm',
      onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); openCmEditor(w.ns, cm.name, w.name); } }, cm.name)));
    for (const old of card.querySelectorAll('.qol-term')) old.__dispose && old.__dispose();
    card.textContent = '';
    card.append(el('dl', { class: 'qol-dl' }, ...[ // (native append would print a null as text)
      pair('Quick actions', el('div', { class: 'qol-dl__actions' },
        linkBtn('restart', 'Restart rollout', tip('Rolling restart of this workload', 'R'), () => doRestart(ctx), { tid: 'topo-restart' }),
        saved != null
          ? linkBtn('power', `Turn on (${saved})`, tip(`Back to ${saved} pods`, 'T'), () => doToggle(w, null, refresh), { tid: 'topo-toggle' })
          : linkBtn('power', 'Turn off', scalable ? tip('Scale to 0 and remember the count; toggle again to restore it', 'T') : 'Not scalable', () => doToggle(w, null, refresh), { tid: 'topo-toggle', danger: true, disabled: !scalable || !replicas }),
        linkBtn('logs', 'All pod logs', 'Stream all pods of this workload in the bottom panel', () => openLogsForWorkloads(ctx), { tid: 'topo-logs' }),
        linkBtn('copy', 'Copy name', `Copy "${w.name}"`, () => copyText(w.name), { tid: 'topo-copy' }),
        el('span', { class: 'qol-dl__sr', 'data-qol': 'topo-workload', title: `${w.kind} ${w.name}` },
          saved != null ? `off · ${saved} saved` : replicas != null ? `${replicas} replica${replicas === 1 ? '' : 's'}` : w.kind)), { wide: true }),
      cmLinks.length ? pair(cmLinks.length > 1 ? 'ConfigMaps' : 'ConfigMap', cmLinks, { wide: true }) : null,
      el('div', { class: 'qol-dl__pair qol-dl__pair--wide' },
        el('dt', { class: 'qol-dl__logs-head' }, 'Logs',
          el('button', { class: 'pf-v5-c-button pf-m-link pf-m-inline qol-dl__btn', type: 'button', title: 'Open a large log view with every pod', 'data-qol': 'term-expand',
            onclick: (e) => { const t = e.currentTarget.closest('.qol-topo').querySelector('.qol-term'); logModal(w, t && t.__pod && t.__pod()); } },
            el('span', { class: 'pf-v5-c-button__icon pf-m-start' }, ico('expand')), 'Expand')),
        el('dd', {}, podTerminal(w, { selectPod: sel.model.kind === 'Pod' ? sel.name : null })))].filter(Boolean)));
  }

  // "storefront-frontend-8686847d5b-4cj5j" → "…4cj5j" style short tab names (owner prefix dropped)
  const podSuffix = (pod, owner) => (pod.startsWith(owner + '-') ? '…' + pod.slice(owner.length + 1).split('-').pop() : pod);
  // Logs window: what the side panel's single Expand button opens.
  function logModal(w, podName) {
    closeLogModal();
    const term = podTerminal(w, { selectPod: podName, full: true });
    const close = el('button', { class: 'qol-lmodal__close', type: 'button', 'aria-label': 'Close (Esc)', title: 'Close (Esc)', onclick: () => closeLogModal(), 'data-qol': 'lmodal-close' }, ico('close'));
    const back = el('div', { class: 'qol-lmodal', 'data-qol': 'lmodal', onmousedown: (e) => { if (e.target === back) closeLogModal(); } },
      el('div', { class: 'qol-lmodal__dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Logs of ${w.kind} ${w.name}` },
        el('div', { class: 'qol-lmodal__head' }, el('h2', { class: 'qol-lmodal__title' }, `Logs · ${w.name}`), el('span', { class: 'qol-muted' }, '←/→ switch pod · Esc closes'), close),
        term));
    back.__esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.qol-modal-back')) { e.preventDefault(); e.stopPropagation(); closeLogModal(); } };
    document.addEventListener('keydown', back.__esc, true);
    document.body.append(back);
    term.querySelector('.qol-term__out').focus();
  }
  function closeLogModal() {
    const m = document.querySelector('.qol-lmodal'); if (!m) return;
    document.removeEventListener('keydown', m.__esc, true);
    for (const t of m.querySelectorAll('.qol-term')) t.__dispose && t.__dispose();
    m.remove();
  }

  // Small black terminal in the side panel: one pod at a time, ‹ › / ←→ to switch pods,
  // container picker for multi-container pods, expand toggle, pop-out to the big panel.
  const termPick = new Map(); // workload key → last viewed pod name (survives card refreshes)
  function podTerminal(w, { selectPod, full = false } = {}) {
    const key = `${w.ns}/${w.kind}/${w.name}`;
    const st = { pods: [], idx: 0, container: null, stream: null, timer: 0, count: 0, live: false, follow: true, dead: false };
    const podText = el('bdi', { dir: 'ltr' }, '…');
    // rtl container + ltr isolate: when it doesn't fit, the *start* is clipped so the unique suffix stays visible
    const podName = el('span', { class: 'qol-term__pod', dir: 'rtl', 'data-qol': 'term-pod' }, podText);
    const posTxt = el('span', { class: 'qol-term__pos', 'data-qol': 'term-pos' }, '');
    const dot = el('span', { class: 'qol-term__dot', title: 'connecting' });
    const cSel = el('select', { class: 'qol-term__select', 'aria-label': 'Container', 'data-qol': 'term-container', hidden: true });
    const out = el('div', { class: 'qol-term__out', role: 'log', tabindex: '0', 'aria-label': 'Pod log (←/→ switch pod)', 'data-qol': 'term-out' });
    const jump = el('button', { class: 'qol-term__jump', type: 'button', hidden: true, onclick: () => { st.follow = true; scrollEnd(); jump.hidden = true; }, 'data-qol': 'term-jump' }, '↓ newest');
    // When the pod being watched dies (deleted/replaced, or its container crashes and restarts)
    // the log is frozen as it was and this footer offers to move on, instead of clearing it.
    const footTxt = el('span', { class: 'qol-term__foot-txt', 'data-qol': 'term-dead-text' });
    const foot = el('div', { class: 'qol-term__foot', role: 'status', hidden: true, 'data-qol': 'term-dead' },
      el('span', { class: 'qol-term__foot-dot', 'aria-hidden': 'true' }), footTxt,
      el('button', { class: 'qol-term__reload', type: 'button', onclick: () => reload(), 'data-qol': 'term-reload' }, ico('restart'), 'Reload dead pod'));
    // compact (side panel): read-only, just who is streaming. full (logs window): pod tabs,
    // container picker, filter, follow / wrap, download.
    const tabs = el('div', { class: 'qol-term__tabs', role: 'tablist', 'aria-label': 'Pods', 'data-qol': 'term-tabs' });
    const filter = el('input', { class: 'qol-term__filter', type: 'search', placeholder: 'Filter text or /regex/', 'aria-label': 'Filter lines', 'data-qol': 'term-filter' });
    const followBox = el('input', { type: 'checkbox', checked: true, 'data-qol': 'term-follow' });
    const wrapBox = el('input', { type: 'checkbox', 'data-qol': 'term-wrap' });
    let pend = null, raf = 0; // lines waiting for the next frame
    const root = el('section', { class: `qol-term${full ? ' qol-term--full' : ''}`, 'aria-label': 'Pod logs', 'data-qol': 'term' },
      full
        ? el('header', { class: 'qol-term__bar qol-term__bar--full' }, tabs,
          el('label', { class: 'qol-term__opt' }, 'Container', cSel), filter,
          el('label', { class: 'qol-term__opt' }, followBox, 'Follow'), el('label', { class: 'qol-term__opt' }, wrapBox, 'Wrap'),
          el('button', { class: 'qol-term__btn qol-term__btn--text', type: 'button', onclick: download, 'data-qol': 'term-download', title: 'Download this pod\'s log' }, ico('download'), 'Download'))
        : el('header', { class: 'qol-term__bar' }, el('span', { class: 'qol-term__who' }, dot, podName, posTxt),
          el('span', { class: 'qol-term__spacer' }), el('span', { class: 'qol-term__hint', 'aria-hidden': 'true' }, '←/→')),
      el('div', { class: 'qol-term__body' }, out, jump),
      foot);
    if (full) { root.querySelector('.qol-term__who') || tabs.before(el('span', { class: 'qol-term__who' }, dot)); }
    let matcher = null;
    const lineText = (n) => n.textContent;
    const applyFilter = (n) => { n.hidden = !!matcher && !matcher(lineText(n)); };
    filter.addEventListener('input', () => {
      const q = filter.value.trim();
      const rx = /^\/(.+)\/([a-z]*)$/.exec(q);
      try { matcher = !q ? null : rx ? ((r) => (t) => r.test(t))(new RegExp(rx[1], rx[2].replace(/[gy]/g, ''))) /* g/y make .test() stateful */ : ((l) => (t) => t.toLowerCase().includes(l))(q.toLowerCase()); filter.classList.remove('is-bad'); }
      catch (e) { matcher = null; filter.classList.add('is-bad'); }
      for (const n of out.children) applyFilter(n);
      scrollEnd();
    });
    followBox.addEventListener('change', () => { st.follow = followBox.checked; jump.hidden = st.follow; if (st.follow) scrollEnd(); });
    wrapBox.addEventListener('change', () => root.classList.toggle('qol-term--wrap', wrapBox.checked));
    function download() {
      const p = cur(); if (!p) return;
      const blob = new Blob([[...out.children].filter((n) => !n.classList.contains('is-sys')).map(lineText).join('\n') + '\n'], { type: 'text/plain' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `${p.metadata.name}${st.container ? '-' + st.container : ''}.log` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    const scrollEnd = () => { out.scrollTop = out.scrollHeight; };
    out.addEventListener('scroll', () => {
      const atEnd = out.scrollTop + out.clientHeight >= out.scrollHeight - 16;
      st.follow = atEnd; jump.hidden = atEnd; followBox.checked = atEnd;
    });
    root.addEventListener('keydown', (e) => {
      if (e.target === cSel || e.target === filter || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); step(e.key === 'ArrowRight' ? 1 : -1); }
    });
    cSel.addEventListener('change', () => { st.container = cSel.value; connect(); });
    const cur = () => st.pods[st.idx];
    function setLive(s, err) {
      st.live = s === 'live';
      dot.className = `qol-term__dot${s === 'live' ? ' is-live' : s === 'ended' ? ' is-ended' : s === 'dead' ? ' is-dead' : ''}`;
      dot.title = s === 'live' ? 'streaming' : s === 'ended' ? 'stream ended' : s === 'dead' ? 'pod died: log frozen' : 'connecting';
      if (err) line(`— ${err}`, true);
      // the stream ending often means the container just died: check the pod before resuming
      if (s === 'ended' && !st.dead && root.isConnected) setTimeout(async () => {
        if (st.dead || st.live || st.frozen || !root.isConnected) return;
        await loadPods(false);
        if (!st.dead && !st.live && !st.frozen && root.isConnected) connect(true);
      }, 1500);
    }
    const byName = (a, b) => a.metadata.name.localeCompare(b.metadata.name);
    const restartsOf = (p, c) => ((p && p.status && p.status.containerStatuses) || []).filter((x) => !c || x.name === c).reduce((n, x) => n + (x.restartCount || 0), 0);
    function freeze(pod, pods, kind) {
      if (st.stream) { st.stream.stop(); st.stream = null; }
      const cs = ((pod.status && pod.status.containerStatuses) || []).find((x) => !st.container || x.name === st.container);
      const term = cs && ((cs.lastState && cs.lastState.terminated) || (cs.state && cs.state.terminated));
      const why = kind === 'gone' ? 'was deleted'
        : term ? `${term.reason === 'Completed' ? 'exited' : 'crashed'} (${[term.reason, term.exitCode != null ? `exit ${term.exitCode}` : ''].filter(Boolean).join(', ')})` : 'restarted';
      st.frozen = { pod, kind, known: new Set(st.pods.map((p) => p.metadata.name)) };
      st.pods = kind === 'gone' ? [...pods.filter((p) => p.metadata.name !== pod.metadata.name), pod].sort(byName) : pods;
      st.idx = Math.max(0, st.pods.findIndex((p) => p.metadata.name === pod.metadata.name));
      render();
      setLive('dead');
      footTxt.textContent = `${podSuffix(pod.metadata.name, w.name)} ${why} at ${new Date().toTimeString().slice(0, 8)}. Log kept as it was.`;
      footTxt.title = pod.metadata.name;
      foot.hidden = false;
    }
    async function reload() {
      const f = st.frozen; if (!f) return;
      st.frozen = null; foot.hidden = true;
      if (f.kind === 'gone') {
        let pods;
        try { pods = (await podsOfWorkload(w)).filter((p) => !p.metadata.deletionTimestamp).sort(byName); } catch (e) { pods = st.pods.filter((p) => p !== f.pod); }
        st.pods = pods;
        let i = pods.findIndex((p) => !f.known.has(p.metadata.name)); // its replacement
        if (i < 0) i = Math.max(0, pods.findIndex((p) => p.status && p.status.phase === 'Running'));
        st.idx = Math.max(0, i);
        render();
        if (!pods.length) { clearOut(); line('— no pods running', true); return; }
        termPick.set(key, cur().metadata.name);
      }
      connect();
    }
    const TS = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))\s(.*)$/;
    let lastTs = null;
    function line(raw, sys) {
      if (!root.isConnected) return dispose();
      const m = sys ? null : raw.match(TS);
      if (m) lastTs = m[1];
      const msg = m ? m[2] : raw;
      const lvl = sys ? 'sys' : logLevel(msg);
      const n = el('div', { class: `qol-term__line${lvl ? ' is-' + lvl : ''}` },
        m ? el('span', { class: 'qol-term__ts' }, m[1].slice(11, 19) + ' ') : null, msg);
      if (!sys) applyFilter(n);
      // lines are written once per frame: one append and one scroll (a layout) instead of one per line
      const f = pend || (pend = document.createDocumentFragment());
      f.append(n);
      if (f.childNodes.length > 1500) f.firstChild.remove(); // tab in the background: keep the newest only
      if (!raf) raf = requestAnimationFrame(flushLines);
    }
    function flushLines() {
      raf = 0;
      const f = pend; pend = null;
      if (!f || !root.isConnected) return;
      st.count += f.childNodes.length;
      out.append(f);
      while (st.count > 1500 && out.firstChild) { out.firstChild.remove(); st.count--; }
      if (st.follow) scrollEnd();
    }
    function clearOut() { out.textContent = ''; st.count = 0; pend = null; if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    function connect(resume) {
      if (st.stream) st.stream.stop();
      if (st.frozen) { // moving to another pod: drop the dead one's tab
        const g = st.frozen, keep = cur(); st.frozen = null; foot.hidden = true;
        if (g.kind === 'gone' && keep !== g.pod) { st.pods = st.pods.filter((x) => x !== g.pod); st.idx = Math.max(0, st.pods.indexOf(keep)); render(); }
      }
      const p = cur(); if (!p) return;
      st.restarts = restartsOf(p, st.container);
      if (!resume) { clearOut(); lastTs = null; st.follow = true; jump.hidden = true; followBox.checked = true; }
      out.dataset.pod = p.metadata.name;
      setLive('connecting');
      st.stream = streamPodLog({ ns: w.ns, pod: p.metadata.name, container: st.container }, {
        tail: 200, sinceTime: resume ? lastTs : null, onLine: (l) => line(l), onState: setLive });
    }
    function render() {
      const p = cur();
      podText.textContent = p ? p.metadata.name : 'no pods';
      podName.title = p ? `${p.metadata.name} · ${(p.status && p.status.phase) || ''}` : '';
      posTxt.textContent = st.pods.length > 1 ? `${st.idx + 1}/${st.pods.length}` : '';
      if (full) {
        tabs.textContent = '';
        st.pods.forEach((q, i) => tabs.append(el('button', { class: `qol-term__tab${i === st.idx ? ' is-on' : ''}${st.frozen && st.frozen.pod === q ? ' is-dead' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(i === st.idx),
          title: q.metadata.name, 'data-qol': 'term-tab', onclick: () => { if (i !== st.idx) { st.idx = i; termPick.set(key, cur().metadata.name); render(); connect(); } } },
        el('bdi', {}, podSuffix(q.metadata.name, w.name)))));
      }
      const cs = p ? p.spec.containers.map((c) => c.name) : [];
      cSel.hidden = !full || cs.length < 2;
      cSel.parentNode && (cSel.parentNode.hidden = cSel.hidden);
      if (!cs.includes(st.container)) st.container = cs[0] || null;
      cSel.textContent = ''; for (const c of cs) cSel.append(el('option', { value: c, selected: c === st.container }, c));
    }
    function step(d) {
      if (st.pods.length < 2) return;
      st.idx = (st.idx + d + st.pods.length) % st.pods.length;
      termPick.set(key, cur().metadata.name);
      render(); connect();
    }
    async function loadPods(first) {
      if (!root.isConnected && !first) return dispose();
      let pods;
      try { pods = (await podsOfWorkload(w)).filter((p) => !p.metadata.deletionTimestamp); } catch (e) { if (first) line(`— ${e.message}`, true); return; }
      pods.sort(byName);
      const prev = cur(), was = prev && prev.metadata.name;
      if (st.frozen) { // keep showing the dead pod; only refresh the other tabs
        const g = st.frozen.pod;
        st.pods = st.frozen.kind === 'gone' ? [...pods.filter((p) => p.metadata.name !== g.metadata.name), g].sort(byName) : pods;
        st.idx = Math.max(0, st.pods.findIndex((p) => p.metadata.name === g.metadata.name));
        return render();
      }
      if (!first && was && st.stream) {
        const now = pods.find((p) => p.metadata.name === was);
        if (!now) return freeze(prev, pods, 'gone');
        if (restartsOf(now, st.container) > st.restarts) return freeze(now, pods, 'restarted');
      }
      st.pods = pods;
      const want = (first && selectPod) || was || termPick.get(key);
      let i = pods.findIndex((p) => p.metadata.name === want);
      if (i < 0) i = Math.max(0, pods.findIndex((p) => p.status && p.status.phase === 'Running'));
      st.idx = Math.min(i, Math.max(0, pods.length - 1));
      render();
      if (!pods.length) { if (st.stream) st.stream.stop(); clearOut(); line('— no pods running', true); return; }
      if (first || cur().metadata.name !== was) connect();
    }
    function dispose() { if (st.dead) return; st.dead = true; clearInterval(st.timer); if (st.stream) st.stream.stop(); }
    root.__dispose = dispose;
    root.__pod = () => cur() && cur().metadata.name;
    loadPods(true);
    st.timer = setInterval(() => loadPods(false), 6000);
    return root;
  }

  // Graph node labels are middle-truncated ("storef…ontend"). Show the full name,
  // wrapped at hyphens onto extra lines (max LABEL_MAX px wide) so long names don't
  // collide with neighbouring nodes, and resize the label pill to fit. Geometry is
  // recomputed from stored base values every pass, so topology re-renders (hover,
  // selection, zoom) can't leave it half-applied.
  const parseTranslate = (s) => { const m = (s || '').match(/translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/); return m ? [parseFloat(m[1]), parseFloat(m[2])] : null; };
  const setAttr = (n, a, v) => { if (!n) return; const cur = parseFloat(n.getAttribute(a)); if (!Number.isFinite(cur) || Math.abs(cur - v) > 0.5) n.setAttribute(a, String(v)); };
  function wrapName(text, full, maxW) {
    const tokens = full.match(/[^-_.]+[-_.]?/g) || [full];
    text.textContent = '';
    const mk = () => { const ts = document.createElementNS('http://www.w3.org/2000/svg', 'tspan'); text.append(ts); return ts; };
    let ts = mk();
    for (const tok of tokens) {
      const prev = ts.textContent;
      ts.textContent = prev + tok;
      if (prev && ts.getComputedTextLength() > maxW) { ts.textContent = prev; ts = mk(); ts.textContent = tok; }
    }
    const x = text.getAttribute('x');
    [...text.children].forEach((t, i) => { if (i) { t.setAttribute('x', x); t.setAttribute('dy', '1.3em'); } });
    text.dataset.qolFull = full;
  }
  function fixTopologyLabels() {
    if (S.fullNames === false) return;
    // the same node can be drawn in several layers (e.g. a hover copy of the label in the
    // top layer); only the main one carries the name, so resolve names by data-id
    const nameById = new Map();
    for (const g of document.querySelectorAll('g[data-kind="node"] > g[data-test-id]')) nameById.set(g.parentNode.getAttribute('data-id'), g.getAttribute('data-test-id'));
    for (const node of document.querySelectorAll('g[data-kind="node"]')) {
      const label = node.querySelector('g.pf-topology__node__label');
      const full = nameById.get(node.getAttribute('data-id'));
      if (!full || !label || label.closest('g[data-kind="node"]') !== node) continue;
      const text = label.querySelector(':scope > text');
      const bg = label.querySelector(':scope > rect.pf-topology__node__label__background');
      if (!text || !bg || !full) continue;
      const cur = text.textContent;
      // untouched since our last pass (the console redraws reset width / transform / text)
      const sig = `${full}|${cur}|${bg.getAttribute('width')}|${bg.getAttribute('height')}|${label.getAttribute('transform')}`;
      if (label.__qolSig === sig) continue;
      let st = label.__qol;
      if (!st) {
        if (cur === full) continue; // short name, never truncated
        if (!full.startsWith(cur.slice(0, 2))) continue; // not a truncation of this name
        const tr = parseTranslate(label.getAttribute('transform'));
        const actRect = label.querySelector('.pf-topology__node__action-icon > rect');
        const bgW = parseFloat(bg.getAttribute('width')), bgH = parseFloat(bg.getAttribute('height'));
        const actionW = actRect ? parseFloat(actRect.getAttribute('width')) : 0;
        const textX = parseFloat(text.getAttribute('x'));
        st = label.__qol = { centerX: tr ? tr[0] + bgW / 2 : 0, ty: tr ? tr[1] : 0, textX, actionW, baseH: bgH,
          padR: Math.max(8, bgW - actionW - (textX + text.getComputedTextLength())),
          maxW: 220 }; // about twice the node width before a name wraps
      }
      if (text.dataset.qolFull !== full || cur !== full || !text.querySelector('tspan') || !st.m || st.m.full !== full) {
        wrapName(text, full, st.maxW);
        // measure once per name; later passes (hover, selection, every console redraw) reuse it
        const ls = [...text.querySelectorAll('tspan')];
        st.m = { full, n: ls.length, maxW: Math.max(...ls.map((l) => l.getComputedTextLength())), lineH: parseFloat(getComputedStyle(text).fontSize || '14') * 1.3 };
      }
      const lines = { length: st.m.n };
      const maxW = st.m.maxW, lineH = st.m.lineH;
      const bgW = st.textX + maxW + st.padR + st.actionW;
      const bgH = st.baseH + (lines.length - 1) * lineH;
      setAttr(bg, 'width', bgW); setAttr(bg, 'height', bgH);
      const line = label.querySelector(':scope > line');
      setAttr(line, 'x1', bgW - st.actionW); setAttr(line, 'x2', bgW - st.actionW); setAttr(line, 'y2', bgH);
      const act = label.querySelector(':scope > .pf-topology__node__action-icon');
      if (act) {
        const r = act.querySelector('rect'); setAttr(r, 'x', bgW - st.actionW); setAttr(r, 'height', bgH);
        const ig = act.querySelector('.pf-topology__node__action-icon__icon');
        const it = ig && parseTranslate(ig.getAttribute('transform'));
        if (it && Math.abs(it[0] - (bgW - st.actionW + 2)) > 0.5) ig.setAttribute('transform', `translate(${bgW - st.actionW + 2}, ${it[1]})`);
      }
      const lt = parseTranslate(label.getAttribute('transform'));
      const wantX = st.centerX - bgW / 2;
      if (!lt || Math.abs(lt[0] - wantX) > 0.5 || Math.abs(lt[1] - st.ty) > 0.5) label.setAttribute('transform', `translate(${wantX}, ${st.ty})`);
      label.setAttribute('data-qol-full', String(lines.length));
      let title = label.querySelector(':scope > title');
      if (!title) { title = document.createElementNS('http://www.w3.org/2000/svg', 'title'); label.prepend(title); }
      if (title.textContent !== full) title.textContent = full;
      label.__qolSig = `${full}|${text.textContent}|${bg.getAttribute('width')}|${bg.getAttribute('height')}|${label.getAttribute('transform')}`;
    }
  }

  // Pod shape (popup setting): circle (console default), hexagon or square. The console's
  // ellipse stays in the DOM (hidden) so its geometry and React state are untouched; our
  // shape sits right after it with the same class, so hover/selected styling applies.
  // Helm charts: their workloads are 'helm-workload' nodes (same WorkloadNode markup) inside a
  // 'helm-release' group (id = the release Secret's uid, label = the release name).
  const WL_TYPES = ['workload', 'helm-workload'];
  const isWlNode = (g) => !!g && WL_TYPES.includes(g.getAttribute('data-type'));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, String(v)); n.append(...kids); return n; };
  const podShape = () => (['hexagon', 'square'].includes(S.podShape) ? S.podShape : 'circle');
  function shapeGeom(shape, cx, cy, r) {
    if (shape === 'square') return ['rect', { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, rx: r * 0.2, ry: r * 0.2 }];
    if (shape === 'hexagon') {
      const R = r / Math.cos(Math.PI / 6); // flat-top: same height as the circle, a little wider
      const pts = [0, 60, 120, 180, 240, 300].map((a) => { const t = (a * Math.PI) / 180; return `${(cx + R * Math.cos(t)).toFixed(2)},${(cy + R * Math.sin(t)).toFixed(2)}`; });
      return ['polygon', { points: pts.join(' '), 'stroke-linejoin': 'round' }];
    }
    return ['circle', { cx, cy, r }];
  }
  const bodyGeom = (bg) => ({ cx: parseFloat(bg.getAttribute('cx')) || 52, cy: parseFloat(bg.getAttribute('cy')) || 52, r: parseFloat(bg.getAttribute('ry') || bg.getAttribute('r')) || 51 });
  // Square / hexagon: the shape IS the pod. Its outline carries the console's status colours
  // (running blue, pending, failed red, …) in the same proportions as the round donut, which
  // is hidden; the white inner backing behind the icon takes the shape too.
  const TAU = Math.PI * 2;
  const normA = (a) => ((a % TAU) + TAU) % TAU;
  function donutSlices(handler) {
    const out = [];
    for (const p of handler.querySelectorAll(':scope > g > g > path[role="presentation"]')) {
      const d = p.getAttribute('d') || ''; if (!/A/i.test(d)) continue;
      const cmds = [...d.matchAll(/([MLAZ])([^MLAZ]*)/gi)].map((m) => [m[1].toUpperCase(), (m[2].match(/-?[\d.]+(?:e-?\d+)?/gi) || []).map(Number)]);
      if (!cmds.length || cmds[0][0] !== 'M') continue;
      let [x, y] = cmds[0][1]; const a0 = Math.atan2(y, x); let prev = a0, sweep = 0, R = null;
      for (const [c, n] of cmds.slice(1)) {
        if (c !== 'A') break;
        if (R == null) R = n[0]; else if (Math.abs(n[0] - R) > 0.01) break;
        const a = Math.atan2(n[6], n[5]); let dlt = normA(a - prev);
        if (dlt < 1e-6 && n[3]) dlt = TAU;
        sweep += dlt; prev = a;
      }
      if (sweep < 1e-4) continue;
      out.push({ color: p.style.fill || p.getAttribute('fill') || '#06c', start: normA(a0 + Math.PI / 2) / TAU, len: Math.min(1, sweep / TAU) });
    }
    return out;
  }
  // closed outline starting at top-centre, clockwise (so donut angles map onto it)
  function outlinePath(shape, cx, cy, h) {
    const f = (v) => v.toFixed(2);
    if (shape === 'square') {
      const c = h * 0.22;
      return `M${f(cx)},${f(cy - h)}H${f(cx + h - c)}A${f(c)},${f(c)} 0 0 1 ${f(cx + h)},${f(cy - h + c)}V${f(cy + h - c)}A${f(c)},${f(c)} 0 0 1 ${f(cx + h - c)},${f(cy + h)}` +
        `H${f(cx - h + c)}A${f(c)},${f(c)} 0 0 1 ${f(cx - h)},${f(cy + h - c)}V${f(cy - h + c)}A${f(c)},${f(c)} 0 0 1 ${f(cx - h + c)},${f(cy - h)}Z`;
    }
    const R = h / Math.cos(Math.PI / 6); // flat-top hexagon, h = apothem
    const v = [-60, 0, 60, 120, 180, 240].map((a) => [cx + R * Math.cos((a * Math.PI) / 180), cy + R * Math.sin((a * Math.PI) / 180)]);
    return `M${f(cx)},${f(cy - h)}` + v.map(([px, py]) => `L${f(px)},${f(py)}`).join('') + 'Z';
  }
  function applyNodeShapes() {
    const shape = podShape();
    document.documentElement.dataset.qolShape = shape;
    for (const bg of document.querySelectorAll(WL_TYPES.map((t) => `g[data-kind="node"][data-type="${t}"] ellipse.pf-topology__node__background`).join(', '))) {
      let mine = bg.nextElementSibling && bg.nextElementSibling.classList.contains('qol-shape') ? bg.nextElementSibling : null;
      const node = bg.closest('g[data-kind="node"]');
      const handler = node && node.querySelector('g[data-test-id="base-node-handler"]');
      let ring = handler && handler.querySelector(':scope > .qol-ring-shape');
      let inner = handler && handler.querySelector(':scope > .qol-inner-shape');
      if (shape === 'circle') {
        if (mine) mine.remove(); if (ring) ring.remove(); if (inner) inner.remove();
        if (bg.hasAttribute('data-qol-hidden')) bg.removeAttribute('data-qol-hidden');
        continue;
      }
      const { cx, cy, r } = bodyGeom(bg);
      const sig = `${shape}|${cx}|${cy}|${r}`;
      if (mine && mine.dataset.sig !== sig) { mine.remove(); mine = null; }
      if (!mine) {
        const [tag, attrs] = shapeGeom(shape, cx, cy, r);
        mine = svgEl(tag, { ...attrs, class: 'pf-topology__node__background qol-shape', 'data-sig': sig, filter: bg.getAttribute('filter') });
        bg.after(mine);
      }
      if (!bg.hasAttribute('data-qol-hidden')) bg.setAttribute('data-qol-hidden', '');
      if (!handler) continue;
      // status outline from the (hidden) donut: same colours, same proportions
      const slices = donutSlices(handler);
      const hx = r * (43 / 51), sw = r * (8 / 51);
      const rsig = `${shape}|${cx}|${cy}|${r}|` + slices.map((x) => `${x.color}:${x.start.toFixed(4)}:${x.len.toFixed(4)}`).join(',');
      if (!ring || ring.dataset.sig !== rsig) {
        if (ring) ring.remove();
        const d = outlinePath(shape, cx, cy, hx);
        const seg = (color, start, len) => svgEl('path', { d, pathLength: 1000, fill: 'none', stroke: color, 'stroke-width': sw.toFixed(2), 'stroke-linejoin': 'round',
          'stroke-dasharray': `${(len * 1000).toFixed(2)} 1000`, 'stroke-dashoffset': (-start * 1000).toFixed(2) });
        ring = svgEl('g', { class: 'qol-ring-shape', 'aria-hidden': 'true', 'data-sig': rsig });
        for (const x of slices) {
          if (x.start + x.len <= 1.0001) ring.append(seg(x.color, x.start, x.len));
          else { ring.append(seg(x.color, x.start, 1 - x.start)); ring.append(seg(x.color, 0, x.start + x.len - 1)); }
        }
        const donut = handler.querySelector(':scope > g:not(.qol-ring-shape)');
        if (donut) donut.after(ring); else handler.append(ring);
      }
      // inner backing behind the icon, same shape
      const circ = handler.querySelector(':scope > circle');
      if (circ) {
        const ir = parseFloat(circ.getAttribute('r')) || 35, isig = `${shape}|${ir}`;
        if (!inner || inner.dataset.sig !== isig) {
          if (inner) inner.remove();
          const [tag, attrs] = shapeGeom(shape, parseFloat(circ.getAttribute('cx')) || cx, parseFloat(circ.getAttribute('cy')) || cy, ir * 0.92);
          inner = svgEl(tag, { ...attrs, class: 'qol-inner-shape', fill: circ.getAttribute('fill') || '#fff', 'data-sig': isig });
          circ.after(inner);
        }
      }
    }
  }

  // Pod count (console "Display options → Pod count"): drop the "pods" / "Scaled to 0"
  // subtext and show just the number, large, in the middle of the donut.
  // Nodes turned off with Toggle: greyed body + "off" pill; the count shows the saved number.
  function applyOffNodes() {
    for (const g of realNodes()) {
      if (!isWlNode(g)) continue;
      const info = nodeWorkload(g), saved = info ? pausedReplicas(info.obj) : null;
      const want = saved != null ? String(saved) : null;
      if (g.getAttribute('data-qol-off') !== want) { if (want) g.setAttribute('data-qol-off', want); else g.removeAttribute('data-qol-off'); }
      const body = g.querySelector(':scope > g[data-test-id] g[data-test-id="base-node-handler"]') || g.querySelector('g[data-test-id="base-node-handler"]');
      let pill = g.querySelector('.qol-off');
      if (!want || !body) { if (pill) pill.remove(); continue; }
      const bg = g.querySelector('.pf-topology__node__background');
      const { cx, cy, r } = bg ? bodyGeom(bg) : { cx: 52, cy: 52, r: 51 };
      const label = `off · ${saved}`;
      if (!pill || pill.getAttribute('data-label') !== label) {
        if (pill) pill.remove();
        const w = 18 + label.length * 6.6;
        pill = svgEl('g', { class: 'qol-off', 'data-qol': 'node-off', role: 'img', 'aria-label': `Turned off, ${saved} pods saved`, 'data-label': label },
          svgEl('rect', { class: 'qol-off__bg', x: -w / 2, y: -10, width: w, height: 20, rx: 10 }),
          svgEl('svg', { x: -w / 2 + 6, y: -6, width: 12, height: 12, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: ICONS.power, fill: 'currentColor' })),
          svgEl('text', { class: 'qol-off__text', x: 7, y: 0, dy: '0.35em', 'text-anchor': 'middle' }, label));
        body.parentNode.append(pill);
      }
      const tr = `translate(${cx.toFixed(1)}, ${(cy + r * 0.62).toFixed(1)})`;
      if (pill.getAttribute('transform') !== tr) pill.setAttribute('transform', tr);
    }
  }
  // Count overrides (K / J, multi-select ↑ / ↓): the number is written into the console's own
  // text nodes and remembered, so a real update from React (text differs from what we wrote)
  // is told apart from ours, and the original text can be put back.
  const textNodesOf = (t) => { const out = [], w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); while (w.nextNode()) out.push(w.currentNode); return out; };
  const ovRealText = (t) => (t.__qolWrote != null && t.textContent === t.__qolWrote ? t.__qolReal : t.textContent);
  const countOf = (raw) => { raw = (raw || '').trim(); const m = raw.match(/^(\d+)/); return m ? +m[1] : /scaled to 0|^0/i.test(raw) ? 0 : ((x) => (x ? +x[1] : null))(raw.match(/(\d+)/)); };
  function ovWrite(t, v) {
    if (t.__qolWrote == null || t.textContent !== t.__qolWrote) { t.__qolReal = t.textContent; t.__qolOrig = textNodesOf(t).map((n) => [n, n.data]); }
    for (const [n, d] of t.__qolOrig) if (n.data !== d) n.data = d;
    const nodes = textNodesOf(t), word = v === 1 ? 'pod' : 'pods';
    const cap = (x, like) => (/^[A-Z]/.test(like) ? x[0].toUpperCase() + x.slice(1) : x);
    const z = nodes.find((n) => /scaled to/i.test(n.data));
    if (z) z.data = `${v} ${word}`;
    else {
      const num = nodes.find((n) => /\d/.test(n.data)); if (num) num.data = num.data.replace(/\d+/, String(v));
      for (const n of nodes) { const m = n.data.match(/^(\s*)(pods?)(\s*)$/i); if (m) n.data = m[1] + cap(word, m[2]) + m[3]; }
    }
    t.__qolWrote = t.textContent;
  }
  function ovRestore(t) {
    if (t.__qolWrote != null && t.textContent === t.__qolWrote) for (const [n, d] of t.__qolOrig || []) n.data = d;
    t.__qolWrote = null; t.__qolOrig = null;
  }
  const nodeOv = new Map(); // node id -> { value, until }
  function setNodeOv(id, value, ms = 30000) { if (id) { nodeOv.set(id, { value: Math.max(0, value), until: Date.now() + ms }); applyPodCounts(); } }
  function applyPodCounts() {
    const big = S.bigPodCount !== false;
    for (const t of document.querySelectorAll('g[data-kind="node"] text.pod-ring__center-text')) {
      const raw = ovRealText(t).trim();
      const real = countOf(raw), n = real == null ? null : String(real);
      const id = (t.closest('g[data-kind="node"]') || t).getAttribute('data-id');
      let ov = nodeOv.get(id);
      // the console caught up (or it took too long): show the real count again
      if (ov && (Date.now() > ov.until || real === ov.value)) { nodeOv.delete(id); ov = null; }
      let mine = t.nextElementSibling && t.nextElementSibling.classList.contains('qol-count') ? t.nextElementSibling : null;
      if (!big) {
        if (mine) mine.remove(); if (t.hasAttribute('data-qol-hidden')) t.removeAttribute('data-qol-hidden');
        if (ov) { if (t.textContent !== t.__qolWrote || countOf(t.textContent) !== ov.value) ovWrite(t, ov.value); } else if (t.__qolWrote != null) ovRestore(t);
        continue;
      }
      if (t.__qolWrote != null) ovRestore(t);
      if (n == null) { if (mine) mine.remove(); t.removeAttribute('data-qol-hidden'); continue; }
      if (!mine) {
        mine = svgEl('text', { class: 'qol-count', 'text-anchor': 'middle', dy: '0.35em', 'data-qol': 'pod-count' });
        t.after(mine);
      }
      setAttr(mine, 'x', parseFloat(t.getAttribute('x')) || 52); setAttr(mine, 'y', 52);
      const off = !ov && t.closest('g[data-qol-off]'), shown = ov ? String(ov.value) : off ? off.getAttribute('data-qol-off') : n;
      if (mine.textContent !== shown) mine.textContent = shown;
      mine.classList.toggle('is-zero', shown === '0' && !off);
      mine.classList.toggle('is-off', !!off);
      if (mine.getAttribute('aria-label') !== raw) mine.setAttribute('aria-label', raw);
      if (!t.hasAttribute('data-qol-hidden')) t.setAttribute('data-qol-hidden', '');
    }
  }

  // ConfigMap editor inside the topology side panel: edit the data in place, Save
  // underneath, and a VS Code style list of diffs for every change (ConfigMaps keep no
  // history, so the extension records saves made here plus changes it notices on the server).
  function lineDiff(a, b) {
    const A = a.split('\n'), B = b.split('\n'), n = A.length, m = B.length;
    if (n * m > 4e6) return [...A.map((x) => ['-', x, -1]), ...B.map((x, j) => ['+', x, j])];
    const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { out.push([' ', A[i], j]); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { out.push(['+', B[j], j]); j++; }
      else { out.push(['-', A[i], -1]); i++; }
    }
    return out;
  }
  const cmHistKey = (ns, name) => `ocp-qol-cm-history:${ns}/${name}`;
  const cmSnapKey = (ns, name) => `ocp-qol-cm-snap:${ns}/${name}`;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota */ } };
  function recordCmChanges(ns, name, before, after, who) {
    const hist = lsGet(cmHistKey(ns, name), []);
    for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
      const a = (before || {})[k] ?? '', b = (after || {})[k] ?? '';
      if (a !== b) hist.unshift({ key: k, before: a, after: b, who, at: Date.now() });
    }
    lsSet(cmHistKey(ns, name), hist.slice(0, 40));
  }
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleString(); };
  async function openCmEditor(ns, name, owner) {
    const pane = document.querySelector('[data-test="topology-sidepane"]');
    if (!pane) return go(`/k8s/ns/${ns}/configmaps/${name}`);
    closeCmEditor();
    closePopover();
    const st = { obj: null, key: null, saved: {}, text: {}, timer: 0, banner: null };
    const title = el('span', { class: 'qol-cmed__name' }, name);
    const rv = el('span', { class: 'qol-muted qol-cmed__rv' });
    const tabs = el('div', { class: 'qol-cmed__tabs', role: 'tablist', 'aria-label': 'Keys' });
    const dirtyMark = el('span', { class: 'qol-cmed__dirty', hidden: true }, '● unsaved');
    const gutter = el('div', { class: 'qol-cmed__gutter', 'aria-hidden': 'true' });
    const ta = el('textarea', { class: 'qol-cmed__ta', spellcheck: 'false', wrap: 'off', 'data-qol': 'cm-text' });
    // Ctrl+F find: plain text, case-insensitive. Matches are painted on a layer behind the
    // (transparent) textarea that mirrors its text and scroll position.
    const hlText = el('div', { class: 'qol-cmed__hl-in' });
    const hl = el('div', { class: 'qol-cmed__hl', 'aria-hidden': 'true' }, hlText);
    const fInput = el('input', { class: 'qol-cmed__find-in', type: 'text', placeholder: 'Find', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Find in text', 'data-qol': 'cm-find-input' });
    const fCount = el('span', { class: 'qol-cmed__find-n', 'aria-live': 'polite', 'data-qol': 'cm-find-count' });
    const fBtn = (txt, title, q, fn) => el('button', { class: 'qol-cmed__find-btn', type: 'button', title, 'aria-label': title, 'data-qol': q, onclick: fn }, txt);
    const findBar = el('div', { class: 'qol-cmed__find', role: 'search', hidden: true, 'data-qol': 'cm-find' }, fInput, fCount,
      fBtn('‹', 'Previous match (Shift+Enter)', 'cm-find-prev', () => findStep(-1)),
      fBtn('›', 'Next match (Enter)', 'cm-find-next', () => findStep(1)),
      fBtn('×', 'Close (Esc)', 'cm-find-close', () => closeFind(true)));
    const fs = { hits: [], i: -1, anchor: 0 };
    const save = el('button', { class: 'qol-btn qol-btn--primary', type: 'button', disabled: true, onclick: () => doSave(), 'data-qol': 'cm-save' }, 'Save');
    const revert = el('button', { class: 'qol-btn', type: 'button', disabled: true, onclick: () => { st.text[st.key] = st.saved[st.key] ?? ''; showKey(st.key); }, 'data-qol': 'cm-revert' }, 'Revert');
    const banner = el('div', { class: 'qol-cmed__banner', hidden: true });
    const changes = el('div', { class: 'qol-cmed__changes', 'data-qol': 'cm-changes' });
    const changesHead = el('span', { class: 'qol-muted' });
    const root = el('section', { class: 'qol-cmed', 'aria-label': `ConfigMap ${name}`, 'data-qol': 'cm-editor' },
      el('div', { class: 'qol-cmed__head' },
        el('button', { class: 'qol-cmed__back', type: 'button', onclick: () => closeCmEditor(), title: 'Back to the workload (Esc)', 'data-qol': 'cm-back' }, ico('chevLeft'), owner || 'Back'),
        el('span', { class: 'qol-cmed__badge' }, 'CM'), title, rv,
        el('a', { class: 'qol-cmed__open', href: BASE + `k8s/ns/${ns}/configmaps/${name}`, title: 'Open the console page', onclick: (e) => { e.preventDefault(); go(`/k8s/ns/${ns}/configmaps/${name}`); } }, 'Details ↗')),
      el('div', { class: 'qol-cmed__tabrow' }, tabs, dirtyMark),
      banner,
      findBar,
      el('div', { class: 'qol-cmed__editor' }, gutter, el('div', { class: 'qol-cmed__code' }, hl, ta)),
      el('div', { class: 'qol-cmed__actions' }, save, revert, el('span', { class: 'qol-muted' }, 'Ctrl+S saves · Ctrl+F finds')),
      el('div', { class: 'qol-topo__head' }, el('h2', { class: 'qol-topo__title' }, 'Changes'), changesHead),
      changes);
    const isDirty = () => Object.keys(st.text).some((k) => st.text[k] !== (st.saved[k] ?? ''));
    function paintGutter() {
      const t = ta.value, lines = t.split('\n').length;
      const added = new Set();
      if (t !== (st.saved[st.key] ?? '')) for (const x of lineDiff(st.saved[st.key] ?? '', t)) if (x[0] === '+') added.add(x[2]);
      gutter.textContent = '';
      for (let i = 0; i < lines; i++) gutter.append(el('div', { class: added.has(i) ? 'is-mod' : '' }, String(i + 1)));
      gutter.scrollTop = ta.scrollTop;
      const d = isDirty();
      save.disabled = revert.disabled = !d; dirtyMark.hidden = !d;
      for (const b of tabs.children) b.classList.toggle('is-dirty', st.text[b.dataset.key] !== (st.saved[b.dataset.key] ?? ''));
      if (!findBar.hidden) findRun(false);
    }
    function findRun(scroll) {
      const q = fInput.value.toLowerCase(), t = ta.value, tl = t.toLowerCase();
      fs.hits = [];
      if (q && tl.length === t.length) for (let i = tl.indexOf(q); i !== -1 && fs.hits.length < 5000; i = tl.indexOf(q, i + q.length)) fs.hits.push(i);
      else if (q) { const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); let m; while ((m = re.exec(t)) && fs.hits.length < 5000) { fs.hits.push(m.index); if (!m[0].length) re.lastIndex++; } }
      const j = fs.hits.findIndex((h) => h >= fs.anchor);
      fs.i = fs.hits.length ? (j < 0 ? 0 : j) : -1;
      paintFind(scroll);
    }
    function paintFind(scroll) {
      const q = fInput.value, t = ta.value, n = fs.hits.length;
      fCount.textContent = !q ? '' : n ? `${fs.i + 1} / ${n}${n >= 5000 ? '+' : ''}` : 'No results';
      fInput.classList.toggle('is-miss', !!q && !n);
      for (const b of findBar.querySelectorAll('[data-qol="cm-find-prev"], [data-qol="cm-find-next"]')) b.disabled = n < 2;
      hlText.textContent = '';
      if (!n) return syncHl();
      const frag = document.createDocumentFragment();
      let at = 0;
      fs.hits.forEach((h, k) => {
        frag.append(t.slice(at, h));
        frag.append(el('mark', { class: k === fs.i ? 'is-cur' : '' }, t.slice(h, h + q.length)));
        at = h + q.length;
      });
      frag.append(t.slice(at) + '\n');
      hlText.append(frag);
      if (scroll) {
        const m = hlText.querySelector('mark.is-cur');
        if (m) {
          const pad = 24;
          if (m.offsetTop < ta.scrollTop + 4 || m.offsetTop + m.offsetHeight > ta.scrollTop + ta.clientHeight - 4) ta.scrollTop = m.offsetTop - ta.clientHeight / 3;
          if (m.offsetLeft < ta.scrollLeft + pad || m.offsetLeft + m.offsetWidth > ta.scrollLeft + ta.clientWidth - pad) ta.scrollLeft = Math.max(0, m.offsetLeft - ta.clientWidth / 3);
        }
      }
      syncHl();
    }
    function syncHl() { hlText.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`; gutter.scrollTop = ta.scrollTop; }
    function findStep(d) {
      const n = fs.hits.length; if (!n) return;
      fs.i = ((fs.i + d) % n + n) % n; fs.anchor = fs.hits[fs.i];
      paintFind(true);
    }
    function openFind() {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (document.activeElement === ta || findBar.hidden) fs.anchor = ta.selectionStart;
      if (sel && !sel.includes('\n') && document.activeElement === ta) fInput.value = sel;
      findBar.hidden = false;
      fInput.focus(); fInput.select();
      findRun(true);
    }
    function closeFind(focusText) {
      if (findBar.hidden) return;
      const h = fs.hits[fs.i], len = fInput.value.length;
      findBar.hidden = true; fs.hits = []; fs.i = -1; hlText.textContent = '';
      if (focusText) { ta.focus(); if (h != null) ta.setSelectionRange(h, h + len); }
    }
    fInput.addEventListener('input', () => findRun(true));
    fInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(true); }
      else if (e.key === 'F3') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
    });
    function showKey(k) {
      st.key = k;
      for (const b of tabs.children) { const on = b.dataset.key === k; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); }
      ta.value = st.text[k] ?? ''; ta.setAttribute('aria-label', k);
      paintGutter();
    }
    function renderTabs() {
      tabs.textContent = '';
      for (const k of Object.keys(st.text)) tabs.append(el('button', { class: 'qol-cmed__tab', type: 'button', role: 'tab', dataset: { key: k }, 'data-qol': 'cm-tab', onclick: () => showKey(k) }, k));
      if (!Object.keys(st.text).length) tabs.append(el('span', { class: 'qol-muted' }, 'No data keys'));
    }
    function renderChanges() {
      const hist = lsGet(cmHistKey(ns, name), []);
      changesHead.textContent = hist.length ? `${hist.length} recorded · newest first` : '';
      changes.textContent = '';
      if (!hist.length) changes.append(el('p', { class: 'qol-muted' }, 'No changes recorded yet. Saves made here (and changes noticed on the server while you look) show up as diffs.'));
      for (const h of hist) {
        const d = lineDiff(h.before, h.after), keep = new Set();
        d.forEach((x, k) => { if (x[0] !== ' ') for (let q = k - 1; q <= k + 1; q++) keep.add(q); });
        const body = el('div', { class: 'qol-diff__body' });
        let last = -2;
        d.forEach((x, k) => {
          if (!keep.has(k)) return;
          if (last !== -2 && k > last + 1) body.append(el('div', { class: 'qol-diff__line is-gap' }, '⋯'));
          last = k;
          body.append(el('div', { class: `qol-diff__line${x[0] === '+' ? ' is-add' : x[0] === '-' ? ' is-del' : ''}` }, `${x[0]} ${x[1]}`));
        });
        changes.append(el('div', { class: 'qol-diff', 'data-qol': 'cm-diff' },
          el('div', { class: 'qol-diff__head' }, el('b', {}, h.key),
            el('span', { class: 'qol-diff__add' }, `+${d.filter((x) => x[0] === '+').length}`), el('span', { class: 'qol-diff__del' }, `−${d.filter((x) => x[0] === '-').length}`),
            el('span', { class: 'qol-diff__who' }, `${h.who} · ${ago(h.at)}`),
            el('button', { class: 'qol-btn qol-btn--sm', type: 'button', title: 'Load the text from before this change into the editor (not saved yet)', 'data-qol': 'cm-restore',
              onclick: () => { if (!(h.key in st.text)) { st.text[h.key] = ''; renderTabs(); } st.text[h.key] = h.before; showKey(h.key); ta.focus(); } }, 'Restore before')),
          body));
      }
    }
    async function load(first) {
      let obj;
      try { obj = await api('GET', objPath(BY_KIND.ConfigMap, ns, name)); } catch (e) { if (first) { root.querySelector('.qol-cmed__editor').replaceWith(el('p', { class: 'qol-muted' }, `Could not load: ${e.message}`)); } return; }
      if (!root.isConnected) return;
      const data = obj.data || {};
      const snap = lsGet(cmSnapKey(ns, name), null);
      if (snap && snap.rv !== obj.metadata.resourceVersion && JSON.stringify(snap.data) !== JSON.stringify(data)) recordCmChanges(ns, name, snap.data, data, 'changed on the server');
      lsSet(cmSnapKey(ns, name), { rv: obj.metadata.resourceVersion, data });
      const changed = st.obj && st.obj.metadata.resourceVersion !== obj.metadata.resourceVersion;
      st.obj = obj;
      rv.textContent = `rv ${obj.metadata.resourceVersion}`;
      if (first || !isDirty()) {
        st.saved = { ...data }; st.text = { ...data };
        renderTabs(); showKey(st.key && st.key in data ? st.key : Object.keys(data)[0] || null);
        banner.hidden = true;
      } else if (changed) {
        st.saved = { ...data };
        banner.hidden = false; banner.textContent = '';
        banner.append('Someone changed this ConfigMap while you were editing. Saving will overwrite it. ',
          el('button', { class: 'qol-btn qol-btn--sm', type: 'button', onclick: () => { st.text = { ...data }; renderTabs(); showKey(st.key in data ? st.key : Object.keys(data)[0]); banner.hidden = true; } }, 'Discard mine and reload'));
        paintGutter();
      }
      if (changed || first) renderChanges();
    }
    async function doSave() {
      if (!isDirty() || !st.obj) return;
      save.disabled = true;
      const before = { ...st.saved };
      const body = { ...st.obj, data: { ...st.text } };
      try {
        let res;
        try { res = await api('PUT', objPath(BY_KIND.ConfigMap, ns, name), body); }
        catch (e) {
          if (!/conflict|modified/i.test(e.message) || banner.hidden) throw e;
          // the user saw the banner: overwrite on purpose with the latest resourceVersion
          const cur = await api('GET', objPath(BY_KIND.ConfigMap, ns, name));
          res = await api('PUT', objPath(BY_KIND.ConfigMap, ns, name), { ...cur, data: { ...st.text } });
        }
        st.obj = res; st.saved = { ...(res.data || {}) };
        recordCmChanges(ns, name, before, st.saved, 'you');
        histOp({ type: 'cm', ns, name, before: { data: before }, after: { data: { ...st.saved } } });
        lsSet(cmSnapKey(ns, name), { rv: res.metadata.resourceVersion, data: st.saved });
        rv.textContent = `rv ${res.metadata.resourceVersion}`; banner.hidden = true;
        toast(`Saved ConfigMap ${name}`, 'success');
        paintGutter(); renderChanges();
      } catch (e) {
        toast(`Save ${name} failed: ${e.message}`, 'error'); paintGutter();
      }
    }
    ta.addEventListener('input', () => { st.text[st.key] = ta.value; paintGutter(); });
    ta.addEventListener('scroll', syncHl);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
    });
    root.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); doSave(); }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); openFind(); }
      else if (e.key === 'F3' && !findBar.hidden) { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape' && e.target === ta && !findBar.hidden) { e.preventDefault(); e.stopPropagation(); closeFind(false); }
      else if (e.key === 'Escape' && e.target !== ta && !document.querySelector('.qol-modal-back')) { e.stopPropagation(); closeCmEditor(); }
    });
    root.__dispose = () => clearInterval(st.timer);
    root.__isDirty = isDirty;
    pane.classList.add('qol-has-cmed');
    pane.append(root);
    await load(true);
    ta.focus();
    st.timer = setInterval(() => { if (!root.isConnected) return clearInterval(st.timer); load(false); }, 8000);
  }
  function closeCmEditor() {
    const r = document.querySelector('.qol-cmed'); if (!r) return;
    if (r.__isDirty && r.__isDirty() && !confirm('Discard unsaved ConfigMap changes?')) return;
    r.__dispose && r.__dispose();
    const pane = r.parentNode; r.remove(); pane && pane.classList.remove('qol-has-cmed');
  }

  // ─────────────────────────── application group colours ──────────────────────
  // Each application group (app.kubernetes.io/part-of) gets a pastel hue from a hash of its
  // name; hues that land too close to one already used are nudged apart. Colours are OKLCH,
  // so equal hue steps look equally different. Recoloured groups are saved (extension
  // storage, by group name) and win over the hash.
  const hashStr = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  function assignHues(names, overrides) {
    const out = {}; const taken = [];
    for (const n of names) if (Number.isFinite(overrides[n])) { out[n] = overrides[n]; taken.push(out[n]); }
    const autos = names.filter((n) => out[n] == null).sort();
    const minGap = Math.min(42, 330 / Math.max(1, names.length));
    for (const n of autos) {
      const base = hashStr(n) % 360; let best = base, bestGap = -1;
      for (let k = 0; k <= 72; k++) {
        const h = (((base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 5) % 360) + 360) % 360;
        const gap = taken.length ? Math.min(...taken.map((t) => hueDist(t, h))) : 360;
        if (gap >= minGap) { best = h; break; }
        if (gap > bestGap) { best = h; bestGap = gap; }
      }
      out[n] = best; taken.push(best);
    }
    return out;
  }
  // Application groups are keyed by their name; Helm releases by "helm:<release name>"
  // (their node id is a Secret uid, so the label from the topology model is used).
  const GROUP_TYPES = ['part-of', 'helm-release'];
  const isGroupNode = (g) => !!g && GROUP_TYPES.includes(g.getAttribute('data-type'));
  // Layer portals copy a group's <g data-id> without its label, so Helm names are cached by id.
  const helmNames = new Map();
  function groupName(g) {
    const id = g.getAttribute('data-id') || '';
    if (g.getAttribute('data-type') !== 'helm-release') return id.replace(/^group:/, '');
    if (helmNames.has(id)) return helmNames.get(id);
    for (const c of document.querySelectorAll(`g[data-kind="node"][data-type="helm-release"][data-id="${CSS.escape(id)}"]`)) {
      const m = topoModel(c);
      const lt = c.querySelector('.pf-topology__group__label text');
      const label = (m && typeof m.getLabel === 'function' && m.getLabel()) || (lt && lt.textContent.trim()) || '';
      if (label) { helmNames.set(id, `helm:${label}`); return helmNames.get(id); }
    }
    return '';
  }
  // selected group's colour key (application group or Helm release), or ''
  function selectedGroupName(id) {
    if (id.startsWith('group:')) return id.slice(6);
    const g = id && document.querySelector(`g[data-kind="node"][data-type="helm-release"][data-id="${CSS.escape(id)}"]`);
    return g ? groupName(g) : '';
  }
  let groupHues = {}, groupSig = '';
  function applyGroupColors() {
    const gs = [...document.querySelectorAll(GROUP_TYPES.map((t) => `g[data-kind="node"][data-type="${t}"]`).join(', '))];
    if (S.groupColors === false) {
      for (const g of gs) if (g.hasAttribute('data-qol-hue')) { g.removeAttribute('data-qol-hue'); g.style.removeProperty('--qol-hue'); }
      return;
    }
    const names = [...new Set(gs.map(groupName))].filter(Boolean).sort();
    const sig = names.join('|') + JSON.stringify(S.groupHues || {});
    if (sig !== groupSig) { groupHues = assignHues(names, S.groupHues || {}); groupSig = sig; }
    for (const g of gs) {
      const h = groupHues[groupName(g)]; if (h == null) continue;
      const v = String(Math.round(h));
      if (g.getAttribute('data-qol-hue') !== v) { g.setAttribute('data-qol-hue', v); g.style.setProperty('--qol-hue', v); }
    }
  }
  // persist through the content script (it validates and writes extension storage)
  function saveGroupHue(name, hue) {
    const next = { ...(S.groupHues || {}) };
    if (hue == null) delete next[name]; else next[name] = Math.round(((hue % 360) + 360) % 360);
    S.groupHues = next; groupSig = '';
    document.dispatchEvent(new CustomEvent('ocp-qol-save', { detail: JSON.stringify({ groupHues: next }) }));
    applyGroupColors(); decorateGroupCard(true);
  }
  const SWATCHES = Array.from({ length: 12 }, (_, i) => i * 30 + 15);
  // Minimal colour row at the bottom of a group's side panel: "Color", 12 pastel dots, and
  // "Auto" (only when a custom colour is saved). Clicking a dot saves it straight away.
  function decorateGroupCard(force) {
    const pane = document.querySelector('[data-test="topology-sidepane"]');
    const id = selectedNodeId();
    const existing = document.querySelector('.qol-gcolor');
    const scroller = pane && pane.querySelector('.overview__sidebar-pane');
    const name = scroller && selectedGroupName(id);
    if (!name || S.groupColors === false || !/\/topology\//.test(location.pathname)) { if (existing) existing.remove(); return; }
    const hue = groupHues[name] ?? hashStr(name) % 360;
    const custom = Number.isFinite((S.groupHues || {})[name]);
    const sig = `${name}|${hue}|${custom}`;
    if (existing && !force && existing.dataset.sig === sig && existing.parentNode === scroller) {
      if (scroller.lastElementChild !== existing) scroller.append(existing); // keep it last when React adds content
      return;
    }
    if (existing) existing.remove();
    // the dot nearest to the current hue is marked, so an automatic colour shows as selected too
    const near = SWATCHES.reduce((best, h) => (hueDist(h, hue) < hueDist(best, hue) ? h : best), SWATCHES[0]);
    const row = el('div', { class: 'qol-gcolor', role: 'radiogroup', 'aria-label': `Color of group ${name}`, 'data-qol': 'gcolor', dataset: { sig }, style: `--qol-hue:${hue}` },
      el('span', { class: 'qol-gcolor__label' }, 'Color'),
      el('span', { class: 'qol-gcolor__dots' },
        SWATCHES.map((h) => el('button', { class: `qol-gcolor__sw${h === near ? ' is-on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(h === near),
          'aria-label': `Hue ${h}`, title: `Hue ${h}`, style: `--qol-hue:${h}`, 'data-qol': 'gcolor-swatch', onclick: () => saveGroupHue(name, h) }))),
      custom
        ? el('button', { class: 'qol-gcolor__auto', type: 'button', title: 'Back to the color picked from the name', 'data-qol': 'gcolor-auto', onclick: () => saveGroupHue(name, null) }, 'Auto')
        : el('span', { class: 'qol-gcolor__hint', title: 'Picked from the group name' }, 'auto'));
    scroller.append(row);
  }

  const selectedNodeId = () => new URLSearchParams(location.search).get('selectId') || '';
  // workload behind a topology node
  function nodeWorkload(nodeG) {
    const m = topoModel(nodeG);
    const data = m && typeof m.getData === 'function' ? m.getData() : null;
    const obj = data && (data.resource || (data.resources && data.resources.obj));
    if (obj && obj.kind && obj.metadata) return { obj, kind: obj.kind, name: obj.metadata.name, ns: obj.metadata.namespace };
    const named = nodeG.querySelector(':scope > g[data-test-id]');
    const badge = nodeG.querySelector('.odc-resource-icon');
    const k = badge && [...badge.classList].map((c) => c.replace('odc-resource-icon-', '')).find((c) => BY_KIND[WORKLOAD_KINDS.find((w) => w.toLowerCase() === c)]);
    const kind = k && WORKLOAD_KINDS.find((w) => w.toLowerCase() === k);
    const r = route();
    return named && kind && r.ns ? { obj: null, kind, name: named.getAttribute('data-test-id'), ns: r.ns } : null;
  }
  // small HTML popover (used when a workload mounts several ConfigMaps)
  function popover(anchor, items) {
    closePopover();
    const box = anchor.getBoundingClientRect();
    const pop = el('div', { class: 'qol-pop', role: 'menu', 'data-qol': 'cm-pick' }, items.map(([text, title, onClick]) =>
      el('button', { class: 'qol-pop__item', type: 'button', role: 'menuitem', title, onclick: () => { closePopover(); onClick(); } }, text)));
    document.body.append(pop);
    const pw = pop.offsetWidth;
    Object.assign(pop.style, { left: `${Math.max(8, Math.min(innerWidth - pw - 8, box.left + box.width / 2 - pw / 2))}px`, top: `${box.bottom + 6}px` });
    pop.querySelector('button').focus();
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !pop.contains(e.target)) { if (e.type === 'keydown') e.stopPropagation(); closePopover(); } };
    pop.__off = off;
    document.addEventListener('keydown', off, true); // keys at once; the opening click must not count as "outside"
    setTimeout(() => document.addEventListener('pointerdown', off, true));
  }
  // A replica count typed by hand: digits only (no "", "abc", "1.5", "-1", "1e3").
  const parseCount = (v) => (/^\s*\d{1,6}\s*$/.test(String(v)) ? parseInt(v, 10) : NaN);
  function closePopover() {
    const p = document.querySelector('.qol-pop'); if (!p) return;
    document.removeEventListener('pointerdown', p.__off, true); document.removeEventListener('keydown', p.__off, true); p.remove();
  }
  // ─────────────── multi-select in topology (Ctrl/⌘ + click) ───────────────
  // Ctrl+click a node adds/removes it; Ctrl+click an application group adds all its
  // workloads. A bar offers −1 / +1 / set all / toggle; keys: ↑ ↓ + − (count), T (toggle),
  // E (set all), R (restart all), Esc (clear). A plain click on the graph clears it.
  const msel = new Map(); // node id -> true
  let mselNs = '';
  const nodeById = (id) => realNodes().find((x) => x.getAttribute('data-id') === id && isWlNode(x));
  function mselWorkloads() {
    const out = [];
    for (const id of msel.keys()) {
      const g = nodeById(id), info = g && nodeWorkload(g);
      if (info) out.push({ id, info, w: { kind: info.kind, name: info.name, ns: info.ns, model: BY_KIND[info.kind] } });
    }
    return out;
  }
  function groupMembers(groupG) {
    const ids = new Set();
    const m = topoModel(groupG);
    const kids = m && typeof m.getChildren === 'function' ? m.getChildren() : [];
    const walk = (els) => { for (const e of els || []) { if (e.getType && WL_TYPES.includes(e.getType())) ids.add(e.getId()); else if (e.getChildren) walk(e.getChildren()); } };
    walk(kids);
    if (!ids.size) { // fallback: workloads whose centre lies inside the group's box
      const gid = CSS.escape(groupG.getAttribute('data-id'));
      const path = document.querySelector(`g[data-type="part-of"][data-id="${gid}"] path.pf-topology__group__background, g[data-type="helm-release"][data-id="${gid}"] rect.odc-helm-release__bg`);
      const b = path && path.getBoundingClientRect();
      if (b) for (const g of realNodes()) {
        if (!isWlNode(g)) continue;
        const r = g.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (x > b.left && x < b.right && y > b.top && y < b.bottom) ids.add(g.getAttribute('data-id'));
      }
    }
    return [...ids];
  }
  function mselChanged() { applyMultiSel(); renderMselBar(); }
  function clearMsel() { if (!msel.size) return; msel.clear(); mselChanged(); }
  function applyMultiSel() {
    for (const g of document.querySelectorAll('g[data-qol-msel]')) if (!msel.has(g.getAttribute('data-id'))) { g.removeAttribute('data-qol-msel'); const h = g.querySelector('.qol-msel'); if (h) h.remove(); }
    for (const id of msel.keys()) {
      const g = nodeById(id); if (!g) continue;
      if (!g.hasAttribute('data-qol-msel')) g.setAttribute('data-qol-msel', '');
      const bg = g.querySelector('.pf-topology__node__background');
      const { cx, cy, r } = bg ? bodyGeom(bg) : { cx: 52, cy: 52, r: 51 };
      const shape = podShape(), R = r + 7;
      const key = `${shape}|${cx}|${cy}|${r}`;
      let h = g.querySelector('.qol-msel');
      if (h && h.getAttribute('data-k') === key) continue;
      if (h) h.remove();
      const [tag, attrs] = shapeGeom(shape, cx, cy, R);
      h = svgEl(tag, { ...attrs, class: 'qol-msel', 'data-k': key, 'aria-hidden': 'true' });
      const body = g.querySelector('g[data-test-id="base-node-handler"]');
      (body ? body.parentNode : g).prepend(h);
    }
  }
  document.addEventListener('pointerdown', onMselPointer, true);
  document.addEventListener('mousedown', onMselPointer, true);
  document.addEventListener('click', onMselPointer, true);
  function onMselPointer(e) {
    if (!/\/topology\//.test(location.pathname) || e.button !== 0) return;
    const t = e.target; if (!t || !t.closest || !t.closest('g[data-kind="graph"]')) return;
    const multi = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!multi) { // a plain click on the graph ends a multi-selection
      if (e.type === 'pointerdown' && msel.size) clearMsel();
      return;
    }
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (e.type !== 'click') return; // swallow press/drag; act once on click
    const r = route(); if (mselNs && mselNs !== r.ns) msel.clear(); mselNs = r.ns;
    if (!msel.size) { const cur = selectedNodeId(); if (cur && nodeById(cur)) msel.set(cur, true); } // start from the node already selected
    const node = t.closest('g[data-kind="node"]');
    if (!node) return;
    if (isGroupNode(node)) {
      const ids = groupMembers(node);
      const all = ids.length && ids.every((id) => msel.has(id));
      for (const id of ids) { if (all) msel.delete(id); else msel.set(id, true); } // Ctrl+click a fully selected group again: unselect it
    } else {
      const real = node.querySelector(':scope > g[data-test-id]') ? node : realNodes().find((x) => x.getAttribute('data-id') === node.getAttribute('data-id'));
      if (!isWlNode(real)) return;
      const id = real.getAttribute('data-id');
      if (msel.has(id)) msel.delete(id); else msel.set(id, true);
    }
    mselChanged();
  }
  // the bar
  let mselPending = 0, mselTimer = 0;
  function renderMselBar() {
    let bar = document.querySelector('.qol-mbar');
    if (!msel.size || !/\/topology\//.test(location.pathname)) { if (bar) bar.remove(); return; }
    const list = mselWorkloads();
    const offN = list.filter((x) => pausedReplicas(x.info.obj) != null).length;
    const total = list.reduce((n, x) => n + ((x.info.obj && x.info.obj.spec && x.info.obj.spec.replicas) || 0), 0);
    const sig = `${list.map((x) => x.id).join(',')}|${offN}|${total}|${mselPending}`;
    if (bar && bar.dataset.sig === sig) return;
    const focusedSet = bar && document.activeElement && document.activeElement.matches('.qol-mbar__set');
    const setVal = focusedSet ? document.activeElement.value : '';
    if (!bar) { bar = el('div', { class: 'qol-mbar', role: 'toolbar', 'aria-label': 'Selected workloads', 'data-qol': 'msel-bar' }); document.body.append(bar); }
    bar.dataset.sig = sig;
    const set = el('input', { class: 'qol-mbar__set', type: 'text', inputmode: 'numeric', placeholder: 'set all', 'aria-label': 'Set every selected workload to this many pods', 'data-qol': 'msel-set', value: setVal });
    set.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); const n = parseCount(set.value); if (!Number.isInteger(n)) { set.classList.add('is-bad'); return; } mselSetAll(n); set.value = ''; set.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); set.value = ''; set.blur(); }
    });
    set.addEventListener('input', () => set.classList.remove('is-bad'));
    const label = mselPending ? `${mselPending > 0 ? '+' : '−'}${Math.abs(mselPending)} each…` : `${total} pod${total === 1 ? '' : 's'}${offN ? ` · ${offN} off` : ''}`;
    bar.replaceChildren(
      el('span', { class: 'qol-mbar__count', 'data-qol': 'msel-count' }, `${list.length} selected`),
      el('span', { class: 'qol-mbar__meta', 'data-qol': 'msel-meta', title: list.map((x) => x.w.name).join('\n') }, label),
      el('button', { class: 'qol-btn qol-btn--sm', type: 'button', title: 'One pod fewer each (↓ or −)', 'data-qol': 'msel-down', onclick: () => mselBump(-1) }, '−1'),
      el('button', { class: 'qol-btn qol-btn--sm', type: 'button', title: 'One pod more each (↑ or +)', 'data-qol': 'msel-up', onclick: () => mselBump(1) }, '+1'),
      set,
      el('button', { class: 'qol-btn qol-btn--sm', type: 'button', title: 'Turn off the ones that are on, back on the ones that are off (T)', 'data-qol': 'msel-toggle', onclick: () => mselToggle() }, ico('power'), offN === list.length ? 'Turn on' : offN ? 'Toggle' : 'Turn off'),
      el('button', { class: 'qol-btn qol-btn--sm qol-btn--ghost', type: 'button', title: 'Clear the selection (Esc)', 'data-qol': 'msel-clear', onclick: clearMsel }, 'Clear'));
    if (focusedSet) { set.focus(); set.setSelectionRange(set.value.length, set.value.length); }
    const surface = document.querySelector('.pf-topology-visualization-surface, [data-test=topology]');
    const r = (surface || document.body).getBoundingClientRect();
    bar.style.left = `${r.left + r.width / 2}px`; bar.style.top = `${r.bottom - 64}px`;
  }
  // ↑/↓ presses are gathered for a moment, then applied as one change per workload
  const mselBase = new Map(); // node id -> replicas when this batch of presses started
  function mselBump(d) {
    mselPending += d; renderMselBar();
    for (const { id, w } of mselWorkloads()) {
      if (!(w.model && w.model.scalable)) continue;
      if (!mselBase.has(id)) mselBase.set(id, specReplicas(w));
      const b = mselBase.get(id); if (b != null) setNodeOv(id, b + mselPending);
    }
    clearTimeout(mselTimer);
    mselTimer = setTimeout(async () => {
      const delta = mselPending; mselPending = 0; mselBase.clear();
      if (!delta) { for (const id of msel.keys()) nodeOv.delete(id); applyPodCounts(); return renderMselBar(); }
      const list = mselWorkloads().filter((x) => x.w.model && x.w.model.scalable);
      let done = 0;
      await histBatch((ops) => `${delta > 0 ? '+' : '−'}${Math.abs(delta)} pod${Math.abs(delta) === 1 ? '' : 's'} on ${ops.length} workloads`, () => Promise.all(list.map(async ({ id, w }) => {
        try {
          const cur = await workloadReplicas(w) ?? 0;
          const n = Math.max(0, cur + delta);
          setNodeOv(id, n);
          if (n !== cur) { await scaleWorkload(w, n); done++; }
        } catch (e) { nodeOv.delete(id); applyPodCounts(); toast(`Scale ${w.name} failed: ${e.message}`, 'error'); }
      })));
      toast(`${delta > 0 ? '+' : '−'}${Math.abs(delta)} pod${Math.abs(delta) === 1 ? '' : 's'} on ${done} workload${done === 1 ? '' : 's'}`, 'success', 2500);
      topoKey = ''; schedule(); renderMselBar();
    }, 450);
  }
  // K / J and the panel's − / + on one workload: presses within 450 ms add up to one scale call;
  // the panel's number shows the pending total straight away.
  const bumpQ = new Map();
  // the side panel's pod circle shows the new count the moment K / J is pressed (and keeps
  // showing it while the scale call runs), instead of waiting for the console to catch up
  let ringOv = null; // { key, value, until }
  const sideRingText = () => document.querySelector('[data-test="topology-sidepane"] .resource-overview__pod-counts text.pod-ring__center-text');
  function applyRingOverride() {
    if (!ringOv) return;
    const t = sideRingText();
    const sel = Date.now() <= ringOv.until && document.querySelector('[data-test="topology-sidepane"]') && topologySelection();
    const done = !sel || `${sel.ns}/${sel.model.kind}/${sel.name}` !== ringOv.key || (t && ringOv.sent && countOf(ovRealText(t)) === ringOv.value);
    if (done) { if (t && t.__qolWrote != null) ovRestore(t); ringOv = null; return; }
    if (t && (t.textContent !== t.__qolWrote || countOf(t.textContent) !== ringOv.value)) ovWrite(t, ringOv.value);
  }
  // the replica count the workload is asked for (spec), as the start for K / J
  function specReplicas(w) {
    const g = nodeForWorkload(w), info = g && nodeWorkload(g), r = info && info.obj && info.obj.spec && info.obj.spec.replicas;
    if (Number.isInteger(r)) return r;
    const t = g && g.querySelector('text.pod-ring__center-text');
    return t ? countOf(ovRealText(t)) : null;
  }
  function nodeForWorkload(w) {
    return realNodes().find((g) => { if (!isWlNode(g)) return false; const i = nodeWorkload(g); return i && i.kind === w.kind && i.name === w.name && i.ns === w.ns; }) || null;
  }
  setInterval(applyRingOverride, 150);
  function bumpWorkload(w, d) {
    if (!(w.model && w.model.scalable)) return toast(`${w.kind} ${w.name} can't be scaled`, 'info', 2500);
    const key = `${w.ns}/${w.kind}/${w.name}`;
    let q = bumpQ.get(key);
    if (!q) {
      // start from the replicas asked for (spec), else what the circle shows now
      const t = sideRingText(), shown = t && countOf(ovRealText(t));
      const base = specReplicas(w) ?? (Number.isInteger(shown) ? shown : null);
      const g = nodeForWorkload(w);
      bumpQ.set(key, q = { pending: 0, timer: 0, base, nodeId: g && g.getAttribute('data-id') });
    }
    q.pending += d;
    if (q.base != null) {
      const value = Math.max(0, q.base + q.pending);
      ringOv = { key, value, until: Date.now() + 30000, sent: false }; applyRingOverride();
      setNodeOv(q.nodeId, value);
    }
    clearTimeout(q.timer);
    q.timer = setTimeout(async () => {
      bumpQ.delete(key);
      const go = async (cur, n) => {
        try { await scaleWorkload(w, n); toast(`${w.name}: ${cur} → ${n} pod${n === 1 ? '' : 's'}`, 'success', 2000); } catch (e) { toast(`Scale ${w.name} failed: ${e.message}`, 'error'); }
        if (ringOv && ringOv.key === key) { ringOv.value = n; ringOv.until = Date.now() + 30000; ringOv.sent = true; }
        setNodeOv(q.nodeId, n);
        schedule(); refreshSoon(); // (the card shows no count: no rebuild, so the log stream keeps going)
      };
      const drop = () => { if (ringOv && ringOv.key === key) { ringOv.until = 0; applyRingOverride(); } if (q.nodeId) { nodeOv.delete(q.nodeId); applyPodCounts(); } };
      let cur;
      try { cur = await workloadReplicas(w) ?? 0; } catch (e) { drop(); return toast(`Scale ${w.name} failed: ${e.message}`, 'error'); }
      const n = Math.max(0, cur + q.pending);
      if (n === cur) return drop();
      // stepping down to nothing is easy to do by accident: ask (Turn off is the deliberate way)
      if (n === 0) { drop(); return confirmBar(`Scale ${w.name} to 0 pods? (T turns it off and remembers ${cur})`, () => go(cur, 0)); }
      go(cur, n);
    }, 450);
  }
  async function mselSetAll(n) {
    const list = mselWorkloads().filter((x) => x.w.model && x.w.model.scalable);
    const cur = list.map((x) => (x.info.obj && x.info.obj.spec && x.info.obj.spec.replicas) || 0);
    if (n > 50 && n > Math.max(...cur, 0) * 5) {
      const ok = await modal({ title: `Scale ${list.length} workloads to ${n} pods each?`, confirmLabel: `Scale to ${n}`, body: el('div', {}, 'That is a big jump.') });
      if (!ok) return;
    }
    await histBatch((ops) => `Scaled ${ops.length} workloads to ${n}`, () => Promise.all(list.map(async ({ w }) => { try { await scaleWorkload(w, n); } catch (e) { toast(`Scale ${w.name} failed: ${e.message}`, 'error'); } })));
    toast(`Scaled ${list.length} workload${list.length === 1 ? '' : 's'} to ${n}`, 'success', 2500);
    topoKey = ''; schedule();
  }
  async function mselToggle() {
    const list = mselWorkloads().filter((x) => x.w.model && x.w.model.scalable);
    const plan = list.map((x) => {
      const saved = pausedReplicas(x.info.obj), n = (x.info.obj && x.info.obj.spec && x.info.obj.spec.replicas) || 0;
      return { ...x, saved, n, what: saved != null ? `off → ${saved} pods` : n ? `${n} → off` : 'already at 0, skipped' };
    });
    const act = plan.filter((x) => x.saved != null || x.n);
    if (!act.length) return toast('Nothing to toggle', 'info', 2500);
    const offs = act.filter((x) => x.saved == null).length, ons = act.length - offs;
    const ok = await modal({ title: offs && ons ? `Turn ${offs} off and ${ons} on?` : offs ? `Turn ${offs} workload${offs === 1 ? '' : 's'} off?` : `Turn ${ons} workload${ons === 1 ? '' : 's'} on?`,
      confirmLabel: offs && ons ? 'Toggle' : offs ? 'Turn off' : 'Turn on', danger: offs > 0,
      body: el('ul', { class: 'qol-modal__list' }, plan.map((x) => el('li', {}, el('b', {}, x.w.name), `: ${x.what}`))) });
    if (!ok) return;
    let done = 0;
    await histBatch((ops) => `Toggled ${ops.length} workloads`, () => Promise.all(act.map(async ({ w }) => { try { await toggleWorkload(w); done++; } catch (e) { toast(`Toggle ${w.name} failed: ${e.message}`, 'error'); } })));
    toast(`Toggled ${done} workload${done === 1 ? '' : 's'}`, 'success', 2500);
    topoKey = ''; schedule(); refreshSoon();
  }
  function mselKey(e, k) { // called by the shortcut handler while a multi-selection exists
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearMsel(); return true; }
    if (e.key === 'ArrowUp' || k === 'k' || k === '+' || k === '=') { e.preventDefault(); e.stopPropagation(); mselBump(1); return true; }
    if (e.key === 'ArrowDown' || k === 'j' || k === '-' || k === '_') { e.preventDefault(); e.stopPropagation(); mselBump(-1); return true; }
    if (k === 't') { e.preventDefault(); e.stopPropagation(); mselToggle(); return true; }
    if (k === 'e') { e.preventDefault(); e.stopPropagation(); const i = document.querySelector('.qol-mbar__set'); if (i) i.focus(); return true; }
    if (k === 'r') {
      e.preventDefault(); e.stopPropagation();
      const list = mselWorkloads();
      confirmBar(`Restart rollout of ${list.length} workloads?`, async () => {
        await histBatch(`Restarted ${list.length} workloads`, async () => { for (const { w } of list) { try { await restartWorkload(w, []); } catch (err) { toast(`Restart ${w.name} failed: ${err.message}`, 'error'); } } });
        toast(`Restarted ${list.length} workloads`, 'success', 2500); topoKey = ''; schedule();
      });
      return true;
    }
    return false;
  }

  // The console doesn't always re-render a node when only its annotations / spec change, so
  // keep the "off" markers, counts and the multi-select bar in step with the data.
  function refreshNodeState() {
    if (!/\/topology\//.test(location.pathname)) return;
    try { applyOffNodes(); applyPodCounts(); if (msel.size) { applyMultiSel(); renderMselBar(); } } catch (e) { /* next tick */ }
  }
  setInterval(refreshNodeState, 1500);
  const refreshSoon = () => { for (const ms of [300, 1000, 2500]) setTimeout(refreshNodeState, ms); };

  // ─────────────── single-key shortcuts in topology (vim-style) ───────────────
  //  /  search (Enter jumps to the match)     R  restart (confirm bar: Enter yes, Esc no)
  //  E  edit the pod count on the node itself  C  ConfigMap editor
  //  T  toggle off/on (confirmation dialog)
  function selectedWorkload() {
    const id = selectedNodeId(); if (!id) return null;
    const g = realNodes().find((x) => x.getAttribute('data-id') === id && isWlNode(x));
    const info = g && nodeWorkload(g);
    return info ? { g, info, w: { kind: info.kind, name: info.name, ns: info.ns, model: BY_KIND[info.kind] } } : null;
  }
  function confirmBar(text, onYes) {
    closeConfirmBar();
    const surface = document.querySelector('.pf-topology-visualization-surface, [data-test=topology]');
    const r = (surface || document.body).getBoundingClientRect();
    const done = (yes) => { closeConfirmBar(); if (yes) onYes(); };
    const yes = el('button', { class: 'qol-btn qol-btn--primary qol-btn--sm', type: 'button', onclick: () => done(true), 'data-qol': 'confirm-yes' }, el('kbd', {}, 'Enter'), ' Yes');
    const bar = el('div', { class: 'qol-confirm', role: 'alertdialog', 'aria-label': text, 'data-qol': 'confirm-bar' },
      el('span', { class: 'qol-confirm__q' }, text), yes,
      el('button', { class: 'qol-btn qol-btn--sm', type: 'button', onclick: () => done(false), 'data-qol': 'confirm-no' }, el('kbd', {}, 'Esc'), ' No'));
    bar.style.top = `${Math.max(8, r.top + 12)}px`; bar.style.left = `${r.left + r.width / 2}px`;
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    bar.__off = onKey; bar.dataset.node = selectedNodeId();
    document.addEventListener('keydown', onKey, true);
    document.body.append(bar);
    yes.focus({ preventScroll: true });
  }
  function closeConfirmBar() {
    const b = document.querySelector('.qol-confirm'); if (!b) return;
    document.removeEventListener('keydown', b.__off, true); b.remove();
  }
  // E: an input drawn over the node's own number; Enter scales, Esc cancels.
  function editCountInPlace(sel) {
    closeCountEdit();
    const { g, info, w } = sel;
    if (!w.model || !w.model.scalable) return toast(`${w.kind} ${w.name} cannot be scaled`, 'warning');
    const bg = g.querySelector('.qol-shape:not([hidden]), .pf-topology__node__background');
    if (!bg) return;
    const current = info.obj && info.obj.spec ? info.obj.spec.replicas ?? 0 : 0;
    const input = el('input', { class: 'qol-cedit__input', type: 'text', inputmode: 'numeric', autocomplete: 'off', spellcheck: 'false', value: String(current), 'aria-label': `Pods for ${w.name}`, 'data-qol': 'count-edit' });
    const hint = el('div', { class: 'qol-cedit__hint', 'aria-live': 'polite', 'data-qol': 'count-edit-hint' }, 'Enter to scale · Esc to cancel');
    const box = el('div', { class: 'qol-cedit', 'data-qol': 'count-editor' }, input, hint);
    // stay glued to the node while the graph pans/zooms (e.g. revealing it beside the side panel)
    const place = () => {
      const r = bg.getBoundingClientRect(), d = Math.max(44, r.width * 0.62);
      Object.assign(box.style, { left: `${r.left + r.width / 2 - d / 2}px`, top: `${r.top + r.height / 2 - d / 2}px`, width: `${d}px`, height: `${d}px`, fontSize: `${Math.round(d * 0.42)}px` });
    };
    place();
    const follow = () => { if (!box.isConnected) return; if (!bg.isConnected) return closeCountEdit(); place(); requestAnimationFrame(follow); };
    requestAnimationFrame(follow);
    let armed = NaN, busy = false;
    const apply = async () => {
      if (busy) return;
      const n = parseCount(input.value);
      if (!Number.isInteger(n)) { box.classList.add('is-bad'); hint.textContent = 'Whole number, 0 or more'; return; }
      if (n === current) return closeCountEdit();
      if (n > 50 && n > current * 5 && armed !== n) { armed = n; hint.textContent = `${current} → ${n} pods. Enter again to scale.`; return; }
      busy = true; closeCountEdit();
      try { toast(await scaleWorkload(w, n), 'success'); } catch (e) { toast(`Scale ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
      topoKey = ''; schedule();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeCountEdit(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); const n = parseCount(input.value);
        input.value = String(Math.max(0, (Number.isInteger(n) ? n : 0) + (e.key === 'ArrowUp' ? 1 : -1))); input.dispatchEvent(new Event('input'));
      }
    });
    input.addEventListener('input', () => { box.classList.remove('is-bad'); armed = NaN; hint.textContent = 'Enter to scale · Esc to cancel'; });
    // the side panel opening right after the click can pull focus away: take it back in the first second
    const opened = performance.now();
    input.addEventListener('blur', () => setTimeout(() => {
      if (!box.isConnected || box.contains(document.activeElement)) return;
      if (performance.now() - opened < 1200 && !typingIn(document.activeElement)) { input.focus(); return; }
      closeCountEdit();
    }, 0));
    box.dataset.node = selectedNodeId();
    document.body.append(box);
    g.setAttribute('data-qol-editing', '');
    input.focus(); input.select();
  }
  function closeCountEdit() {
    const b = document.querySelector('.qol-cedit'); if (!b) return;
    b.remove();
    for (const g of document.querySelectorAll('[data-qol-editing]')) g.removeAttribute('data-qol-editing');
  }
  document.addEventListener('keydown', (e) => {
    if (S.vimKeys === false || e.altKey || e.defaultPrevented) return;
    if (!/\/topology\//.test(location.pathname) || !/view=graph|^(?!.*view=list)/.test(location.search)) return;
    if (typingIn(e.target) || document.querySelector('.qol-modal-back, .qol-confirm, .qol-cedit, .qol-lmodal, .qol-pop, .qol-cmed')) return;
    const extend = ((e.ctrlKey || e.metaKey || e.shiftKey) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))
      || (e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'H' || e.key === 'L' || e.key === 'h' || e.key === 'l'));
    if (extend && !(e.target.closest && e.target.closest('.qol-term, select, [role=tablist], [role=tab], [role=menu], [role=menuitem], [role=listbox], [role=option], [role=radiogroup], [role=slider]'))) {
      e.preventDefault(); e.stopPropagation(); return extendSel(e.key === 'ArrowRight' || e.key.toLowerCase() === 'l' ? 1 : -1);
    }
    if (e.ctrlKey || e.metaKey) return;
    // arrow keys work like H J K L (←/↓/↑/→), except where an arrow already means something:
    // the pod-log terminal (switch pods) and widgets that move with arrows (tabs, menus, lists)
    const ARROWS = { ArrowLeft: 'h', ArrowDown: 'j', ArrowUp: 'k', ArrowRight: 'l' };
    if (ARROWS[e.key] && (e.shiftKey || (e.target.closest && e.target.closest('.qol-term, select, [role=tablist], [role=tab], [role=menu], [role=menuitem], [role=listbox], [role=option], [role=radiogroup], [role=slider]')))) return;
    const k = ARROWS[e.key] || (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if (k === 'u' && S.history !== false) { e.preventDefault(); e.stopPropagation(); return histStep(e.shiftKey ? 'redo' : 'undo'); }
    if (msel.size && mselKey(e, k)) return;
    if (k === '/') {
      const inp = document.querySelector(TOPO_INPUT_SEL); if (!inp) return;
      e.preventDefault(); e.stopPropagation(); inp.focus(); inp.select(); return;
    }
    if (k === 'h' || k === 'l') { e.preventDefault(); e.stopPropagation(); return navNodes(k === 'l' ? 1 : -1); }
    if (k === 'Escape' && topoSearch.held) { e.preventDefault(); e.stopPropagation(); const inp = document.querySelector(TOPO_INPUT_SEL); if (inp) clearTopoInput(inp); return; }
    if (!['r', 'e', 'c', 't', 'k', 'j'].includes(k)) return;
    if (ARROWS[e.key] && !selectedWorkload()) return; // ↑/↓ with nothing selected: no nagging toast
    e.preventDefault(); e.stopPropagation();
    const sel = selectedWorkload();
    if (!sel) return toast('Select a workload first (click its node)', 'info', 2500);
    const { w, info } = sel;
    if (k === 'r') {
      confirmBar(`Restart rollout of ${w.name}?`, async () => {
        try { toast(await restartWorkload(w, []), 'success'); } catch (err) { toast(`Restart ${w.kind} ${w.name} failed: ${err.message}`, 'error'); }
        topoKey = ''; schedule();
      });
    } else if (k === 'k' || k === 'j') bumpWorkload(w, k === 'k' ? 1 : -1);
    else if (k === 'e') editCountInPlace(sel);
    else if (k === 't') doToggle(w, null);
    else if (k === 'c') {
      const tpl = info.obj && info.obj.spec && info.obj.spec.template && info.obj.spec.template.spec;
      const all = tpl ? configMapsOfPod({ spec: tpl }) : [];
      const cms = all.filter((cm) => !/filebeat/i.test(cm.name)); // log-shipper sidecar config: never what C is for
      if (!cms.length) return toast(`${w.name} uses no ConfigMaps${all.length ? ' (besides filebeat)' : ''}`, 'info', 2500);
      if (cms.length === 1) return openCmEditor(w.ns, cms[0].name, w.name);
      const anchor = document.querySelector('[data-qol=topo-cm]') || document.querySelector('[data-qol=topo-workload]');
      if (anchor) popover(anchor, cms.map((cm) => [cm.name, cm.how.join(', '), () => openCmEditor(w.ns, cm.name, w.name)]));
      else openCmEditor(w.ns, cms[0].name, w.name);
    }
  }, true);
  // The side panel slides in over the right part of the graph: when the selected node ends
  // up under it (or off the edge), pan the graph just enough to show it.
  let revealedId = '';
  function revealSelected(id) {
    if (!id) { revealedId = ''; return; }
    if (id === revealedId || !document.querySelector('[data-test="topology-sidepane"]')) return;
    revealedId = id;
    for (const ms of [0, 450, 900]) setTimeout(() => { if (selectedNodeId() === id) revealNode(id); }, ms);
  }
  function revealNode(id) {
    const g = realNodes().find((x) => x.getAttribute('data-id') === id);
    const m = g && topoModel(g); if (!m || topoDragging) return;
    const vr = g.ownerSVGElement.getBoundingClientRect(), pane = document.querySelector('[data-test="topology-sidepane"]');
    const right = pane ? Math.min(vr.right, pane.getBoundingClientRect().left) : vr.right;
    const nb = g.getBoundingClientRect(), PAD = 24;
    let dx = 0, dy = 0;
    if (nb.right > right - PAD) dx = right - PAD - nb.right;
    if (nb.left + dx < vr.left + PAD) dx = vr.left + PAD - nb.left;
    if (nb.bottom > vr.bottom - PAD) dy = vr.bottom - PAD - nb.bottom;
    if (nb.top + dy < vr.top + PAD) dy = vr.top + PAD - nb.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    finishCenter(); // a glide still running: settle first, then measure from there
    const graph = m.getGraph(), from = graph.getPosition();
    glideTo(graph, from.x + dx, from.y + dy);
  }
  // a different selection (or leaving topology) closes the count editor / confirm bar
  setInterval(() => {
    const id = /\/topology\//.test(location.pathname) ? selectedNodeId() : '';
    revealSelected(id);
    const ed = document.querySelector('.qol-cedit'), bar = document.querySelector('.qol-confirm');
    if (ed && ed.dataset.node !== id) closeCountEdit();
    if (bar && bar.dataset.node !== id) closeConfirmBar();
  }, 400);

  // Topology "Find by name": jump to the match instead of just outlining it. Matches
  // workload names *and* pod names (a pod focuses its workload's node). With several
  // matches, ‹ › next to the field and ←/→ cycle through them; Enter selects the node.
  const realNodes = () => [...document.querySelectorAll('g[data-kind="node"]')].filter((g) => g.querySelector(':scope > g[data-test-id]'));
  const TOPO_INPUT_SEL = '.odc-topology-filter-bar input[type="text"]:not([aria-autocomplete]), .odc-topology-filter-bar input[type="search"]';
  const topoInput = () => document.querySelector(TOPO_INPUT_SEL);
  const isTopoInput = (n) => !!(n && n.matches && n.matches(TOPO_INPUT_SEL) && !/label/i.test(n.placeholder || ''));
  const topoSearch = window.__ocpQol.search = { q: '', active: false, entries: [], idx: 0, owners: null, ownersNs: '', ownersAt: 0, loading: null, timer: 0 };

  // pod → owner chain index, from metadata-only lists (small even in big namespaces)
  async function metaList(path) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(K8S + path, { credentials: 'include', signal: ctl.signal,
        headers: { Accept: 'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1,application/json', 'X-CSRFToken': csrf() } });
      if (!r.ok) return [];
      return (await r.json()).items || [];
    } catch (e) { return []; } finally { clearTimeout(t); }
  }
  function loadOwners(ns) {
    if (!ns) return null;
    if (topoSearch.owners && topoSearch.ownersNs === ns && Date.now() - topoSearch.ownersAt < 30000) return null;
    if (topoSearch.loading && topoSearch.loading.ns === ns) return topoSearch.loading;
    const p = (async () => {
      const [pods, rss, rcs, jobs] = await Promise.all([metaList(`/api/v1/namespaces/${ns}/pods`), metaList(`/apis/apps/v1/namespaces/${ns}/replicasets`),
        metaList(`/api/v1/namespaces/${ns}/replicationcontrollers`), metaList(`/apis/batch/v1/namespaces/${ns}/jobs`)]);
      const parent = new Map();
      for (const o of [...rss, ...rcs, ...jobs]) { const ref = controllerRef(o); if (ref) parent.set(o.metadata.uid, ref.uid); }
      const owners = pods.filter((x) => !x.metadata.deletionTimestamp).map((x) => {
        const ref = controllerRef(x);
        let uid = ref ? ref.uid : x.metadata.uid;
        const chain = [uid];
        for (let i = 0; i < 6 && parent.has(uid); i++) { uid = parent.get(uid); chain.push(uid); }
        return { name: x.metadata.name, lower: x.metadata.name.toLowerCase(), chain };
      });
      if (topoSearch.loading === p) { Object.assign(topoSearch, { owners, ownersNs: ns, ownersAt: Date.now(), loading: null }); if (topoSearch.q) refreshMatches({ center: !topoSearch.entries.length }); }
    })();
    p.ns = ns; topoSearch.loading = p;
    return p;
  }
  function matchesFor(q) {
    const nodes = realNodes();
    const byId = new Map(nodes.map((g) => [g.getAttribute('data-id'), g]));
    const nameOf = (g) => g.querySelector(':scope > g[data-test-id]').getAttribute('data-test-id');
    const ql = q.toLowerCase();
    const entries = [];
    for (const g of nodes) {
      const name = nameOf(g);
      if (name.toLowerCase().includes(ql)) entries.push({ id: g.getAttribute('data-id'), kind: 'workload', name, node: name, exact: name.toLowerCase() === ql });
    }
    if (topoSearch.owners && topoSearch.ownersNs === route().ns) {
      for (const p of topoSearch.owners) {
        if (!p.lower.includes(ql)) continue;
        const id = p.chain.find((u) => byId.has(u));
        if (id) entries.push({ id, kind: 'pod', name: p.name, node: nameOf(byId.get(id)), exact: p.lower === ql });
      }
    }
    const pos = new Map(nodes.map((g) => { const m = topoModel(g); const b = m && m.getBounds ? m.getBounds() : { x: 0, y: 0 }; return [g.getAttribute('data-id'), [b.y, b.x]]; }));
    entries.sort((a, b) => (b.exact - a.exact) || (pos.get(a.id)[0] - pos.get(b.id)[0]) || (pos.get(a.id)[1] - pos.get(b.id)[1])
      || (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'workload' ? -1 : 1));
    return entries;
  }
  // recompute for topoSearch.q; keep the current match when it is still there
  function refreshMatches({ center }) {
    const cur = topoSearch.entries[topoSearch.idx];
    const entries = topoSearch.q ? matchesFor(topoSearch.q) : [];
    let idx = cur ? entries.findIndex((e) => e.id === cur.id && e.name === cur.name) : -1;
    if (idx < 0 || center) idx = 0;
    topoSearch.entries = entries; topoSearch.idx = idx;
    paintTopoMatches();
    if (center && entries.length) topoGo(0);
  }
  function runTopoSearch(q) {
    clearTimeout(topoSearch.timer); topoSearch.timer = 0;
    topoSearch.q = q;
    refreshMatches({ center: true });
  }
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let centerAnim = 0;
  function centerOnNode(g) {
    const m = topoModel(g); if (!m) return;
    const graph = m.getGraph(); const dims = graph.getDimensions();
    let s = graph.getScale();
    if (s < 0.75) { s = 1; graph.setScale(1); }
    const b = m.getBounds();
    const tx = dims.width / 2 - (b.x + b.width / 2) * s, ty = dims.height / 2 - (b.y + b.height / 2) * s;
    glideTo(graph, tx, ty);
  }
  // Setting the graph position re-renders every node, so a 200 ms glide only moves the
  // surface's transform; the model gets the position once, at the end (or when interrupted).
  function glideTo(graph, tx, ty) {
    finishCenter();
    const from = graph.getPosition(), P = from.constructor, fx = from.x, fy = from.y, s = graph.getScale();
    const surface = document.querySelector('g[data-kind="graph"] g[data-surface="true"]');
    if (!surface || reduceMotion() || Math.hypot(tx - fx, ty - fy) < 2) return graph.setPosition(new P(tx, ty));
    const t0 = performance.now(), dur = 200, ease = (x) => 1 - Math.pow(1 - x, 3);
    let x = fx, y = fy;
    const commit = () => { centerAnim = 0; centerDone = null; graph.setPosition(new P(x, y)); };
    const step = (now) => {
      const k = ease(Math.min(1, (now - t0) / dur));
      x = fx + (tx - fx) * k; y = fy + (ty - fy) * k;
      surface.setAttribute('transform', `translate(${x}, ${y}) scale(${s})`);
      if (k < 1) centerAnim = requestAnimationFrame(step); else commit();
    };
    centerDone = commit;
    centerAnim = requestAnimationFrame(step);
  }
  let centerDone = null;
  function finishCenter() { if (centerAnim) cancelAnimationFrame(centerAnim); centerAnim = 0; if (centerDone) centerDone(); }
  // the user grabbing or zooming the graph mid-glide: settle where it is first
  for (const t of ['pointerdown', 'wheel']) document.addEventListener(t, () => { if (centerDone) finishCenter(); }, { capture: true, passive: true });
  function paintTopoMatches() {
    const cur = topoSearch.entries[topoSearch.idx];
    const on = topoSearch.active && !!topoSearch.q;
    const ids = new Set(on ? topoSearch.entries.map((e) => e.id) : []);
    for (const g of realNodes()) {
      const id = g.getAttribute('data-id');
      const want = on && cur && cur.id === id ? 'focus' : ids.has(id) ? 'match' : null;
      if ((g.getAttribute('data-qol-search') || null) !== want) { if (want) g.setAttribute('data-qol-search', want); else g.removeAttribute('data-qol-search'); }
      let halo = g.querySelector(':scope > .qol-focus-halo');
      if (want === 'focus') {
        const bg = g.querySelector('.pf-topology__node__background');
        if (bg) {
          const { cx, cy, r } = bodyGeom(bg);
          const sig = `${podShape()}|${cx}|${cy}|${r}`;
          if (halo && halo.dataset.sig !== sig) { halo.remove(); halo = null; }
          if (!halo) {
            const [tag, attrs] = shapeGeom(podShape(), cx, cy, r + 11);
            halo = svgEl(tag, { ...attrs, class: 'qol-focus-halo', 'aria-hidden': 'true', 'data-sig': sig });
            g.prepend(halo);
          }
        }
      } else if (halo) halo.remove();
    }
    const nav = document.querySelector('.qol-topo-search');
    if (!nav) return;
    const n = topoSearch.entries.length;
    const loadingPods = !!topoSearch.loading;
    const txt = !topoSearch.q ? '' : n ? `${topoSearch.idx + 1} / ${n}` : loadingPods ? 'Searching…' : 'No matches';
    const cnt = nav.querySelector('[data-qol=topo-search-count]');
    if (cnt.textContent !== txt) cnt.textContent = txt;
    const what = nav.querySelector('[data-qol=topo-search-what]');
    const w = cur && cur.kind === 'pod' ? cur.name : '';
    if (what.textContent !== w) { what.textContent = w; what.title = w ? `Pod ${cur.name} in ${cur.node}` : ''; }
    what.hidden = !w;
    for (const b of nav.querySelectorAll('button')) b.disabled = n < 2;
    nav.hidden = !on;
  }
  function topoGo(delta, { center = true } = {}) {
    const n = topoSearch.entries.length; if (!n) return;
    const prevId = topoSearch.entries[topoSearch.idx] && topoSearch.entries[topoSearch.idx].id;
    topoSearch.idx = ((topoSearch.idx + delta) % n + n) % n;
    paintTopoMatches();
    const cur = topoSearch.entries[topoSearch.idx];
    const g = realNodes().find((x) => x.getAttribute('data-id') === cur.id);
    const m = g && topoModel(g);
    if (m && center && (delta === 0 || cur.id !== prevId || !m.getGraph().isNodeInView(m, { padding: 40 }))) centerOnNode(g);
  }
  function topoSelect() {
    const cur = topoSearch.entries[topoSearch.idx]; if (!cur) return;
    const g = realNodes().find((x) => x.getAttribute('data-id') === cur.id); const m = g && topoModel(g);
    if (m && m.getController) m.getController().fireEvent('selection', [cur.id]);
  }
  const caretAtEnd = (i) => i.selectionStart === i.value.length && i.selectionEnd === i.value.length;
  // Delegated on the document: the console re-mounts the field while you type, so
  // listeners on the element itself get lost (that made results vanish mid-search).
  const searchOn = () => /\/topology\//.test(location.pathname) && S.findOverlay !== false;
  document.addEventListener('input', (e) => {
    if (!searchOn() || !isTopoInput(e.target)) return;
    const q = e.target.value.trim();
    topoSearch.active = true; if (!q) topoSearch.held = false;
    clearTimeout(topoSearch.timer);
    topoSearch.timer = setTimeout(() => runTopoSearch(q), q ? 90 : 0);
    loadOwners(route().ns);
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!searchOn()) return;
    const inSearch = isTopoInput(e.target) || !!(e.target.closest && e.target.closest('.qol-topo-search'));
    if (!inSearch) return;
    loadOwners(route().ns);
    const input = topoInput();
    const q = input ? input.value.trim() : '';
    topoSearch.active = true;
    if (q !== topoSearch.q) runTopoSearch(q); else paintTopoMatches();
  }, true);
  document.addEventListener('focusout', () => {
    if (!topoSearch.active) return;
    setTimeout(() => {
      const a = document.activeElement;
      const still = isTopoInput(a) || !!(a && a.closest && a.closest('.qol-topo-search'));
      if (!still && topoSearch.active && !topoSearch.held) { topoSearch.active = false; paintTopoMatches(); }
    }, 0);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!searchOn() || !isTopoInput(e.target) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const input = e.target;
    // done: Esc clears the search, Enter opens the current match; both leave the field
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearTopoInput(input); input.blur(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      // apply a pending (debounced) query first so Enter never opens a stale match
      const q = input.value.trim(); if (q !== topoSearch.q) runTopoSearch(q);
      if (!topoSearch.entries.length) return;
      // select it and leave the field, but keep the query: H / L then step through the matches, Esc clears
      topoSelect(); topoSearch.held = true; input.blur(); paintTopoMatches(); return;
    }
    if (!topoSearch.entries.length) return;
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && caretAtEnd(input)) { e.preventDefault(); topoGo(e.key === 'ArrowRight' ? 1 : -1); }
  }, true);
  function decorateTopoSearch() {
    if (!searchOn()) return;
    const input = topoInput();
    if (!input || /label/i.test(input.placeholder || '')) return;
    if (input.title !== TOPO_TITLE) input.title = TOPO_TITLE;
    let nav = document.querySelector('.qol-topo-search');
    const host = input.closest('.pf-v5-c-toolbar__item') || input.parentElement;
    if (!nav || nav.previousElementSibling !== host) {
      if (nav) nav.remove();
      const btn = (icon, label, delta, tid) => el('button', { class: 'pf-v5-c-button pf-m-plain qol-topo-search__btn', type: 'button', 'aria-label': label, title: label, 'data-qol': tid,
        onmousedown: (e) => e.preventDefault(), // keep the caret in the search field
        onclick: (e) => { e.preventDefault(); topoGo(delta); } }, ico(icon));
      nav = el('div', { class: 'qol-topo-search', 'data-qol': 'topo-search', role: 'group', 'aria-label': 'Search results', hidden: true },
        btn('chevLeft', 'Previous match (←)', -1, 'topo-search-prev'),
        el('span', { class: 'qol-topo-search__count', 'data-qol': 'topo-search-count', 'aria-live': 'polite' }),
        btn('chevRight', 'Next match (→)', 1, 'topo-search-next'),
        el('span', { class: 'qol-topo-search__what', 'data-qol': 'topo-search-what', hidden: true }));
      host.after(nav);
    }
    // the field can come back with text (URL ?searchQuery=…) without us seeing an input event
    if (topoSearch.active && input.value.trim() !== topoSearch.q && !topoSearch.timer) runTopoSearch(input.value.trim());
    paintTopoMatches();
  }
  const TOPO_TITLE = 'Ctrl+F · matches workload and pod names · ←/→ (cursor at end) cycle · Enter opens · Esc clears';
  function clearTopoInput(input) {
    // React owns the field: use the native setter so its onChange sees the change
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    topoSearch.held = false;
    runTopoSearch('');
  }
  // H / L: with a search set, previous / next match; otherwise the node to the left / right
  // (by position on screen, wrapping round so you can walk every workload).
  function navNodes(d) {
    if (topoSearch.held && topoSearch.q && topoSearch.entries.length) {
      // several matches can be pods of one node: skip ahead to the next *different* node
      const E = topoSearch.entries, n = E.length, from = (E[topoSearch.idx] || {}).id;
      let k = 1; while (k < n && E[((topoSearch.idx + d * k) % n + n) % n].id === from) k++;
      topoSearch.active = true; topoGo(k < n ? d * k : d); topoSelect(); return (E[topoSearch.idx] || {}).id;
    }
    const seen = new Set();
    const nodes = realNodes().filter((g) => isWlNode(g) && !seen.has(g.getAttribute('data-id')) && seen.add(g.getAttribute('data-id')))
      .map((g) => { const r = (g.querySelector('.pf-topology__node__background') || g).getBoundingClientRect(); return { g, x: r.left + r.width / 2, y: r.top + r.height / 2 }; })
      .sort((a, b) => a.x - b.x || a.y - b.y);
    if (!nodes.length) return;
    const cur = selectedNodeId();
    const i = nodes.findIndex((n) => n.g.getAttribute('data-id') === cur);
    const next = nodes[i < 0 ? (d > 0 ? 0 : nodes.length - 1) : ((i + d) % nodes.length + nodes.length) % nodes.length];
    const m = topoModel(next.g); if (!m) return;
    m.getController().fireEvent('selection', [next.g.getAttribute('data-id')]);
    if (!m.getGraph().isNodeInView(m, { padding: 40 })) centerOnNode(next.g);
    return next.g.getAttribute('data-id');
  }
  // Shift/Ctrl + ← → (or Shift + H L): move like H / L and add both nodes to the multi-selection
  function extendSel(d) {
    const r = route(); if (mselNs && mselNs !== r.ns) msel.clear(); mselNs = r.ns;
    const cur = selectedNodeId();
    if (cur && nodeById(cur)) msel.set(cur, true);
    const id = navNodes(d) || (topoSearch.entries[topoSearch.idx] || {}).id;
    if (id && nodeById(id)) msel.set(id, true);
    mselChanged();
  }

  // If a node's label still overlaps another node's label (or body), move the node
  // through the topology's own model (element.setPosition), so links, decorators and
  // the console's layout state follow it. The node further right/down is pushed out of
  // the way along the cheaper axis. Never runs while the user is dragging.
  let topoDragging = false;
  document.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('[data-kind="node"]')) topoDragging = true; }, true);
  document.addEventListener('pointerup', () => { if (topoDragging) { topoDragging = false; schedule(); } }, true);
  function topoModel(g) {
    const k = Object.keys(g).find((x) => x.startsWith('__reactFiber'));
    for (let f = k && g[k], i = 0; f && i < 12; i++, f = f.return) {
      const e = f.memoizedProps && f.memoizedProps.element;
      if (e && typeof e.setPosition === 'function' && typeof e.getPosition === 'function') return e;
    }
    return null;
  }
  const GAP = 14;
  const hit = (a, b) => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
  let sepSig = '';
  function separateTopologyNodes() {
    if (topoDragging || !/\/topology\//.test(location.pathname)) return;
    // nothing moved and no label changed size since the last pass: no need to measure (layout)
    let sig = '';
    for (const g of document.querySelectorAll('g[data-kind="node"]')) {
      const lb = g.querySelector('g.pf-topology__node__label > rect.pf-topology__node__label__background');
      sig += `${g.getAttribute('data-id')}${g.getAttribute('transform')}${lb ? lb.getAttribute('width') + 'x' + lb.getAttribute('height') : '-'};`;
    }
    if (sig === sepSig) return;
    sepSig = sig;
    const nodes = [];
    for (const g of document.querySelectorAll('g[data-kind="node"]')) {
      const label = g.querySelector('g.pf-topology__node__label > rect.pf-topology__node__label__background');
      const body = g.querySelector('.qol-shape') || g.querySelector('.pf-topology__node__background');
      if (!label || !body) continue; // label is hidden while hovered — leave that node alone
      const lr = label.getBoundingClientRect(); const br = body.getBoundingClientRect();
      if (!lr.width || !br.width) continue;
      nodes.push({ g, lr, br });
    }
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const A = nodes[i], B = nodes[j];
        const pairs = [[A.lr, B.lr], [A.lr, B.br], [A.br, B.lr]].filter(([a, b]) => hit(a, b));
        if (!pairs.length) continue;
        // move whichever node sits further right (or lower, on a tie)
        const [mv, st] = (B.br.left - A.br.left > 1 || (Math.abs(B.br.left - A.br.left) <= 1 && B.br.top >= A.br.top)) ? [B, A] : [A, B];
        const model = topoModel(mv.g);
        if (!model) continue;
        let dx = 0, dy = 0;
        for (const [a, b] of pairs) {
          const [s, m] = mv === B ? [a, b] : [b, a];
          const needX = s.right + GAP - m.left, needY = s.bottom + GAP - m.top;
          if (needX <= needY) dx = Math.max(dx, needX); else dy = Math.max(dy, needY);
        }
        if (dx <= 0 && dy <= 0) continue;
        const scale = (model.getGraph && model.getGraph().getScale()) || 1;
        model.setPosition(model.getPosition().clone().translate(dx / scale, dy / scale));
        for (const k of ['lr', 'br']) { const r = mv[k]; mv[k] = { left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy, width: r.width, height: r.height }; }
        moved = true;
      }
      if (!moved) break;
    }
  }

  // ───────────────────────────── kebab / actions menus ────────────────────────
  function menuItem(label, onClick, { title, disabled, testId, danger } = {}) {
    const b = el('button', { class: `pf-v5-c-menu__item${danger ? ' qol-danger-text' : ''}`, role: 'menuitem', type: 'button', tabindex: '-1', title, disabled, 'data-qol': testId },
      el('span', { class: 'pf-v5-c-menu__item-main' }, el('span', { class: 'pf-v5-c-menu__item-text' }, label)));
    if (disabled) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (disabled) return; closeMenus(); onClick(); });
    return el('li', { class: 'pf-v5-c-menu__list-item qol-menu-item', role: 'none' }, b);
  }
  function closeMenus() {
    for (const t of document.querySelectorAll('[aria-expanded="true"][data-test-id="kebab-button"], [aria-expanded="true"][data-test-id="actions-menu-button"]')) t.click();
  }
  function menuContext(ul) {
    const tr = ul.closest('tr[data-test-rows="resource-row"]');
    if (tr) { const a = nameLinkOfRow(tr); return a ? hrefTarget(a) : null; }
    const side = document.querySelector('[data-test="topology-sidepane"] [data-test-id="actions-menu-button"][aria-expanded="true"]');
    if (side) return topologySelection();
    const r = route();
    if (r.name && document.querySelector('[data-test-id="actions-menu-button"][aria-expanded="true"]')) return r;
    return null;
  }
  function enhanceMenus() {
    for (const ul of document.querySelectorAll('[data-test-id="action-items"] ul[role="menu"]:not([data-qol-done])')) {
      ul.dataset.qolDone = '1';
      const ctx = menuContext(ul);
      if (!ctx || !ctx.model || !ctx.name) continue;
      if (ctx.model.kind === 'Pod') enhancePodMenu(ul, ctx);
      else if (['Deployment', 'StatefulSet', 'DaemonSet', 'DeploymentConfig', 'ReplicaSet', 'ReplicationController'].includes(ctx.model.kind)) enhanceWorkloadMenu(ul, ctx);
      repositionMenus();
    }
  }
  // The menu was positioned (Popper) before we widened it; ask Popper to recompute.
  function repositionMenus() { requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }
  function sep() { return el('li', { class: 'pf-v5-c-divider qol-menu-item', role: 'separator' }); }
  function groupHeader(text) { return el('li', { class: 'qol-menu-group qol-menu-item', role: 'presentation' }, text); }

  function enhancePodMenu(ul, { ns, name }) {
    const loading = el('li', { class: 'qol-menu-group qol-menu-item', role: 'presentation' }, 'QOL: loading ConfigMaps…');
    ul.append(sep(), groupHeader('QOL'),
      menuItem('Combined logs (workload)', async () => {
        const pod = await getPod(ns, name); const w = await workloadOfPod(pod);
        logPanel.open({ ns, title: `${w.kind} ${w.name}`, resolve: () => podsOfWorkload(w) });
      }, { testId: 'menu-combined-logs' }),
      menuItem(selection.has(`${ns}/${name}`) ? 'Unselect pod (hotbar)' : 'Select pod (hotbar)', () => setSelected(ns, name, !selection.has(`${ns}/${name}`)), { testId: 'menu-select' }),
      menuItem('Copy pod name', () => copyText(name), { testId: 'menu-copy' }),
      loading);
    getPod(ns, name).then((pod) => {
      const cms = configMapsOfPod(pod);
      const items = cms.length
        ? cms.map((cm) => menuItem(`ConfigMap: ${cm.name}`, () => go(`/k8s/ns/${ns}/configmaps/${cm.name}`), { title: `Referenced by ${cm.how.join(', ')}`, testId: 'menu-configmap' }))
        : [menuItem('No ConfigMaps referenced', () => {}, { disabled: true, testId: 'menu-configmap-none' })];
      loading.replaceWith(...items);
      repositionMenus();
    }).catch((e) => { loading.textContent = `QOL: ${e.message}`; });
  }
  function enhanceWorkloadMenu(ul, { ns, name, model }) {
    const w = { kind: model.kind, name, ns, model };
    ul.append(sep(), groupHeader('QOL'),
      menuItem('Combined logs', () => logPanel.open({ ns, title: `${w.kind} ${w.name}`, resolve: () => podsOfWorkload(w) }), { testId: 'menu-combined-logs' }),
      model.scalable ? menuItem('Scale to 0', async () => {
        if (await modal({ title: `Scale ${model.kind} ${name} to 0?`, confirmLabel: 'Scale to 0', danger: true, body: 'All pods will be terminated.' }))
          scaleWorkload(w, 0).then((m) => toast(m, 'success'), (e) => toast(e.message, 'error'));
      }, { testId: 'menu-scale-zero', danger: true }) : null,
      model.scalable ? menuItem('Scale to…', async () => {
        const cur = await workloadReplicas(w);
        const v = await modal({ title: `Scale ${model.kind} ${name}`, confirmLabel: 'Scale', input: { type: 'number', min: '0', value: cur ?? 1, label: 'Replicas' } });
        if (v == null) return;
        const nrep = parseInt(v, 10);
        if (!Number.isInteger(nrep) || nrep < 0) return toast('Enter a replica count ≥ 0', 'warning');
        scaleWorkload(w, nrep).then((m) => toast(m, 'success'), (e) => toast(e.message, 'error'));
      }, { testId: 'menu-scale' }) : null);
  }

  // ─────────────────────────────── combined logs ──────────────────────────────
  // Follow one container's log: WebSocket through the console proxy, plain fetch fallback.
  function logUrl({ ns, pod, container }, ws, sinceTime, tail = 100) {
    const q = new URLSearchParams({ container, follow: 'true', timestamps: 'true' });
    if (sinceTime) q.set('sinceTime', sinceTime); else q.set('tailLines', String(tail));
    const path = `${K8S}/api/v1/namespaces/${enc(ns)}/pods/${enc(pod)}/log?${q}`;
    return ws ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}` : path;
  }
  function streamPodLog(w, { sinceTime, tail, onLine, onState }) {
    const decoder = new TextDecoder();
    let partial = '', stopped = false, stopFn = () => {};
    const feed = (text) => { const lines = (partial + text).split('\n'); partial = lines.pop(); for (const l of lines) if (l && !stopped) onLine(l); };
    const fallbackFetch = () => {
      const ctl = new AbortController();
      stopFn = () => ctl.abort();
      fetch(logUrl(w, false, sinceTime, tail), { credentials: 'include', signal: ctl.signal }).then(async (r) => {
        if (!r.ok) { let msg = `HTTP ${r.status}`; try { msg = (await r.json()).message || msg; } catch (e) { /* not json */ } throw new Error(msg); }
        onState('live');
        const reader = r.body.getReader();
        for (;;) { const { done, value } = await reader.read(); if (done) break; feed(decoder.decode(value, { stream: true })); }
        if (!stopped) onState('ended');
      }).catch((e) => { if (e.name !== 'AbortError' && !stopped) onState('ended', e.message); });
    };
    let opened = false;
    try {
      const ws = new WebSocket(logUrl(w, true, sinceTime, tail), ['base64.binary.k8s.io']);
      stopFn = () => { try { ws.close(); } catch (e) { /* ignore */ } };
      ws.onopen = () => { opened = true; if (!stopped) onState('live'); };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        const bin = atob(ev.data); const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        feed(decoder.decode(bytes, { stream: true }));
      };
      ws.onclose = () => { if (stopped) return; if (!opened) fallbackFetch(); else onState('ended'); };
      ws.onerror = () => { /* onclose follows */ };
    } catch (e) { fallbackFetch(); }
    return { stop: () => { stopped = true; stopFn(); } };
  }
  const logLevel = (msg) => /\b(ERROR|FATAL|PANIC|E\d{4})\b/.test(msg) ? 'error' : /\b(WARN|WARNING|W\d{4})\b/.test(msg) ? 'warn' : '';

  const COLORS = ['#73bcf7', '#f4b678', '#7cdbf3', '#bde5b8', '#f9a8d4', '#c4b5fd', '#fde68a', '#a3e635', '#fca5a5', '#67e8f9'];
  const logPanel = (() => {
    let root, out, filterInput, chips, statusEl, state;
    const MAX_LINES = 5000;

    function build() {
      filterInput = el('input', { class: 'qol-input qol-logs__filter', placeholder: 'Filter (text or /regex/)', 'aria-label': 'Filter log lines', 'data-qol': 'logs-filter' });
      filterInput.addEventListener('input', applyFilter);
      const toggle = (label, key, title) => {
        const cb = el('input', { type: 'checkbox', checked: state.opts[key] });
        cb.addEventListener('change', () => { state.opts[key] = cb.checked; root.classList.toggle(`qol-logs--${key}`, cb.checked); if (key === 'follow' && cb.checked) scrollEnd(); });
        return el('label', { class: 'qol-logs__toggle', title }, cb, label);
      };
      chips = el('div', { class: 'qol-logs__chips', 'data-qol': 'logs-chips' });
      statusEl = el('span', { class: 'qol-logs__status', 'data-qol': 'logs-status' });
      out = el('div', { class: 'qol-logs__out', role: 'log', 'aria-live': 'off', 'data-qol': 'logs-out' });
      out.addEventListener('scroll', () => {
        const atEnd = out.scrollTop + out.clientHeight >= out.scrollHeight - 30;
        if (!atEnd && state.opts.follow && !state.programmaticScroll) { state.opts.follow = false; root.querySelector('.qol-logs__follow input').checked = false; }
        state.programmaticScroll = false;
      });
      const grip = el('div', { class: 'qol-logs__grip', title: 'Drag to resize' });
      grip.addEventListener('mousedown', (e) => {
        e.preventDefault(); const startY = e.clientY, startH = root.offsetHeight;
        const mv = (ev) => {
          const h = Math.min(window.innerHeight - 60, Math.max(140, startH + (startY - ev.clientY))) + 'px';
          root.style.height = h; document.documentElement.style.setProperty('--qol-logs-h', h);
        };
        const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
      });
      const followToggle = toggle('Follow', 'follow', 'Auto-scroll to newest lines'); followToggle.classList.add('qol-logs__follow');
      root = el('section', { class: 'qol-logs', 'aria-label': 'Combined logs', 'data-qol': 'logs-panel' },
        grip,
        el('header', { class: 'qol-logs__bar' },
          el('strong', { class: 'qol-logs__title', 'data-qol': 'logs-title' }, ''),
          statusEl, filterInput,
          toggle('Timestamps', 'timestamps', 'Show timestamps'),
          toggle('Wrap', 'wrap', 'Wrap long lines'),
          followToggle,
          el('button', { class: 'qol-btn qol-btn--dark', type: 'button', onclick: togglePause, 'data-qol': 'logs-pause' }, 'Pause'),
          el('button', { class: 'qol-btn qol-btn--dark', type: 'button', onclick: () => { out.textContent = ''; state.count = 0; }, 'data-qol': 'logs-clear' }, 'Clear'),
          el('button', { class: 'qol-btn qol-btn--dark', type: 'button', onclick: download, 'data-qol': 'logs-download' }, 'Download'),
          el('button', { class: 'qol-btn qol-btn--dark', type: 'button', title: 'Maximize', 'aria-label': 'Maximize', onclick: () => root.classList.toggle('qol-logs--max'), 'data-qol': 'logs-max' }, ico('expand')),
          el('button', { class: 'qol-btn qol-btn--dark', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', onclick: close, 'data-qol': 'logs-close' }, ico('close'))),
        chips, out);
      for (const [k, v] of Object.entries(state.opts)) root.classList.toggle(`qol-logs--${k}`, v);
      document.body.append(root);
    }

    function open({ ns, title, resolve }) {
      close();
      state = { ns, title, resolve, streams: new Map(), colors: new Map(), muted: new Set(), paused: false, pending: [], count: 0,
        opts: { timestamps: false, wrap: true, follow: true }, timer: null, raf: 0, programmaticScroll: false };
      build();
      root.querySelector('.qol-logs__title').textContent = `Combined logs · ${title}`;
      document.documentElement.classList.add('qol-has-logs');
      sync();
      state.timer = setInterval(sync, 8000);
    }
    function close() {
      if (!state) return;
      clearInterval(state.timer);
      for (const s of state.streams.values()) s.stop();
      state = null;
      if (root) root.remove();
      root = null;
      document.documentElement.classList.remove('qol-has-logs');
    }
    const isOpen = () => !!state;

    async function sync() {
      const st = state; if (!st) return;
      let pods;
      try { pods = await st.resolve(); } catch (e) { statusEl.textContent = `error: ${e.message}`; return; }
      if (st !== state) return;
      const want = new Map();
      for (const p of pods) {
        const started = (p.status && p.status.containerStatuses || []).some((c) => c.state && (c.state.running || c.state.terminated) || c.lastState && c.lastState.terminated);
        if (!started && !(p.status && p.status.phase === 'Running')) continue;
        for (const c of p.spec.containers) want.set(`${p.metadata.namespace}/${p.metadata.name}/${c.name}`, { ns: p.metadata.namespace, pod: p.metadata.name, container: c.name, multi: p.spec.containers.length > 1 });
      }
      for (const [k, s] of st.streams) if (!want.has(k)) { s.stop(); st.streams.delete(k); }
      for (const [k, w] of want) if (!st.streams.has(k)) st.streams.set(k, startStream(w));
      for (const [k, s] of st.streams) if (s.ended && want.has(k)) { st.streams.set(k, startStream(want.get(k), s.lastTs)); }
      renderChips(pods);
      // Strip the common "<workload>-<hash>-" prefix so each line shows just the pod suffix.
      const names = [...new Set([...want.values()].map((w) => w.pod))];
      let pre = names.length > 1 ? names.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }) : '';
      pre = pre.slice(0, pre.lastIndexOf('-') + 1);
      st.prefix = pre.length >= 8 ? pre : '';
      const longest = Math.max(8, ...[...want.values()].map((w) => srcLabel(w.pod, w.multi && w.container).length));
      out.style.setProperty('--qol-src-w', `${Math.min(longest, 48) + 1}ch`);
      st.podCount = new Set([...want.values()].map((w) => w.pod)).size;
      updateStatus();
    }
    function updateStatus() {
      if (!state || !statusEl) return;
      const all = [...state.streams.values()];
      statusEl.textContent = `${state.podCount || 0} pods · ${all.filter((s) => s.live).length}/${all.length} streams live`;
    }

    function srcLabel(pod, container) {
      const p = state && state.prefix && pod.startsWith(state.prefix) ? '…' + pod.slice(state.prefix.length) : pod;
      return container ? `${p}/${container}` : p;
    }
    function colorFor(pod) {
      if (!state.colors.has(pod)) state.colors.set(pod, COLORS[state.colors.size % COLORS.length]);
      return state.colors.get(pod);
    }
    function renderChips(pods) {
      const names = [...new Set(pods.map((p) => p.metadata.name))].sort();
      chips.textContent = '';
      for (const n of names) {
        const muted = state.muted.has(n);
        const chip = el('button', { class: `qol-logs__chip${muted ? ' is-muted' : ''}`, type: 'button', title: muted ? 'Show this pod' : 'Hide this pod', 'data-pod': n },
          el('span', { class: 'qol-logs__dot', style: { background: colorFor(n) } }), n);
        chip.addEventListener('click', () => {
          if (state.muted.has(n)) state.muted.delete(n); else state.muted.add(n);
          chip.classList.toggle('is-muted');
          for (const line of out.querySelectorAll(`[data-pod="${CSS.escape(n)}"]`)) line.classList.toggle('is-muted', state.muted.has(n));
        });
        chips.append(chip);
      }
    }

    function startStream(w, sinceTime) {
      const s = { live: false, ended: false, lastTs: sinceTime || null, stop: () => {} };
      const h = streamPodLog(w, { sinceTime,
        onLine: (l) => push(w, l, s),
        onState: (st, err) => { s.live = st === 'live'; s.ended = st === 'ended'; if (err) sysLine(`${w.pod}/${w.container}: ${err}`); updateStatus(); } });
      s.stop = () => { h.stop(); s.live = false; };
      return s;
    }

    const TS = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))\s(.*)$/;
    function push(w, raw, s) {
      if (!state) return;
      const m = raw.match(TS);
      const ts = m ? m[1] : null; const msg = m ? m[2] : raw;
      if (ts) s.lastTs = ts;
      state.pending.push({ pod: w.pod, container: w.container, multi: w.multi, ts, msg });
      if (!state.raf) state.raf = requestAnimationFrame(flush);
    }
    function sysLine(msg) {
      if (!state) return;
      state.pending.push({ pod: '', container: '', ts: null, msg, sys: true });
      if (!state.raf) state.raf = requestAnimationFrame(flush);
    }
    function flush() {
      if (!state) return;
      state.raf = 0;
      if (state.paused) return;
      const frag = document.createDocumentFragment();
      const re = filterRe();
      for (const l of state.pending.splice(0)) {
        const lvl = /\b(ERROR|FATAL|PANIC|E\d{4})\b/.test(l.msg) ? 'error' : /\b(WARN|WARNING|W\d{4})\b/.test(l.msg) ? 'warn' : '';
        const row = el('div', { class: `qol-logs__line${lvl ? ' is-' + lvl : ''}${l.sys ? ' is-sys' : ''}`, 'data-pod': l.pod },
          el('span', { class: 'qol-logs__ts' }, l.ts ? l.ts.replace('T', ' ').replace(/(\.\d{3})\d*/, '$1').replace('Z', '') + ' ' : ''),
          l.sys ? null : el('span', { class: 'qol-logs__src', style: { color: colorFor(l.pod) }, title: `${l.pod} / ${l.container}` }, srcLabel(l.pod, l.multi && l.container)),
          el('span', { class: 'qol-logs__msg' }, l.msg));
        if (state.muted.has(l.pod)) row.classList.add('is-muted');
        if (re && !re.test(l.msg + ' ' + l.pod)) row.classList.add('is-filtered');
        frag.append(row); state.count++;
      }
      out.append(frag);
      while (state.count > MAX_LINES && out.firstChild) { out.firstChild.remove(); state.count--; }
      if (state.opts.follow) scrollEnd();
    }
    function scrollEnd() { state.programmaticScroll = true; out.scrollTop = out.scrollHeight; }
    function filterRe() {
      const v = filterInput.value.trim(); if (!v) return null;
      const m = v.match(/^\/(.+)\/([a-z]*)$/);
      try { return m ? new RegExp(m[1], m[2].includes('i') ? m[2] : m[2] + 'i') : new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } catch (e) { return null; }
    }
    function applyFilter() {
      const re = filterRe();
      for (const row of out.children) row.classList.toggle('is-filtered', !!re && !re.test(row.textContent));
    }
    function togglePause(e) {
      state.paused = !state.paused;
      e.currentTarget.textContent = state.paused ? 'Resume' : 'Pause';
      root.classList.toggle('qol-logs--paused', state.paused);
      if (!state.paused) flush();
    }
    function download() {
      const text = [...out.children].filter((r) => !r.classList.contains('is-filtered') && !r.classList.contains('is-muted'))
        .map((r) => r.textContent).join('\n');
      const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `${state.title.replace(/\W+/g, '_')}-logs.txt` });
      document.body.append(a); a.click(); a.remove();
    }
    return { open, close, isOpen };
  })();

  // ───────────────────────────────── find overlay ─────────────────────────────
  const find = (() => {
    let root, input, list, info, items = [], active = 0, cache = null;
    const isOpen = () => !!(root && root.isConnected);
    function close() { if (root) root.remove(); root = null; }
    async function load(r) {
      const key = `${r.model.kind}|${r.ns || '*'}`;
      if (cache && cache.key === key && Date.now() - cache.t < 15000) return cache.items;
      const data = await api('GET', collPath(r.model, r.allNs ? null : r.ns));
      cache = { key, t: Date.now(), items: data.items };
      return data.items;
    }
    function status(o) {
      if (o.kind === 'Pod' || (o.status && o.status.containerStatuses)) {
        const w = (o.status.containerStatuses || []).map((c) => c.state && c.state.waiting && c.state.waiting.reason).find(Boolean);
        return o.metadata.deletionTimestamp ? 'Terminating' : w || o.status.phase || '';
      }
      if (o.spec && o.spec.replicas !== undefined && o.status) return `${o.status.readyReplicas || 0}/${o.spec.replicas} ready`;
      return (o.status && o.status.phase) || '';
    }
    function render(r, all) {
      const q = input.value.trim().toLowerCase();
      const terms = q.split(/\s+/).filter(Boolean);
      items = all.filter((o) => {
        const hay = `${o.metadata.name} ${o.metadata.namespace || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      }).slice(0, 300);
      active = Math.min(active, Math.max(items.length - 1, 0));
      list.textContent = '';
      items.forEach((o, i) => {
        const name = o.metadata.name;
        const nameEl = el('span', { class: 'qol-find__name' });
        if (terms[0]) {
          const idx = name.toLowerCase().indexOf(terms[0]);
          if (idx >= 0) nameEl.append(name.slice(0, idx), el('mark', {}, name.slice(idx, idx + terms[0].length)), name.slice(idx + terms[0].length));
          else nameEl.append(name);
        } else nameEl.append(name);
        const st = status(o);
        const li = el('li', { class: `qol-find__item${i === active ? ' is-active' : ''}${BAD.test(st) ? ' is-bad' : ''}`, role: 'option', 'aria-selected': String(i === active), 'data-qol': 'find-item' },
          nameEl, r.allNs ? el('span', { class: 'qol-find__ns' }, o.metadata.namespace) : null, el('span', { class: 'qol-find__st' }, st));
        li.addEventListener('mousedown', (e) => { e.preventDefault(); openItem(r, o); });
        list.append(li);
      });
      info.textContent = `${items.length}${items.length === 300 ? '+' : ''} of ${all.length} ${r.model.plural}${r.allNs ? ' (all namespaces)' : ` in ${r.ns}`} · ↑↓ select · Enter open · Shift+Enter filter table · Ctrl+F again for browser find`;
    }
    function openItem(r, o) { close(); go(consoleHref(r.model, o.metadata.namespace, o.metadata.name)); }
    function filterTable(q) {
      const f = document.querySelector('[data-test-id="item-filter"]');
      if (!f) return toast('No name filter on this page', 'warning');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, q);
      f.dispatchEvent(new Event('input', { bubbles: true }));
      close();
    }
    async function open(r) {
      close();
      input = el('input', { class: 'qol-input qol-find__input', placeholder: `Find ${r.model.plural} by name (searches everything, not just rendered rows)…`, 'aria-label': 'Find', 'data-qol': 'find-input' });
      list = el('ul', { class: 'qol-find__list', role: 'listbox', 'data-qol': 'find-list' });
      info = el('div', { class: 'qol-find__info', 'data-qol': 'find-info' }, 'Loading…');
      root = el('div', { class: 'qol-find', role: 'dialog', 'aria-label': 'Find resources', 'data-qol': 'find' }, input, info, list);
      document.body.append(root);
      const filter = document.querySelector('[data-test-id="item-filter"]');
      if (filter && filter.value) input.value = filter.value;
      input.focus(); input.select();
      let all = [];
      input.addEventListener('input', () => { active = 0; render(r, all); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, items.length - 1); render(r, all); scrollActive(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); render(r, all); scrollActive(); }
        else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); filterTable(input.value.trim()); }
        else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) openItem(r, items[active]); else filterTable(input.value.trim()); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
      });
      input.addEventListener('blur', () => setTimeout(() => { if (root && !root.contains(document.activeElement)) close(); }, 150));
      try { all = await load(r); render(r, all); } catch (e) { info.textContent = `Error: ${e.message}`; }
    }
    function scrollActive() { const a = list.querySelector('.is-active'); if (a) a.scrollIntoView({ block: 'nearest' }); }
    return { open, close, isOpen };
  })();

  // ───────────────────────────────── keyboard ─────────────────────────────────
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'f') {
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('.qol-cmed')) return; // the ConfigMap editor has its own find
      if (find.isOpen()) { find.close(); return; } // second Ctrl+F → native find
      const ti = /\/topology\//.test(location.pathname) && S.findOverlay !== false && topoInput();
      if (ti) {
        if (document.activeElement === ti) return; // second Ctrl+F → native find
        e.preventDefault(); e.stopPropagation(); ti.focus(); ti.select(); return;
      }
      const r = route();
      if (S.findOverlay !== false && r.model && !r.name) { e.preventDefault(); e.stopPropagation(); find.open(r); }
      return;
    }
    if (e.altKey && e.shiftKey && k === 'l') { e.preventDefault(); logsForCurrentPage(); return; }
    if (e.key === 'Escape') {
      if (find.isOpen()) { find.close(); return; }
      if (logPanel.isOpen() && !document.querySelector('.qol-modal-back')) logPanel.close();
    }
  }, true);

  async function logsForCurrentPage() {
    const r = route();
    try {
      const topo = document.querySelector('[data-test="topology-sidepane"]') && topologySelection();
      if (topo && (WORKLOAD_KINDS.includes(topo.model.kind) || topo.model.kind === 'Pod')) {
        const w = topo.model.kind === 'Pod' ? await workloadOfPod(await getPod(topo.ns, topo.name, 0)) : { kind: topo.model.kind, name: topo.name, ns: topo.ns, model: topo.model };
        return logPanel.open({ ns: w.ns, title: `${w.kind} ${w.name}`, resolve: () => podsOfWorkload(w) });
      }
      if (r.model && r.model.kind === 'Pod' && r.name) {
        const w = await workloadOfPod(await getPod(r.ns, r.name));
        return logPanel.open({ ns: r.ns, title: `${w.kind} ${w.name}`, resolve: () => podsOfWorkload(w) });
      }
      if (r.model && BY_KIND[r.model.kind] && r.name && r.model.restart) {
        const w = { kind: r.model.kind, name: r.name, ns: r.ns, model: r.model };
        return logPanel.open({ ns: r.ns, title: `${w.kind} ${w.name}`, resolve: () => podsOfWorkload(w) });
      }
      if (selection.size) {
        const sel = [...selection.values()];
        return logPanel.open({ ns: null, title: `${sel.length} selected pods`, resolve: async () => (await Promise.all(sel.map((p) => getPod(p.ns, p.name, 0).catch(() => null)))).filter(Boolean) });
      }
      if (r.ns) return logPanel.open({ ns: r.ns, title: `all pods in ${r.ns}`, resolve: async () => (await api('GET', collPath(BY_KIND.Pod, r.ns))).items });
      toast('Open a project, workload or pod first', 'warning');
    } catch (e) { toast(e.message, 'error'); }
  }

  // ─────────────────────────── page-level QOL button ──────────────────────────
  function decorateListToolbar() {
    const r = route();
    const host = document.querySelector('[data-test-id="item-filter"]');
    const existing = document.querySelector('.qol-toolbar');
    if (!host || !r.model || r.name || !r.ns) { if (existing) existing.remove(); return; }
    if (existing) return;
    const box = el('span', { class: 'qol-toolbar' },
      el('button', { class: 'qol-btn', type: 'button', title: 'Stream logs of every pod in this project (Alt+Shift+L)', 'data-qol': 'ns-logs',
        onclick: () => logPanel.open({ ns: r.ns, title: `all pods in ${r.ns}`, resolve: async () => (await api('GET', collPath(BY_KIND.Pod, r.ns))).items }) }, ico('logs'), 'Project logs'),
      el('button', { class: 'qol-btn', type: 'button', title: 'Find across all rows, including those not rendered (Ctrl+F)', 'data-qol': 'open-find', onclick: () => find.open(route()) }, ico('search'), 'Find'));
    const toolbarItem = host.closest('.pf-v5-c-toolbar__content-section, .pf-v5-c-toolbar__content, .co-m-pane__filter-row, .pf-v5-c-toolbar') || host.parentElement;
    toolbarItem.append(box);
  }

  // ─────────────────────────────── scheduling ─────────────────────────────────
  let scheduled = false, lastPath = location.pathname;
  function run() {
    scheduled = false;
    try {
      if (location.pathname !== lastPath) { lastPath = location.pathname; find.close(); }
      document.documentElement.classList.toggle('qol-topology', /\/topology\//.test(location.pathname));
      if (S.fullNames !== false) unclip();
      decorateRows();
      sizeColumns();
      decorateTitle();
      decorateListToolbar();
      enhanceMenus();
      decorateTopology();
      fixTopologyLabels();
      applyNodeShapes();
      applyOffNodes();
      applyPodCounts();
      applyGroupColors();
      if (msel.size || document.querySelector('.qol-mbar')) { if (!/\/topology\//.test(location.pathname)) msel.clear(); applyMultiSel(); renderMselBar(); }
      decorateGroupCard();
      renderHistory();
      separateTopologyNodes();
      decorateTopoSearch();
      renderHotbar();
    } catch (e) { console.warn('[ocp-qol]', e); }
  }
  function schedule() { if (!scheduled) { scheduled = true; setTimeout(run, 120); } }
  // Topology redraws a node (label, background) whenever it is hovered or selected.
  // Re-apply full names and the pod shape in the same microtask, before the browser
  // paints, so the console's own truncated look never flashes; our own writes are
  // dropped via takeRecords() so this can't feed back into itself.
  const topoTouched = (m) => {
    const tgt = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (m.type === 'attributes' && m.attributeName === 'transform' && tgt.matches('g[data-kind="node"]')) return false; // just moved/dragged
    if (tgt && tgt.closest && tgt.closest('g[data-kind="node"]')) return true;
    for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches('g[data-kind="node"]') || n.querySelector('g[data-kind="node"]'))) return true;
    return false;
  };
  const mo = new MutationObserver((muts) => {
    if (document.documentElement.classList.contains('qol-topology') && muts.some(topoTouched)) {
      try { fixTopologyLabels(); applyNodeShapes(); applyOffNodes(); applyPodCounts(); applyGroupColors(); if (msel.size) { applyMultiSel(); renderMselBar(); } } catch (e) { console.warn('[ocp-qol]', e); }
      mo.takeRecords();
    }
    for (const m of muts) {
      const tgt = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (tgt && tgt.closest && tgt.closest('.qol-hotbar, .qol-logs, .qol-find, .qol-toasts, .qol-modal-back, .qol-topo, .qol-gcolor, .qol-hist, .qol-histp, .qol-pop, .qol-topo-search, .qol-cmed, .qol-lmodal')) continue;
      schedule(); return;
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-expanded', 'transform', 'width'] });
  for (const fn of ['pushState', 'replaceState']) {
    const orig = history[fn];
    history[fn] = function (...a) { const r = orig.apply(this, a); schedule(); return r; };
  }
  window.addEventListener('popstate', schedule);
  window.addEventListener('resize', schedule); // re-check truncation when columns get narrower
  schedule();
  document.documentElement.dataset.ocpQol = 'ready';
  console.info('[ocp-qol] OpenShift Console QOL ready');
})();
