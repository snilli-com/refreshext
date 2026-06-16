// Tab Refresher — overlay + refresh timer.
//
// Injected onto the page every time it loads. It reads the schedule from
// chrome.storage.session, draws a draggable tag in the top-right corner, counts
// down, and reloads the page when the timer hits zero. Because the reload wipes
// this script, the service worker re-injects it on the next load and we pick the
// countdown back up from storage.

(() => {
  const HOST_ID = '__tab_refresher_overlay_host__';

  // Guard against double-injection within the same document load.
  if (window.__tabRefresherActive || document.getElementById(HOST_ID)) return;
  window.__tabRefresherActive = true;

  const INTERVALS = [1, 5, 8, 10, 15, 20];
  const keyFor = (id) => 'tab_' + id;

  const CSS = `
    .wrap {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      font-size: 12px;
      line-height: 1.3;
      color: #fff;
      background: rgba(20, 20, 22, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 8px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
      width: max-content;
      user-select: none;
      overflow: hidden;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 5px 8px;
      cursor: move;
      background: rgba(255, 255, 255, 0.06);
    }
    .title { font-weight: 600; letter-spacing: 0.02em; }
    .close {
      cursor: pointer;
      border: none;
      background: transparent;
      color: #fff;
      font-size: 15px;
      line-height: 1;
      padding: 0 4px;
      border-radius: 4px;
    }
    .close:hover { background: rgba(255, 255, 255, 0.18); }
    .body {
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .line { display: flex; align-items: center; }
    select {
      font: inherit;
      color: #111;
      background: #fff;
      border: 1px solid #ccc;
      border-radius: 4px;
      padding: 1px 4px;
      margin: 0 2px;
    }
    .count { font-variant-numeric: tabular-nums; opacity: 0.95; }
  `;

  let tabId = null;
  let state = null; // { active, intervalMinutes, nextRefreshAt, pos }
  let tickTimer = null;
  let host = null;
  let selectEl = null;
  let countdownEl = null;
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  async function saveState() {
    try {
      await chrome.storage.session.set({ [keyFor(tabId)]: state });
    } catch (e) {
      /* ignore */
    }
  }

  function fmt(ms) {
    if (ms < 0) ms = 0;
    const total = Math.round(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + 'm' + String(s).padStart(2, '0') + 's';
  }

  function setPos(left, top) {
    host.style.setProperty('left', left + 'px', 'important');
    host.style.setProperty('top', top + 'px', 'important');
    host.style.setProperty('right', 'auto', 'important');
  }

  function onMouseMove(e) {
    if (!dragging) return;
    setPos(e.clientX - dragOffX, e.clientY - dragOffY);
  }

  async function onMouseUp() {
    if (!dragging) return;
    dragging = false;
    const r = host.getBoundingClientRect();
    state.pos = { left: r.left, top: r.top };
    await saveState();
  }

  function teardown() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = null;
    window.__tabRefresherActive = false;
  }

  async function doRefresh() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    // Schedule the next refresh for *after* this reload, then reload.
    state.nextRefreshAt = Date.now() + state.intervalMinutes * 60000;
    await saveState();
    location.reload();
  }

  function tick() {
    if (!state || !state.active) return;
    const remaining = state.nextRefreshAt - Date.now();
    if (countdownEl) countdownEl.textContent = 'Refreshing in ' + fmt(remaining);
    if (remaining <= 0) doRefresh();
  }

  function buildOverlay() {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'all: initial !important; position: fixed !important; ' +
      'z-index: 2147483647 !important; display: block !important;';
    if (state.pos) {
      setPos(state.pos.left, state.pos.top);
    } else {
      host.style.setProperty('top', '12px', 'important');
      host.style.setProperty('right', '12px', 'important');
    }

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const wrap = document.createElement('div');
    wrap.className = 'wrap';

    const header = document.createElement('div');
    header.className = 'header';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = 'Auto-refresh';
    const close = document.createElement('button');
    close.className = 'close';
    close.type = 'button';
    close.textContent = '×';
    close.title = 'Stop auto-refresh';
    header.appendChild(title);
    header.appendChild(close);

    const body = document.createElement('div');
    body.className = 'body';

    const line1 = document.createElement('div');
    line1.className = 'line';
    line1.append('Refresh every');
    selectEl = document.createElement('select');
    for (const v of INTERVALS) {
      const opt = document.createElement('option');
      opt.value = String(v);
      opt.textContent = String(v);
      if (v === state.intervalMinutes) opt.selected = true;
      selectEl.appendChild(opt);
    }
    line1.appendChild(selectEl);
    line1.append('minutes');

    countdownEl = document.createElement('div');
    countdownEl.className = 'line count';
    countdownEl.textContent = 'Refreshing in ' + fmt(state.nextRefreshAt - Date.now());

    body.appendChild(line1);
    body.appendChild(countdownEl);
    wrap.appendChild(header);
    wrap.appendChild(body);
    shadow.appendChild(wrap);
    (document.body || document.documentElement).appendChild(host);

    close.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await chrome.storage.session.remove(keyFor(tabId));
      } catch (e2) {
        /* ignore */
      }
      teardown();
    });

    selectEl.addEventListener('change', async () => {
      state.intervalMinutes = parseInt(selectEl.value, 10);
      state.nextRefreshAt = Date.now() + state.intervalMinutes * 60000;
      await saveState();
      tick();
    });

    header.addEventListener('mousedown', (e) => {
      if (e.target === close) return;
      dragging = true;
      const r = host.getBoundingClientRect();
      dragOffX = e.clientX - r.left;
      dragOffY = e.clientY - r.top;
      e.preventDefault();
    });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  // Toolbar button toggled us off.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'stop') teardown();
  });

  async function init() {
    let resp = null;
    try {
      resp = await chrome.runtime.sendMessage({ type: 'init' });
    } catch (e) {
      /* service worker unavailable */
    }
    if (!resp || !resp.state || !resp.state.active) {
      teardown();
      return;
    }
    tabId = resp.tabId;
    state = resp.state;
    buildOverlay();
    tick();
    tickTimer = setInterval(tick, 1000);
  }

  init();
})();
