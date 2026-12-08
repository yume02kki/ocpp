// Content script: detects an OpenShift console page, then injects the page-context
// script (page.js) and stylesheet so they share the console's origin, cookies and
// CSRF token. Settings from the popup are forwarded as a JSON string event.
(() => {
  'use strict';
  // Content scripts run in an isolated world where the page's window.SERVER_FLAGS is not
  // visible, so recognise the console by its markup: #app plus the inline SERVER_FLAGS script.
  const isConsole = !!document.querySelector('#app') && /SERVER_FLAGS/.test(document.head ? document.head.innerHTML : '');
  if (!isConsole || document.documentElement.dataset.ocpQol) return;
  document.documentElement.dataset.ocpQol = 'loading';

  const DEFAULTS = {
    fullNames: true,
    singleLineNames: false,
    findOverlay: true,
    highlightRows: true,
    copyButtons: true,
    selection: true,
    podShape: 'circle',
    bigPodCount: true,
    groupColors: true,
    vimKeys: true,
    history: true,
    groupHues: {},
  };

  const send = (settings) =>
    document.dispatchEvent(new CustomEvent('ocp-qol-settings', { detail: JSON.stringify(settings) }));

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = chrome.runtime.getURL('page.css');
  document.head.appendChild(css);

  chrome.storage.local.get(DEFAULTS).then((settings) => {
    document.documentElement.dataset.ocpQolSettings = JSON.stringify(settings);
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL('page.js');
    s.onload = () => s.remove();
    (document.head || document.documentElement).appendChild(s);
  });

  // Recolouring a group in the side panel: page.js asks us to save it. Only the group-hue
  // map is accepted, and only sane values (group name -> hue 0..359).
  document.addEventListener('ocp-qol-save', (e) => {
    let v; try { v = JSON.parse(e.detail); } catch (err) { return; }
    const src = v && v.groupHues; if (!src || typeof src !== 'object') return;
    const clean = {};
    for (const [k, h] of Object.entries(src).slice(0, 1000))
      if (typeof k === 'string' && k.length <= 253 && Number.isFinite(h)) clean[k] = Math.round(((h % 360) + 360) % 360);
    chrome.storage.local.set({ groupHues: clean });
  });

  chrome.storage.onChanged.addListener(() => chrome.storage.local.get(DEFAULTS).then(send));
})();
