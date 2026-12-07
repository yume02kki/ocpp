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
    radialMenu: true,
    podShape: 'circle',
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

  chrome.storage.onChanged.addListener(() => chrome.storage.local.get(DEFAULTS).then(send));
})();
