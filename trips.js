/* Рейси: список збережених рейсів (IndexedDB) + PWA. Підключається до index.html одним рядком. */
(function () {
  'use strict';
  const DB_NAME = 'tripnotes_db', STORE = 'trips', CUR_KEY = 'tripnotes_current_trip';
  let db = null, curId = localStorage.getItem(CUR_KEY) || null, curCreated = Date.now();
  let saveTimer = null, query = '', sortMode = 'dep_desc';
  const $ = id => document.getElementById(id);
  const TYPES = ['firm', 'contract', 'proxy'];
  const TYPE_LABELS = { firm: 'Фірма', contract: 'Договір', proxy: 'Доручення' };
  const newPortRow = cur => ({ brand: '', vin: '', sum: '', client: '', type: '', cur: cur || 'EUR' });
  const emptyPorts = () => [newPortRow()];
  const portEmpty = r => !(r && (r.brand || r.vin || r.sum || r.client));
  let ports = emptyPorts();
  function normPorts(p) {
    const e = Array.isArray(p) ? p.map(r => ({ ...newPortRow(), ...(r || {}) })) : [];
    e.forEach(r => { if (!TYPES.includes(r.type)) r.type = ''; });
    while (e.length > 1 && portEmpty(e[e.length - 1])) e.pop();
    return e.length ? e : emptyPorts();
  }
  const numOf = s => { const v = parseFloat(String(s || '').replace(/\s/g, '').replace(',', '.')); return isNaN(v) ? 0 : v; };
  const CUR_ORDER = ['EUR', 'PLN', 'UAH', 'USD'];
  const curKeys = o => CUR_ORDER.filter(c => o[c]);
  function portsSummary(p) {
    let n = 0; const byCur = {};
    (p || []).forEach(r => {
      if (!r) return;
      if (!portEmpty(r)) n++;
      const v = numOf(r.sum);
      if (!(v > 0)) return;
      const c = r.cur || 'EUR';
      (byCur[c] || (byCur[c] = { total: 0 })).total += v;
    });
    return { n, byCur };
  }
  /* ---------- Фінанси рейсу: зарплата, збитки, дохід ---------- */
  const round2 = v => Math.round(v * 100) / 100;
  const newLoss = cur => ({ desc: '', sum: '', cur: cur || 'EUR' });
  const lossEmpty = r => !(r && (r.desc || r.sum));
  const emptyFin = () => ({ salary: { sum: '', cur: 'EUR' }, losses: [newLoss()] });
  let fin = emptyFin();
  function normFin(f) {
    const e = emptyFin();
    if (f && f.salary) e.salary = { sum: f.salary.sum || '', cur: CUR_ORDER.includes(f.salary.cur) ? f.salary.cur : 'EUR' };
    if (f && Array.isArray(f.losses)) {
      const l = f.losses.map(r => ({ ...newLoss(), ...(r || {}) }));
      l.forEach(r => { if (!CUR_ORDER.includes(r.cur)) r.cur = 'EUR'; });
      while (l.length > 1 && lossEmpty(l[l.length - 1])) l.pop();
      if (l.length) e.losses = l;
    }
    return e;
  }
  function finSummary(f) {
    const by = {};
    const get = c => by[c] || (by[c] = { sal: 0, loss: 0, net: 0 });
    if (f && f.salary) { const v = numOf(f.salary.sum); if (v > 0) get(f.salary.cur || 'EUR').sal += v; }
    ((f && f.losses) || []).forEach(r => { const v = numOf(r && r.sum); if (v > 0) get(r.cur || 'EUR').loss += v; });
    Object.keys(by).forEach(c => { const b = by[c]; b.sal = round2(b.sal); b.loss = round2(b.loss); b.net = round2(b.sal - b.loss); });
    return { byCur: by };
  }
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveCurrent, 300); }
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
      received: { ...state.receivedCash },
      ports: ports.map(r => ({ ...r })),
      fin: JSON.parse(JSON.stringify(fin))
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
    ports = normPorts(t.ports); fillPorts();
    fin = normFin(t.fin); fillFin();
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
    const ps = portsSummary(t.ports);
    if (ps.n) out.push(`<span class="tp-chip">Портові: ${ps.n}${curKeys(ps.byCur).map(c => ' · ' + formatCurrencyAmount(ps.byCur[c].total, c)).join('')}</span>`);
    const fs = finSummary(t.fin);
    curKeys(fs.byCur).forEach(c => {
      const b = fs.byCur[c];
      if (b.loss) out.push(`<span class="tp-chip neg">Збитки ${formatCurrencyAmount(b.loss, c)}</span>`);
      if (b.sal || b.loss) out.push(`<span class="tp-chip ${b.net < 0 ? 'neg' : 'pos'}">Дохід ${formatCurrencyAmount(b.net, c)}</span>`);
    });
    return out.join('') || '<span class="tp-chip">порожньо</span>';
  }

  async function renderList() {
    const box = $('tpList'); if (!box) return;
    let all = await getAll();
    refreshYears(all);
    all = all.filter(inPeriod);
    const q = query.trim().toLowerCase();
    if (q) all = all.filter(t => [t.vehicle, t.title, formatDisplayDate(t.departure), formatDisplayDate(t.arrival), (t.ports || []).map(r => [r.brand, r.vin, r.client].join(' ')).join(' ')].join(' ').toLowerCase().includes(q));
    const dep = t => t.departure || '';
    const sorters = {
      dep_desc: (a, b) => dep(b).localeCompare(dep(a)) || b.updatedAt - a.updatedAt,
      dep_asc: (a, b) => dep(a).localeCompare(dep(b)),
      veh: (a, b) => (a.vehicle || '').localeCompare(b.vehicle || '') || dep(b).localeCompare(dep(a))
    };
    all.sort(sorters[sortMode]);
    renderFinPin(all);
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
      .fn-pin{position:sticky;top:0;z-index:5;background:var(--bg-card);border:1px solid var(--accent);border-radius:var(--radius-lg);padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:0 8px 14px -10px rgba(0,0,0,.6)}
      .fn-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:var(--accent)}
      .fn-top small{font-size:11px;font-weight:600;color:var(--text-muted);text-transform:none;letter-spacing:0;white-space:nowrap}
      .fn-sel{display:grid;grid-template-columns:1fr 1.3fr;gap:6px}
      .fn-sel select{height:38px;border-radius:11px;border:1px solid var(--border-strong);background:var(--bg-input);padding:0 10px;font-size:14px;color:var(--text-main);outline:none;min-width:0}
      .fn-hd,.fn-line{display:grid;grid-template-columns:42px 1fr 1fr 1fr;gap:6px;align-items:baseline}
      .fn-hd{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)}
      .fn-line{padding:6px 0;border-top:1px solid var(--border-color);font-family:var(--font-mono);font-size:13px}
      .fn-line b{font-weight:700}.fn-cur{font-size:11px;font-weight:800;color:var(--text-secondary)}
      .fn-line .pos{color:#047857}.fn-line .neg{color:#b91c1c}
      html.dark .fn-line .pos{color:#6ee7b7}html.dark .fn-line .neg{color:#fca5a5}
      .fn-none{font-size:12px;color:var(--text-muted);padding:4px 0}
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
      <div class="fn-pin" id="fnPin">
        <div class="fn-top"><span>Фінанси за період · за датою приїзду</span><small id="fnNote"></small></div>
        <div class="fn-sel"><select id="fnYear"></select><select id="fnMonth"><option value="all">Усі місяці</option>${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select></div>
        <div id="fnStats"></div>
      </div>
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
    $('fnYear').onchange = e => { fYear = e.target.value; renderList(); };
    $('fnMonth').onchange = e => { fMonth = e.target.value; renderList(); };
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

  /* ---------- Вкладка «Портові» ---------- */
  function fillPorts() {
    const card = $('portsCard'); if (!card) return;
    $('ptRows').innerHTML = ports.map((r, i) => `<div class="pt-row" data-i="${i}">
        <div class="pt-n"><span>${i + 1}</span><button type="button" class="pt-del" data-del="${i}" aria-label="Видалити рядок">✕</button></div>
        <input class="pt-in" data-f="brand" placeholder="Марка" autocomplete="off">
        <input class="pt-in mono" data-f="vin" placeholder="VIN (4–6 ост.)" maxlength="17" autocomplete="off" spellcheck="false">
        <input class="pt-in mono" data-f="sum" placeholder="Сума" inputmode="decimal" autocomplete="off">
        <input class="pt-in" data-f="client" placeholder="Клієнт" autocomplete="off">
        <select class="pt-in" data-f="cur"><option value="EUR">€</option><option value="PLN">zł</option><option value="UAH">₴</option><option value="USD">$</option></select>
        <select class="pt-in" data-f="type"><option value="">—</option><option value="firm">Фірма</option><option value="contract">Договір</option><option value="proxy">Доручення</option></select></div>`).join('');
    card.querySelectorAll('.pt-row').forEach(row => {
      const r = ports[+row.dataset.i];
      row.querySelectorAll('[data-f]').forEach(el => { el.value = r[el.dataset.f] || (el.dataset.f === 'cur' ? 'EUR' : ''); });
    });
    updatePortsTotal();
  }
  function updatePortsTotal() {
    const el = $('ptTotal'); if (!el) return;
    const sm = portsSummary(ports);
    const ks = curKeys(sm.byCur);
    el.innerHTML = ks.length
      ? ks.map(c => `<div>Разом: <b>${formatCurrencyAmount(sm.byCur[c].total, c)}</b></div>`).join('')
      : '<span>Введіть суму, щоб побачити підсумок</span>';
  }
  function buildPortsUi() {
    const st = document.createElement('style');
    st.textContent = `
      .pt-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;border-radius:14px;background:var(--bg-subcard);border:1px solid var(--border-color)}
      .pt-tabs button{padding:9px;border-radius:10px;font-weight:700;font-size:13px;color:var(--text-secondary)}
      .pt-tabs button.on{background:var(--accent);color:#fff}
      .pt-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
      .pt-head h2{margin:0;font-size:14px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--text-secondary)}
      .pt-head button{font-size:12px;font-weight:600;padding:5px 10px;border-radius:9px;background:var(--bg-pill);color:var(--text-secondary)}
      .pt-row{display:grid;grid-template-columns:28px 1.1fr 1fr .9fr;gap:6px;padding:8px 0;border-top:1px solid var(--border-color);align-items:center}
      .pt-n{grid-row:1/3;display:flex;flex-direction:column;align-items:center;gap:8px;font-size:11px;font-weight:800;color:var(--text-muted)}
      .pt-del{font-size:14px;line-height:1;padding:4px;color:#dc2626}
      .pt-add{width:100%;margin:8px 0 4px;padding:10px;border-radius:11px;background:var(--bg-pill);color:var(--text-main);font-size:13px;font-weight:700}
            .pt-in{min-width:0;width:100%;height:36px;border-radius:9px;border:1px solid var(--border-strong);background:var(--bg-input);color:var(--text-main);padding:0 8px;font-size:14px;outline:none}
      .pt-in.mono{font-family:var(--font-mono);font-weight:700}
      .pt-in:focus{border-color:var(--accent)}
      .pt-total{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--border-color);font-size:13px;color:var(--text-secondary)}`;
    document.head.appendChild(st);

    const app = document.querySelector('.app-container');
    const header = app.querySelector('.top-bar');
    const tabs = document.createElement('div');
    tabs.className = 'pt-tabs';
    tabs.innerHTML = '<button type="button" data-v="main" class="on">Витрати</button><button type="button" data-v="ports">Портові</button><button type="button" data-v="fin">Фінанси</button>';
    const card = document.createElement('section');
    card.id = 'portsCard'; card.className = 'card'; card.style.display = 'none';
    card.innerHTML = `<div class="pt-head"><h2>Портові</h2><button type="button" id="ptClear">Очистити</button></div><div id="ptRows"></div><button type="button" id="ptAdd" class="pt-add">+ Додати рядок</button><div class="pt-total" id="ptTotal"></div>`;
    // Новий порядок: вкладки → рейс → портові → отримано → блокнот → підсумки → розпізнані рядки
    const finCard = makeFinCard();
    const titleRow = app.querySelector('.note-title-row');
    const tripGrid = app.querySelector('.trip-meta-grid');
    const tripCard = document.createElement('section');
    tripCard.className = 'card';
    tripCard.style.cssText = 'display:flex;flex-direction:column;gap:10px';
    if (titleRow) tripCard.appendChild(titleRow);
    if (tripGrid) tripCard.appendChild(tripGrid);
    const inspector = $('inspectorPanel');
    if (inspector) inspector.classList.add('card');
    app.append(...[tabs, tripCard, card, finCard,
      app.querySelector('section[aria-label^="Отримано"]'),
      app.querySelector('main.note-card'),
      $('summaryCardsContainer'),
      inspector].filter(Boolean));

    tabs.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const v = b.dataset.v;
      tabs.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      Array.from(app.children).forEach(ch => {
        if (ch === header || ch === tabs || ch === tripCard || ch === card || ch === finCard) return;
        ch.style.display = v === 'main' ? '' : 'none';
      });
      card.style.display = v === 'ports' ? '' : 'none';
      finCard.style.display = v === 'fin' ? '' : 'none';
    };
    card.addEventListener('input', e => {
      const row = e.target.closest('.pt-row'); const f = e.target.dataset.f;
      if (!row || !f) return;
      let v = e.target.value;
      if (f === 'vin') { v = v.toUpperCase(); e.target.value = v; }
      ports[+row.dataset.i][f] = v;
      updatePortsTotal(); processNote(); scheduleSave();
    });
    card.addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        const i = +del.dataset.del;
        if (!portEmpty(ports[i]) && !confirm('Видалити цей рядок?')) return;
        ports.splice(i, 1);
        if (!ports.length) ports = emptyPorts();
        fillPorts(); processNote(); scheduleSave();
        return;
      }
      if (e.target.closest('#ptAdd')) {
        ports.push(newPortRow(ports.length ? ports[ports.length - 1].cur : 'EUR'));
        fillPorts(); scheduleSave();
        const f = card.querySelector(`.pt-row[data-i="${ports.length - 1}"] [data-f="brand"]`);
        if (f) f.focus();
      }
    });
    $('ptClear').onclick = () => {
      if (!confirm('Очистити таблицю «Портові» для цього рейсу?')) return;
      ports = emptyPorts(); fillPorts(); processNote(); scheduleSave();
    };
    fillPorts();
    fillFin();
  }

  /* ---------- Вкладка «Фінанси» ---------- */
  const CUR_OPTS = '<option value="EUR">€</option><option value="PLN">zł</option><option value="UAH">₴</option><option value="USD">$</option>';
  function fillFin() {
    const card = $('finCard'); if (!card) return;
    $('finSalSum').value = fin.salary.sum || '';
    $('finSalCur').value = fin.salary.cur || 'EUR';
    $('finLosses').innerHTML = fin.losses.map((r, i) => `<div class="fn-row" data-i="${i}">
        <input class="pt-in" data-f="desc" placeholder="Опис (капот, вікно…)" autocomplete="off">
        <input class="pt-in mono" data-f="sum" placeholder="Сума" inputmode="decimal" autocomplete="off">
        <select class="pt-in" data-f="cur">${CUR_OPTS}</select>
        <button type="button" class="pt-del" data-del="${i}" aria-label="Видалити збиток">✕</button></div>`).join('');
    card.querySelectorAll('.fn-row').forEach(row => {
      const r = fin.losses[+row.dataset.i];
      row.querySelectorAll('[data-f]').forEach(el => { el.value = r[el.dataset.f] || (el.dataset.f === 'cur' ? 'EUR' : ''); });
    });
    updateFinTotals();
  }
  function updateFinTotals() {
    const lt = $('finLossTotal'), rs = $('finResult'); if (!lt || !rs) return;
    const sm = finSummary(fin), ks = curKeys(sm.byCur), many = ks.length > 1;
    const lossKs = ks.filter(c => sm.byCur[c].loss);
    lt.innerHTML = lossKs.length ? 'Разом збитків: ' + lossKs.map(c => `<b>${formatCurrencyAmount(sm.byCur[c].loss, c)}</b>`).join(' · ') : '';
    rs.innerHTML = ks.length ? ks.map(c => {
      const n = sm.byCur[c].net;
      return `<div class="fn-res ${n < 0 ? 'neg' : 'pos'}"><span>Дохід${many ? ' (' + c + ')' : ''}: зарплата − збитки</span><b>${formatCurrencyAmount(n, c)}</b></div>`;
    }).join('') : '<div class="fn-res"><span>Дохід = зарплата − збитки</span><b>0</b></div>';
  }
  function makeFinCard() {
    const st = document.createElement('style');
    st.textContent = `
      .fn-h{margin:0 0 8px;font-size:14px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--text-secondary)}
      .fn-sal{display:grid;grid-template-columns:1fr 72px;gap:6px}
      .fn-row{display:grid;grid-template-columns:1.4fr .8fr 64px 26px;gap:6px;padding:8px 0;border-top:1px solid var(--border-color);align-items:center}
      .fn-sub{font-size:13px;color:var(--text-secondary);margin-top:4px}.fn-sub b{color:#dc2626;font-family:var(--font-mono)}
      .fn-res{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:12px;padding:12px;border-radius:14px;background:var(--bg-pill);color:var(--text-secondary);font-size:13px;font-weight:600}
      .fn-res b{font-family:var(--font-mono);font-size:20px}
      .fn-res.pos{background:#ecfdf5;color:#047857}.fn-res.neg{background:#fef2f2;color:#b91c1c}
      html.dark .fn-res.pos{background:rgba(6,78,59,.45);color:#6ee7b7}html.dark .fn-res.neg{background:rgba(127,29,29,.45);color:#fca5a5}`;
    document.head.appendChild(st);
    const card = document.createElement('section');
    card.id = 'finCard'; card.className = 'card'; card.style.display = 'none';
    card.innerHTML = `<h2 class="fn-h">Зарплата</h2>
      <div class="fn-sal"><input class="pt-in mono" id="finSalSum" placeholder="Сума" inputmode="decimal" autocomplete="off"><select class="pt-in" id="finSalCur">${CUR_OPTS}</select></div>
      <h2 class="fn-h" style="margin-top:18px">Збитки</h2>
      <div id="finLosses"></div>
      <button type="button" id="finAdd" class="pt-add">+ Додати збиток</button>
      <div class="fn-sub" id="finLossTotal"></div>
      <div id="finResult"></div>`;
    card.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'finSalSum') fin.salary.sum = t.value;
      else if (t.id === 'finSalCur') fin.salary.cur = t.value;
      else {
        const row = t.closest('.fn-row');
        if (!row || !t.dataset.f) return;
        fin.losses[+row.dataset.i][t.dataset.f] = t.value;
      }
      updateFinTotals(); scheduleSave();
    });
    card.addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        const i = +del.dataset.del;
        if (!lossEmpty(fin.losses[i]) && !confirm('Видалити цей збиток?')) return;
        fin.losses.splice(i, 1);
        if (!fin.losses.length) fin.losses = [newLoss()];
        fillFin(); scheduleSave();
        return;
      }
      if (e.target.closest('#finAdd')) {
        fin.losses.push(newLoss(fin.losses.length ? fin.losses[fin.losses.length - 1].cur : 'EUR'));
        fillFin(); scheduleSave();
        const f = card.querySelector(`.fn-row[data-i="${fin.losses.length - 1}"] [data-f="desc"]`);
        if (f) f.focus();
      }
    });
    return card;
  }

  /* ---------- Фінанси за період (головний екран) ---------- */
  const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
  let fYear = 'all', fMonth = 'all';
  const periodKey = t => String((t && (t.arrival || t.departure)) || '').slice(0, 7);
  function inPeriod(t) {
    if (fYear === 'all' && fMonth === 'all') return true;
    const k = periodKey(t); if (k.length < 7) return false;
    if (fYear !== 'all' && k.slice(0, 4) !== fYear) return false;
    if (fMonth !== 'all' && k.slice(5, 7) !== fMonth) return false;
    return true;
  }
  function refreshYears(all) {
    const sel = $('fnYear'); if (!sel) return;
    const ys = Array.from(new Set(all.map(periodKey).filter(k => k.length >= 7).map(k => k.slice(0, 4))));
    if (fYear !== 'all' && !ys.includes(fYear)) ys.push(fYear);
    ys.sort().reverse();
    sel.innerHTML = '<option value="all">Усі роки</option>' + ys.map(y => `<option value="${y}">${y}</option>`).join('');
    sel.value = fYear; $('fnMonth').value = fMonth;
  }
  function renderFinPin(list) {
    const box = $('fnStats'); if (!box) return;
    const tot = {};
    list.forEach(t => {
      const sm = finSummary(t.fin);
      Object.keys(sm.byCur).forEach(c => {
        const o = tot[c] || (tot[c] = { sal: 0, loss: 0, net: 0 }), b = sm.byCur[c];
        o.sal += b.sal; o.loss += b.loss; o.net += b.net;
      });
    });
    const ks = curKeys(tot);
    $('fnNote').textContent = `Рейсів: ${list.length}`;
    box.innerHTML = ks.length
      ? '<div class="fn-hd"><span></span><span>Зарплата</span><span>Збитки</span><span>Дохід</span></div>' + ks.map(c => {
          const o = tot[c], f = v => formatCurrencyAmount(round2(v), c);
          return `<div class="fn-line"><span class="fn-cur">${c}</span><b>${f(o.sal)}</b><b class="neg">${f(o.loss)}</b><b class="${o.net < 0 ? 'neg' : 'pos'}">${f(o.net)}</b></div>`;
        }).join('')
      : '<div class="fn-none">Немає фінансових даних за цей період</div>';
  }

  /* ---------- Портові як витрати ---------- */
  function addPortsToSummary() {
    const group = { id: 'ports', name: 'Портові (таблиця)', shortName: 'Портові (табл.)', color: 'rose', keywords: [] };
    let added = false;
    ports.forEach(r => {
      const v = numOf(r.sum);
      if (!(v > 0)) return;
      const cur = r.cur || 'EUR', sm = state.lastSummary;
      if (!sm[cur]) sm[cur] = { currency: cur, total: 0, byGroup: {} };
      sm[cur].total += v;
      const g = sm[cur].byGroup.ports || (sm[cur].byGroup.ports = { group, total: 0, count: 0 });
      g.total += v; g.count++;
      state.lastParsedEntries.push({ lineIndex: 0, raw: '', amount: v, currency: cur, group,
        label: [r.brand, r.vin && ('…' + r.vin), r.client].filter(Boolean).join(' · ') || 'Портові' });
      added = true;
    });
    if (!added) return;
    const n = state.lastParsedEntries.length;
    $('itemsCountBadge').textContent = `${n} ${getPluralRecords(n)}`;
    updateAllCashDisplays();
    renderSummaryCards(state.lastSummary);
    renderParsedLines(state.lastParsedEntries);
  }
  function portsReportText() {
    const rows = ports.filter(r => numOf(r.sum) > 0 || r.brand || r.vin || r.client);
    if (!rows.length) return '';
    const tn = TYPE_LABELS;
    let t = '\n\n🧾 ПОРТОВІ (ТАБЛИЦЯ):';
    rows.forEach(r => {
      const v = numOf(r.sum);
      t += '\n• ' + [r.brand, r.vin && ('VIN …' + r.vin), r.client, v > 0 ? formatCurrencyAmount(v, r.cur || 'EUR') : '', tn[r.type]].filter(Boolean).join(' | ');
    });
    const sm = portsSummary(ports);
    curKeys(sm.byCur).forEach(c => { t += `\n  Разом: ${formatCurrencyAmount(sm.byCur[c].total, c)}`; });
    return t;
  }
  /* ---------- Суми з плюсом: «Магазин-20€+10€» -> «Магазин-30€» ---------- */
  function expandSegment(seg) {
    if (!/\d\s*[^\d\s+,]*\s*\+\s*\d/.test(seg)) return seg;
    const m = seg.match(/^(\D*?)(\d.*)$/); if (!m) return seg;
    const prefix = m[1];
    const t = m[2].match(/^(.*?)((?:\s+#[^\s,]+)*)\s*$/);
    const core = t[1], tags = t[2];
    const parts = core.split('+').map(x => x.match(/^\s*(\d+(?:[.,]\d+)?)\s*([^\d\s]*)\s*$/));
    if (parts.length < 2 || parts.some(x => !x)) return seg;
    const items = parts.map(x => ({ v: parseFloat(x[1].replace(',', '.')), c: x[2].toLowerCase(), raw: x[2] }));
    for (let i = 1; i < items.length; i++) if (!items[i].c) { items[i].c = items[i - 1].c; items[i].raw = items[i - 1].raw; }
    for (let i = items.length - 2; i >= 0; i--) if (!items[i].c) { items[i].c = items[i + 1].c; items[i].raw = items[i + 1].raw; }
    const sums = new Map();
    items.forEach(it => {
      const g = sums.get(it.c) || { v: 0, raw: it.raw };
      g.v += it.v; sums.set(it.c, g);
    });
    return Array.from(sums.values()).map(g => `${prefix}${+g.v.toFixed(2)}${g.raw}${tags}`).join(', ');
  }
  function expandSums(text) {
    return String(text).split(/\r?\n/).map(line =>
      line.split(/,(?=\s*[^\d\s])/).map(expandSegment).join(', ')
    ).join('\n');
  }
  function installHooks() {
    const origParse = window.parseNoteText;
    window.parseNoteText = function (text) {
      const entries = origParse.call(this, expandSums(text));
      entries.forEach(e => {
        const clean = e.label.replace(/(?:zł|zl|pln|eur|usd|uah|грн)+$/i, '').replace(/[+\-–—:=\s]+$/, '').trim();
        if (clean) e.label = clean;
      });
      return entries;
    };
    const origProcess = window.processNote;
    window.processNote = function () { origProcess.apply(this, arguments); addPortsToSummary(); };
    const origCopy = window.copyReport;
    window.copyReport = function () {
      const origExec = document.execCommand.bind(document);
      document.execCommand = function (cmd) {
        if (cmd === 'copy') {
          const ta = document.querySelector('textarea[style*="-9999px"]');
          if (ta) { ta.value += portsReportText(); ta.select(); }
        }
        return origExec.apply(document, arguments);
      };
      try { origCopy.apply(this, arguments); } finally { document.execCommand = origExec; }
    };
  }

  /* ---------- Логотип у шапці додатка ---------- */
  function brandIcon() {
    const bi = document.querySelector('.brand-icon');
    if (!bi) return;
    bi.innerHTML = '<img src="icon-192.png" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block">';
    bi.style.background = 'none';
    bi.style.boxShadow = 'none';
    bi.style.overflow = 'hidden';
  }

  /* ---------- Старт ---------- */
  async function init() {
    db = await openDb();
    installHooks();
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
    buildPortsUi();
    brandIcon();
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
