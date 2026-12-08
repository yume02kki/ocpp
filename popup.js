const OPTIONS = [
  ['fullNames', 'Full names, never truncated', 'Removes ellipsis truncation on resource names, menus, breadcrumbs, dropdowns and topology labels.', true],
  ['singleLineNames', 'One line per name in tables', 'Keeps each name on a single line; columns widen to fit.', false],
  ['findOverlay', 'Ctrl+F search', 'Lists: finds across all rows (lists are virtualized). Topology: jumps into "Find by name". Press Ctrl+F twice for native find.', true],
  ['selection', 'Pod selection + hotbar', 'Checkboxes on pod rows; hotbar to restart, scale, delete, stream logs.', true],
  ['bigPodCount', 'Pod count as one big number', 'Topology, with Display options → Pod count on: the node shows just the number, large, instead of "3 pods" / "Scaled to 0".', true],
  ['groupColors', 'Color application groups', 'Each application group and Helm release gets its own pastel color, picked from its name so it stays the same everywhere. Click a group in topology to recolor it.', true],
  ['history', 'Session history with undo / redo', 'Every change made through the extension is listed (this tab); undo puts back what was there. U / ⇧U in topology, Ctrl+Z / Ctrl+Shift+Z anywhere.', true],
  ['vimKeys', 'Single-key shortcuts in topology', 'H / L (← →) move between nodes (with Shift / Ctrl: add to the selection), K / J (↑ ↓) pods ±1, U / ⇧U undo / redo, R restart, E edit pod count, T turn off/on, C ConfigMap; / search.', true],
  ['highlightRows', 'Highlight unhealthy pods', 'Tints CrashLoopBackOff / error rows red, pending rows amber, restarts in red.', true],
  ['copyButtons', 'Copy-name buttons', 'Adds ⧉ next to names in lists and page titles.', true],
];
const SHAPES = [
  ['circle', 'Circle', '<circle cx="12" cy="12" r="9"/>'],
  ['hexagon', 'Hexagon', '<polygon points="22,12 17,20.66 7,20.66 2,12 7,3.34 17,3.34" stroke-linejoin="round"/>'],
  ['square', 'Square', '<rect x="3" y="3" width="18" height="18" rx="3.6"/>'],
];
const defaults = { ...Object.fromEntries(OPTIONS.map(([k, , , d]) => [k, d])), podShape: 'circle', groupHues: {} };
const box = document.getElementById('opts');
const shapes = document.getElementById('shapes');
chrome.storage.local.get(defaults).then((s) => {
  for (const [key, label, help] of OPTIONS) {
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!s[key], id: key });
    input.addEventListener('change', () => chrome.storage.local.set({ [key]: input.checked }));
    const lab = document.createElement('label');
    const text = document.createElement('span');
    text.append(label, Object.assign(document.createElement('small'), { textContent: help }));
    lab.append(input, text);
    box.append(lab);
  }
  for (const [value, label, svg] of SHAPES) {
    const lab = document.createElement('label');
    lab.className = 'shape';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'podShape', value, checked: s.podShape === value });
    input.addEventListener('change', () => input.checked && chrome.storage.local.set({ podShape: value }));
    const pic = document.createElement('span');
    pic.className = 'shape__pic';
    pic.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`; // static markup from SHAPES above
    lab.append(input, pic, label);
    shapes.append(lab);
  }
  renderHues(s.groupHues || {});
});
// Groups recolored in topology (saved by name). Each can be reset to its automatic color.
const hues = document.getElementById('hues');
function renderHues(map) {
  hues.replaceChildren();
  const names = Object.keys(map).sort();
  document.getElementById('hues-head').hidden = !names.length;
  for (const name of names) {
    const row = document.createElement('div');
    row.className = 'hue';
    const sw = document.createElement('span');
    sw.className = 'hue__sw';
    sw.style.setProperty('--h', map[name]);
    const label = name.startsWith('helm:') ? `${name.slice(5)} (Helm)` : name;
    const nm = Object.assign(document.createElement('span'), { className: 'hue__name', textContent: label, title: label });
    const reset = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reset', title: `Back to the automatic color for ${name}` });
    reset.addEventListener('click', () => chrome.storage.local.get({ groupHues: {} }).then(({ groupHues }) => {
      delete groupHues[name];
      chrome.storage.local.set({ groupHues });
    }));
    row.append(sw, nm, reset);
    hues.append(row);
  }
}
chrome.storage.onChanged.addListener((ch) => { if (ch.groupHues) renderHues(ch.groupHues.newValue || {}); });
