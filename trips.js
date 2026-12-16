/* Рейси: список збережених рейсів (IndexedDB) + PWA. Підключається до index.html одним рядком. */
(function () {
  'use strict';
  const DB_NAME = 'tripnotes_db', STORE = 'trips', CUR_KEY = 'tripnotes_current_trip';
  let db = null, curId = localStorage.getItem(CUR_KEY) || null, curCreated = Date.now();
  let saveTimer = null, query = '', sortMode = 'dep_desc';
  const $ = id => document.getElementById(id);
  const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

  /* ---------- IndexedDB ---------- */
  function openDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function tx(mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  const getAll = () => tx('readonly', s => s.getAll());
  const getOne = id => tx('readonly', s => s.get(id));
  const put = t => tx('readwrite', s => s.put(t));
  const del = id => tx('readwrite', s => s.delete(id));

  /* ---------- Поточний рейс ---------- */
  function readCurrent() {
    return {
      title: $('noteTitle').value,
      departure: $('departureDate').value,
      vehicle: $('vehicleNumber').value,
      arrival: $('arrivalDate').value,
      note: $('noteInput').value,
      received: { ...state.receivedCash }
    };
  }
  async function saveCurrent() {
    if (!db || !curId) return;
    await put({ id: curId, ...readCurrent(), createdAt: curCreated, updatedAt: Date.now() });
  }
  function applyTrip(t) {
    curId = t.id; curCreated = t.createdAt || Date.now();
    localStorage.setItem(CUR_KEY, curId);
    $('noteTitle').value = t.title || '';
    $('departureDate').value = t.departure || '';
    $('vehicleNumber').value = t.vehicle || '';
    $('arrivalDate').value = t.arrival || '';
    $('noteInput').value = t.note || '';
    state.receivedCash = { EUR: '', PLN: '', UAH: '', USD: '', ...(t.received || {}) };
    CASH_CURRENCIES.forEach(c => { $('receivedInput-' + c.code).value = state.receivedCash[c.code] || ''; });
    clearFilter();
    processNote();
  }
  async function openTrip(id) {
    await saveCurrent();
    const t = await getOne(id);
    if (t) applyTrip(t);
    hideList();
    window.scrollTo(0, 0);
  }
  async function newTrip() {
    await saveCurrent();
    const t = { id: 't' + Date.now(), title: 'Рейс', departure: today(), vehicle: '', arrival: '', note: '', received: {}, createdAt: Date.now(), updatedAt: Date.now() };
    await put(t); applyTrip(t); hideList();
    $('vehicleNumber').focus();
  }
  async function duplicateTrip(id) {
    await saveCurrent();
    const t = await getOne(id); if (!t) return;
    await put({ ...t, id: 't' + Date.now(), title: (t.title || 'Рейс') + ' (копія)', createdAt: Date.now(), updatedAt: Date.now() });
    renderList();
  }
  async function deleteTrip(id) {
    if (!confirm('Видалити цей рейс назавжди?')) return;
    await del(id);
    if (id === curId) {
      const rest = await getAll();
      if (rest.length) applyTrip(rest[0]); else { curId = null; await newTrip(); return; }
    }
    renderList();
  }

  /* ---------- Резервна копія ---------- */
  async function exportAll() {
    await saveCurrent();
    const data = JSON.stringify({ app: 'tripnotes', v: 1, trips: await getAll() });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = `reysy_backup_${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('Резервну копію збережено');
  }
  function importAll(file) {
    const r = new FileReader();
    r.onload = async () => {
      try {
        const d = JSON.parse(r.result);
        const list = Array.isArray(d) ? d : d.trips;
        if (!Array.isArray(list)) throw 0;
        for (const t of list) if (t && t.id) await put(t);
        showToast(`Імпортовано рейсів: ${list.length}`);
        renderList();
      } catch (e) { showToast('Невірний файл копії'); }
    };
    r.readAsText(file);
  }

  /* ---------- Екран списку ---------- */
  function summarize(t) {
    const spent = {};
    parseNoteText(t.note || '').forEach(e => { spent[e.currency] = (spent[e.currency] || 0) + e.amount; });
    const out = [];
    CASH_CURRENCIES.forEach(c => {
      const r = parseReceivedExpression((t.received || {})[c.code]);
      const s = spent[c.code] || 0;
      if (!r && !s) return;
      const rem = r - s;
      out.push(`<span class="tp-chip ${rem < 0 ? 'neg' : rem > 0 ? 'pos' : ''}">${formatCurrencyAmount(s, c.code)} · зал. ${formatCurrencyAmount(rem, c.code)}</span>`);
    });
    if (spent.NONE) out.push(`<span class="tp-chip">${formatNumber(spent.NONE)} без валюти</span>`);
    return out.join('') || '<span class="tp-chip">порожньо</span>';
  }

  async function renderList() {
    const box = $('tpList'); if (!box) return;
    let all = await getAll();
    const q = query.trim().toLowerCase();
    if (q) all = all.filter(t => [t.vehicle, t.title, formatDisplayDate(t.departure), formatDisplayDate(t.arrival)].join(' ').toLowerCase().includes(q));
    const dep = t => t.departure || '';
    const sorters = {
      dep_desc: (a, b) => dep(b).localeCompare(dep(a)) || b.updatedAt - a.updatedAt,
      dep_asc: (a, b) => dep(a).localeCompare(dep(b)),
      veh: (a, b) => (a.vehicle || '').localeCompare(b.vehicle || '') || dep(b).localeCompare(dep(a))
    };
    all.sort(sorters[sortMode]);
    $('tpCount').textContent = `${all.length} ${all.length === 1 ? 'рейс' : 'рейсів'}`;
    if (!all.length) { box.innerHTML = '<div class="tp-empty">Рейсів не знайдено</div>'; return; }
    box.innerHTML = all.map(t => `
      <div class="tp-card ${t.id === curId ? 'cur' : ''}" data-id="${t.id}" data-act="open">
        <div class="tp-row">
          <span class="tp-veh">${escapeHtml(t.vehicle || 'Без номера')}</span>
          <span class="tp-dates">${formatDisplayDate(t.departure) || '—'} → ${formatDisplayDate(t.arrival) || '—'}</span>
        </div>
        <div class="tp-title">${escapeHtml(t.title || '')}</div>
        <div class="tp-chips">${summarize(t)}</div>
        <div class="tp-actions">
          <button type="button" data-act="dup" data-id="${t.id}">Дублювати</button>
          <button type="button" data-act="del" data-id="${t.id}" class="danger">Видалити</button>
        </div>
      </div>`).join('');
  }
  function showList() { renderList(); $('tripsScreen').classList.add('open'); }
  function hideList() { $('tripsScreen').classList.remove('open'); }

  function buildUi() {
    const st = document.createElement('style');
    st.textContent = `
      #tripsScreen{position:fixed;inset:0;z-index:40;background:var(--bg-page);overflow-y:auto;display:none;padding:12px 12px 48px}
      #tripsScreen.open{display:block}
      .tp-wrap{max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
      .tp-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .tp-head h1{margin:0;font-size:20px;font-weight:800}
      .tp-tools{display:flex;gap:6px;flex-wrap:wrap}
      .tp-search{display:flex;gap:6px}
      .tp-search input,.tp-search select{height:40px;border-radius:12px;border:1px solid var(--border-strong);background:var(--bg-input);padding:0 12px;font-size:14px;color:var(--text-main);outline:none}
      .tp-search input{flex:1;min-width:0}
      .tp-count{font-size:12px;color:var(--text-muted)}
      .tp-card{background:var(--bg-card);border:1px solid var(--border-color);border-radius:var(--radius-lg);padding:12px;box-shadow:var(--shadow-sm);display:flex;flex-direction:column;gap:6px;cursor:pointer}
      .tp-card.cur{border-color:var(--accent)}
      .tp-row{display:flex;justify-content:space-between;align-items:center;gap:8px}
      .tp-veh{font-family:var(--font-mono);font-weight:800;font-size:15px;letter-spacing:.04em}
      .tp-dates{font-size:12px;color:var(--text-secondary);font-weight:600}
      .tp-title{font-size:13px;color:var(--text-muted)}
      .tp-chips{display:flex;flex-wrap:wrap;gap:6px}
      .tp-chip{font-family:var(--font-mono);font-size:11.5px;font-weight:700;padding:3px 8px;border-radius:8px;background:var(--bg-pill);color:var(--text-secondary)}
      .tp-chip.pos{background:#ecfdf5;color:#047857}.tp-chip.neg{background:#fef2f2;color:#b91c1c}
      html.dark .tp-chip.pos{background:rgba(6,78,59,.45);color:#6ee7b7}html.dark .tp-chip.neg{background:rgba(127,29,29,.45);color:#fca5a5}
      .tp-actions{display:flex;gap:8px;justify-content:flex-end}
      .tp-actions button{font-size:12px;font-weight:600;padding:5px 10px;border-radius:9px;background:var(--bg-pill);color:var(--text-secondary)}
      .tp-actions button.danger{color:#dc2626}
      .tp-empty{text-align:center;color:var(--text-muted);padding:30px 0;font-size:13px}
      .tp-new{background:var(--accent);color:#fff;font-weight:700;font-size:13px;padding:0 14px;height:38px;border-radius:12px}`;
    document.head.appendChild(st);

    const s = document.createElement('div');
    s.id = 'tripsScreen';
    s.innerHTML = `<div class="tp-wrap">
      <div class="tp-head"><h1>Рейси</h1>
        <div class="tp-tools">
          <button type="button" class="icon-btn" id="tpExport" title="Резервна копія">⬇</button>
          <button type="button" class="icon-btn" id="tpImport" title="Імпорт">⬆</button>
          <button type="button" class="tp-new" id="tpNew">+ Новий рейс</button>
        </div></div>
      <div class="tp-search">
        <input id="tpSearch" type="search" placeholder="Пошук: номер авто, дата, назва">
        <select id="tpSort"><option value="dep_desc">Виїзд ↓</option><option value="dep_asc">Виїзд ↑</option><option value="veh">Авто</option></select>
      </div>
      <div class="tp-count" id="tpCount"></div>
      <div id="tpList" style="display:flex;flex-direction:column;gap:10px"></div>
      <button type="button" class="btn-secondary" id="tpClose">← Повернутися до рейсу</button>
      <input type="file" id="tpFile" accept="application/json,.json" class="hidden">
    </div>`;
    document.body.appendChild(s);

    $('tpNew').onclick = newTrip;
    $('tpExport').onclick = exportAll;
    $('tpImport').onclick = () => $('tpFile').click();
    $('tpFile').onchange = e => { if (e.target.files[0]) importAll(e.target.files[0]); e.target.value = ''; };
    $('tpClose').onclick = hideList;
    $('tpSearch').oninput = e => { query = e.target.value; renderList(); };
    $('tpSort').onchange = e => { sortMode = e.target.value; renderList(); };
    $('tpList').onclick = e => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const id = btn.dataset.id || btn.closest('[data-id]').dataset.id;
      if (btn.dataset.act === 'dup') { e.stopPropagation(); duplicateTrip(id); }
      else if (btn.dataset.act === 'del') { e.stopPropagation(); deleteTrip(id); }
      else openTrip(id);
    };

    const b = document.createElement('button');
    b.type = 'button'; b.className = 'icon-btn'; b.title = 'Усі рейси';
    b.innerHTML = '☰<span class="icon-btn-label">Рейси</span>';
    b.onclick = async () => { await saveCurrent(); showList(); };
    document.querySelector('.toolbar-actions').prepend(b);
  }

  /* ---------- Старт ---------- */
  async function init() {
    db = await openDb();
    const orig = window.persistAllState;
    window.persistAllState = function () {
      orig.apply(this, arguments);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveCurrent, 300);
    };
    const all = await getAll();
    if (!all.length) {
      curId = 't' + Date.now(); curCreated = Date.now();
      localStorage.setItem(CUR_KEY, curId);
      await saveCurrent();
    } else {
      applyTrip(all.find(t => t.id === curId) || all.sort((a, b) => (b.departure || '').localeCompare(a.departure || ''))[0]);
    }
    buildUi();
    showList();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }

  /* ---------- PWA ---------- */
  const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.json'; document.head.appendChild(l);
  const m = document.createElement('meta'); m.name = 'theme-color'; m.content = '#f97316'; document.head.appendChild(m);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();
