/* Costra API client + sync engine.
   Loaded before the app script. The app keeps its in-memory DB and localStorage
   cache; this file turns the difference between two saves into API calls. */
(function () {
  const cfg = Object.assign({ api: '', supabase: '', anon: '', token: null }, window.COSTRA_CONFIG || {});
  // staging override without a rebuild
  cfg.api = localStorage.getItem('costra_api') || cfg.api;
  cfg.supabase = localStorage.getItem('costra_supabase') || cfg.supabase;
  cfg.anon = localStorage.getItem('costra_anon') || cfg.anon;
  const TOKEN_KEY = 'costra_token';
  const QUEUE_KEY = 'costra_queue';
  const REJECT_KEY = 'costra_queue_rejected';   // writes the server refused; kept for the indicator, never replayed
  const WAKE_MS = 75000;

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '',
    wake: false,           // true while the API is starting up
    onWake: null,          // the app sets this to show the "بيجهز" screen
    pending: 0,
    rejected: 0,
    lastError: '',
  };

  function setWake(on) {
    state.wake = on;
    if (typeof state.onWake === 'function') state.onWake(on);
  }

  function headers(extra) {
    const h = Object.assign({ 'content-type': 'application/json' }, extra || {});
    if (state.token) h.authorization = 'Bearer ' + state.token;
    return h;
  }

  async function raw(path, opts) {
    if (!state.token || tokenExpired()) { try { await refreshSession(); } catch (e) { if (e.code === 'offline' || e.code === 'session_expired') throw e; } }
    let res;
    try {
      res = await fetch((cfg.api || '') + path, opts);
      if (res.status === 401 && readRefresh()) {
        await refreshSession();
        res = await fetch((cfg.api || '') + path, opts);
      }
    } catch (netErr) {
      // an expired session is not a network problem: hand it up as itself, so the app
      // stops retrying and shows the sign-in card while the local database and the
      // queue stay where they are
      if (netErr && (netErr.code === 'session_expired' || netErr.status === 401)) throw netErr;
      // a dropped connection or a sleeping instance is not something to show in English
      console.warn('[costra] network', netErr && netErr.message);
      const e = new Error('مش قادر أجيب البيانات، حاول تاني');
      e.status = 0;
      e.code = 'offline';
      throw e;
    }
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = { raw: text }; }
    if (!res.ok) {
      const code = body && body.error && body.error.code;
      const AR = {
        section_forbidden: 'مالكش صلاحية الشاشة دي',
        module_forbidden: 'الوحدة دي مش متاحة لدورك',
        branch_forbidden: 'الفرع ده مش من فروعك',
        read_only: 'الدور ده للعرض فقط — مفيش تعديل',
        company_forbidden: 'مالكش صلاحية على الشركة دي',
        founder_only: 'الشاشة دي للمؤسس فقط',
        license_expired: 'ترخيص الشركة انتهى — العرض والتصدير شغالين بس',
      };
      if (!AR[code]) { try { console.warn('[costra] api', code || res.status, body && body.error && body.error.message); } catch (_) {} }
      const err = new Error(AR[code] || 'حصلت مشكلة، حاول تاني');
      err.status = res.status;
      err.code = code;
      err.fields = body && body.error && body.error.fields;
      throw err;
    }
    return body;
  }

  /** API call that tolerates a sleeping free instance: 502/503/network retries for ~75s. */
  async function api(path, opts) {
    const started = Date.now();
    let delay = 2000;
    for (;;) {
      try {
        const out = await raw(path, Object.assign({}, opts, { headers: headers(opts && opts.headers) }));
        if (state.wake) setWake(false);
        return out;
      } catch (e) {
        const transient = !e.status || e.status === 502 || e.status === 503 || e.status === 504;
        if (!transient || Date.now() - started > WAKE_MS) { if (state.wake) setWake(false); throw e; }
        setWake(true);
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 1.6, 8000);
      }
    }
  }

  // ---------------------------------------------------------------- auth
  const RTOKEN_KEY = 'costra_refresh';
  const EXP_KEY = 'costra_exp';
  const REMEMBER_KEY = 'costra_remember';

  function readRefresh() {
    try { return localStorage.getItem(RTOKEN_KEY) || sessionStorage.getItem(RTOKEN_KEY) || ''; } catch (e) { return ''; }
  }
  function readExp() {
    try { return Number(localStorage.getItem(EXP_KEY) || sessionStorage.getItem(EXP_KEY) || 0); } catch (e) { return 0; }
  }
  function tokenExpired() {
    const exp = readExp();
    return Boolean(exp) && Date.now() > exp - 90000;
  }
  function writeSession(access, refresh, expiresIn) {
    state.token = access || '';
    const ttl = Number(expiresIn || 3600);
    const exp = String(Date.now() + ttl * 1000);
    try {
      const remember = localStorage.getItem(REMEMBER_KEY) !== '0';
      const keep = remember ? localStorage : sessionStorage;
      const drop = remember ? sessionStorage : localStorage;
      keep.setItem(TOKEN_KEY, state.token);
      if (refresh) keep.setItem(RTOKEN_KEY, refresh);
      keep.setItem(EXP_KEY, exp);
      drop.removeItem(TOKEN_KEY); drop.removeItem(RTOKEN_KEY); drop.removeItem(EXP_KEY);
    } catch (e) { /* private mode: keep it in memory */ }
  }
  function setRemember(on) {
    try { localStorage.setItem(REMEMBER_KEY, on ? '1' : '0'); } catch (e) {}
  }

  let refreshing = null;
  function refreshSession() {
    if (refreshing) return refreshing;
    const rt = readRefresh();
    if (!rt) { const e = new Error('انتهت الجلسة'); e.status = 401; e.code = 'session_expired'; return Promise.reject(e); }
    refreshing = (async () => {
      let network = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(cfg.supabase + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST',
            headers: { apikey: cfg.anon, 'content-type': 'application/json' },
            body: JSON.stringify({ refresh_token: rt }),
          });
          const body = await res.json().catch(() => ({}));
          if (res.ok) { writeSession(body.access_token, body.refresh_token || rt, body.expires_in); return body; }
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            const e = new Error('انتهت الجلسة'); e.status = 401; e.code = 'session_expired'; throw e;
          }
          network = true;
        } catch (e) {
          if (e.code === 'session_expired') throw e;
          network = true;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      const e = new Error('مفيش اتصال بالإنترنت');
      e.status = 0; e.code = network ? 'offline' : 'refresh_failed';
      throw e;
    })();
    return refreshing.then(
      (out) => { refreshing = null; return out; },
      (err) => { refreshing = null; throw err; },
    );
  }

  async function login(email, password, remember) {
    setRemember(remember !== false);
    let res;
    try {
      res = await fetch(cfg.supabase + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: cfg.anon, 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
    } catch (net) {
      const e = new Error('مفيش اتصال بالإنترنت — اتأكد من الشبكة وجرّب تاني');
      e.status = 0; e.code = 'offline'; throw e;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const bad = res.status === 400 || res.status === 401 || res.status === 403;
      const e = new Error(bad ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة' : 'تعذر الدخول دلوقتي — جرّب تاني بعد شوية');
      e.status = res.status; e.code = bad ? 'bad_credentials' : 'login_failed';
      throw e;
    }
    writeSession(body.access_token, body.refresh_token, body.expires_in);
    return body;
  }


  async function posLogin(pin) {
    let res;
    try {
      res = await fetch((cfg.api || '') + '/public/pos/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pin: String(pin) }),
      });
    } catch (net) {
      const e = new Error('مفيش اتصال بالإنترنت'); e.status = 0; e.code = 'offline'; throw e;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error('الرقم ده مش مقبول'); e.status = res.status;
      e.code = (body && body.error && body.error.code) || 'pin_rejected';
      throw e;
    }
    setRemember(true);
    writeSession(body.token, body.refresh_token, body.expires_in);
    try { localStorage.setItem('costra_till', '1'); } catch (e) {}
    return body;
  }

  async function passwordLoginFor(email, password) {
    return login(email, password, true);
  }

  function logout() {
    state.token = '';
    try { localStorage.removeItem('costra_till'); } catch (e) {}
    try {
      for (const k of [TOKEN_KEY, RTOKEN_KEY, EXP_KEY]) { localStorage.removeItem(k); sessionStorage.removeItem(k); }
    } catch (e) {}
  }

  const isLoggedIn = () => Boolean(state.token || readRefresh());

  async function bootstrap() {
    return api('/v1/bootstrap', { method: 'GET' });
  }

  async function session() {
    return api('/v1/session', { method: 'GET' });
  }

  // ---------------------------------------------------------------- diff -> ops
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  const SIMPLE = {
    items: {
      path: 'items',
      to: (r) => ({ id: r.id, code: r.code, name: r.name, category: r.category || '', price: r.price, active: r.active !== false }),
    },
    materials: {
      path: 'materials',
      to: (r) => ({
        id: r.id, code: r.code, name: r.name, unit: r.unit, kind: r.kind,
        base_price: r.basePrice, batch_yield: r.kind === 'prep' ? r.batchYield : undefined, active: r.active !== false,
      }),
    },
    branches: { path: 'branches', to: (r) => ({ id: r.id, code: r.code || r.name, name: r.name, active: r.active !== false }) },
    warehouses: { path: 'warehouses', to: (r) => ({ id: r.id, branch_id: r.branchId, code: r.code, name: r.name, active: r.active !== false }) },
    accounts: { path: 'accounts', to: (r) => ({ id: r.id, code: r.code, name: r.name, type: r.type, parent_id: r.parentId || null, level: r.level || 1 }) },
    employees: { path: 'employees', to: (r) => ({ id: r.id, employee_no: r.employeeNo, full_name: r.name, job_title: r.jobTitle || '', branch_id: r.branchId || null, base_salary: r.baseSalary || 0, active: r.active !== false }) },
    purchases: {
      path: 'purchases',
      to: (r) => ({
        id: r.id, branch_id: r.branchId, warehouse_id: r.whId, doc_date: r.date, material_id: r.matId,
        qty: r.qty, unit_price: r.price, supplier: r.supplier || null, invoice_no: r.invoiceNo || null, note: r.note || null,
        period: r.period,
      }),
    },
    sales: {
      path: 'sales',
      to: (r) => ({ id: r.id, branch_id: r.branchId, sale_date: r.date, item_id: r.itemId, qty: r.qty, unit_price: r.price, period: r.period }),
    },
    production: {
      path: 'production',
      to: (r) => ({ id: r.id, branch_id: r.branchId, prod_date: r.date, material_id: r.matId, qty_actual: r.qtyActual, period: r.period }),
    },
  };

  function companyOf(row, fallback) {
    return row.companyId || fallback;
  }

  function diffCollection(name, prevList, nextList, ops, fallbackCompany) {
    const def = SIMPLE[name];
    const prevById = new Map((prevList || []).map((r) => [r.id, r]));
    const nextById = new Map((nextList || []).map((r) => [r.id, r]));
    for (const [id, row] of nextById) {
      const before = prevById.get(id);
      const co = companyOf(row, fallbackCompany);
      if (!co) continue;
      const payload = def.to(row);
      if (!before) ops.push({ kind: 'create', path: `/v1/c/${co}/${def.path}`, body: payload });
      else if (!eq(def.to(before), payload)) ops.push({ kind: 'update', path: `/v1/c/${co}/${def.path}/${id}`, body: stripId(payload) });
    }
    for (const id of prevById.keys()) {
      if (nextById.has(id)) continue;
      const co = companyOf(prevById.get(id), fallbackCompany);
      if (co && ['purchases', 'sales', 'production'].includes(name)) ops.push({ kind: 'delete', path: `/v1/c/${co}/${def.path}/${id}` });
    }
  }

  const stripId = (o) => { const c = Object.assign({}, o); delete c.id; return c; };

  function diffRecipes(prevList, nextList, ops, fallbackCompany) {
    const key = (r) => r.ownerKind + ':' + r.ownerId;
    const prev = new Map((prevList || []).map((r) => [key(r), r]));
    for (const r of nextList || []) {
      const before = prev.get(key(r));
      if (before && eq(before.lines, r.lines)) continue;
      const co = fallbackCompany || (r.companyId || '');
      if (!co) continue;
      ops.push({
        kind: 'put',
        path: `/v1/c/${co}/recipes/${r.ownerKind}/${r.ownerId}`,
        body: { lines: (r.lines || []).map((l) => ({ material_id: l.matId, qty: l.qty, waste_pct: l.waste || 0 })) },
      });
    }
  }

  function diffCounts(prevList, nextList, ops, fallbackCompany) {
    const groupKey = (c) => [c.period, c.branchId, c.whId, c.type].join('|');
    const prev = new Map((prevList || []).map((c) => [c.id, c]));
    const next = new Map((nextList || []).map((c) => [c.id, c]));
    const touched = new Map();
    for (const [id, row] of next) {
      const before = prev.get(id);
      if (before && before.qty === row.qty) continue;
      const g = groupKey(row);
      if (!touched.has(g)) touched.set(g, { row, lines: [] });
      touched.get(g).lines.push({ material_id: row.matId, qty: row.qty });
    }
    for (const t of touched.values()) {
      const co = companyOf(t.row, fallbackCompany);
      if (!co) continue;
      ops.push({
        kind: 'put',
        path: `/v1/c/${co}/counts`,
        body: {
          period: t.row.period, branch_id: t.row.branchId, warehouse_id: t.row.whId,
          count_type: t.row.type, count_date: t.row.date, lines: t.lines,
        },
      });
    }
    for (const [id, row] of prev) {
      if (next.has(id)) continue;
      const co = companyOf(row, fallbackCompany);
      if (co) ops.push({ kind: 'delete', path: `/v1/c/${co}/counts/${id}` });
    }
  }

  function diffVar(prevVar, nextVar, ops, fallbackCompany) {
    if (!nextVar) return;
    const prevItems = new Map(((prevVar && prevVar.items) || []).map((i) => [i.id, i]));
    for (const it of nextVar.items || []) {
      const before = prevItems.get(it.id);
      const co = fallbackCompany;
      if (!co) continue;
      const payload = { id: it.id, title: it.title, category: it.category, applies_to: it.type || 'both', active: it.active !== false };
      if (!before) ops.push({ kind: 'create', path: `/v1/c/${co}/checklist-items`, body: payload });
      else if (!eq(before, it)) ops.push({ kind: 'update', path: `/v1/c/${co}/checklist-items/${it.id}`, body: stripId(payload) });
    }
    const prevRecs = new Map(((prevVar && prevVar.records) || []).map((r) => [r.id, r]));
    for (const rec of nextVar.records || []) {
      const before = prevRecs.get(rec.id);
      if (before && eq(before.entries, rec.entries)) continue;
      const co = fallbackCompany;
      if (!co) continue;
      ops.push({
        kind: 'put',
        path: `/v1/c/${co}/checklists/${rec.branchId}/${rec.date}/${rec.type}`,
        body: {
          entries: (rec.entries || []).map((e) => ({
            item_id: e.itemId, done: Boolean(e.done), note: e.note || null, photo_id: e.photoId || null,
          })),
        },
      });
    }
    const prevSops = new Map(((prevVar && prevVar.sops) || []).map((s) => [s.id, s]));
    for (const s of nextVar.sops || []) {
      const before = prevSops.get(s.id);
      const co = fallbackCompany;
      if (!co) continue;
      const payload = { id: s.id, title: s.title, category: s.category, steps: s.steps || '', archived: Boolean(s.archived) };
      if (!before) ops.push({ kind: 'create', path: `/v1/c/${co}/sops`, body: payload });
      else if (!eq(before, s)) ops.push({ kind: 'update', path: `/v1/c/${co}/sops/${s.id}`, body: stripId(payload) });
    }
  }

  /** Compute the API calls that take `prev` to `next`. */
  function plan(prev, next) {
    const ops = [];
    const co = (next.companies && next.companies[0] && next.companies[0].id) || (prev.companies && prev.companies[0] && prev.companies[0].id) || '';
    for (const name of Object.keys(SIMPLE)) diffCollection(name, prev[name], next[name], ops, co);
    diffRecipes(prev.recipes, next.recipes, ops, co);
    diffCounts(prev.counts, next.counts, ops, co);
    diffVar(prev.var, next.var, ops, co);

    const prevTr = new Map((prev.transfers || []).map((t) => [t.id, t]));
    for (const t of next.transfers || []) {
      if (prevTr.has(t.id)) continue;
      ops.push({
        kind: 'create',
        path: `/v1/c/${co}/transfers`,
        body: {
          doc_date: t.date, from_warehouse_id: t.fromWhId, to_warehouse_id: t.toWhId, note: t.note || null,
          lines: (t.lines || []).map((l) => ({ material_id: l.matId, qty: l.qty })),
        },
      });
    }
    const prevJ = new Set((prev.journal || []).map((j) => j.id));
    for (const j of next.journal || []) {
      if (prevJ.has(j.id)) continue;
      ops.push({
        kind: 'create',
        path: `/v1/c/${co}/journal`,
        body: {
          entry_date: j.date, memo: j.memo || '', ref: j.ref || null,
          lines: (j.lines || []).map((l) => ({ account_id: l.accountId, debit: l.debit || 0, credit: l.credit || 0 })),
        },
      });
    }
    // The POS code -> item map and the manual close steps are both kept in a bucket
    // per company once the app holds more than one company, so walk the companies and
    // read each company's own bucket. The single-company bootstrap is flat, and a flat
    // map belongs to the first company. Reading the top level instead sends a company
    // id where a POS code or a step key belongs, and the server refuses it.
    const companyIds = ((next.companies && next.companies.length ? next.companies : prev.companies) || []).map((c) => c.id);
    if (!companyIds.length) companyIds.push(co);
    const bucketFor = (m, cid) => {
      if (!m || typeof m !== 'object') return {};
      const nested = Object.values(m).some((v) => v && typeof v === 'object' && !Array.isArray(v));
      if (!nested) return cid === co ? m : {};
      return m[cid] && typeof m[cid] === 'object' && !Array.isArray(m[cid]) ? m[cid] : {};
    };

    // POS code -> item mapping
    for (const cid of companyIds) {
      const prevMap = bucketFor(prev.posMap, cid);
      const nextMap = bucketFor(next.posMap, cid);
      for (const code of Object.keys(nextMap)) {
        if (prevMap[code] === nextMap[code]) continue;
        ops.push({ kind: 'create', path: `/v1/c/${cid}/pos-map`, body: { pos_code: code, item_id: nextMap[code] } });
      }
    }

    // manual close steps (var review, report approval) belong to the latest period of
    // their own company
    for (const cid of companyIds) {
      const periods = (next.periods || []).filter((p) => String(p.companyId || cid) === String(cid));
      const lastPeriod = periods.length ? periods[periods.length - 1].id : null;
      if (!lastPeriod) continue;
      const prevSteps = bucketFor(prev.close && prev.close.steps, cid);
      const nextSteps = bucketFor(next.close && next.close.steps, cid);
      for (const k of Object.keys(nextSteps)) {
        if (Boolean(prevSteps[k]) === Boolean(nextSteps[k])) continue;
        ops.push({ kind: 'create', path: `/v1/c/${cid}/periods/${lastPeriod}/close`, body: { step_key: k, done: Boolean(nextSteps[k]) } });
      }
    }
    return ops;
  }

  // ---------------------------------------------------------------- queue + flush
  function readQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { return []; }
  }
  function writeQueue(list) {
    state.pending = list.length;
    if (list.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
    else localStorage.removeItem(QUEUE_KEY);
    if (typeof state.onPending === 'function') state.onPending(list.length);
  }

  function readRejected() {
    try { return JSON.parse(localStorage.getItem(REJECT_KEY) || '[]'); } catch (e) { return []; }
  }
  function parkRejected(op, err) {
    const list = readRejected().slice(-19);
    list.push({ path: op.path, kind: op.kind, at: new Date().toISOString(), error: (err && (err.code || err.status)) + ': ' + (err && err.message) });
    try { localStorage.setItem(REJECT_KEY, JSON.stringify(list)); } catch (e) { /* full */ }
    state.rejected = list.length;
    if (typeof state.onRejected === 'function') state.onRejected(list);
  }
  function clearRejected() {
    try { localStorage.removeItem(REJECT_KEY); } catch (e) {}
    state.rejected = 0;
    if (typeof state.onRejected === 'function') state.onRejected([]);
  }

  function enqueue(ops) {
    const list = readQueue().concat(ops.map((o) => ({ kind: o.kind, path: o.path, body: o.body, tries: 0, by: state.userId || null })));
    writeQueue(list);
  }

  let flushing = false;
  async function flush() {
    if (flushing || !state.token) return;
    flushing = true;
    let list = readQueue();
    try {
      while (list.length) {
        const op = list[0];
        if (op.by && state.userId && op.by !== state.userId) { list = list.slice(1); writeQueue(list); continue; }
        try {
          if (op.kind === 'delete') await api(op.path, { method: 'DELETE' });
          else if (op.kind === 'put') await api(op.path, { method: 'PUT', body: JSON.stringify(op.body) });
          else if (op.kind === 'update') await api(op.path, { method: 'PATCH', body: JSON.stringify(op.body) });
          else await api(op.path, { method: 'POST', body: JSON.stringify(op.body) });
        } catch (e) {
          if (op.kind === 'create' && (e.status === 409 || (e.code === 'duplicate'))) {
            // already on the server from an earlier attempt
          } else if (e.status === 403) {
            // queued write this session is not allowed to make: drop it quietly
            state.lastError = (e.code || e.status) + ': ' + e.message;
          } else if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
            // the server refused this write for good: park it for the indicator and
            // carry on with the rest, so one bad op never stops the queue or the screen
            state.lastError = (e.code || e.status) + ': ' + e.message;
            parkRejected(op, e);
          } else {
            list[0].tries = (list[0].tries || 0) + 1;
            writeQueue(list);
            return; // network or server waking: keep the rest queued
          }
        }
        list = list.slice(1);
        writeQueue(list);
      }
    } finally {
      flushing = false;
    }
  }

  window.addEventListener('online', () => { flush(); });

  window.CostraAPI = {
    state, login, logout, isLoggedIn, bootstrap, session, api, plan, enqueue, flush, readQueue, writeQueue,
    readRejected, clearRejected,
    refreshSession, setRemember, posLogin, passwordLoginFor,
    setUser: (id) => { state.userId = id || null; },
    setWakeHandler: (fn) => { state.onWake = fn; },
    setPendingHandler: (fn) => { state.onPending = fn; },
    setErrorHandler: (fn) => { state.onError = fn; },
    setRejectedHandler: (fn) => { state.onRejected = fn; },
  };
})();
