/* Рейси: список збережених рейсів (IndexedDB) + PWA. Підключається до index.html одним рядком. */
(function () {
  'use strict';
  const DB_NAME = 'tripnotes_db', STORE = 'trips', CUR_KEY = 'tripnotes_current_trip';
  let db = null, curId = localStorage.getItem(CUR_KEY) || null, curCreated = Date.now();
  let saveTimer = null, query = '', sortMode = 'dep_desc';
  const $ = id => document.getElementById(id);
  const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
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
      fin: JSON.parse(JSON.stringify(fin)),
      sch: sch.map(p => ({ in: p.in, out: p.out }))
    };
  }
  let lastJson = '', lastId = null;
  async function saveCurrent(auto) {
    if (!db || !curId) return;
    const cur = readCurrent(), js = JSON.stringify(cur);
    if (curId === lastId && js === lastJson) return;
    await put({ id: curId, ...cur, createdAt: curCreated, updatedAt: Date.now(), ...(auto === true ? { auto: 1 } : {}) });
    lastId = curId; lastJson = js;
    if (auto !== true) { markDirty(curId); scheduleSync(); }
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
    sch = normSch(t.sch); fillSchRows(); renderSchSummary(); updateDateClear(); hideSchStrip();
    clearFilter();
    processNote();
    lastId = t.id; lastJson = JSON.stringify(readCurrent());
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
    const t = { id: newId(), title: 'Рейс', departure: today(), vehicle: '', arrival: '', note: '', received: {}, createdAt: Date.now(), updatedAt: Date.now() };
    await put(t); markDirty(t.id); scheduleSync(); applyTrip(t); hideList();
    $('vehicleNumber').focus();
  }
  async function duplicateTrip(id) {
    await saveCurrent();
    const t = await getOne(id); if (!t) return;
    const nid = newId();
    await put({ ...t, id: nid, title: (t.title || 'Рейс') + ' (копія)', createdAt: Date.now(), updatedAt: Date.now() });
    markDirty(nid); scheduleSync();
    renderList();
  }
  async function deleteTrip(id) {
    if (!confirm('Видалити цей рейс назавжди?')) return;
    await del(id); markDeleted(id); scheduleSync();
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
        for (const t of list) if (t && t.id) { await put(t); markDirty(t.id); }
        scheduleSync();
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
    renderSchLine();
    $('tpCount').textContent = `${all.length} ${all.length === 1 ? 'рейс' : 'рейсів'}` + (getCfg() && syncMsg ? ' · ☁ ' + syncMsg : '');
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
  function showList() {
    renderList(); $('tripsScreen').classList.add('open');
    navSave('view', 'list');
    if (nav.ready && !nav.pop && nav.cur === 'trip') { nav.cur = 'app'; nav.ignore++; history.back(); }
  }
  function hideList() {
    $('tripsScreen').classList.remove('open');
    navSave('view', 'trip');
    if (nav.ready && !nav.pop && nav.cur !== 'trip') {
      clearTimeout(nav.timer);
      if (nav.cur === 'base') history.pushState({ tn: 'app' }, '');
      history.pushState({ tn: 'trip' }, ''); nav.cur = 'trip';
    }
  }

  /* ---------- Кнопка «Назад» і збереження екрана ---------- */
  const nav = { ready: false, cur: 'pending', pop: false, ignore: 0, timer: 0 };
  function navSave(k, v) { try { sessionStorage.setItem('tripnotes_' + k, v); } catch (e) {} }
  function navLoad(k) { try { return sessionStorage.getItem('tripnotes_' + k); } catch (e) { return null; } }
  function navToast(msg) {
    let t = $('navToast');
    if (!t) {
      t = document.createElement('div'); t.id = 'navToast';
      t.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:95;max-width:86vw;background:#18181b;color:#fff;border:1px solid var(--accent);padding:10px 16px;border-radius:12px;font-size:13px;font-weight:600;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.5);display:none';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.style.display = 'block';
    clearTimeout(navToast.t); navToast.t = setTimeout(() => { t.style.display = 'none'; }, 2500);
  }
  function navCloseOverlays() {
    let closed = false;
    const mm = $('moreMenu'); if (mm && mm.style.display === 'block') { mm.style.display = 'none'; closed = true; }
    ['verModal', 'syncModal'].forEach(id => { const m = $(id); if (m && m.style.display === 'flex') { m.style.display = 'none'; closed = true; } });
    const rs = $('reportScreen'); if (rs && rs.classList.contains('open')) { rs.classList.remove('open'); closed = true; }
    document.querySelectorAll('.modal-backdrop.open').forEach(m => { m.classList.remove('open'); closed = true; });
    return closed;
  }
  function navArm() {
    if (nav.ready) return;
    nav.ready = true;
    const inTrip = !$('tripsScreen').classList.contains('open');
    history.pushState({ tn: 'app' }, ''); nav.cur = 'app';
    if (inTrip) { history.pushState({ tn: 'trip' }, ''); nav.cur = 'trip'; }
  }
  function buildNav(savedView, savedTab) {
    try { history.replaceState({ tn: 'base' }, ''); } catch (e) { return; }
    nav.cur = 'base';
    // записи історії, додані без дотику, Chrome пропускає — тому готуємо їх після першого дотику
    ['pointerup', 'touchend', 'click', 'keydown'].forEach(ev => document.addEventListener(ev, navArm, { once: true, capture: true }));
    window.addEventListener('popstate', async e => {
      if (nav.ignore > 0) { nav.ignore--; return; }
      if (!nav.ready) return;
      const to = (e.state && e.state.tn) || 'base';
      if (navCloseOverlays()) { history.pushState({ tn: nav.cur }, ''); return; }
      if (to === 'app' && nav.cur === 'trip') {
        nav.cur = 'app'; nav.pop = true;
        try { await saveCurrent(); } catch (er) {}
        showList(); nav.pop = false;
      } else if (to === 'base') {
        if (nav.cur === 'trip') { nav.pop = true; try { await saveCurrent(); } catch (er) {} showList(); nav.pop = false; }
        nav.cur = 'base';
        navToast('Натисніть «Назад» ще раз, щоб вийти');
        clearTimeout(nav.timer);
        nav.timer = setTimeout(() => { if (nav.cur === 'base') { history.pushState({ tn: 'app' }, ''); nav.cur = 'app'; } }, 2500);
      }
    });
    // запам'ятовуємо вкладку та прокрутку, щоб оновлення лишало на тому самому місці
    const tabs = document.querySelector('.pt-tabs');
    if (tabs) tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.v) navSave('tab', b.dataset.v); }, true);
    let st = 0;
    const saveScroll = () => {
      clearTimeout(st);
      st = setTimeout(() => {
        const listOpen = $('tripsScreen').classList.contains('open');
        navSave(listOpen ? 'scroll_list' : 'scroll_trip', listOpen ? $('tripsScreen').scrollTop : (window.scrollY || document.documentElement.scrollTop || 0));
      }, 150);
    };
    window.addEventListener('scroll', saveScroll, { passive: true });
    $('tripsScreen').addEventListener('scroll', saveScroll, { passive: true });
    if (savedView === 'trip') {
      hideList();
      if (savedTab && savedTab !== 'main') { const b = tabs && tabs.querySelector('[data-v="' + savedTab + '"]'); if (b) b.click(); }
      const y = +navLoad('scroll_trip') || 0;
      if (y) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
    } else {
      const y = +navLoad('scroll_list') || 0;
      if (y) requestAnimationFrame(() => requestAnimationFrame(() => { $('tripsScreen').scrollTop = y; }));
    }
  }

  function buildUi() {
    const st = document.createElement('style');
    st.textContent = `
      #tripsScreen{position:fixed;inset:0;z-index:40;background:var(--bg-page);overflow-y:auto;display:none;padding:0 12px 48px}
      #tripsScreen.open{display:block}
      .tp-wrap{max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:10px;padding-top:12px}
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
      .tp-pin{position:sticky;top:0;z-index:5;display:flex;flex-direction:column;gap:10px;background:var(--bg-page);padding:10px 0 6px;margin-top:-10px}
      .fn-pin{background:var(--bg-card);border:1px solid var(--accent);border-radius:var(--radius-lg);padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:0 8px 14px -10px rgba(0,0,0,.6)}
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
      <div class="tp-pin" id="tpPin">
      <div class="fn-pin" id="fnPin">
        <div class="fn-top"><span>Фінанси за період · за датою приїзду</span><small id="fnNote"></small></div>
        <div class="fn-sel"><select id="fnYear"></select><select id="fnMonth"><option value="all">Усі місяці</option>${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select></div>
        <div id="fnStats"></div>
        <div id="schLine"></div>
      </div>
      <div class="tp-search">
        <input id="tpSearch" type="search" placeholder="Пошук: номер авто, дата, назва">
        <select id="tpSort"><option value="dep_desc">Виїзд ↓</option><option value="dep_asc">Виїзд ↑</option><option value="veh">Авто</option></select>
      </div>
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
  /* ---------- Пальне в літрах (облік, не гроші) ---------- */
  const LIT_RE = /(\d+(?:[.,]\d+)?)\s*(?:літрів|літри|літр|литров|литра|литр|л|l|ltr)(?![\p{L}])/iu;
  const MONEY_RE = /[€$₴]|\d\s*(?:zł|zl|pln|eur|usd|uah|грн|євро|евро|злотих|злот|дол)(?![\p{L}])|(?<![\p{L}])(?:zł|zl|pln|eur|usd|uah|грн|євро|евро|злотих|злот|дол)(?![\p{L}])/iu;
  const FUEL_NAMES = { 'дп': 'ДП', 'дт': 'ДТ', 'adblue': 'AdBlue', 'ad blue': 'AdBlue', 'адблю': 'AdBlue', 'адблу': 'AdBlue', 'ад блю': 'AdBlue', 'ад блу': 'AdBlue' };
  function isLitreSeg(seg) { return LIT_RE.test(seg) && !MONEY_RE.test(seg); }
  function splitSegs(line) { return line.split(/,(?=\s*[^\d\s])/).map(x => x.trim()).filter(Boolean); }
  function stripLitres(text) {
    return String(text).split(/\r?\n/).map(line =>
      splitSegs(line).filter(seg => !isLitreSeg(seg)).join(', ')
    ).join('\n');
  }
  function parseFuel(text) {
    const out = [];
    String(text).split(/\r?\n/).forEach(line => splitSegs(line).forEach(seg => {
      if (!isLitreSeg(seg)) return;
      const m = seg.match(LIT_RE);
      let liters = parseFloat(m[1].replace(',', '.'));
      let head = seg.slice(0, m.index), tail = seg.slice(m.index + m[0].length), pm;
      while ((pm = head.match(/(\d+(?:[.,]\d+)?)\s*\+\s*$/))) { liters += parseFloat(pm[1].replace(',', '.')); head = head.slice(0, pm.index); }
      while ((pm = tail.match(/^\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:літрів|літри|літр|литров|литра|литр|л|l|ltr)?(?![\p{L}])/iu))) { liters += parseFloat(pm[1].replace(',', '.')); tail = tail.slice(pm[0].length); }
      if (!(liters > 0)) return;
      const clean = x => x.replace(/#\S+/g, '').replace(/^[\s\-–—:=+]+|[\s\-–—:=+]+$/g, '').replace(/\s+/g, ' ').trim();
      const before = clean(head), after = clean(tail);
      const key = (before || 'пальне').toLowerCase();
      const name = FUEL_NAMES[key] || (before ? before.charAt(0).toUpperCase() + before.slice(1).toLowerCase() : 'Пальне');
      out.push({ name, liters, place: after });
    }));
    return out;
  }
  function fuelSummary(text) {
    const byName = {}, order = [];
    parseFuel(text).forEach(r => {
      const g = byName[r.name] || (byName[r.name] = { name: r.name, total: 0, count: 0, places: {}, order: [], nop: 0 });
      if (!order.includes(r.name)) order.push(r.name);
      g.total += r.liters; g.count++;
      const pk = r.place || '';
      if (pk) { if (!(pk in g.places)) g.order.push(pk); g.places[pk] = (g.places[pk] || 0) + r.liters; } else g.nop += r.liters;
    });
    return order.map(n => byName[n]);
  }
  const fmtL = v => (Math.round(v * 100) / 100).toLocaleString('uk-UA', { maximumFractionDigits: 2 }) + ' л';
  function fuelPlacesText(g) {
    const a = g.order.map(p => `${p} ${fmtL(g.places[p]).replace(' л', '')}`);
    if (g.order.length && g.nop > 0) a.push(`без місця ${fmtL(g.nop).replace(' л', '')}`);
    return a.join(', ');
  }
  function renderFuelCard() {
    const ta = $('noteInput'); if (!ta) return;
    let card = $('fuelCard');
    const list = fuelSummary(ta.value);
    if (!list.length) { if (card) card.remove(); return; }
    if (!card) {
      card = document.createElement('section');
      card.id = 'fuelCard';
      card.style.cssText = 'margin:10px 0;padding:12px 14px;border-radius:var(--radius-lg,16px);background:var(--bg-card,#222);border:1px solid var(--border-color,#333);color:var(--text-main,#eee)';
    }
    const host = $('summaryCardsContainer');
    if (host && card.previousElementSibling !== host) host.after(card);
    const e = escapeHtml;
    card.innerHTML = '<div style="font-size:13px;font-weight:800;margin-bottom:6px">⛽ Пальне за місцем <span style="font-weight:500;color:var(--text-muted,#999)">· літри, не входять у витрати</span></div>' +
      list.map(g => `<div style="display:flex;justify-content:space-between;gap:10px;padding:3px 0"><span>${e(g.name)}${g.order.length ? `<span style="color:var(--text-muted,#999);font-size:12px"> · ${e(fuelPlacesText(g))}</span>` : ''}</span><b>${fmtL(g.total)}</b></div>`).join('');
  }
  function fuelReportText() {
    const list = fuelSummary($('noteInput').value);
    if (!list.length) return '';
    let t = '\n\n⛽ ПАЛЬНЕ ЗА МІСЦЕМ (літри):';
    list.forEach(g => { t += `\n• ${g.name}: ${fmtL(g.total)}${g.order.length ? ' (' + fuelPlacesText(g) + ')' : ''}`; });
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
      const entries = origParse.call(this, stripLitres(expandSums(text)));
      entries.forEach(e => {
        const clean = e.label.replace(/(?:zł|zl|pln|eur|usd|uah|грн)+$/i, '').replace(/[+\-–—:=\s]+$/, '').trim();
        if (clean) e.label = clean;
      });
      return entries;
    };
    const origProcess = window.processNote;
    window.processNote = function () { origProcess.apply(this, arguments); addPortsToSummary(); renderFuelCard(); };
    const origCopy = window.copyReport;
    window.copyReport = function () {
      const origExec = document.execCommand.bind(document);
      document.execCommand = function (cmd) {
        if (cmd === 'copy') {
          const ta = document.querySelector('textarea[style*="-9999px"]');
          if (ta) { ta.value += portsReportText() + fuelReportText(); ta.select(); }
        }
        return origExec.apply(document, arguments);
      };
      try { origCopy.apply(this, arguments); } finally { document.execCommand = origExec; }
    };
  }

  /* ---------- Звіт за рейс: друк / PDF ---------- */
  const rpOpts = { all: true, ports: true, fin: false };
  function buildReportHtml(o) {
    const e = escapeHtml;
    const cur = c => (CURRENCY_META[c] && CURRENCY_META[c].label) || c;
    const ord = c => (CURRENCY_META[c] && CURRENCY_META[c].order) || 99;
    const title = $('noteTitle').value.trim();
    const vehicle = $('vehicleNumber').value.trim().toUpperCase();
    const dep = formatDisplayDate($('departureDate').value) || '—';
    const arr = formatDisplayDate($('arrivalDate').value) || '—';
    const sum = state.lastSummary || {};
    const cs = Object.keys(sum).sort((a, b) => ord(a) - ord(b));
    let h = '<h1>Звіт за рейс</h1>';
    h += `<table class="rp-kv"><tr><th>Рейс</th><td>${e(title || '—')}</td><th>Авто</th><td><b>${e(vehicle || '—')}</b></td></tr>
      <tr><th>Виїзд</th><td>${e(dep)}</td><th>Приїзд</th><td>${e(arr)}</td></tr></table>`;

    const cash = CASH_CURRENCIES.map(c => {
      const rec = getReceivedAmount(c.code), sp = getSpentAmount(c.code);
      if (!rec && !sp) return '';
      return `<tr><td>${e(c.name)}</td><td class="n">${formatCurrencyAmount(rec, c.code)}</td><td class="n">${formatCurrencyAmount(sp, c.code)}</td><td class="n"><b>${formatCurrencyAmount(rec - Math.abs(sp), c.code)}</b></td></tr>`;
    }).join('');
    if (cash) h += `<h2>Каса рейсу</h2><table><tr><th>Валюта</th><th class="n">Отримано</th><th class="n">Витрати</th><th class="n">Залишок</th></tr>${cash}</table>`;

    if (cs.length) {
      h += '<h2>Витрати за підгрупами</h2><table><tr><th>Підгрупа</th><th class="n">Записів</th><th class="n">Сума</th></tr>';
      cs.forEach(c => {
        const d = sum[c];
        h += `<tr class="rp-cur"><td colspan="2"><b>Всього, ${e(cur(c))}</b></td><td class="n"><b>${formatCurrencyAmount(d.total, c)}</b></td></tr>`;
        Object.values(d.byGroup).sort((a, b) => b.total - a.total).forEach(g => {
          h += `<tr><td>${e(g.group.shortName || g.group.name)}</td><td class="n">${g.count}</td><td class="n">${formatCurrencyAmount(g.total, c)}</td></tr>`;
        });
      });
      h += '</table>';
    }

    if (o.all && state.lastParsedEntries.length) {
      h += '<h2>Усі записи</h2><table><tr><th class="n">№</th><th>Опис</th><th>Підгрупа</th><th class="n">Сума</th></tr>';
      state.lastParsedEntries.forEach((it, i) => {
        h += `<tr><td class="n">${i + 1}</td><td>${e(it.label)}</td><td>${e(it.group.shortName || it.group.name)}</td><td class="n">${formatCurrencyAmount(it.amount, it.currency)}</td></tr>`;
      });
      h += '</table>';
    }

    const pr = ports.filter(r => !portEmpty(r));
    if (o.ports && pr.length) {
      h += '<h2>Портові</h2><table><tr><th class="n">№</th><th>Марка</th><th>VIN</th><th>Клієнт</th><th>Тип</th><th class="n">Сума</th></tr>';
      pr.forEach((r, i) => {
        const v = numOf(r.sum);
        h += `<tr><td class="n">${i + 1}</td><td>${e(r.brand)}</td><td>${e(r.vin)}</td><td>${e(r.client)}</td><td>${e(TYPE_LABELS[r.type] || '')}</td><td class="n">${v > 0 ? formatCurrencyAmount(v, r.cur || 'EUR') : ''}</td></tr>`;
      });
      const ps = portsSummary(ports);
      curKeys(ps.byCur).forEach(c => { h += `<tr class="rp-cur"><td colspan="5"><b>Разом, ${e(c)}</b></td><td class="n"><b>${formatCurrencyAmount(ps.byCur[c].total, c)}</b></td></tr>`; });
      h += '</table>';
    }

    const fl = fuelSummary($('noteInput').value);
    if (fl.length) {
      h += '<h2>Пальне за місцем (літри)</h2><table><tr><th>Тип</th><th>Місця</th><th class="n">Літрів</th></tr>';
      fl.forEach(g => { h += `<tr><td>${e(g.name)}</td><td>${e(fuelPlacesText(g))}</td><td class="n"><b>${e(fmtL(g.total))}</b></td></tr>`; });
      h += '</table>';
    }

    if (o.fin) {
      const fs = finSummary(fin), fk = curKeys(fs.byCur);
      const losses = fin.losses.filter(r => numOf(r.sum) > 0 || r.desc);
      if (fk.length || losses.length) {
        h += '<h2>Фінанси</h2><table><tr><th>Валюта</th><th class="n">Зарплата</th><th class="n">Збитки</th><th class="n">Дохід</th></tr>';
        fk.forEach(c => { const b = fs.byCur[c]; h += `<tr><td>${e(c)}</td><td class="n">${formatCurrencyAmount(b.sal, c)}</td><td class="n">${formatCurrencyAmount(b.loss, c)}</td><td class="n"><b>${formatCurrencyAmount(b.net, c)}</b></td></tr>`; });
        h += '</table>';
        if (losses.length) {
          h += '<table style="margin-top:8px"><tr><th>Збиток</th><th class="n">Сума</th></tr>';
          losses.forEach(r => { const v = numOf(r.sum); h += `<tr><td>${e(r.desc || 'Без опису')}</td><td class="n">${v > 0 ? formatCurrencyAmount(v, r.cur || 'EUR') : ''}</td></tr>`; });
          h += '</table>';
        }
      }
    }
    if (!cash && !cs.length && !fl.length) h += '<p>Немає даних для звіту.</p>';
    h += `<p class="rp-foot">Сформовано ${e(new Date().toLocaleString('uk-UA'))}</p>`;
    return h;
  }
  function renderReport() { $('rpPage').innerHTML = buildReportHtml(rpOpts); }
  async function openReport() {
    await saveCurrent();
    processNote();
    renderReport();
    $('reportScreen').classList.add('open');
    $('reportScreen').scrollTop = 0;
  }
  function buildReportUi() {
    const st = document.createElement('style');
    st.textContent = `
      @page{size:A4;margin:12mm}
      #reportScreen{position:fixed;inset:0;z-index:60;background:#d4d4d8;overflow:auto;display:none}
      #reportScreen.open{display:block}
      .rp-bar{position:sticky;top:0;z-index:2;background:var(--bg-card);border-bottom:1px solid var(--border-color);padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
      .rp-bar label{font-size:13px;display:flex;align-items:center;gap:6px;color:var(--text-main)}
      .rp-btn{font-size:13px;font-weight:700;padding:0 14px;height:38px;border-radius:11px;background:var(--bg-pill);color:var(--text-main)}
      .rp-btn.main{background:var(--accent);color:#fff}
      .rp-hint{flex-basis:100%;font-size:11.5px;color:var(--text-muted)}
      .rp-page{background:#fff;color:#111;max-width:794px;margin:12px auto;padding:22px 18px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;box-shadow:0 2px 12px rgba(0,0,0,.25)}
      .rp-page h1{font-size:21px;margin:0 0 10px}
      .rp-page h2{font-size:14px;margin:18px 0 6px;padding-bottom:3px;border-bottom:1.5px solid #111}
      .rp-page table{width:100%;border-collapse:collapse;font-size:12px}
      .rp-page th,.rp-page td{border:1px solid #b5b5b5;padding:4px 6px;text-align:left;vertical-align:top}
      .rp-page th{background:#eee}
      .rp-page .n{text-align:right;white-space:nowrap}
      .rp-page .rp-kv th{width:16%}.rp-page .rp-cur td{background:#f5f5f5}
      .rp-page tr{page-break-inside:avoid}
      .rp-foot{margin:16px 0 0;font-size:11px;color:#555}
      @media print{
        body>*:not(#reportScreen){display:none!important}
        html,body{background:#fff!important;height:auto!important;overflow:visible!important}
        #reportScreen{position:static!important;display:block!important;overflow:visible!important;background:#fff!important}
        .rp-bar{display:none!important}
        .rp-page{box-shadow:none;margin:0;max-width:none;padding:0}
        .rp-page{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      }`;
    document.head.appendChild(st);
    const sc = document.createElement('div');
    sc.id = 'reportScreen';
    sc.innerHTML = `<div class="rp-bar">
        <button type="button" class="rp-btn main" id="rpPrint">Друк / PDF</button>
        <button type="button" class="rp-btn" id="rpClose">Закрити</button>
        <label><input type="checkbox" id="rpAll" checked> Усі записи</label>
        <label><input type="checkbox" id="rpPorts" checked> Портові</label>
        <label><input type="checkbox" id="rpFin"> Фінанси</label>
        <div class="rp-hint">У вікні друку виберіть «Зберегти як PDF» (на iPhone: «Поділитися» → «Зберегти у Файли»).</div>
      </div><div class="rp-page" id="rpPage"></div>`;
    document.body.appendChild(sc);
    $('rpClose').onclick = () => sc.classList.remove('open');
    $('rpPrint').onclick = () => window.print();
    [['rpAll', 'all'], ['rpPorts', 'ports'], ['rpFin', 'fin']].forEach(([id, k]) => {
      $(id).onchange = e => { rpOpts[k] = e.target.checked; renderReport(); };
    });
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'icon-btn'; b.title = 'Друк / PDF звіт';
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg><span class="icon-btn-label">Друк</span>';
    b.onclick = openReport;
    const copyBtn = document.querySelector('button[onclick="copyReport()"]');
    if (copyBtn) copyBtn.after(b); else document.querySelector('.toolbar-actions').appendChild(b);
  }

  /* ---------- Синхронізація з Google-таблицею (лише для власника) ---------- */
  const SYNC_LS = 'tripnotes_sync_v1', DIRTY_LS = 'tripnotes_dirty_v1';
  let syncing = false, syncAgain = false, syncTimerId = null, syncMsg = '', syncAuthFail = false;
  function getCfg() { try { const c = JSON.parse(localStorage.getItem(SYNC_LS)); return c && c.url && c.key ? c : null; } catch (e) { return null; } }
  function setCfg(c) { if (c) localStorage.setItem(SYNC_LS, JSON.stringify(c)); else localStorage.removeItem(SYNC_LS); }
  function getDirty() { try { return JSON.parse(localStorage.getItem(DIRTY_LS)) || {}; } catch (e) { return {}; } }
  function setDirty(d) { localStorage.setItem(DIRTY_LS, JSON.stringify(d)); }
  function markDirty(id) { if (!getCfg()) return; const d = getDirty(); d[id] = { m: Date.now() + Math.random() }; setDirty(d); }
  function markDeleted(id) { if (!getCfg()) return; const d = getDirty(); d[id] = { del: 1, at: Date.now(), m: Date.now() + Math.random() }; setDirty(d); }
  function scheduleSync(ms) {
    if (!getCfg() || syncAuthFail) return;
    clearTimeout(syncTimerId);
    syncTimerId = setTimeout(() => { syncNow(); }, ms === undefined ? 4000 : ms);
  }
  function setSyncUi(st, msg) {
    syncMsg = msg || '';
    const dot = $('syncDot');
    if (dot) {
      dot.style.display = getCfg() ? 'block' : 'none';
      dot.style.background = ({ ok: '#22c55e', busy: '#f59e0b', err: '#ef4444' })[st] || '#9ca3af';
      dot.title = syncMsg;
    }
    const el = $('syStatus'); if (el) el.textContent = syncMsg;
    const cnt = $('tpCount');
    if (cnt && /☁/.test(cnt.textContent)) cnt.textContent = cnt.textContent.replace(/ · ☁.*$/, '') + (getCfg() && syncMsg ? ' · ☁ ' + syncMsg : '');
  }
  async function syncNow() {
    const cfg = getCfg();
    if (!cfg || !db) return { ok: false, error: 'off' };
    if (syncing) { syncAgain = true; return { ok: false, error: 'busy' }; }
    syncing = true; setSyncUi('busy', 'синхронізація…');
    let res = { ok: false };
    try {
      await saveCurrent();
      const snapshot = { ...getDirty() }, push = [];
      for (const id of Object.keys(snapshot)) {
        const d = snapshot[id];
        if (d.del) { push.push({ id, updatedAt: d.at, deleted: true }); continue; }
        const t = await getOne(id);
        if (t && !t.auto) push.push({ id, updatedAt: t.updatedAt, deleted: false, data: t });
      }
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 40000);
      let j;
      try {
        const r = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: cfg.key, since: cfg.since || 0, trips: push }), signal: ctl.signal });
        j = await r.json();
      } finally { clearTimeout(to); }
      if (!j || !j.ok) throw new Error((j && j.error) || 'bad_response');

      let pulled = 0, curChanged = false, curDeleted = false;
      for (const t of j.trips || []) {
        const local = await getOne(t.id);
        if (t.deleted) {
          if (local && local.updatedAt <= t.updatedAt) { await del(t.id); pulled++; if (t.id === curId) curDeleted = true; }
          continue;
        }
        if (!t.data) continue;
        if (!local || t.updatedAt > local.updatedAt) {
          if (t.id === curId && JSON.stringify(readCurrent()) !== lastJson) continue;
          await put({ ...t.data, id: t.id, updatedAt: t.updatedAt });
          pulled++; if (t.id === curId) curChanged = true;
        }
      }
      const allNow = await getAll(), autos = allNow.filter(t => t.auto);
      if (autos.length && allNow.length > autos.length) {
        for (const a of autos) { await del(a.id); if (a.id === curId) curDeleted = true; }
      }
      const nowDirty = getDirty();
      Object.keys(snapshot).forEach(id => { if (nowDirty[id] && nowDirty[id].m === snapshot[id].m) delete nowDirty[id]; });
      setDirty(nowDirty);
      const c2 = getCfg();
      if (c2 && c2.url === cfg.url) setCfg({ ...c2, since: j.serverTime });
      if (curDeleted) {
        const rest = await getAll();
        if (rest.length) applyTrip(rest[0]); else { curId = null; await newTrip(); }
      } else if (curChanged) {
        const t = await getOne(curId); if (t) applyTrip(t);
      }
      const tm = new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
      setSyncUi('ok', 'синхронізовано ' + tm);
      if ($('tripsScreen') && $('tripsScreen').classList.contains('open')) renderList();
      res = { ok: true, pushed: push.length, pulled };
    } catch (e) {
      const m = String((e && e.message) || e);
      if (m === 'auth') { syncAuthFail = true; setSyncUi('err', 'невірний ключ'); }
      else if (e && e.name === 'AbortError') setSyncUi('err', 'сервер не відповів');
      else if (e instanceof SyntaxError) setSyncUi('err', 'перевірте адресу скрипта і доступ «Усі»');
      else if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(m)) setSyncUi('err', 'немає зв’язку');
      else setSyncUi('err', 'помилка: ' + m);
      res = { ok: false, error: m };
      if (!syncAuthFail) scheduleSync(60000);
    } finally {
      syncing = false;
      if (syncAgain) { syncAgain = false; scheduleSync(1500); }
    }
    return res;
  }
  function openSyncModal() {
    const cfg = getCfg();
    $('syUrl').value = cfg ? cfg.url : '';
    $('syKey').value = '';
    $('syKey').placeholder = cfg ? 'ключ збережено (залиште порожнім)' : 'Секретний ключ';
    $('syStatus').textContent = cfg ? syncMsg : '';
    $('syncModal').style.display = 'flex';
  }
  function buildSyncUi() {
    const bi = document.querySelector('.brand-icon');
    if (bi) {
      bi.style.position = 'relative';
      const dot = document.createElement('span');
      dot.id = 'syncDot';
      dot.style.cssText = 'position:absolute;right:2px;bottom:2px;width:11px;height:11px;border-radius:50%;border:2px solid #fff;display:none;pointer-events:none';
      bi.appendChild(dot);
      let taps = 0, tm;
      bi.addEventListener('click', () => {
        taps++; clearTimeout(tm); tm = setTimeout(() => { taps = 0; }, 1500);
        if (taps >= 5) { taps = 0; openSyncModal(); }
      });
    }
    const st = document.createElement('style');
    st.textContent = `
      #syncModal{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.6);display:none;align-items:center;justify-content:center;padding:16px}
      .sy-box{width:100%;max-width:420px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:var(--radius-lg);padding:16px;display:flex;flex-direction:column;gap:10px;color:var(--text-main)}
      .sy-box h2{margin:0;font-size:17px;font-weight:800}
      .sy-box p{margin:0;font-size:12px;color:var(--text-muted);line-height:1.4}
      .sy-box input{height:42px;border-radius:11px;border:1px solid var(--border-strong);background:var(--bg-input);padding:0 12px;font-size:14px;color:var(--text-main);outline:none;width:100%}
      .sy-row{display:flex;gap:8px;flex-wrap:wrap}
      .sy-row button{flex:1;min-width:120px;height:40px;border-radius:11px;font-size:13px;font-weight:700;background:var(--bg-pill);color:var(--text-main)}
      .sy-row button.main{background:var(--accent);color:#fff}.sy-row button.danger{color:#dc2626}
      #syStatus{min-height:16px;font-size:12.5px;font-weight:600;color:var(--text-secondary)}`;
    document.head.appendChild(st);
    const m = document.createElement('div');
    m.id = 'syncModal';
    m.innerHTML = `<div class="sy-box">
      <h2>Синхронізація</h2>
      <p>Лише для власника. Адреса скрипта і ключ зберігаються тільки на цьому пристрої.</p>
      <input id="syUrl" type="url" placeholder="Адреса скрипта (https://script.google.com/…/exec)" autocomplete="off">
      <input id="syKey" type="password" placeholder="Секретний ключ" autocomplete="off">
      <div id="syStatus"></div>
      <div class="sy-row"><button type="button" class="main" id="sySave">Зберегти і синхронізувати</button><button type="button" id="syNow">Синхронізувати зараз</button></div>
      <div class="sy-row"><button type="button" class="danger" id="syOut">Вийти</button><button type="button" id="syClose">Закрити</button></div>
    </div>`;
    document.body.appendChild(m);
    $('syClose').onclick = () => { m.style.display = 'none'; };
    $('syNow').onclick = async () => {
      if (!getCfg()) { $('syStatus').textContent = 'Спочатку збережіть адресу і ключ'; return; }
      syncAuthFail = false; const r = await syncNow();
      $('syStatus').textContent = r.ok ? `Готово: надіслано ${r.pushed}, отримано ${r.pulled}` : syncMsg;
    };
    $('sySave').onclick = async () => {
      const url = $('syUrl').value.trim(), old = getCfg();
      const key = $('syKey').value.trim() || (old ? old.key : '');
      if (!/^https:\/\//.test(url)) { $('syStatus').textContent = 'Адреса має починатися з https://'; return; }
      if (!key) { $('syStatus').textContent = 'Введіть ключ'; return; }
      const fresh = !old || old.url !== url;
      setCfg({ url, key, since: fresh ? 0 : (old.since || 0) });
      syncAuthFail = false;
      if (fresh) {
        const d = {}; (await getAll()).filter(t => !t.auto).forEach(t => { d[t.id] = { m: Date.now() + Math.random() }; });
        setDirty(d);
      }
      const r = await syncNow();
      $('syStatus').textContent = r.ok ? `Готово: надіслано ${r.pushed}, отримано ${r.pulled}` : syncMsg;
    };
    $('syOut').onclick = () => {
      if (!confirm('Вимкнути синхронізацію на цьому пристрої? Рейси на ньому лишаться.')) return;
      setCfg(null); setDirty({}); syncAuthFail = false; syncMsg = '';
      setSyncUi('off', ''); m.style.display = 'none';
    };
    window.addEventListener('online', () => scheduleSync(1000));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(800); });
    setSyncUi(getCfg() ? 'ok' : 'off', '');
  }

  /* ---------- Стандартні підгрупи ---------- */
  const MY_GROUPS = [{"id": "road", "name": "Дорога / Особисті", "shortName": "Витрати", "color": "amber", "keywords": ["їда", "їжа", "кава", "чай", "вода", "обід", "вечеря", "сніданок", "готель", "хостел", "нічліг", "таксі", "магазин", "продукти", "душ", "туалет", "енергетик", "вінєтка", "парк", "парковка", "поповнення", "мобільний", "віскі", "алко", "алкоголь", "горілка", "вага"]}, {"id": "grp_1797407538204", "name": "Заправка", "shortName": "Заправка", "color": "emerald", "keywords": ["заправка", "дп", "дп", "адблю", "adblue", "adb", "дизель"]}, {"id": "grp_1797407556011", "name": "Кордон", "shortName": "Кордон", "color": "purple", "keywords": ["кордон", "границя"]}, {"id": "grp_1797407750230", "name": "Ремонт", "shortName": "Ремонт", "color": "rose", "keywords": ["ремонт", "шиномонтаж", "сервіс", "діагностика", "електрик", "електрика", "проводка", "світло", "фара", "ліхтар", "ліхтарик", "мийка", "мойка"]}];
  function applyDefaultGroups() {
    try {
      if (typeof DEFAULT_GROUPS === 'undefined') return;
      const orig = JSON.stringify(DEFAULT_GROUPS);
      const fresh = () => JSON.parse(JSON.stringify(MY_GROUPS));
      DEFAULT_GROUPS.length = 0;
      fresh().forEach(g => DEFAULT_GROUPS.push(g));
      if (JSON.stringify(state.groups) === orig) {
        state.groups = fresh();
        saveGroupsAndRefresh();
      }
    } catch (e) {}
  }

  /* ---------- Шенген: облік днів (90 із 180) ---------- */
  let sch = [];
  const normSch = a => Array.isArray(a) ? a.map(p => ({ in: String((p && p.in) || ''), out: String((p && p.out) || '') })).filter(p => p.in || p.out) : [];
  const dnum = x => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; };
  const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const dmy = n => dstr(n).split('-').reverse().join('.');
  const dm = n => dmy(n).slice(0, 5);
  const daysWord = n => { const a = Math.abs(n) % 100, b = a % 10; return (a > 10 && a < 20) ? 'днів' : b === 1 ? 'день' : (b >= 2 && b <= 4) ? 'дні' : 'днів'; };
  const SCH_MON = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  function schCompute(periods, todayN) {
    const start = todayN - 179, set = new Set();
    let ongoing = false;
    periods.forEach(p => {
      const a = dnum(p.in); if (a === null || a > todayN) return;
      let b = p.out ? dnum(p.out) : todayN; if (b === null) b = todayN;
      if (!p.out) ongoing = true;
      if (b > todayN) b = todayN;
      if (b < a) return;
      for (let d = Math.max(a, start); d <= b; d++) set.add(d);
    });
    const days = Array.from(set).sort((x, y) => x - y), runs = [];
    days.forEach(d => { const r = runs[runs.length - 1]; if (r && d === r.to + 1) r.to = d; else runs.push({ from: d, to: d }); });
    const used = days.length, left = 90 - used;
    let free = null;
    if (runs.length) { const r = runs[0], n = r.to - r.from + 1; free = { from: r.from + 180, to: r.to + 180, n, total: left + n }; }
    const last = runs[runs.length - 1];
    if (last && !(ongoing && last.to === todayN)) ongoing = false;
    return { start, todayN, runs, used, left, free, ongoing };
  }
  async function schAllPeriods() {
    const all = await getAll(), out = [];
    let seen = false;
    all.forEach(t => { if (t.id === curId) { seen = true; sch.forEach(p => out.push(p)); } else normSch(t.sch).forEach(p => out.push(p)); });
    if (!seen) sch.forEach(p => out.push(p));
    return out;
  }
  function schRowDays(p, todayN) {
    const a = dnum(p.in); if (a === null) return { t: '—' };
    if (a > todayN && !p.out) return { t: 'ще не почався' };
    const o = p.out ? dnum(p.out) : null;
    if (p.out && o === null) return { t: '—' };
    const b = o === null ? todayN : Math.min(o, todayN);
    if (b < a) return o !== null && o < a ? { t: 'помилка', err: true } : { t: '0 дн' };
    return { t: (b - a + 1) + ' дн' + (o === null ? ' · триває' : '') };
  }
  function schTripTotal(todayN) {
    const set = new Set();
    sch.forEach(p => { const a = dnum(p.in); if (a === null || a > todayN) return; let b = p.out ? dnum(p.out) : todayN; if (b === null) b = todayN; b = Math.min(b, todayN); for (let d = a; d <= b; d++) set.add(d); });
    return set.size;
  }
  function fillSchRows() {
    const box = $('schRows'); if (!box) return;
    if (!sch.length) { box.innerHTML = '<div class="sc-empty">Перетинів ще немає. Додайте дату в\'їзду в Шенген.</div>'; updateSchBadges(); return; }
    box.innerHTML = sch.map((p, i) => `<div class="sc-row" data-i="${i}">
      <label><small>В'їзд</small><input type="date" class="pt-in" data-f="in" value="${escapeHtml(p.in)}"></label>
      <label><small>Виїзд</small><input type="date" class="pt-in" data-f="out" value="${escapeHtml(p.out)}"></label>
      <div class="sc-d" data-badge="${i}"></div>
      <button type="button" class="pt-del" data-del="${i}" aria-label="Видалити перетин">✕</button></div>`).join('');
    updateSchBadges();
  }
  function updateSchBadges() {
    const t = dnum(today());
    document.querySelectorAll('#schRows [data-badge]').forEach(el => {
      const r = schRowDays(sch[+el.dataset.badge] || { in: '', out: '' }, t);
      el.textContent = r.t; el.classList.toggle('err', !!r.err);
    });
    const tt = $('schTripTotal'); if (tt) { const n = schTripTotal(t); tt.textContent = n ? `Разом у цьому рейсі: ${n} ${daysWord(n)}` : ''; }
  }
  async function renderSchSummary() {
    const box = $('schSummary'); if (!box) return;
    const periods = await schAllPeriods(), t = dnum(today()), c = schCompute(periods, t), e = escapeHtml;
    let h = '<div class="sc-card">';
    h += c.left >= 0
      ? `<div class="sc-big">Залишилось ${c.left} ${daysWord(c.left)}</div>`
      : `<div class="sc-big sc-over">Перевищено на ${-c.left} ${daysWord(-c.left)}</div>`;
    h += `<div class="sc-sub">Використано ${c.used} з 90 днів</div>`;
    if (c.free) h += `<div class="sc-free">Найраніше звільняться дні з <b>${dmy(c.free.from)}</b> до <b>${dmy(c.free.to)}</b> <span class="grn">+${c.free.n} д.</span> (всього буде ${c.free.total} д.)</div>`;
    h += '</div><div class="sc-card"><div class="sc-hd"><b>Останні 180 днів</b><span>' + dmy(c.start).slice(0, 5) + ' — ' + dmy(t).slice(0, 5) + '</span></div><div class="sc-scale">';
    const pct = n => (n / 180 * 100);
    for (let d = c.start; d <= t; d++) {
      const dt = new Date(d * 864e5);
      if (dt.getUTCDate() === 1) { const l = pct(d - c.start); h += `<div class="sc-mt" style="left:${l}%">${SCH_MON[dt.getUTCMonth()]}</div><div class="sc-tick" style="left:${l}%"></div>`; }
    }
    h += '<div class="sc-track"></div>';
    let prevNum = -99;
    c.runs.forEach((r, i) => {
      const l = pct(r.from - c.start), w = pct(r.to - r.from + 1), ctr = l + w / 2, n = r.to - r.from + 1;
      h += `<div class="sc-seg${i === 0 && c.free ? ' old' : ''}" style="left:${l}%;width:${Math.max(w, 1)}%"></div>`;
      if (ctr - prevNum >= 7) { h += `<div class="sc-num" style="left:${ctr}%">${n} д</div>`; prevNum = ctr; }
    });
    h += '<div class="sc-today"></div>';
    if (c.free) {
      const r = c.runs[0], ctr = pct(r.from - c.start) + pct(r.to - r.from + 1) / 2, pos = Math.min(Math.max(ctr, 36), 64);
      h += `<div class="sc-conn" style="left:${ctr}%"></div><div class="sc-frlab" style="left:${pos}%">звільняться ${dm(c.free.from)}–${dmy(c.free.to)} · +${c.free.n} д.</div>`;
    }
    h += '</div>';
    if (c.runs.length) {
      h += '<div class="sc-chips">' + c.runs.map((r, i) => `<span class="sc-chip${i === 0 && c.free ? ' old' : ''}">${dm(r.from)}–${dm(r.to)} · ${r.to - r.from + 1} д${(i === c.runs.length - 1 && c.ongoing) ? ' · триває' : ''}</span>`).join('') + '</div>';
    } else h += '<div class="sc-empty">За останні 180 днів перебування немає.</div>';
    h += '<div class="sc-leg"><span><i style="background:#f97316"></i>перебування в зоні</span><span><i style="background:#22c55e"></i>дні, що звільняться</span></div></div>';
    box.innerHTML = h;
    if (c.ongoing && c.runs.length) {
      const o = periods.some(p => !p.out && dnum(p.in) !== null && dnum(p.in) < t - 60);
      if (o) box.insertAdjacentHTML('beforeend', '<div class="sc-warn">Є період без дати виїзду, який триває понад 60 днів. Якщо ви вже виїхали, вкажіть дату виїзду.</div>');
    }
  }
  async function renderSchLine() {
    const el = $('schLine'); if (!el) return;
    const c = schCompute(await schAllPeriods(), dnum(today()));
    el.className = 'fn-sch' + (c.left <= 0 ? ' bad' : c.left <= 15 ? ' warn' : '');
    el.textContent = c.left >= 0 ? `Шенген: ${c.used} з 90 днів · залишилось ${c.left}` : `Шенген: перевищено на ${-c.left} ${daysWord(-c.left)}`;
  }
  function schRefresh() { updateSchBadges(); renderSchSummary(); }
  function showSchStrip(kind, date) {
    const old = $('schStrip'); if (old) old.remove();
    clearTimeout(showSchStrip.t); clearTimeout(showSchStrip.w);
    if (dnum(date) === null) return;
    showSchStrip.w = setTimeout(() => showSchStripNow(kind, date), 450);
  }
  function showSchStripNow(kind, date) {
    const old = $('schStrip'); if (old) old.remove();
    clearTimeout(showSchStrip.t);
    const d = dnum(date); if (d === null) return;
    const el = document.createElement('div');
    el.id = 'schStrip'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="ss-txt">Дата ${kind === 'in' ? 'виїзду' : 'приїзду'} ${dmy(d)}. Записати як ${kind === 'in' ? 'в\'їзд у Шенген' : 'виїзд із Шенгену'}?</div><div class="ss-act"><button type="button" class="ss-ok">Записати</button></div><button type="button" class="ss-x" aria-label="Закрити">✕</button>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); clearTimeout(showSchStrip.t); };
    el.querySelector('.ss-x').onclick = close;
    el.querySelector('.ss-ok').onclick = () => {
      if (kind === 'in') sch.push({ in: date, out: '' });
      else {
        let k = -1;
        sch.forEach((p, i) => { if (p.in && !p.out && p.in <= date && (k < 0 || p.in >= sch[k].in)) k = i; });
        if (k >= 0) sch[k].out = date; else sch.push({ in: $('departureDate').value || '', out: date });
      }
      fillSchRows(); renderSchSummary(); scheduleSave(); close();
      if (typeof showToast === 'function') showToast('Записано у вкладку «Шенген»');
    };
    showSchStrip.t = setTimeout(close, 8000);
  }
  function buildSchengenUi() {
    const app = document.querySelector('.app-container'), tabs = document.querySelector('.pt-tabs');
    if (!app || !tabs) return;
    const st = document.createElement('style');
    st.textContent = `
      .pt-tabs{grid-template-columns:repeat(4,1fr) !important}
      .pt-tabs button{font-size:12.5px !important;padding:9px 2px !important}
      #schCard{display:none;flex-direction:column;gap:10px}
      .sc-card{background:var(--bg-subcard);border:1px solid var(--border-color);border-radius:14px;padding:12px}
      .sc-big{font-size:22px;font-weight:800}.sc-over{color:#ef4444}
      .sc-sub{font-size:12px;color:var(--text-muted);margin-top:2px}
      .sc-free{font-size:13px;margin-top:6px;line-height:1.4}
      .sc-card .grn{color:#22c55e;font-weight:700}
      .sc-hd{display:flex;justify-content:space-between;align-items:baseline;font-size:13px}
      .sc-hd span{font-size:11px;color:var(--text-muted)}
      .sc-scale{position:relative;height:104px;margin:6px 2px 0}
      .sc-mt{position:absolute;top:0;font-size:10px;color:var(--text-muted);transform:translateX(-50%)}
      .sc-tick{position:absolute;top:14px;height:34px;width:1px;background:var(--border-strong)}
      .sc-track{position:absolute;left:0;right:0;top:24px;height:24px;background:var(--bg-pill);border-radius:6px}
      .sc-seg{position:absolute;top:24px;height:24px;background:#f97316;border-radius:4px;min-width:3px}
      .sc-seg.old{box-shadow:0 0 0 2px #22c55e}
      .sc-num{position:absolute;top:51px;font-size:10px;font-weight:700;color:#f97316;transform:translateX(-50%);white-space:nowrap}
      .sc-today{position:absolute;right:0;top:12px;width:2px;height:38px;background:var(--text-main)}
      .sc-conn{position:absolute;top:50px;height:30px;width:2px;background:#22c55e;margin-left:-1px}
      .sc-frlab{position:absolute;top:80px;transform:translateX(-50%);white-space:nowrap;font-size:11px;font-weight:700;color:#22c55e;background:rgba(34,197,94,.14);border-radius:8px;padding:4px 10px}
      .sc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
      .sc-chip{font-size:11px;padding:4px 8px;border-radius:8px;background:var(--bg-pill);color:var(--text-secondary)}
      .sc-chip.old{box-shadow:inset 0 0 0 1.5px #22c55e}
      .sc-leg{display:flex;gap:14px;flex-wrap:wrap;margin-top:10px;font-size:11px;color:var(--text-muted)}
      .sc-leg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}
      .sc-empty{font-size:12px;color:var(--text-muted);padding:6px 0}
      .sc-warn{font-size:12px;color:#f59e0b;padding:8px 2px}
      .sc-row{display:grid;grid-template-columns:1fr 1fr auto 24px;gap:6px;align-items:end;padding:8px 0;border-top:1px solid var(--border-color)}
      .sc-row label{display:flex;flex-direction:column;gap:2px;min-width:0}
      .sc-row small{font-size:10px;color:var(--text-muted)}
      .sc-d{font-size:11px;font-weight:700;color:#f97316;min-width:44px;text-align:right;padding-bottom:10px;line-height:1.2}
      .sc-d.err{color:#ef4444}
      .sc-total{font-size:12px;color:var(--text-secondary);padding-top:6px}
      .fn-sch{border-top:1px solid var(--border-color);padding-top:8px;font-size:13px;font-weight:700;color:var(--text-secondary)}
      .fn-sch.warn{color:#f59e0b}.fn-sch.bad{color:#ef4444}
      #schStrip{position:fixed;z-index:95;left:8px;right:8px;top:max(8px,env(safe-area-inset-top));background:var(--bg-card);border:2px solid #ef4444;border-radius:14px;padding:12px 36px 12px 14px;box-shadow:0 0 0 3px rgba(239,68,68,.25),0 12px 30px rgba(0,0,0,.55);color:var(--text-main);animation:ssFade .3s ease-out,ssFloat 1.6s ease-in-out .3s infinite}
      @keyframes ssFade{from{opacity:0}to{opacity:1}}
      @keyframes ssFloat{0%,100%{transform:translateY(0);box-shadow:0 0 0 3px rgba(239,68,68,.25),0 12px 30px rgba(0,0,0,.55)}50%{transform:translateY(10px);box-shadow:0 0 0 6px rgba(239,68,68,.45),0 18px 34px rgba(0,0,0,.6)}}
      @media (prefers-reduced-motion:reduce){#schStrip{animation:ssFade .3s ease-out;box-shadow:0 0 0 6px rgba(239,68,68,.45),0 12px 30px rgba(0,0,0,.55)}}
      #schStrip .ss-txt{font-size:14px;line-height:1.4;font-weight:600}
      #schStrip .ss-act{margin-top:8px}
      #schStrip .ss-ok{background:#f97316;color:#fff;font-weight:700;font-size:13px;padding:7px 14px;border-radius:9px}
      #schStrip .ss-x{position:absolute;right:8px;top:6px;font-size:15px;color:var(--text-muted);padding:4px 6px}`;
    document.head.appendChild(st);

    const btn = document.createElement('button');
    btn.type = 'button'; btn.dataset.v = 'sch'; btn.textContent = 'Шенген';
    tabs.appendChild(btn);

    const card = document.createElement('section');
    card.id = 'schCard'; card.className = 'card';
    card.innerHTML = '<div id="schSummary"></div><div class="sc-card"><div class="pt-head" style="margin-bottom:0"><h2>Перетини кордону</h2></div><div id="schRows"></div><button type="button" id="schAdd" class="pt-add">+ Додати перетин</button><div class="sc-total" id="schTripTotal"></div></div>';
    const fin = $('finCard') || document.querySelector('#portsCard + *');
    (fin && fin.parentNode === app ? fin : $('portsCard')).after(card);

    const prev = tabs.onclick;
    tabs.onclick = e => {
      prev(e);
      const b = e.target.closest('button'); if (!b) return;
      card.style.display = b.dataset.v === 'sch' ? 'flex' : 'none';
      if (b.dataset.v === 'sch') { fillSchRows(); renderSchSummary(); }
    };
    card.addEventListener('input', e => {
      const row = e.target.closest('.sc-row'), f = e.target.dataset.f;
      if (!row || !f) return;
      sch[+row.dataset.i][f] = e.target.value;
      schRefresh(); scheduleSave();
    });
    card.addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        const i = +del.dataset.del, p = sch[i];
        if ((p.in || p.out) && !confirm('Видалити цей перетин?')) return;
        sch.splice(i, 1); fillSchRows(); renderSchSummary(); scheduleSave(); return;
      }
      if (e.target.closest('#schAdd')) { sch.push({ in: '', out: '' }); fillSchRows(); const f = card.querySelector(`.sc-row[data-i="${sch.length - 1}"] [data-f="in"]`); if (f) f.focus(); }
    });
    $('departureDate').addEventListener('change', e => {
      const v = e.target.value; if (!v || sch.some(p => p.in === v)) return;
      showSchStrip('in', v);
    });
    $('arrivalDate').addEventListener('change', e => {
      const v = e.target.value; if (!v || sch.some(p => p.out === v)) return;
      showSchStrip('out', v);
    });
    fillSchRows(); renderSchSummary();
  }

  /* ---------- Очищення дат виїзду й приїзду ---------- */
  const dtClearUpd = [];
  function updateDateClear() { dtClearUpd.forEach(f => f()); }
  function hideSchStrip() { const el = $('schStrip'); if (el) el.remove(); clearTimeout(showSchStrip.t); clearTimeout(showSchStrip.w); }
  function buildDateClear() {
    const st = document.createElement('style');
    st.textContent = `.dt-clear{position:absolute;top:-3px;width:24px;height:24px;border-radius:50%;background:var(--bg-pill);color:var(--text-muted);font-size:12px;font-weight:800;display:none;align-items:center;justify-content:center;border:1px solid var(--border-color)}
      .dt-clear:active{transform:scale(.92)}`;
    document.head.appendChild(st);
    [['departureDate', 'виїзду', 'in', 'right'], ['arrivalDate', 'приїзду', 'out', 'left']].forEach(([id, name, kind, side]) => {
      const inp = $(id); if (!inp) return;
      const field = inp.closest('.trip-field'); if (!field) return;
      field.style.position = 'relative';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dt-clear'; b.textContent = '✕';
      b.title = 'Очистити дату ' + name; b.setAttribute('aria-label', 'Очистити дату ' + name);
      b.style[side] = '0';
      field.appendChild(b);
      const upd = () => { b.style.display = inp.value ? 'flex' : 'none'; };
      inp.addEventListener('change', upd); inp.addEventListener('input', upd);
      dtClearUpd.push(upd); upd();
      b.onclick = () => {
        const old = inp.value; if (!old) return;
        const hit = sch.filter(p => p[kind] === old).length;
        let msg = `Очистити дату ${name} (${dmy(dnum(old))})?`;
        if (hit) msg += kind === 'in'
          ? '\n\nЗапис про в\'їзд у Шенген із цією датою у вкладці «Шенген» теж буде змінено.'
          : '\n\nДату виїзду з Шенгену, що збігається з цією датою, у вкладці «Шенген» теж буде очищено.';
        if (!confirm(msg)) return;
        if (kind === 'in') {
          sch = sch.filter(p => !(p.in === old && !p.out));
          sch.forEach(p => { if (p.in === old) p.in = ''; });
        } else sch.forEach(p => { if (p.out === old) p.out = ''; });
        inp.value = '';
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        hideSchStrip(); upd();
        fillSchRows(); renderSchSummary(); scheduleSave();
        if (typeof showToast === 'function') showToast('Дату очищено');
      };
    });
  }

  /* ---------- Версія додатка та оновлення ---------- */
  const APP_VERSION = '1.1.1';
  const CHANGELOG = [
    { v: '1.1.1', items: [
      'Виправлено: верхні кнопки списку рейсів були трохи обрізані'
    ] },
    { v: '1.1.0', items: [
      'Пошук і сортування рейсів закріплені разом з фінансами',
      'Кнопка «Назад»: з рейсу — до списку рейсів, зі списку — підтвердження виходу',
      'Оновлення потягненням вниз лишає на тому самому екрані й вкладці'
    ] },
    { v: '1.0.0', items: [
      'Вкладка «Шенген»: облік 90 днів із 180 та шкала звільнення днів',
      'Літри пального за місцем окремо від грошей',
      'Нова верхня панель і меню «Ще», назва «Мій Рейс»',
      'Ваші підгрупи стали стандартними',
      'Кнопки очищення дат виїзду й приїзду',
      'Номер версії та повідомлення про оновлення'
    ] }
  ];
  const SEEN_KEY = 'tripnotes_seen_version';
  const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
  let lastUpdCheck = 0, updateFound = null;
  function vmClose() { const m = $('verModal'); if (m) m.style.display = 'none'; }
  function vmShow(title, bodyHtml, buttons) {
    const m = $('verModal'); if (!m) return;
    $('vmTitle').textContent = title;
    $('vmBody').innerHTML = bodyHtml;
    const act = $('vmActs'); act.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.type = 'button'; el.textContent = b.text; if (b.main) el.className = 'main';
      el.onclick = b.fn; act.appendChild(el);
    });
    m.style.display = 'flex';
  }
  async function doUpdate() {
    try { await saveCurrent(); } catch (e) {}
    try { if (typeof syncNow === 'function' && getCfg()) await syncNow(); } catch (e) {}
    try {
      if (navigator.serviceWorker) { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }
    } catch (e) {}
    location.reload();
  }
  async function checkUpdate() {
    lastUpdCheck = Date.now();
    const sc = document.querySelector('script[src*="trips.js"]');
    if (!sc) return { status: 'nosrc' };
    try {
      const r = await fetch(sc.src, { cache: 'reload' });
      if (!r.ok) return { status: 'offline' };
      const m = /APP_VERSION\s*=\s*'(\d+(?:\.\d+){0,2})'/.exec(await r.text());
      if (!m) return { status: 'unknown' };
      if (cmpVer(m[1], APP_VERSION) > 0) { updateFound = m[1]; return { status: 'new', version: m[1] }; }
      updateFound = null; return { status: 'ok' };
    } catch (e) { return { status: 'offline' }; }
  }
  function showUpdatePrompt(v) {
    vmShow('Доступне оновлення', `<p>Вийшла нова версія додатка: <b>${escapeHtml(v)}</b>. Зараз у вас <b>${APP_VERSION}</b>.</p><p class="vm-m">Натисніть «Оновити», щоб завантажити зміни. Додаток перезапуститься, ваші рейси збережуться.</p>`, [
      { text: 'Оновити і перезапустити', main: true, fn: doUpdate },
      { text: 'Пізніше', fn: () => { try { sessionStorage.setItem('tripnotes_upd_dismiss', v); } catch (e) {} vmClose(); } }
    ]);
  }
  function showAbout() {
    const hist = CHANGELOG.map(c => `<div class="vm-ver">Версія ${c.v}</div><ul>${c.items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`).join('');
    const render = (msg, upd) => vmShow('Мій Рейс', `<p>Версія <b>${APP_VERSION}</b></p><p class="vm-m" id="vmStatus">${msg}</p><div class="vm-log">${hist}</div>`, [
      upd ? { text: 'Оновити і перезапустити', main: true, fn: doUpdate } : { text: 'Перевірити оновлення', main: true, fn: async () => {
        render('Перевіряю…', false);
        const r = await checkUpdate();
        if (r.status === 'new') render(`Є нова версія ${escapeHtml(r.version)}.`, true);
        else if (r.status === 'ok') render('У вас остання версія.', false);
        else if (r.status === 'offline') render('Не вдалося перевірити: немає зв\'язку.', false);
        else render('Не вдалося визначити версію на сервері.', false);
      } },
      { text: 'Закрити', fn: vmClose }
    ]);
    render(updateFound ? `Є нова версія ${escapeHtml(updateFound)}.` : '', !!updateFound);
  }
  function buildVersionUi() {
    const st = document.createElement('style');
    st.textContent = `
      #verModal{position:fixed;inset:0;z-index:97;background:rgba(0,0,0,.6);display:none;align-items:center;justify-content:center;padding:16px}
      .vm-box{width:100%;max-width:420px;max-height:86vh;overflow:auto;background:var(--bg-card);border:1px solid var(--border-color);border-radius:var(--radius-lg);padding:16px;display:flex;flex-direction:column;gap:10px;color:var(--text-main)}
      .vm-box h2{margin:0;font-size:17px;font-weight:800}
      .vm-box p{margin:0;font-size:14px;line-height:1.45}
      .vm-m{color:var(--text-muted);font-size:13px !important}
      .vm-ver{font-weight:800;font-size:13px;margin-top:6px}
      .vm-log ul{margin:4px 0 0;padding-left:18px;font-size:13px;line-height:1.5;color:var(--text-secondary)}
      .vm-acts{display:flex;gap:8px;flex-wrap:wrap}
      .vm-acts button{flex:1;min-width:130px;height:42px;border-radius:11px;font-size:13px;font-weight:700;background:var(--bg-pill);color:var(--text-main)}
      .vm-acts button.main{background:var(--accent);color:#fff}`;
    document.head.appendChild(st);
    const m = document.createElement('div');
    m.id = 'verModal';
    m.innerHTML = '<div class="vm-box"><h2 id="vmTitle"></h2><div id="vmBody"></div><div class="vm-acts" id="vmActs"></div></div>';
    document.body.appendChild(m);
    window.addEventListener('online', () => setTimeout(autoCheck, 2000));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastUpdCheck > 30 * 60e3) autoCheck(); });
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen !== APP_VERSION) {
      const cl = CHANGELOG.find(c => c.v === APP_VERSION);
      localStorage.setItem(SEEN_KEY, APP_VERSION);
      setTimeout(() => vmShow('Додаток оновлено', `<p>«Мій Рейс» оновлено до версії <b>${APP_VERSION}</b>.</p>${cl ? `<div class="vm-log"><div class="vm-ver">Що нового</div><ul>${cl.items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul></div>` : ''}`, [{ text: 'OK', main: true, fn: vmClose }]), 1200);
    } else setTimeout(autoCheck, 4000);
  }
  async function autoCheck() {
    const r = await checkUpdate();
    if (r.status !== 'new') return;
    let dis = ''; try { dis = sessionStorage.getItem('tripnotes_upd_dismiss') || ''; } catch (e) {}
    if (dis === r.version) return;
    if ($('verModal') && $('verModal').style.display === 'flex') return;
    showUpdatePrompt(r.version);
  }

  /* ---------- Верхня панель: підписи, меню «Ще», назва, статус збереження ---------- */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    }
    legacyCopy(text); return Promise.resolve();
  }
  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }
  function buildToolbar() {
    const bar = document.querySelector('.toolbar-actions'); if (!bar) return;
    const kids = Array.from(bar.children);
    const byTitle = t => kids.find(b => b.title === t);
    const byClick = c => bar.querySelector('button[onclick="' + c + '"]');
    const trips = byTitle('Усі рейси'), insp = $('toggleInspectorBtn'), prn = byTitle('Друк / PDF звіт'), theme = byClick('toggleTheme()');
    const hid = { groups: byClick('openGroupsModal()'), save: byClick('downloadBackupHtml()'), rep: byClick('copyReport()'), clr: byClick('askClearNote()') };
    const addLabel = (b, t) => { if (b && !b.querySelector('.icon-btn-label')) { const l = document.createElement('span'); l.className = 'icon-btn-label'; l.textContent = t; b.appendChild(l); } };
    addLabel(insp, 'Розбір'); addLabel(theme, 'Тема');

    const more = document.createElement('button');
    more.type = 'button'; more.className = 'icon-btn'; more.id = 'moreBtn'; more.title = 'Ще';
    more.innerHTML = '<span style="font-size:18px;line-height:14px;letter-spacing:1px">⋯</span><span class="icon-btn-label">Ще</span>';
    [trips, insp, prn, theme, more].forEach(b => { if (b) bar.appendChild(b); });
    Object.values(hid).forEach(b => { if (b) { b.style.display = 'none'; bar.appendChild(b); } });

    const st = document.createElement('style');
    st.textContent = `
      .toolbar-actions{gap:5px}
      .toolbar-actions .icon-btn{flex-direction:column;gap:2px;height:auto;min-height:42px;min-width:44px;padding:4px 6px}
      .toolbar-actions .icon-btn-label{display:block !important;font-size:10px;line-height:1.1;font-weight:600;white-space:nowrap}
      .brand-titles h1{font-size:15px}
      .save-status{font-size:0 !important;line-height:1;margin-top:3px}
      .save-status::before{content:'✓';font-size:13px;font-weight:800;color:#22c55e}
      .save-status[data-state="busy"]::before{content:'⟳';color:#f59e0b}
      #moreMenu{position:fixed;z-index:70;min-width:230px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.45);padding:6px;display:none}
      #moreMenu button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:11px 12px;border-radius:10px;font-size:14px;font-weight:600;color:var(--text-main);background:transparent}
      #moreMenu button:active{background:var(--bg-pill)}
      #moreMenu .mi-ic{width:20px;text-align:center}
      #moreMenu .danger{color:#ef4444}`;
    document.head.appendChild(st);

    const menu = document.createElement('div');
    menu.id = 'moreMenu';
    const items = [
      ['📋', 'Звіт (копіювати текст)', () => hid.rep && hid.rep.click()],
      ['🗂', 'Налаштування підгруп', () => hid.groups && hid.groups.click()],
      ['⬇', 'Зберегти копію .html', () => hid.save && hid.save.click()],
      ['📝', 'Копіювати підгрупи (текст)', async () => { await copyText(JSON.stringify(state.groups)); if (typeof showToast === 'function') showToast('Підгрупи скопійовано'); }],
      ['ℹ️', 'Про додаток · v' + APP_VERSION, () => showAbout()],
      ['🗑', 'Очистити нотатку', () => hid.clr && hid.clr.click(), 'danger']
    ];
    items.forEach(([ic, tx, fn, cls]) => {
      const b = document.createElement('button');
      b.type = 'button'; if (cls) b.className = cls;
      b.innerHTML = '<span class="mi-ic">' + ic + '</span><span>' + tx + '</span>';
      b.onclick = () => { menu.style.display = 'none'; fn(); };
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    more.onclick = e => {
      e.stopPropagation();
      if (menu.style.display === 'block') { menu.style.display = 'none'; return; }
      const r = more.getBoundingClientRect();
      menu.style.top = (r.bottom + 6) + 'px';
      menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
      menu.style.display = 'block';
    };
    document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.style.display = 'none'; });

    const h1 = document.querySelector('.brand-titles h1'); if (h1) h1.textContent = 'Мій Рейс';
    document.title = 'Мій Рейс';
    const ss = $('saveStatus');
    if (ss) {
      const upd = () => {
        const t = ss.textContent || '';
        ss.dataset.state = /Збереження/.test(t) ? 'busy' : 'ok';
        ss.title = t; ss.setAttribute('aria-label', t);
      };
      new MutationObserver(upd).observe(ss, { childList: true, characterData: true, subtree: true });
      upd();
    }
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
    const savedView = navLoad('view'), savedTab = navLoad('tab');
    db = await openDb();
    installHooks();
    applyDefaultGroups();
    const orig = window.persistAllState;
    window.persistAllState = function () {
      orig.apply(this, arguments);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveCurrent, 300);
    };
    const all = await getAll();
    if (!all.length) {
      curId = newId(); curCreated = Date.now();
      localStorage.setItem(CUR_KEY, curId);
      await saveCurrent(true);
    } else {
      applyTrip(all.find(t => t.id === curId) || all.sort((a, b) => (b.departure || '').localeCompare(a.departure || ''))[0]);
    }
    buildUi();
    buildPortsUi();
    buildSchengenUi();
    brandIcon();
    buildReportUi();
    buildSyncUi();
    buildToolbar();
    buildDateClear();
    buildVersionUi();
    showList();
    buildNav(savedView, savedTab);
    scheduleSync(1500);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }

  /* ---------- PWA ---------- */
  const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.json'; document.head.appendChild(l);
  const m = document.createElement('meta'); m.name = 'theme-color'; m.content = '#f97316'; document.head.appendChild(m);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();
