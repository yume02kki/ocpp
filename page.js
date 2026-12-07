// OpenShift Console QOL — runs in the console's page context (injected by content.js).
// Talks to the cluster through the console's own proxy (/api/kubernetes) with the
// console session cookie + CSRF token, so it has exactly the user's permissions.
(() => {
  'use strict';
  if (window.__ocpQol) return;
  window.__ocpQol = { version: '1.2.0' };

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
  };
  const ico = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'qol-ico');
    const pth = document.createElementNS('http://www.w3.org/2000/svg', 'path'); pth.setAttribute('d', ICONS[name]); pth.setAttribute('fill', 'currentColor'); pth.setAttribute('fill-rule', 'evenodd');
    s.append(pth); return s;
  };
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
      return `deleted ${pods.length} pod(s) of ${w.kind} ${w.name}`;
    }
    if (m.restart === 'instantiate') {
      await api('POST', `${objPath(m, w.ns, w.name)}/instantiate`,
        { kind: 'DeploymentRequest', apiVersion: 'apps.openshift.io/v1', name: w.name, latest: true, force: true });
      return `rolled out ${w.kind} ${w.name}`;
    }
    await api('PATCH', objPath(m, w.ns, w.name),
      { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } },
      'application/merge-patch+json');
    return `restarted rollout of ${w.kind} ${w.name}`;
  }
  async function scaleWorkload(w, replicas) {
    if (!w.model || !w.model.scalable) throw new Error(`${w.kind} ${w.name} cannot be scaled`);
    await api('PATCH', `${objPath(w.model, w.ns, w.name)}/scale`, { spec: { replicas } }, 'application/merge-patch+json');
    return `scaled ${w.kind} ${w.name} to ${replicas}`;
  }
  async function workloadReplicas(w) {
    if (!w.model || !w.model.scalable) return null;
    try { return (await api('GET', `${objPath(w.model, w.ns, w.name)}/scale`)).spec.replicas ?? null; } catch (e) { return null; }
  }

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
  function unclip(root = document) {
    for (const n of root.querySelectorAll(CLIP_CANDIDATES)) {
      if (n.classList.contains('qol-unclip')) continue;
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
          btn('Set', 'Scale the owning workload(s) to this many replicas', () => doScale(ctx, parseInt(n.value, 10)), { 'data-qol': 'scale-set' })),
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
    for (const w of wls) {
      try { toast(await restartWorkload(w, w.pods), 'success'); } catch (e) { toast(`Restart ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
    }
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
    for (const w of wls) {
      try { toast(await scaleWorkload(w, replicas), 'success'); } catch (e) { toast(`Scale ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
    }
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
  // One click on a node opens the console's side panel. We put a QOL card at the top
  // of it — routes first, then workload actions — so nothing needs a second click.
  const WORKLOAD_KINDS = ['Deployment', 'StatefulSet', 'DaemonSet', 'DeploymentConfig', 'ReplicaSet', 'ReplicationController'];
  function topologySelection() {
    const a = document.querySelector('[data-test="topology-sidepane"] .resource-overview__heading a.co-resource-item__resource-name, [data-test="topology-sidepane"] .co-m-pane__heading a.co-resource-item__resource-name');
    if (!a) return null;
    const tgt = hrefTarget(a);
    return tgt.model && tgt.name ? tgt : null;
  }
  const labelsMatch = (sel, labels) => sel && Object.keys(sel).length && Object.entries(sel).every(([k, v]) => labels[k] === v);
  async function routesForWorkload(w, obj) {
    const tplLabels = (obj.spec.template && obj.spec.template.metadata && obj.spec.template.metadata.labels) || obj.metadata.labels || {};
    const svcs = (await api('GET', collPath(BY_KIND.Service, w.ns))).items.filter((s) => labelsMatch(s.spec.selector, tplLabels));
    const names = new Set(svcs.map((s) => s.metadata.name));
    let routes = [];
    try { routes = (await api('GET', collPath(BY_KIND.Route, w.ns))).items; } catch (e) { return { svcs, routes: null }; }
    routes = routes.filter((r) => [r.spec.to, ...(r.spec.alternateBackends || [])].some((b) => b && b.kind === 'Service' && names.has(b.name)));
    return { svcs, routes };
  }
  function routeUrl(r) {
    const ing = (r.status && r.status.ingress || [])[0];
    const host = (ing && ing.host) || r.spec.host;
    return host ? `${r.spec.tls ? 'https' : 'http'}://${host}${r.spec.path || ''}` : null;
  }
  const routeAdmitted = (r) => ((r.status && r.status.ingress) || []).some((i) => (i.conditions || []).some((c) => c.type === 'Admitted' && c.status === 'True'));

  let topoKey = '';
  function decorateTopology() {
    const pane = document.querySelector('[data-test="topology-sidepane"]');
    const existing = document.querySelector('.qol-topo');
    const sel = pane && topologySelection();
    const isWl = sel && (WORKLOAD_KINDS.includes(sel.model.kind) || sel.model.kind === 'Pod');
    const drop = (c) => { if (c) { for (const t of c.querySelectorAll('.qol-term')) t.__dispose && t.__dispose(); c.remove(); } };
    if (!isWl) { drop(existing); topoKey = ''; const ed = document.querySelector('.qol-cmed'); if (ed) { ed.__dispose && ed.__dispose(); ed.remove(); } return; }
    const key = `${sel.ns}/${sel.model.kind}/${sel.name}`;
    if (existing && existing.isConnected && topoKey === key && pane.contains(existing)) return;
    drop(existing);
    if (topoKey && topoKey !== key) { const ed = document.querySelector('.qol-cmed'); if (ed) { ed.__dispose && ed.__dispose(); ed.parentNode.classList.remove('qol-has-cmed'); ed.remove(); } }
    topoKey = key;
    const card = el('section', { class: 'qol-topo', 'aria-label': 'QOL quick view', 'data-qol': 'topo-card', dataset: { key } },
      el('div', { class: 'qol-muted' }, 'Loading routes…'));
    const anchor = pane.querySelector('.resource-overview__heading, .overview__sidebar-pane-head');
    if (anchor) anchor.after(card); else pane.prepend(card);
    renderTopoCard(card, sel).catch((e) => { card.textContent = `QOL: ${e.message}`; });
  }
  async function renderTopoCard(card, sel) {
    let w;
    if (sel.model.kind === 'Pod') w = await workloadOfPod(await getPod(sel.ns, sel.name, 0));
    else w = { kind: sel.model.kind, name: sel.name, ns: sel.ns, model: sel.model };
    const obj = w.bare ? await getPod(w.ns, w.name, 0) : await api('GET', objPath(w.model, w.ns, w.name));
    const [{ routes }, replicas] = await Promise.all([routesForWorkload(w, w.bare ? { spec: {}, metadata: obj.metadata } : obj), workloadReplicas(w)]);
    w.replicas = replicas; w.pods = [];
    if (!card.isConnected) return;
    const refresh = () => { topoKey = ''; schedule(); };
    const ctx = { t: { mode: 'topology', pods: [] }, pods: [], workloads: [w], refresh };
    const tplSpec = w.bare ? obj.spec : obj.spec.template && obj.spec.template.spec;
    const cms = tplSpec ? configMapsOfPod({ spec: tplSpec }) : [];

    // Routes: just the clickable address (lock = TLS); details live in the tooltip
    const routeList = el('ul', { class: 'qol-topo__routes', 'data-qol': 'topo-routes' });
    if (routes === null) routeList.append(el('li', { class: 'qol-muted' }, 'Routes API not available'));
    else if (!routes.length) routeList.append(el('li', { class: 'qol-muted' }, 'No routes'));
    for (const r of routes || []) {
      const url = routeUrl(r);
      const tip = `${url || '(no host)'}\nRoute ${r.metadata.name} → ${r.spec.to.name}${r.spec.port && r.spec.port.targetPort ? ':' + r.spec.port.targetPort : ''}${r.spec.tls ? ` · TLS ${r.spec.tls.termination}` : ' · plain HTTP'}`;
      routeList.append(el('li', { class: 'qol-topo__route', 'data-qol': 'topo-route' },
        r.spec.tls ? el('span', { class: 'qol-topo__lock', title: `TLS ${r.spec.tls.termination}` }, ico('lock')) : null,
        el('a', { class: 'qol-topo__url', href: url || '#', target: '_blank', rel: 'noopener noreferrer', title: tip }, url ? url.replace(/^https?:\/\//, '') : '(no host)'),
        routeAdmitted(r) ? null : el('span', { class: 'qol-badge qol-badge--warn', title: 'The router has not admitted this route yet' }, 'not admitted')));
    }
    const btn = (icon, label, title, onClick, extra = {}) => el('button', { class: 'qol-btn qol-btn--sm', type: 'button', title, onclick: onClick, ...extra }, ico(icon), label);
    const scalable = !!(w.model && w.model.scalable);
    for (const old of card.querySelectorAll('.qol-term')) old.__dispose && old.__dispose();
    card.textContent = '';
    card.append(
      el('div', { class: 'qol-topo__head' }, el('h2', { class: 'qol-topo__title' }, 'Routes')),
      routeList,
      el('div', { class: 'qol-topo__head' }, el('h2', { class: 'qol-topo__title' }, 'Actions'),
        el('span', { class: 'qol-muted', 'data-qol': 'topo-workload', title: `${w.kind} ${w.name}` }, replicas != null ? `${replicas} replica${replicas === 1 ? '' : 's'}` : '')),
      el('div', { class: 'qol-topo__actions' },
        btn('restart', 'Restart rollout', 'Rolling restart', () => doRestart(ctx), { 'data-qol': 'topo-restart' }),
        btn('logs', 'All pod logs', 'Stream all pods of this workload in the bottom panel', () => openLogsForWorkloads(ctx), { 'data-qol': 'topo-logs' }),
        btn('power', 'Scale to 0', scalable ? 'Scale to zero replicas' : 'Not scalable', () => doScale(ctx, 0), { class: 'qol-btn qol-btn--sm qol-btn--danger', disabled: !scalable, 'data-qol': 'topo-scale-zero' })),
      cms.length ? el('div', { class: 'qol-topo__cms' }, el('span', { class: 'qol-muted' }, 'ConfigMaps:'),
        cms.map((cm) => el('a', { class: 'qol-chip', href: BASE + `k8s/ns/${w.ns}/configmaps/${cm.name}`, title: cm.how.join(', '), 'data-qol': 'topo-cm',
          onclick: (e) => { e.preventDefault(); openCmEditor(w.ns, cm.name, w.name); } }, cm.name))) : null,
      el('div', { class: 'qol-topo__head qol-topo__head--logs' }, el('h2', { class: 'qol-topo__title' }, 'Logs'),
        el('button', { class: 'qol-btn qol-btn--sm qol-btn--ghost', type: 'button', title: 'Open a large log view with every pod', 'data-qol': 'term-expand',
          onclick: (e) => { const t = e.currentTarget.closest('.qol-topo').querySelector('.qol-term'); logModal(w, t && t.__pod && t.__pod()); } }, ico('expand'), 'Expand')),
      podTerminal(w, { selectPod: sel.model.kind === 'Pod' ? sel.name : null }));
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
    // compact (side panel): read-only, just who is streaming. full (logs window): pod tabs,
    // container picker, filter, follow / wrap, download.
    const tabs = el('div', { class: 'qol-term__tabs', role: 'tablist', 'aria-label': 'Pods', 'data-qol': 'term-tabs' });
    const filter = el('input', { class: 'qol-term__filter', type: 'search', placeholder: 'Filter text or /regex/', 'aria-label': 'Filter lines', 'data-qol': 'term-filter' });
    const followBox = el('input', { type: 'checkbox', checked: true, 'data-qol': 'term-follow' });
    const wrapBox = el('input', { type: 'checkbox', 'data-qol': 'term-wrap' });
    const root = el('section', { class: `qol-term${full ? ' qol-term--full' : ''}`, 'aria-label': 'Pod logs', 'data-qol': 'term' },
      full
        ? el('header', { class: 'qol-term__bar qol-term__bar--full' }, tabs,
          el('label', { class: 'qol-term__opt' }, 'Container', cSel), filter,
          el('label', { class: 'qol-term__opt' }, followBox, 'Follow'), el('label', { class: 'qol-term__opt' }, wrapBox, 'Wrap'),
          el('button', { class: 'qol-term__btn qol-term__btn--text', type: 'button', onclick: download, 'data-qol': 'term-download', title: 'Download this pod\'s log' }, ico('download'), 'Download'))
        : el('header', { class: 'qol-term__bar' }, el('span', { class: 'qol-term__who' }, dot, podName, posTxt),
          el('span', { class: 'qol-term__spacer' }), el('span', { class: 'qol-term__hint', 'aria-hidden': 'true' }, '←/→')),
      el('div', { class: 'qol-term__body' }, out, jump));
    if (full) { root.querySelector('.qol-term__who') || tabs.before(el('span', { class: 'qol-term__who' }, dot)); }
    let matcher = null;
    const lineText = (n) => n.textContent;
    const applyFilter = (n) => { n.hidden = !!matcher && !matcher(lineText(n)); };
    filter.addEventListener('input', () => {
      const q = filter.value.trim();
      const rx = /^\/(.+)\/([a-z]*)$/.exec(q);
      try { matcher = !q ? null : rx ? ((r) => (t) => r.test(t))(new RegExp(rx[1], rx[2])) : ((l) => (t) => t.toLowerCase().includes(l))(q.toLowerCase()); filter.classList.remove('is-bad'); }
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
      dot.className = `qol-term__dot${s === 'live' ? ' is-live' : s === 'ended' ? ' is-ended' : ''}`;
      dot.title = s === 'live' ? 'streaming' : s === 'ended' ? 'stream ended' : 'connecting';
      if (err) line(`— ${err}`, true);
      if (s === 'ended' && !st.dead && root.isConnected) setTimeout(() => { if (!st.dead && !st.live && root.isConnected) connect(true); }, 4000);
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
      out.append(n);
      if (++st.count > 1500) { out.firstChild.remove(); st.count--; }
      if (st.follow) scrollEnd();
    }
    function connect(resume) {
      if (st.stream) st.stream.stop();
      const p = cur(); if (!p) return;
      if (!resume) { out.textContent = ''; st.count = 0; lastTs = null; st.follow = true; jump.hidden = true; followBox.checked = true; }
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
        st.pods.forEach((q, i) => tabs.append(el('button', { class: `qol-term__tab${i === st.idx ? ' is-on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(i === st.idx),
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
      pods.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name));
      const was = cur() && cur().metadata.name;
      st.pods = pods;
      const want = (first && selectPod) || was || termPick.get(key);
      let i = pods.findIndex((p) => p.metadata.name === want);
      if (i < 0) i = Math.max(0, pods.findIndex((p) => p.status && p.status.phase === 'Running'));
      st.idx = Math.min(i, Math.max(0, pods.length - 1));
      render();
      if (!pods.length) { if (st.stream) st.stream.stop(); out.textContent = ''; line('— no pods running', true); return; }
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
    }
  }

  // Pod shape (popup setting): circle (console default), hexagon or square. The console's
  // ellipse stays in the DOM (hidden) so its geometry and React state are untouched; our
  // shape sits right after it with the same class, so hover/selected styling applies.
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
  function applyNodeShapes() {
    const shape = podShape();
    document.documentElement.dataset.qolShape = shape;
    for (const bg of document.querySelectorAll('g[data-kind="node"][data-type="workload"] ellipse.pf-topology__node__background')) {
      let mine = bg.nextElementSibling && bg.nextElementSibling.classList.contains('qol-shape') ? bg.nextElementSibling : null;
      if (shape === 'circle') { if (mine) mine.remove(); if (bg.hasAttribute('data-qol-hidden')) bg.removeAttribute('data-qol-hidden'); continue; }
      const { cx, cy, r } = bodyGeom(bg);
      const sig = `${shape}|${cx}|${cy}|${r}`;
      if (mine && mine.dataset.sig !== sig) { mine.remove(); mine = null; }
      if (!mine) {
        const [tag, attrs] = shapeGeom(shape, cx, cy, r);
        mine = svgEl(tag, { ...attrs, class: 'pf-topology__node__background qol-shape', 'data-sig': sig, filter: bg.getAttribute('filter') });
        bg.after(mine);
      }
      if (!bg.hasAttribute('data-qol-hidden')) bg.setAttribute('data-qol-hidden', '');
    }
  }

  // Pod count (console "Display options → Pod count"): drop the "pods" / "Scaled to 0"
  // subtext and show just the number, large, in the middle of the donut.
  function applyPodCounts() {
    for (const t of document.querySelectorAll('g[data-kind="node"] text.pod-ring__center-text')) {
      const raw = t.textContent.trim();
      const m = raw.match(/^(\d+)/);
      const n = m ? m[1] : /scaled to 0|^0/i.test(raw) ? '0' : (raw.match(/(\d+)/) || [])[1];
      let mine = t.nextElementSibling && t.nextElementSibling.classList.contains('qol-count') ? t.nextElementSibling : null;
      if (n == null) { if (mine) mine.remove(); t.removeAttribute('data-qol-hidden'); continue; }
      if (!mine) {
        mine = svgEl('text', { class: 'qol-count', 'text-anchor': 'middle', dy: '0.35em', 'data-qol': 'pod-count' });
        t.after(mine);
      }
      setAttr(mine, 'x', parseFloat(t.getAttribute('x')) || 52); setAttr(mine, 'y', 52);
      if (mine.textContent !== n) mine.textContent = n;
      mine.classList.toggle('is-zero', n === '0');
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
      el('div', { class: 'qol-cmed__editor' }, gutter, ta),
      el('div', { class: 'qol-cmed__actions' }, save, revert, el('span', { class: 'qol-muted' }, 'Ctrl+S saves')),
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
    }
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
        lsSet(cmSnapKey(ns, name), { rv: res.metadata.resourceVersion, data: st.saved });
        rv.textContent = `rv ${res.metadata.resourceVersion}`; banner.hidden = true;
        toast(`Saved ConfigMap ${name}`, 'success');
        paintGutter(); renderChanges();
      } catch (e) {
        toast(`Save ${name} failed: ${e.message}`, 'error'); paintGutter();
      }
    }
    ta.addEventListener('input', () => { st.text[st.key] = ta.value; paintGutter(); });
    ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
    });
    root.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); doSave(); }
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

  // Quick-action ring: clicking a node (= selecting it) fans out round buttons above it:
  // restart rollout, open ConfigMap, copy name. Esc or clicking elsewhere closes it.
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
  const RING_R = 16;
  let ringDismissed = '';
  function ringButton({ icon, label, onAct, testId, disabled, angle, dist, cx, cy }) {
    const t = (angle * Math.PI) / 180;
    const x = cx + dist * Math.cos(t), y = cy + dist * Math.sin(t);
    const b = svgEl('g', { class: 'qol-ring__btn', role: 'button', tabindex: disabled ? '-1' : '0', 'aria-label': label, 'aria-disabled': disabled ? 'true' : null,
      'data-qol': testId, transform: `translate(${x.toFixed(1)}, ${y.toFixed(1)})` });
    const inner = svgEl('g', { class: 'qol-ring__inner' },
      svgEl('circle', { class: 'qol-ring__bg', r: RING_R }),
      svgEl('svg', { x: -9, y: -9, width: 18, height: 18, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: ICONS[icon], fill: 'currentColor', 'fill-rule': 'evenodd' })));
    // caption above the button, shown on hover / keyboard focus
    const cap = svgEl('g', { class: 'qol-ring__cap', 'aria-hidden': 'true' }, svgEl('rect', { class: 'qol-ring__cap-bg', height: 20, rx: 4, y: -RING_R - 26 }),
      svgEl('text', { class: 'qol-ring__cap-text', y: -RING_R - 16, dy: '0.35em', 'text-anchor': 'middle' }, label));
    inner.append(cap);
    b.append(inner);
    const act = (e) => { e.preventDefault(); e.stopPropagation(); if (!disabled) onAct(b); };
    b.addEventListener('click', act);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') act(e); });
    return b;
  }
  function sizeRingCaptions(ring) {
    for (const cap of ring.querySelectorAll('.qol-ring__cap')) {
      const t = cap.querySelector('text'), w = t.getComputedTextLength() + 14;
      const r = cap.querySelector('rect'); r.setAttribute('width', w.toFixed(1)); r.setAttribute('x', (-w / 2).toFixed(1));
    }
  }
  // small HTML popover (used when a workload mounts several ConfigMaps)
  function popover(anchor, items) {
    closePopover();
    const box = anchor.getBoundingClientRect();
    const pop = el('div', { class: 'qol-pop', role: 'menu', 'data-qol': 'ring-pop' }, items.map(([text, title, onClick]) =>
      el('button', { class: 'qol-pop__item', type: 'button', role: 'menuitem', title, onclick: () => { closePopover(); onClick(); } }, text)));
    document.body.append(pop);
    const pw = pop.offsetWidth;
    Object.assign(pop.style, { left: `${Math.max(8, Math.min(innerWidth - pw - 8, box.left + box.width / 2 - pw / 2))}px`, top: `${box.bottom + 6}px` });
    pop.querySelector('button').focus();
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !pop.contains(e.target)) { if (e.type === 'keydown') e.stopPropagation(); closePopover(); } };
    pop.__off = off;
    setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', off, true); });
  }
  // Scale in one go: number field next to the ring button, Enter applies (no confirm).
  function scalePopover(anchor, w, current) {
    closePopover();
    const box = anchor.getBoundingClientRect();
    const input = el('input', { class: 'qol-pop__num', type: 'number', min: '0', step: '1', value: String(current ?? 1), 'aria-label': `Pods for ${w.name}`, 'data-qol': 'ring-scale-input' });
    const apply = async () => {
      const n = Number(input.value);
      if (!Number.isInteger(n) || n < 0) { input.classList.add('is-bad'); input.focus(); return; }
      closePopover();
      try { toast(await scaleWorkload(w, n), 'success'); } catch (e) { toast(`Scale ${w.kind} ${w.name} failed: ${e.message}`, 'error'); }
      topoKey = ''; schedule();
    };
    const pop = el('div', { class: 'qol-pop qol-pop--scale', role: 'dialog', 'aria-label': `Scale ${w.name}`, 'data-qol': 'ring-scale-pop' },
      el('label', { class: 'qol-pop__lbl' }, 'Pods', input),
      el('button', { class: 'qol-btn qol-btn--primary qol-btn--sm', type: 'button', onclick: apply, 'data-qol': 'ring-scale-apply' }, '↵ Enter'));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    input.addEventListener('input', () => input.classList.remove('is-bad'));
    document.body.append(pop);
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    Object.assign(pop.style, { left: `${Math.max(8, Math.min(innerWidth - pw - 8, box.left + box.width / 2 - pw / 2))}px`, top: `${Math.max(8, box.top - ph - 8)}px` });
    input.focus(); input.select();
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !pop.contains(e.target)) { if (e.type === 'keydown') e.stopPropagation(); closePopover(); } };
    pop.__off = off;
    setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', off, true); });
  }
  function closePopover() {
    const p = document.querySelector('.qol-pop'); if (!p) return;
    document.removeEventListener('pointerdown', p.__off, true); document.removeEventListener('keydown', p.__off, true); p.remove();
  }
  function buildRing(nodeG, info) {
    const bg = nodeG.querySelector('.pf-topology__node__background');
    const { cx, cy, r } = bg ? bodyGeom(bg) : { cx: 52, cy: 52, r: 51 };
    const w = { kind: info.kind, name: info.name, ns: info.ns, model: BY_KIND[info.kind] };
    const tpl = info.obj && info.obj.spec && info.obj.spec.template && info.obj.spec.template.spec;
    const cms = tpl ? configMapsOfPod({ spec: tpl }) : [];
    const openCm = (name) => openCmEditor(w.ns, name, w.name);
    const replicas = info.obj && info.obj.spec ? info.obj.spec.replicas : null;
    // decorators straddle the rim (up to ~r+20 out), so stay outside them at any angle;
    // hexagon/square corners reach further than the circle
    const outer = podShape() === 'hexagon' ? r / Math.cos(Math.PI / 6) : podShape() === 'square' ? r * 1.2 : r;
    let reach = Math.max(outer, r + 22);
    if (bg) { // measure the decorators actually drawn on this node
      const br = bg.getBoundingClientRect(), k = br.width / (2 * r) || 1, mx = br.left + br.width / 2, my = br.top + br.height / 2;
      for (const dc of nodeG.querySelectorAll('.pf-topology__node__decorator__bg')) {
        const q = dc.getBoundingClientRect(); if (!q.width) continue;
        reach = Math.max(reach, (Math.hypot(q.left + q.width / 2 - mx, q.top + q.height / 2 - my) + q.width / 2) / k);
      }
    }
    const dist = reach + RING_R + 6;
    const ring = svgEl('g', { class: 'qol-ring', 'data-qol': 'ring', 'data-name': info.name, role: 'toolbar', 'aria-label': `Quick actions for ${info.name}` });
    ring.append(
      ringButton({ icon: 'restart', label: 'Restart rollout', testId: 'ring-restart', angle: -160, dist, cx, cy,
        onAct: () => doRestart({ t: { mode: 'topology', pods: [] }, pods: [], workloads: [w], refresh: () => { topoKey = ''; schedule(); } }) }),
      ringButton({ icon: 'scale', label: 'Scale…', testId: 'ring-scale', angle: -113, dist, cx, cy, disabled: !(w.model && w.model.scalable),
        onAct: (b) => scalePopover(b, w, replicas) }),
      ringButton({ icon: 'configmap', label: cms.length > 1 ? `ConfigMaps (${cms.length})` : cms.length ? `ConfigMap ${cms[0].name}` : 'No ConfigMaps', testId: 'ring-cm', angle: -67, dist, cx, cy, disabled: !cms.length,
        onAct: (b) => (cms.length === 1 ? openCm(cms[0].name) : popover(b, cms.map((cm) => [cm.name, cm.how.join(', '), () => openCm(cm.name)]))) }),
      ringButton({ icon: 'copy', label: 'Copy name', testId: 'ring-copy', angle: -20, dist, cx, cy, onAct: () => copyText(w.name) }));
    for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'click']) ring.addEventListener(ev, (e) => e.stopPropagation());
    return ring;
  }
  const selectedNodeId = () => new URLSearchParams(location.search).get('selectId') || '';
  // The ring lives at the end of the graph group (above every node and label) and copies
  // its node's transform, so neighbours can't cover it and it follows drags and zoom.
  function placeRing(ring) {
    const g = realNodes().find((x) => x.getAttribute('data-id') === ring.dataset.node);
    const host = ring.parentNode;
    if (!g || !host) return false;
    const a = host.getCTM(), b = g.getCTM();
    if (!a || !b) return false;
    const m = a.inverse().multiply(b);
    const want = `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => +v.toFixed(3)).join(' ')})`;
    if (ring.getAttribute('transform') !== want) ring.setAttribute('transform', want);
    return true;
  }
  // If part of the ring is off the visible graph (or under the side panel), pan the graph
  // just enough to show it. Re-checked whenever the side panel's edge moves (it slides in
  // after the selection), never on later user pans.
  function fitRing(ring, g) {
    const pane = document.querySelector('[data-test="topology-sidepane"]');
    const svg = ring.ownerSVGElement; const m = topoModel(g);
    if (!pane || !svg || !m) return;
    const vr = svg.getBoundingClientRect(), pr = pane.getBoundingClientRect(), rb = ring.getBoundingClientRect();
    if (!pr.width || !rb.width) return;
    const sig = `${Math.round(pr.left)}|${Math.round(vr.right)}`;
    if (ring.__fitSig === sig) return;
    ring.__fitSig = sig;
    const PAD = 12;
    const left = vr.left + PAD, top = vr.top + PAD, bottom = vr.bottom - PAD;
    const right = (pr.left > vr.left + 100 && pr.left < vr.right ? pr.left : vr.right) - PAD;
    let dx = 0, dy = 0;
    if (rb.right > right) dx = right - rb.right; else if (rb.left < left) dx = left - rb.left;
    if (rb.top < top) dy = top - rb.top; else if (rb.bottom > bottom) dy = bottom - rb.bottom;
    if (!dx && !dy) return;
    const graph = m.getGraph(); const pos = graph.getPosition();
    graph.setPosition(new pos.constructor(pos.x + dx, pos.y + dy));
  }
  function decorateRing() {
    const id = /\/topology\//.test(location.pathname) && S.radialMenu !== false && !topoDragging ? selectedNodeId() : '';
    if (id !== ringDismissed) ringDismissed = ''; // a new selection re-opens the ring
    let keep = null;
    if (id && id !== ringDismissed) {
      const g = realNodes().find((x) => x.getAttribute('data-id') === id && x.getAttribute('data-type') === 'workload');
      const host = g && (g.closest('g[data-kind="graph"]') || g.parentNode.parentNode);
      if (g && host) {
        keep = host.querySelector(`:scope > .qol-ring[data-node="${CSS.escape(id)}"]`);
        const sig = podShape();
        if (keep && keep.dataset.shape !== sig) { keep.remove(); keep = null; }
        if (!keep) {
          const info = nodeWorkload(g);
          if (info) {
            keep = buildRing(g, info); keep.dataset.shape = sig; keep.dataset.node = id;
            host.append(keep); sizeRingCaptions(keep);
            const ring = keep; // the side panel slides in after selecting: check again once it has
            for (const ms of [350, 800]) setTimeout(() => { if (ring.isConnected) { placeRing(ring); fitRing(ring, g); } }, ms);
          }
        } else if (host.lastElementChild !== keep) host.append(keep); // stay on top
        if (keep) { placeRing(keep); fitRing(keep, g); }
      }
    }
    for (const r of document.querySelectorAll('.qol-ring')) if (r !== keep) r.remove();
    if (!keep) closePopover();
  }
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.querySelector('.qol-ring') || document.querySelector('.qol-pop, .qol-modal-back')) return;
    ringDismissed = selectedNodeId(); decorateRing();
  });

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
    const P = graph.getPosition().constructor;
    let s = graph.getScale();
    if (s < 0.75) { s = 1; graph.setScale(1); }
    const b = m.getBounds();
    const tx = dims.width / 2 - (b.x + b.width / 2) * s, ty = dims.height / 2 - (b.y + b.height / 2) * s;
    const from = graph.getPosition(); const fx = from.x, fy = from.y;
    cancelAnimationFrame(centerAnim);
    if (reduceMotion() || Math.hypot(tx - fx, ty - fy) < 2) return graph.setPosition(new P(tx, ty));
    const t0 = performance.now(), dur = 200, ease = (x) => 1 - Math.pow(1 - x, 3);
    const step = (now) => { const k = ease(Math.min(1, (now - t0) / dur)); graph.setPosition(new P(fx + (tx - fx) * k, fy + (ty - fy) * k)); if (k < 1) centerAnim = requestAnimationFrame(step); };
    centerAnim = requestAnimationFrame(step);
  }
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
    topoSearch.active = true;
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
      if (!still && topoSearch.active) { topoSearch.active = false; paintTopoMatches(); }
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
      topoSelect(); clearTopoInput(input); input.blur(); return;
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
    runTopoSearch('');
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
  function separateTopologyNodes() {
    if (topoDragging || !/\/topology\//.test(location.pathname)) return;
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
      applyPodCounts();
      decorateRing();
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
    const ring = document.querySelector('.qol-ring');
    if (ring) { placeRing(ring); mo.takeRecords(); }
    if (document.documentElement.classList.contains('qol-topology') && muts.some(topoTouched)) {
      try { fixTopologyLabels(); applyNodeShapes(); applyPodCounts(); if (document.querySelector('.qol-ring')) decorateRing(); } catch (e) { console.warn('[ocp-qol]', e); }
      mo.takeRecords();
    }
    for (const m of muts) {
      const tgt = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (tgt && tgt.closest && tgt.closest('.qol-hotbar, .qol-logs, .qol-find, .qol-toasts, .qol-modal-back, .qol-topo, .qol-ring, .qol-pop, .qol-topo-search, .qol-cmed, .qol-lmodal')) continue;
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
