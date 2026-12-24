/* Costra cashier (POS) — a full till on top of the server API.
   Tables and open orders, order types, modifiers and notes, kitchen tickets per
   station with reprint, a per-user PIN, manager override for discount and void,
   a shift that compares expected with counted cash, and the action log.
   Works on a phone first: big taps, one column of decisions at a time. */
(function () {
  const API = () => window.CostraAPI;
  // a request that never comes back must not leave the till deaf: the guard's busy
  // flag would stay set and every later tap would be ignored. 25s and we give up,
  // clear the flag and draw from whatever state we have.
  // A write on the open order must leave the screen's total in step with the server.
  // The response to a write can be read before its own change is visible, which once
  // left a cashier looking at 1,234.50 while the order said 1,309.75. So after any
  // order write we re-read the order and hand that back; the callers assign it to
  // S.order and repaint. /close, /send and the order-level /void answer with things
  // the screen needs (change, tickets, payments), so they keep their own response.
  const KEEPS_RESPONSE = /\/close$|\/send$|\/void$/;
  const call = (path, opts) => {
    const method = (opts && opts.method) || 'GET';
    const m = /\/pos\/orders\/([0-9a-f-]{36})(\/|$)/.exec(path);
    const p = API().api(path, opts || {}).then(async (out) => {
      if (method === 'GET' || !m || KEEPS_RESPONSE.test(path)) return out;
      try { return await API().api(`/v1/c/${S.companyId}/pos/orders/${m[1]}`); } catch (e) { return out; }
    });
    const t = new Promise((_, rej) => setTimeout(() => {
      const e = new Error('timeout'); e.code = 'timeout'; e.status = 0; rej(e);
    }, 25000));
    return Promise.race([p, t]);
  };
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* A till serves one branch, so it serves one currency: the code appears in the
     header and on the total line, and every line item and grid cell stays a bare
     number. Repeating the symbol on 40 rows is noise over the digits he reads. */
  const tillCur = () => (typeof curOf === 'function' ? curOf(S.branchId) : 'EGP');
  const money = (n) => Lmoney(n);
  const moneyCur = (n) => (typeof LmoneyCur === 'function' ? bdi(LmoneyCur(n, tillCur())) : Lmoney(n));
  const clock = (iso) => Ltime(iso);
  const TYPE = { dine_in: 'till.type.dine_in', takeaway: 'till.type.takeaway', delivery: 'till.type.delivery' };
  const typeLabel = (k) => (TYPE[k] ? t(TYPE[k]) : (k || ''));

  let UNLOCKED = false;   // the PIN was accepted in this page life

  const S = {
    mounted: false,
    companyId: '', branchId: '',
    view: 'home',            // home | board | order | kitchen | shift
    menu: { items: [], stations: [] },
    board: { tables: [], orders: [], shift: null },
    order: null,
    tickets: [],
    station: '',
    shift: null,
    shiftInfo: null,
    log: [],
    orders: { rows: [], q: '', filter: 'all', open: '', loaded: false },
    cat: 'all',
    pin: { has: false, manager: false, ok: false, entry: '', confirm: '', stage: 'verify', error: '', busy: false },
    sheet: null,             // {kind:'line'|'pay'|'move'|'merge'|'mods'|'discount'|'reason', ...}
    mods: null,              // {item, chosen:{groupId:[modId]}, note}
    pay: { method: 'cash', amount: '', tendered: '', split: [] },
    toast: '',
    busy: false,
    loading: false,
    loadError: '',
  };

  const CSS = `
  .till{--r:14px;display:flex;flex-direction:column;min-height:calc(100vh - 56px);padding:12px;border-radius:0;background:radial-gradient(120% 90% at 50% 0%,#16324c 0%,#0b1b2b 58%,#081420 100%);font-family:inherit;color:#eaf1fb;--ink:#eaf1fb;--line:rgba(255,255,255,.14);--muted:#9fb0c9;--brand2:#e0b34a}
  .till *{box-sizing:border-box}
  .till .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}
  .till .grow{flex:1 1 auto;min-width:0}
  .till .btn{border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink);font:inherit;font-size:14px;padding:11px 14px;border-radius:12px;cursor:pointer;min-height:44px}
  .till .btn.primary{background:var(--brand2);border-color:var(--brand2);color:#0b1b2b;font-weight:800}
  .till .btn.warn{background:rgba(240,196,138,.16);border-color:rgba(240,196,138,.5);color:#f3cd94;font-weight:700}
  .till .btn.danger{background:rgba(240,180,180,.14);border-color:rgba(240,180,180,.5);color:#f2a9a9;font-weight:700}
  .till .btn.ghost{background:rgba(255,255,255,.03)}
  .till .btn:disabled{opacity:.45}
  .till .btn.sm{padding:8px 10px;font-size:12.5px;min-height:38px;border-radius:10px}
  .till h3{margin:0 0 8px;font-size:15px}
  .till .card{border:1px solid var(--line);border-radius:var(--r);padding:12px;background:rgba(255,255,255,.04);margin-bottom:10px}
  .till .muted{color:var(--muted);font-size:12.5px}
  .till .chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:8px;scrollbar-width:none}
  .till .chips::-webkit-scrollbar{display:none}
  .till .chips button{flex:0 0 auto;border:1px solid var(--line);background:rgba(255,255,255,.05);color:var(--muted);font:inherit;font-size:13px;padding:9px 13px;border-radius:999px;cursor:pointer;min-height:40px}
  .till .chips button.on{background:var(--brand2);color:#0b1b2b;border-color:var(--brand2);font-weight:800}
  .till .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  @media(min-width:700px){.till .grid{grid-template-columns:repeat(5,1fr)}}
  .till .tile{border:1px solid var(--line);background:rgba(255,255,255,.04);border-radius:12px;padding:10px 8px;text-align:center;cursor:pointer;font:inherit;color:var(--ink);min-height:64px;display:flex;flex-direction:column;justify-content:center;gap:3px}
  .till .tile b{font-size:13.5px;font-weight:700;line-height:1.25}
  .till .tile span{font-size:11.5px;color:var(--muted)}
  .till .tile.busy{background:rgba(224,179,74,.12);border-color:rgba(224,179,74,.55)}
  .till .tile.busy b{color:#f0c96f}
  .till .tile .ph{width:100%;height:56px;object-fit:cover;border-radius:9px;display:block;margin-bottom:4px;background:#f1f3f2}
  .till .tile .ph.empty{display:flex;align-items:center;justify-content:center;color:#a7aeac;font-weight:800;font-size:20px}
  .till .tile .amt{font-weight:700;color:#f0c96f;font-size:12.5px}
  .till .lines{display:flex;flex-direction:column;gap:8px}
  .till .line{border:1px solid var(--line);border-radius:12px;padding:9px 10px;background:rgba(255,255,255,.04);display:flex;gap:8px;align-items:flex-start}
  .till .line .nm{font-size:13.5px;font-weight:700}
  .till .line .mods{font-size:11.5px;color:#9ad3b6}
  .till .line .nt{font-size:11.5px;color:#f3cd94}
  .till .line .void{text-decoration:line-through;opacity:.55}
  .till .qty{display:flex;align-items:center;gap:6px}
  .till .qty button{width:34px;height:34px;border-radius:9px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:inherit;font-size:17px;line-height:1;cursor:pointer}
  .till .qty b{min-width:20px;text-align:center}
  .till .sheet{position:fixed;inset:0;background:rgba(12,24,20,.42);display:flex;align-items:flex-end;justify-content:center;z-index:80}
  .till .sheet .box{background:#0e2133;border:1px solid rgba(255,255,255,.12);color:#eaf1fb;width:100%;max-width:560px;border-radius:16px 16px 0 0;padding:14px;max-height:88vh;overflow:auto}
  @media(min-width:700px){.till .sheet{align-items:center}.till .sheet .box{border-radius:16px}}
  .till .sheet h3{font-size:16px}
  .till .sheet input,.till .sheet select{width:100%;padding:12px;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:11px;margin-bottom:8px;background:rgba(255,255,255,.06);color:inherit}
  .till .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .till .keys button{height:58px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:20px;font-weight:700;cursor:pointer}
  .till .pindots{display:flex;gap:8px;justify-content:center;margin:10px 0 14px}
  .till .pindots i{width:13px;height:13px;border-radius:50%;background:rgba(255,255,255,.22);display:block}
  .till .pindots i.on{background:var(--brand2)}
  .till .fld{display:block;font-size:12.5px;color:#9fb0c9;margin:12px 0 5px}
  .till .card .pinfield{display:block;width:100%;min-height:46px;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:#f4f7fb;color:#0b1b2b;font:inherit;font-size:18px;letter-spacing:.14em;text-align:center}
  .till .card .pinfield:focus{outline:2px solid #e0b34a;outline-offset:1px}

  .till .ostrip{display:flex;align-items:center;gap:8px;margin-bottom:10px}
  .till .ouser{font-size:12px;color:#9fb0c9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:28%}
  .till .osearch{flex:1;min-height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#eaf1fb;font:inherit;font-size:14px;padding:0 12px}
  .till .osearch::placeholder{color:#7d90a8}
  .till .ofilter{width:42px;height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#eaf1fb;display:grid;place-items:center}
  .till .ofilter svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
  .till .ofilter.on{border-color:#e0b34a;color:#e0b34a}
  .till .ochips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px}
  .till .ochip{flex:0 0 auto;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#9fb0c9;font:inherit;font-size:12.5px;padding:8px 12px;border-radius:999px}
  .till .ochip.on{background:#e0b34a;border-color:#e0b34a;color:#0b1b2b;font-weight:800}
  .till .olist{display:flex;flex-direction:column;gap:8px;padding-bottom:84px}
  .till .orow{border:1px solid rgba(255,255,255,.12);border-radius:14px;background:rgba(255,255,255,.04);overflow:hidden}
  .till .oline{display:flex;align-items:center;gap:8px;width:100%;padding:13px 12px;background:none;border:0;color:inherit;font:inherit;text-align:right}
  .till .onum{font-weight:800;font-size:14.5px;display:flex;align-items:center;gap:5px}
  .till .orush{font-style:normal;font-size:10px;font-weight:800;background:#e0b34a;color:#0b1b2b;border-radius:6px;padding:1px 5px}
  .till .otype{font-size:12.5px;color:#9fb0c9;white-space:nowrap}
  .till .otime{font-size:12.5px;color:#9fb0c9;margin-inline-start:auto;white-space:nowrap}
  .till .obr,.till .opay{display:none;font-size:12.5px;color:#9fb0c9;white-space:nowrap}
  .till .opill{font-size:11.5px;font-weight:700;border-radius:999px;padding:3px 9px;border:1px solid;justify-self:start;white-space:nowrap}
  .till .opill.s-new{color:#cfd8e3;border-color:rgba(255,255,255,.25)}
  .till .opill.s-preparing{color:#f3cd94;border-color:rgba(240,196,138,.55)}
  .till .opill.s-ready{color:#9ad3b6;border-color:rgba(154,211,182,.55)}
  .till .opill.s-served{color:#8fa3bb;border-color:rgba(143,163,187,.45)}
  .till .oamt{font-weight:800;font-size:14px;min-width:62px;text-align:left;white-space:nowrap}
  .till .ochev{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;opacity:.4;transition:transform .15s}
  .till .ochev.up{transform:rotate(180deg)}
  .till .odet{padding:0 12px 12px;display:grid;gap:6px;font-size:13px}
  .till .odet div{display:flex;justify-content:space-between;gap:10px}
  .till .odet span{color:#9fb0c9}
  .till .odet .btn{margin-top:6px;justify-self:start}
  .till .oempty{padding:24px 8px;text-align:center;color:#9fb0c9;font-size:13.5px}
  .till .onewbar{position:fixed;left:0;right:0;bottom:0;padding:10px 12px 14px;background:linear-gradient(to top,#081420 60%,rgba(8,20,32,0));z-index:20}
  .till .onew{width:100%;max-width:520px;margin:0 auto;display:block;padding:16px;border-radius:16px;border:1px solid #e0b34a;background:#e0b34a;color:#0b1b2b;font:inherit;font-size:17px;font-weight:800}
  @media(min-width:760px){
    .till .oline{display:grid;grid-template-columns:84px 78px 104px 86px 112px 78px 88px 20px;align-items:center;gap:8px}
    .till .otime{margin:0}
    .till .obr,.till .opay{display:block;overflow:hidden;text-overflow:ellipsis}
  }
  .till .totals{border-top:1px dashed var(--line);margin-top:10px;padding-top:10px;font-size:14px}
  .till .totals div{display:flex;justify-content:space-between;padding:3px 0}
  .till .totals .grand{font-size:19px;font-weight:800}
  .till .nav{order:-1;position:static;display:flex;gap:6px;background:transparent;border-bottom:1px solid var(--line);padding:0 0 8px;margin:0 0 12px;z-index:1}
  .till .nav button{flex:1;border:0;background:transparent;font:inherit;font-size:12.5px;color:var(--muted);padding:9px 4px;border-radius:10px;cursor:pointer;min-height:42px}
  .till .nav button.on{background:rgba(255,255,255,.12);color:#fff;font-weight:700}
  .till .toast{position:fixed;left:50%;transform:translateX(-50%);bottom:22px;background:#14201c;color:#fff;padding:10px 16px;border-radius:999px;font-size:13px;z-index:90}
  .till .tk{border:1px solid var(--line);border-radius:12px;padding:10px;margin-bottom:8px;background:rgba(255,255,255,.04)}
  .till .tk .hd{display:flex;justify-content:space-between;font-weight:700;font-size:13.5px;margin-bottom:6px}
  .till .tk ul{margin:0;padding-inline-start:18px;font-size:13px}
  .till .row2{display:flex;gap:8px}
  .till .row2>*{flex:1}
  `;

  function toast(msg) {
    S.toast = msg;
    render();
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { S.toast = ''; render(); }, 2600);
  }
  function fail(e) { toast(e && e.message ? e.message : t('till.error')); }

  // ---------------------------------------------------------------- data
  async function loadMenu() {
    S.menu = await call(`/v1/c/${S.companyId}/pos/menu?branch_id=${S.branchId}`);
  }
  async function loadBoard() {
    S.board = await call(`/v1/c/${S.companyId}/pos/board?branch_id=${S.branchId}`);
    S.shift = S.board.shift || null;
  }
  async function loadOrder(id) {
    S.order = await call(`/v1/c/${S.companyId}/pos/orders/${id}`);
  }
  async function loadTickets() {
    const q = S.station ? `&station_id=${S.station}` : '';
    const out = await call(`/v1/c/${S.companyId}/pos/tickets?branch_id=${S.branchId}&status=queued${q}`);
    S.tickets = out.tickets || [];
  }
  async function loadShift() {
    S.shiftInfo = await call(`/v1/c/${S.companyId}/pos/shift?branch_id=${S.branchId}`);
    S.shift = S.shiftInfo.shift;
  }
  async function loadOrders() {
    const f = S.orders.filter;
    const status = f === 'done' ? 'done' : 'active';
    const qs = `?branch_id=${S.branchId}&status=${status}` + (S.orders.q ? `&q=${encodeURIComponent(S.orders.q)}` : '');
    try {
      const out = await call(`/v1/c/${S.companyId}/pos/orders${qs}`);
      S.orders.rows = out.orders || [];
    } finally {
      // a refused or failed load shows the empty state with the error on top,
      // never an endless "loading orders"
      S.orders.loaded = true;
    }
  }

  async function loadLog() {
    const out = await call(`/v1/c/${S.companyId}/pos/log?branch_id=${S.branchId}&limit=40`);
    S.log = out.entries || [];
  }

  // ---------------------------------------------------------------- views
  function render() {
    const root = document.getElementById('page-pos');
    if (!root) return;
    root.innerHTML = `<style>${CSS}</style><div class="till">${
      S.view === 'home' ? viewHome()
      : S.view === 'pin' ? viewPin()
      : S.view === 'orders' ? viewOrders()
      : S.view === 'order' ? viewOrder()
      : S.view === 'kitchen' ? viewKitchen()
      : S.view === 'shift' ? viewShift()
      : viewBoard()
    }${sheetHtml()}${S.toast ? `<div class="toast">${esc(S.toast)}</div>` : ''}</div>`;
    if (window.I18N) I18N.apply(root);
  }

  function nav(active) {
    return `<div class="nav">
      <button data-act="go" data-view="home" class="${active === 'home' ? 'on' : ''}">${t('till.home')}</button>
      <button data-act="go" data-view="orders" class="${active === 'orders' ? 'on' : ''}">${t('till.orders')}</button>
      <button data-act="go" data-view="board" class="${active === 'board' ? 'on' : ''}">${t('till.floor')}</button>
      <button data-act="go" data-view="kitchen" class="${active === 'kitchen' ? 'on' : ''}">${t('till.kitchen')}</button>
      <button data-act="go" data-view="shift" class="${active === 'shift' ? 'on' : ''}">${t('till.shift')}</button>
    </div>`;
  }


  // The cashier's home: who is signed in, where, and the way into each screen,
  // then the shift controls. Only rows that lead somewhere real are listed.
  function viewHome() {
    const shift = S.shift;
    const open = Boolean(shift && shift.id);
    const row = (act, view, label, icon) => `<button class="home-row" data-act="${act}" data-view="${view}">
      <span class="home-ic">${icon}</span><span class="home-label">${label}</span>
      <svg class="home-chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>`;
    const ICON = {
      orders: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>',
      cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/></svg>',
      kitchen: '<svg viewBox="0 0 24 24"><path d="M4 20h16"/><path d="M6 20V9a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v11"/><path d="M9 6V4h6v2"/></svg>',
    };
    return `<div class="home">
      <img class="home-logo" src="assets/costra-lockup.png" alt="Costra" width="56" height="44" style="width:auto;height:44px;max-width:56%;object-fit:contain">
      <div class="home-ctx">
        <div class="home-l1">${esc(S.companyName)}</div>
        <div class="home-l2">${esc(S.branchName)} · ${tillCur()}</div>
        <div class="home-l3">${esc(S.userName)}</div>
      </div>
      <div class="home-list">
        ${row('go', 'orders', t('till.openOrders'), ICON.orders)}
        ${row('go', 'kitchen', t('till.kitchen'), ICON.kitchen)}
        ${row('go', 'shift', t('till.cashDrawer'), ICON.cash)}
      </div>
      <div class="home-shift">
        <div class="home-shift2">
          <button class="hbtn" data-act="clockIn">${open ? t('till.shiftOpen') : t('till.clockIn')}</button>
          <button class="hbtn ghost" data-act="homeBreak">${t('till.break')}</button>
        </div>
        <button class="hbtn ghost" data-act="endShift">${t('till.endShift')}</button>
        <button class="hbtn ghost" data-act="logoutTill">${t('till.signOut')}</button>
      </div>
      <div class="home-ver">${t('login.version')} <span dir="ltr">${esc(window.COSTRA_BUILD || '')}</span></div>
    </div>`;
  }

  function viewPin() {
    const p = S.pin;
    const dots = Array.from({ length: 6 }, (_, i) => `<i class="${i < p.entry.length ? 'on' : ''}"></i>`).join('');
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '↵']
      .map((k) => `<button data-act="pinKey" data-key="${k}">${k}</button>`).join('');
    if (!p.has) {
      return `<div class="card" style="max-width:420px;margin:24px auto">
        <h3>${t('till.pinFirstTitle')}</h3>
        <p class="muted">${t('till.pinFirstBody')}</p>
        <label class="fld" for="pinNew">${t('till.pin')}</label>
        <input id="pinNew" class="pinfield" inputmode="numeric" maxlength="8" autocomplete="new-password" value="${esc(p.entry)}">
        <label class="fld" for="pinNew2">${t('till.pinConfirm')}</label>
        <input id="pinNew2" class="pinfield" inputmode="numeric" maxlength="8" autocomplete="new-password" value="${esc(p.confirm)}">
        ${p.error ? `<p style="color:#9b1c1c;font-size:13px">${esc(p.error)}</p>` : ''}
        <button class="btn primary" style="width:100%" data-act="pinCreate" ${p.busy ? 'disabled' : ''}>${t('till.pinSaveOpen')}</button>
        <p class="muted" style="margin-top:8px">${t('till.pinWhy')}</p>
      </div>`;
    }
    return `<div class="card" style="max-width:420px;margin:18px auto;text-align:center">
      <h3>${t('till.pinTitle')}</h3>
      <p class="muted">${t('till.pinBody')}</p>
      <div class="pindots">${dots}</div>
      ${p.error ? `<p style="color:#9b1c1c;font-size:13px">${esc(p.error)}</p>` : ''}
      <div class="keys" dir="ltr">${keys}</div>
    </div>`;
  }


  const OSTATUS = { new: t('till.status.new'), preparing: t('till.status.preparing'), ready: t('till.status.ready'), served: t('till.status.served') };
  const OPAY = { none: t('till.pay.none'), cash: t('till.pay.cash'), card: t('till.pay.card'), wallet: t('till.pay.wallet'), other: t('till.pay.other'), mixed: t('till.pay.mixed') };

  function viewOrders() {
    const L = S.orders;
    const rows = L.rows.filter((o) => L.filter === 'all' || (L.filter === 'done' ? o.status_key === 'served' : o.status_key === L.filter));
    const day = (iso) => LdateShort(iso) + ' · ' + clock(iso);
    return `<div class="ostrip">
      <div class="ouser">${esc(S.userName)}</div>
      <input id="ordQ" class="osearch" type="search" placeholder="${t('till.search')}" value="${esc(L.q)}">
      <button class="ofilter ${L.filter !== 'all' && L.filter !== 'done' ? 'on' : ''}" data-act="ordFilter" title="${t('till.filter')}">${'<svg viewBox="0 0 24 24"><path d="M3 5h18M6 12h12M10 19h4"/></svg>'}</button>
    </div>
    ${L.filter !== 'all' || L.q ? `<div class="ochips">
      ${['all', 'new', 'preparing', 'ready', 'served'].map((k) => `<button class="ochip ${L.filter === k ? 'on' : ''}" data-act="ordPick" data-f="${k}">${k === 'all' ? t('till.all') : OSTATUS[k]}</button>`).join('')}
    </div>` : ''}
    <div class="olist">
      ${rows.length ? rows.map((o) => `
        <div class="orow">
          <button class="oline" data-act="ordToggle" data-id="${o.id}">
            <span class="onum">#${o.order_no}${o.rush ? '<i class="orush">' + t('till.rush') + '</i>' : ''}</span>
            <span class="otype">${esc(typeLabel(o.order_type))}</span>
            <span class="obr">${esc(o.branch_name || '')}</span>
            <span class="otime">${clock(o.opened_at)}</span>
            <span class="opill s-${o.status_key}">${OSTATUS[o.status_key] || o.status_key}</span>
            <span class="opay">${OPAY[o.payment] || o.payment}</span>
            <span class="oamt">${money(o.total)}</span>
            <svg class="ochev ${L.open === o.id ? 'up' : ''}" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          ${L.open === o.id ? `<div class="odet">
            <div><span>${t('shell.branch')}</span><b>${esc(o.branch_name || '')}</b></div>
            <div><span>${t('till.dateTime')}</span><b>${day(o.opened_at)}</b></div>
            <div><span>${t('till.customer')}</span><b>${esc(o.customer_name || '—')}</b></div>
            <div><span>${t('till.payment')}</span><b>${OPAY[o.payment] || o.payment}</b></div>
            <div><span>${t('till.cashier')}</span><b>${esc(o.opened_by || '')}</b></div>
            <button class="btn sm" data-act="openOrder" data-id="${o.id}">${t('till.openOrder')}</button>
          </div>` : ''}
        </div>`).join('') : `<div class="oempty">${L.loaded ? t('till.noOrdersFilter') : t('till.loadingOrders')}</div>`}
    </div>
    <div class="onewbar"><button class="onew" data-act="newOrder" data-type="dine_in">${t('till.newOrder')}</button></div>`;
  }

  function viewBoard() {
    if (S.loading) {
      return `<div class="card" style="margin-top:16px;text-align:center;padding:26px 16px">
        <h3 style="margin:0 0 6px">${t('till.preparing')}</h3>
        <div class="muted">${t('till.preparingSub')}</div>
      </div>`;
    }
    if (S.loadError) {
      return `<div class="card" style="margin-top:16px">
        <h3>${t('till.notOpen')}</h3>
        <div class="muted">${esc(S.loadError)}</div>
        <button class="btn primary" style="width:100%;margin-top:10px" data-act="retryLoad">${t('till.retry')}</button>
      </div>`;
    }
    const b = S.board;
    const tables = b.tables || [];
    const open = b.orders || [];
    const busy = tables.filter((t) => t.order_id).length;
    return `<div class="bar">
        <div class="grow"><h3 style="margin:0">${t('till.floor')}</h3>
          <div class="muted">${busy} ${t('till.busy')} ${tables.length} · ${open.length} ${t('till.openOrdersCount')} · ${S.shift ? t('till.shiftOpen') : t('till.noShift')}</div></div>
        <button class="btn sm ghost" data-act="refresh">${t('till.refresh')}</button>
      </div>
      <div class="chips">
        <button data-act="newOrder" data-type="takeaway">${t('till.takeaway')}</button>
        <button data-act="newOrder" data-type="delivery">${t('till.delivery')}</button>
        ${S.shift ? '' : `<button data-act="openShift">${t('till.openShift')}</button>`}
      </div>
      <div class="grid">
        ${tables.map((tb) => `<button class="tile ${tb.order_id ? 'busy' : ''}" data-act="${tb.order_id ? 'openOrder' : 'newOrder'}"
            data-id="${esc(tb.order_id || '')}" data-table="${esc(tb.table_id)}" data-type="dine_in">
            <b>${esc(tb.code)}</b>
            <span>${esc(tb.area || '')} · ${tb.seats} ${t('till.seats')}</span>
            ${tb.order_id ? `<span class="amt">#${esc(tb.order_no)} · ${money(tb.total)}</span>` : `<span>${t('till.free')}</span>`}
          </button>`).join('') || `<div class="muted">${t('till.noTables')}</div>`}
      </div>
      ${open.length ? `<div class="card" style="margin-top:12px"><h3>${t('till.openOrders')}</h3><div class="lines">
        ${open.map((o) => `<div class="line" data-act="openOrder" data-id="${esc(o.id)}" style="cursor:pointer">
          <div class="grow"><div class="nm">#${esc(o.order_no)} · ${esc(typeLabel(o.order_type))}${o.table_code ? ' · ' + esc(o.table_code) : ''}</div>
            <div class="muted">${o.line_count} ${t('till.lines')} · ${t('till.openedAt')} ${clock(o.opened_at)}</div></div>
          <div style="text-align:end"><b>${money(o.total)}</b></div>
        </div>`).join('')}
      </div></div>` : ''}
      ${nav('board')}`;
  }

  function viewOrder() {
    const o = S.order;
    if (!o) return `<div class="card">${t('till.noOrder')}</div>${nav('board')}`;
    // only the items this order's type is allowed to sell
    const sellable = (S.menu.items || []).filter((i) =>
      !Array.isArray(i.order_types) || i.order_types.length === 0 || i.order_types.includes(o.order_type));
    const items = sellable.filter((i) => S.cat === 'all' || (i.category || 'أخرى') === S.cat);
    const cats = Array.from(new Set(sellable.map((i) => i.category || 'أخرى')));
    const live = (o.lines || []).filter((l) => l.status !== 'void');
    return `<div class="bar">
        <button class="btn sm ghost" data-act="back">${I18N.lang() === 'ar' ? '→' : '←'} ${t('till.floor')}</button>
        <div class="grow" style="text-align:center">
          <b>#${esc(o.order_no)} · ${esc(typeLabel(o.order_type))}${o.table_code ? ' · ' + esc(o.table_code) : ''}</b>
          <div class="muted">${o.guests} ${t('till.guests')} · ${live.length} ${t('till.lines')}</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <button class="btn sm ${o.rush ? 'primary' : 'ghost'}" data-act="toggleRush" title="${t('till.rush')}">${t('till.rush')}</button>
          <button class="btn sm ghost" data-act="refreshOrder">${t('till.refresh')}</button>
        </div>
      </div>
      <div class="chips">
        <button class="${S.cat === 'all' ? 'on' : ''}" data-act="cat" data-cat="all">${t('till.all')}</button>
        ${cats.map((c) => `<button class="${S.cat === c ? 'on' : ''}" data-act="cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      ${items.length ? `<div class="grid">
        ${items.map((i) => `<button class="tile" data-act="addItem" data-id="${esc(i.id)}">
          ${i.photo_url
            ? `<img class="ph" src="${esc(i.photo_url)}" alt="" loading="lazy">`
            : `<span class="ph empty" aria-hidden="true">${esc((i.name || '؟').trim().charAt(0))}</span>`}
          <b>${esc(i.name)}</b><span>${money(i.price)}</span>${i.groups && i.groups.length ? `<span>${t('till.addons')}</span>` : ''}${i.variants && i.variants.length > 1 ? `<span>${i.variants.length} ${t('till.sizes')}</span>` : ''}
        </button>`).join('')}
      </div>` : `<div class="card muted">${t('till.noItems')}</div>`}
      <div class="card" style="margin-top:12px">
        <h3>${t('till.order')}</h3>
        <div class="lines">
          ${(o.lines || []).map((l) => `<div class="line">
            <div class="grow">
              <div class="nm ${l.status === 'void' ? 'void' : ''}">${esc(l.name)}${l.status === 'sent' ? ` <span class="muted">${t('till.sent')}</span>` : ''}${l.status === 'void' ? ` <span class="muted">${t('till.voided')}</span>` : ''}</div>
              ${(l.modifiers || []).length ? `<div class="mods">+ ${l.modifiers.map((m) => esc(m.name)).join(' · ')}</div>` : ''}
              ${l.note ? `<div class="nt">📝 ${esc(l.note)}</div>` : ''}
              <div class="muted">${money(l.unit_price)} × ${l.qty}</div>
            </div>
            <div style="text-align:end">
              <b>${money(l.net)}</b>
              ${l.status !== 'void' ? `<div class="qty" style="margin-top:6px">
                <button data-act="qtyMinus" data-id="${esc(l.id)}">−</button>
                <b>${l.qty}</b>
                <button data-act="qtyPlus" data-id="${esc(l.id)}">+</button>
              </div>
              <button class="btn sm ghost" style="margin-top:6px" data-act="lineSheet" data-id="${esc(l.id)}">${t('till.edit')}</button>` : ''}
            </div>
          </div>`).join('') || `<div class="muted">${t('till.orderEmpty')}</div>`}
        </div>
        <div class="custbox" style="margin-top:10px;border-top:1px solid var(--line,#e5e5e5);padding-top:8px">
          <div class="crow" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="muted">${t('till.customer')}</span>
            ${o.customer_name || o.customer_phone
              ? `<b>${esc(o.customer_name || '')}</b> <span class="muted">${esc(o.customer_phone || '')}</span>
                 <button class="btn sm ghost" data-act="custClear" title="${t('till.customer')}">✕</button>`
              : `<input id="custQ" class="csearch" style="flex:1;min-width:140px;padding:8px;border:1px solid var(--line,#e5e5e5);border-radius:8px" type="tel" inputmode="tel" placeholder="${t('till.customer')} — 01xxxxxxxxx" value="${esc(S.custQ || '')}">`}
          </div>
          ${!o.customer_name && !o.customer_phone && (S.custHits || []).length
            ? `<div class="chits" style="display:flex;flex-direction:column;gap:6px;margin-top:8px">${S.custHits.map((c) => `<button class="chit" style="text-align:start;padding:8px;border:1px solid var(--line,#e5e5e5);border-radius:8px;background:none" data-act="custPick" data-id="${esc(c.id)}">
                 <b>${esc(c.name || c.phone || '')}</b> <span class="muted">${esc(c.phone || '')}</span>
                 <span class="cpill">${c.visits} ${t('till.visits')} · ${money(c.spend)}</span></button>`).join('')}</div>`
            : ''}
          ${!o.customer_name && !o.customer_phone && !(S.custHits || []).length && (S.custQ || '').replace(/\D/g, '').length >= 6
            ? `<div class="chits" style="display:flex;flex-direction:column;gap:6px;margin-top:8px"><button class="chit new" style="text-align:start;padding:8px;border:1px dashed var(--line,#e5e5e5);border-radius:8px;background:none" data-act="custNew">${t('till.customerNew')} ${esc(S.custQ)}</button></div>` : ''}
        </div>
        <div class="totals">
          <div><span>${t('till.subtotal')}</span><b>${money(o.subtotal)}</b></div>
          ${Number(o.discount_total) ? `<div><span>${t('till.discount')}</span><b>− ${money(o.discount_total)}</b></div>` : ''}
          ${Number(o.tax_total) ? `<div><span>${t('till.tax')}</span><b>${money(o.tax_total)}</b></div>` : ''}
          <div class="grand"><span>${t('till.total')}</span><b>${moneyCur(o.total)}</b></div>
        </div>
        <div class="row2" style="margin-top:10px">
          ${o.status === 'closed' ? '' : `<button class="btn warn" data-act="discount">${t('till.discount')}</button>
          <button class="btn ghost" data-act="moveSheet">${t('till.moveMerge')}</button>`}
        </div>
        ${o.order_type === 'delivery' ? `<div class="card" style="margin-top:10px">
          <h3>${t('till.type.delivery')}</h3>
          <div class="muted">${esc(o.channel_name || o.customer_name || '—')}${o.driver_name ? ' · ' + esc(o.driver_name) : ''}</div>
          ${o.delivery_status === 'delivered'
            ? `<div class="muted" style="margin-top:8px">✓ ${t('delivery.markDelivered')}</div>`
            : (o.driver_id
              ? `<div class="muted" style="margin-top:8px">${t('delivery.markDelivered')} — ${esc(o.driver_name || '')}</div>`
              : `<button class="btn primary" style="width:100%;margin-top:8px" data-act="markDelivered">${t('delivery.markDelivered')}</button>`)}
        </div>` : ''}
        ${o.status === 'closed' ? '' : `<div class="row2" style="margin-top:8px">
          <button class="btn" data-act="send" ${live.some((l) => l.status === 'new') ? '' : 'disabled'}>${t('till.send')}</button>
          <button class="btn primary" data-act="paySheet" ${live.length ? '' : 'disabled'}>${t('till.pay')} ${money(o.total)}</button>
        </div>`}
        <button class="btn danger" style="width:100%;margin-top:8px" data-act="voidOrder">${o.status === 'closed' ? t('till.refund') : t('till.voidOrder')}</button>
      </div>
      ${nav('board')}`;
  }

  function viewKitchen() {
    const stations = S.menu.stations || [];
    return `<div class="bar">
        <div class="grow"><h3 style="margin:0">${t('till.kitchen')}</h3><div class="muted">${S.tickets.length} ${t('till.ticketsWaiting')}</div></div>
        <button class="btn sm ghost" data-act="refreshTickets">${t('till.refresh')}</button>
      </div>
      <div class="chips">
        <button class="${S.station ? '' : 'on'}" data-act="station" data-id="">${t('till.allStations')}</button>
        ${stations.map((s) => `<button class="${S.station === s.id ? 'on' : ''}" data-act="station" data-id="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
      </div>
      ${S.tickets.length ? S.tickets.map((tk) => `<div class="tk">
        <div class="hd"><span>${t('till.ticket')} #${esc(tk.ticket_no)}</span><span>${clock(tk.created_at)}${tk.reprints ? ' ' + t('till.reprintShort') + ' ' + tk.reprints : ''}</span></div>
        <div class="muted" style="margin-bottom:6px">${t('till.orderNo')}${esc(tk.payload.order_no)}${tk.payload.table ? ' · ' + t('till.table') + ' ' + esc(tk.payload.table) : ''} · ${esc(typeLabel(tk.payload.order_type))}${tk.payload.guests ? ' · ' + tk.payload.guests + ' ' + t('till.guests') : ''}</div>
        <ul>${(tk.payload.lines || []).map((l) => `<li>${l.qty} × ${esc(l.name)}${(l.modifiers || []).length ? ' — ' + l.modifiers.map(esc).join('، ') : ''}${l.note ? ' <b>(' + t('till.note') + ': ' + esc(l.note) + ')</b>' : ''}</li>`).join('')}</ul>
        <div class="row2" style="margin-top:8px">
          <button class="btn sm" data-act="printTicket" data-id="${esc(tk.id)}">${t('till.printed')}</button>
          <button class="btn sm ghost" data-act="reprintTicket" data-id="${esc(tk.id)}">${t('till.reprint')}</button>
        </div>
      </div>`).join('') : `<div class="card muted">${t('till.noTickets')}</div>`}
      <div class="card muted">${t('till.printNote')}</div>
      ${nav('kitchen')}`;
  }

  function viewShift() {
    const si = S.shiftInfo || {};
    const sh = si.shift;
    return `<div class="bar"><div class="grow"><h3 style="margin:0">${t('till.shift')}</h3>
      <div class="muted">${sh ? t('till.openSince') + ' ' + clock(sh.opened_at) : t('till.noOpenShift')}</div></div>
      <button class="btn sm ghost" data-act="refreshShift">${t('till.refresh')}</button></div>
      ${sh ? `<div class="card">
        <div class="totals">
          <div><span>${t('till.openingCash')}</span><b>${money(sh.opening_float)}</b></div>
          <div><span>${t('till.shiftSales')}</span><b>${money(si.sales)}</b></div>
          <div><span>${t('till.receipts')}</span><b>${si.orders || 0}</b></div>
          <div><span>${t('till.cashInDrawer')}</span><b>${money(si.cash)}</b></div>
          <div><span>${t('till.cardWallet')}</span><b>${money(si.other)}</b></div>
          <div class="grand"><span>${t('till.expected')}</span><b>${money(si.expected_cash)}</b></div>
          ${si.breaks && si.breaks.breaks ? `<div><span>${t('till.breaks')}</span><b>${Math.round((si.breaks.break_seconds || 0) / 60)} ${t('till.minutes')}${si.breaks.open_break_at ? ' ' + t('till.onBreakNow') : ''}</b></div>` : ''}
        </div>
        <div class="row2" style="margin-top:10px">
          <input id="counted" inputmode="decimal" placeholder="${t('till.countedCash')}" value="${esc(S.pay.counted || '')}" style="padding:12px;font:inherit;font-size:16px;border:1px solid var(--line,#d9e2dd);border-radius:11px">
          <button class="btn primary" data-act="closeShift">${t('till.closeShift')}</button>
        </div>
        ${S.shiftResult ? `<div class="card" style="margin-top:10px;background:#f6faf8">
          <b>${S.shiftResult.over_short === 'over' ? t('till.over') : S.shiftResult.over_short === 'short' ? t('till.short') : t('till.balanced')}</b>
          <div class="muted">${t('till.expectedShort')} ${money(S.shiftResult.expected_cash)} · ${t('till.countedShort')} ${money(S.shiftResult.counted_cash)} · ${t('till.diff')} ${money(S.shiftResult.difference)}</div>
        </div>` : ''}
      </div>` : `<div class="card">
        <h3>${t('till.openShift')}</h3>
        <p class="muted">${t('till.openShiftBody')}</p>
        <input id="float" inputmode="decimal" placeholder="${t('till.openingCash')}" style="padding:12px;font:inherit;font-size:16px;border:1px solid var(--line,#d9e2dd);border-radius:11px;width:100%;margin-bottom:8px">
        <button class="btn primary" style="width:100%" data-act="openShift">${t('till.openShift')}</button>
      </div>`}
      <div class="card"><h3>${t('till.activity')}</h3>
        <div class="lines">
          ${(S.log || []).map((e) => `<div class="line"><div class="grow">
            <div class="nm">${esc(logLabel(e.action))}</div>
            <div class="muted">${esc(e.user_email || '')} · ${clock(e.at)}${e.payload && e.payload.order_no ? ' · ' + t('till.orderNo') + esc(e.payload.order_no) : ''}${e.payload && e.payload.amount !== undefined ? ' · ' + money(e.payload.amount) : ''}${e.payload && e.payload.reason ? ' · ' + esc(e.payload.reason) : ''}</div>
          </div></div>`).join('') || `<div class="muted">${t('till.noActivity')}</div>`}
        </div>
      </div>
      ${nav('shift')}`;
  }

  const LOG_KEYS = {
    'pos.order.open': 'till.log.open', 'pos.line.add': 'till.log.lineAdd', 'pos.line.edit': 'till.log.lineEdit',
    'pos.line.void': 'till.log.lineVoid', 'pos.discount': 'till.log.discount', 'pos.order.move': 'till.log.move',
    'pos.order.merge': 'till.log.merge', 'pos.send': 'till.log.send', 'pos.order.close': 'till.log.close',
    'pos.order.void': 'till.log.void', 'pos.ticket.reprint': 'till.log.reprint',
    'pos.shift.open': 'till.log.shiftOpen', 'pos.shift.close': 'till.log.shiftClose', 'pos.pin.set': 'till.log.pin',
  };
  function logLabel(a) { return LOG_KEYS[a] ? t(LOG_KEYS[a]) : a; }

  // ---------------------------------------------------------------- sheets
  function sheetHtml() {
    const s = S.sheet;
    if (!s) return '';
    if (s.kind === 'line') {
      const l = (S.order.lines || []).find((x) => x.id === s.id) || {};
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${esc(l.name || '')}</h3>
        <input id="lineNote" placeholder="${t('till.lineNote')}" value="${esc(l.note || '')}">
        <div class="row2">
          <button class="btn" data-act="saveNote" data-id="${esc(l.id)}">${t('till.saveNote')}</button>
          <button class="btn danger" data-act="voidSheet" data-id="${esc(l.id)}">${t('till.voidLine')}</button>
        </div>
      </div></div>`;
    }
    if (s.kind === 'void') {
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${t('till.voidLineTitle')}</h3>
        <input id="voidReason" placeholder="${t('till.voidReason')}" value="${esc(s.reason || '')}">
        <input id="voidPin" inputmode="numeric" maxlength="8" placeholder="${t('till.managerPin')}">
        <button class="btn danger" style="width:100%" data-act="doVoid" data-id="${esc(s.id)}">${t('till.confirmVoid')}</button>
      </div></div>`;
    }
    if (s.kind === 'discount') {
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${t('till.discountTitle')}</h3>
        <input id="discVal" inputmode="decimal" placeholder="${t('till.discountValue')}" value="${esc(s.value || '')}">
        <div class="row2" style="margin-bottom:8px">
          <button class="btn sm ${s.mode === 'percent' ? 'primary' : ''}" data-act="discMode" data-mode="percent">${t('till.percent')}</button>
          <button class="btn sm ${s.mode === 'amount' ? 'primary' : ''}" data-act="discMode" data-mode="amount">${t('till.amount')}</button>
        </div>
        <input id="discPin" inputmode="numeric" maxlength="8" placeholder="${t('till.managerPin')}">
        <button class="btn primary" style="width:100%" data-act="doDiscount">${t('till.applyDiscount')}</button>
      </div></div>`;
    }
    if (s.kind === 'move') {
      const busyIds = (S.board.orders || []).filter((o) => o.id !== S.order.id);
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${t('till.moveTitle')}</h3>
        <div class="grid">
          ${(S.board.tables || []).filter((tb) => !tb.order_id).map((tb) => `<button class="tile" data-act="doMove" data-id="${esc(tb.table_id)}"><b>${esc(tb.code)}</b><span>${esc(tb.area || '')}</span></button>`).join('') || `<div class="muted">${t('till.noFreeTables')}</div>`}
        </div>
        <h3 style="margin-top:12px">${t('till.orMerge')}</h3>
        ${busyIds.map((o) => `<button class="btn ghost" style="width:100%;margin-bottom:6px" data-act="doMerge" data-id="${esc(o.id)}">#${esc(o.order_no)} · ${money(o.total)}${o.table_code ? ' · ' + esc(o.table_code) : ''}</button>`).join('') || `<div class="muted">${t('till.noOtherOrders')}</div>`}
      </div></div>`;
    }
    if (s.kind === 'variant') {
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${esc(s.item.name)}</h3>
        <div class="muted" style="margin-bottom:8px">${t('till.chooseSize')}</div>
        ${(s.item.variants || []).map((v) => `<button class="btn" style="width:100%;margin-bottom:8px" data-act="pickVariant" data-id="${esc(v.id)}">${esc(v.name)}</button>`).join('')}
        <button class="btn ghost" style="width:100%" data-act="closeSheet">${t('till.cancel')}</button>
      </div></div>`;
    }
    if (s.kind === 'mods') {
      const it = S.mods.item;
      const chosen = S.mods.chosen;
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${esc(it.name)}</h3>
        ${(it.groups || []).map((g) => `<div style="margin-bottom:10px">
          <div class="muted">${esc(g.name)}${g.required ? ' ' + t('till.required') : ''}${g.max_select > 1 ? ' ' + t('till.upTo') + ' ' + g.max_select : ''}</div>
          <div class="chips" style="flex-wrap:wrap">
            ${(g.modifiers || []).map((m) => {
              const on = (chosen[g.id] || []).indexOf(m.id) >= 0;
              return `<button class="${on ? 'on' : ''}" data-act="modToggle" data-group="${esc(g.id)}" data-id="${esc(m.id)}" data-max="${g.max_select}">${esc(m.name)}${Number(m.price) ? ' +' + money(m.price) : ''}</button>`;
            }).join('')}
          </div>
        </div>`).join('')}
        <input id="modNote" placeholder="${t('till.noteOptional')}" value="${esc(S.mods.note || '')}">
        <button class="btn primary" style="width:100%" data-act="doAddItem">${t('till.addToOrder')}</button>
      </div></div>`;
    }
    if (s.kind === 'pay') {
      const o = S.order;
      const due = Number(o.total) - S.pay.split.reduce((a, p) => a + Number(p.amount || 0), 0);
      const quick = [Math.ceil(due), 100, 200, 500, 1000].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
      return `<div class="sheet" data-act="closeSheet"><div class="box" data-stop="1">
        <h3>${t('till.charge')} ${money(o.total)}</h3>
        <div class="row2" style="margin-bottom:8px">
          <button class="btn ${S.pay.method === 'cash' ? 'primary' : ''}" data-act="payMethod" data-method="cash">${t('till.cash')}</button>
          <button class="btn ${S.pay.method === 'card' ? 'primary' : ''}" data-act="payMethod" data-method="card">${t('till.card')}</button>
          <button class="btn ${S.pay.method === 'wallet' ? 'primary' : ''}" data-act="payMethod" data-method="wallet">${t('till.wallet')}</button>
        </div>
        <input id="payAmount" inputmode="decimal" placeholder="${t('till.amountField')}" value="${esc(S.pay.amount || due.toFixed(2))}">
        ${S.pay.method === 'cash' ? `<div class="chips">${quick.map((v) => `<button data-act="payQuick" data-v="${v}">${money(v)}</button>`).join('')}</div>` : ''}
        ${S.pay.split.length ? `<div class="muted">${t('till.recorded')} ${S.pay.split.map((p) => p.method + ' ' + money(p.amount)).join(' + ')}</div>` : ''}
        <div class="row2" style="margin-top:8px">
          <button class="btn ghost" data-act="payAdd" ${due <= 0.009 ? 'disabled' : ''}>${t('till.addPayment')}</button>
          <button class="btn primary" data-act="payFinish" ${due <= 0.009 ? '' : 'disabled'}>${t('till.paid')}</button>
        </div>
        ${S.pay.method === 'cash' && Number(S.pay.amount) > due ? `<div class="muted" style="margin-top:8px">${t('till.change')} <b>${money(Number(S.pay.amount) - due)}</b></div>` : ''}
      </div></div>`;
    }
    return '';
  }

  // ---------------------------------------------------------------- actions
  async function guard(fn) {
    if (S.busy) return;
    S.busy = true;
    try { await fn(); } catch (e) { fail(e); } finally { S.busy = false; }
  }

  const actions = {
    async clockIn() {
      await guard(async () => {
        if (S.shift && S.shift.id) { S.view = 'shift'; await loadShift(); await loadLog(); render(); return; }
        S.view = 'shift'; render();
      });
    },
    async homeBreak() { if (typeof window.tillBreak === 'function') await window.tillBreak(); },
    async clockOut() { await guard(async () => { if (typeof window.tillLogout === 'function') await window.tillLogout(); }); },
    async endShift() { await guard(async () => { S.view = 'shift'; await loadShift(); await loadLog(); render(); }); },
    async logoutTill() { await this.clockOut(); },
    async ordFilter() { S.orders.filter = S.orders.filter === 'all' ? 'new' : 'all'; render(); },
    async ordPick(el) { S.orders.filter = el.dataset.f; await guard(async () => { await loadOrders(); }); render(); },
    async ordToggle(el) { S.orders.open = S.orders.open === el.dataset.id ? '' : el.dataset.id; render(); },
    async go(el) {
      S.view = el.dataset.view; S.sheet = null;
      if (S.view === 'orders') await guard(async () => { await loadOrders(); }); if (S.view === 'kitchen') await loadTickets(); if (S.view === 'shift') { await loadShift(); await loadLog(); } render(); },
    async refresh() { await guard(async () => { await loadBoard(); render(); }); },
    async retryLoad() { await bootTill(); },
    async refreshOrder() { await guard(async () => { await loadOrder(S.order.id); await loadBoard(); render(); }); },
    async refreshTickets() { await guard(async () => { await loadTickets(); render(); }); },
    async refreshShift() { await guard(async () => { await loadShift(); await loadLog(); render(); }); },
    async station(el) { S.station = el.dataset.id || ''; await guard(async () => { await loadTickets(); render(); }); },
    async cat(el) { S.cat = el.dataset.cat; render(); },
    back() { S.view = 'board'; S.order = null; S.sheet = null; guard(async () => { await loadBoard(); render(); }); },

    async newOrder(el) {
      const type = el.dataset.type || 'dine_in';
      await guard(async () => {
        const body = { branch_id: S.branchId, order_type: type };
        if (type === 'dine_in' && el.dataset.table) body.table_id = el.dataset.table;
        if (type === 'delivery') { body.customer_name = ''; }
        const o = await call(`/v1/c/${S.companyId}/pos/orders`, { method: 'POST', body: JSON.stringify(body) });
        S.order = o; S.view = 'order'; S.cat = 'all'; render();
      });
    },
    async openOrder(el) {
      await guard(async () => { await loadOrder(el.dataset.id); S.view = 'order'; S.cat = 'all'; render(); });
    },
    async addItem(el) {
      const item = (S.menu.items || []).find((i) => i.id === el.dataset.id);
      if (!item) return;
      const vars = item.variants || [];
      // the variant carries the recipe, so a item with sizes asks which one first
      if (vars.length > 1) { S.sheet = { kind: 'variant', item }; render(); return; }
      const variantId = vars.length ? vars[0].id : (item.base_variant_id || null);
      if ((item.groups || []).length) { S.mods = { item, variantId, chosen: {}, note: '' }; S.sheet = { kind: 'mods' }; render(); return; }
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines`,
          { method: 'POST', body: JSON.stringify({ item_id: item.id, qty: 1, variant_id: variantId || undefined }) });
        render();
      });
    },
    async pickVariant(el) {
      const item = S.sheet.item;
      const variantId = el.dataset.id;
      if ((item.groups || []).length) { S.mods = { item, variantId, chosen: {}, note: '' }; S.sheet = { kind: 'mods' }; render(); return; }
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines`,
          { method: 'POST', body: JSON.stringify({ item_id: item.id, qty: 1, variant_id: variantId }) });
        S.sheet = null; render();
      });
    },
    modToggle(el) {
      const g = el.dataset.group, id = el.dataset.id, max = Number(el.dataset.max) || 1;
      const list = S.mods.chosen[g] || [];
      const at = list.indexOf(id);
      if (at >= 0) list.splice(at, 1);
      else { if (max === 1) list.length = 0; if (list.length < max) list.push(id); }
      S.mods.chosen[g] = list;
      const note = document.getElementById('modNote');
      if (note) S.mods.note = note.value;
      render();
    },
    async doAddItem() {
      const noteEl = document.getElementById('modNote');
      if (noteEl) S.mods.note = noteEl.value;
      const mods = [];
      for (const g of Object.keys(S.mods.chosen)) for (const id of S.mods.chosen[g]) mods.push({ id });
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines`,
          { method: 'POST', body: JSON.stringify({ item_id: S.mods.item.id, qty: 1, variant_id: S.mods.variantId || undefined, note: S.mods.note || undefined, modifiers: mods }) });
        S.sheet = null; S.mods = null; render();
      });
    },
    async qtyPlus(el) { await stepQty(el.dataset.id, +1); },
    async qtyMinus(el) { await stepQty(el.dataset.id, -1); },
    lineSheet(el) { S.sheet = { kind: 'line', id: el.dataset.id }; render(); },
    async saveNote(el) {
      const note = (document.getElementById('lineNote') || {}).value || '';
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines/${el.dataset.id}`,
          { method: 'PATCH', body: JSON.stringify({ note }) });
        S.sheet = null; render();
      });
    },
    voidSheet(el) { S.sheet = { kind: 'void', id: el.dataset.id }; render(); },
    async doVoid(el) {
      const reason = (document.getElementById('voidReason') || {}).value || '';
      const manager_pin = (document.getElementById('voidPin') || {}).value || '';
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines/${el.dataset.id}/void`,
          { method: 'POST', body: JSON.stringify({ reason, manager_pin }) });
        S.sheet = null; toast(t('till.lineVoided')); render();
      });
    },
    discount() { S.sheet = { kind: 'discount', mode: 'percent', value: '' }; render(); },
    discMode(el) { S.sheet.mode = el.dataset.mode; const v = document.getElementById('discVal'); if (v) S.sheet.value = v.value; render(); },
    async doDiscount() {
      const value = (document.getElementById('discVal') || {}).value || '';
      const manager_pin = (document.getElementById('discPin') || {}).value || '';
      const body = S.sheet.mode === 'percent' ? { percent: Number(value), manager_pin } : { amount: Number(value), manager_pin };
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/discount`, { method: 'POST', body: JSON.stringify(body) });
        S.sheet = null; toast(t('till.discountApplied')); render();
      });
    },
    moveSheet() { S.sheet = { kind: 'move' }; render(); },
    async doMove(el) {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/move`, { method: 'POST', body: JSON.stringify({ table_id: el.dataset.id }) });
        S.sheet = null; toast(t('till.orderMoved')); render();
      });
    },
    async doMerge(el) {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/merge`, { method: 'POST', body: JSON.stringify({ into_order_id: el.dataset.id }) });
        S.sheet = null; toast(t('till.merged')); render();
      });
    },
    async send() {
      await guard(async () => {
        const out = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/send`, { method: 'POST' });
        S.order = out.order;
        toast(t('till.sentTickets', { n: out.tickets.length }));
        render();
      });
    },
    async voidOrder() {
      const closed = S.order && S.order.status === 'closed';
      const reason = prompt(closed ? t('till.refundReason') : t('till.voidReasonQ')) || '';
      if (!reason) return;
      const manager_pin = prompt(t('till.managerPinQ')) || '';
      await guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/void`, { method: 'POST', body: JSON.stringify({ reason, manager_pin }) });
        S.order = null; S.view = 'board'; await loadBoard(); toast(closed ? t('till.refunded') : t('till.orderVoided')); render();
      });
    },
    paySheet() { S.sheet = { kind: 'pay' }; S.pay = { method: 'cash', amount: '', tendered: '', split: [] }; render(); },
    payMethod(el) { S.pay.method = el.dataset.method; render(); },
    payQuick(el) { S.pay.amount = el.dataset.v; render(); },
    payAdd() {
      const amount = Number((document.getElementById('payAmount') || {}).value || 0);
      if (!amount) return;
      S.pay.split.push({ method: S.pay.method, amount });
      S.pay.amount = ''; render();
    },
    async payFinish() {
      const amountEl = document.getElementById('payAmount');
      const typed = Number((amountEl && amountEl.value) || 0);
      const due = Number(S.order.total) - S.pay.split.reduce((a, p) => a + Number(p.amount || 0), 0);
      const payments = S.pay.split.slice();
      if (typed > 0) payments.push({ method: S.pay.method, amount: Math.min(typed, due) > 0 ? Math.min(typed, due) : typed, tendered: S.pay.method === 'cash' ? typed : undefined });
      await guard(async () => {
        const out = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/close`, { method: 'POST', body: JSON.stringify({ payments }) });
        S.sheet = null;
        S.order = out;
        toast(out.change > 0 ? t('till.paidWithChange', { x: money(out.change) }) : t('till.paid'));
        S.view = 'board'; S.order = null;
        await loadBoard(); render();
      });
    },
    openShift() {
      const v = (document.getElementById('float') || {}).value || '0';
      guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/shift/open`, { method: 'POST', body: JSON.stringify({ branch_id: S.branchId, opening_float: Number(v) || 0 }) });
        await loadShift(); await loadBoard(); toast(t('till.shiftOpened')); render();
      });
    },
    async closeShift() {
      const counted = (document.getElementById('counted') || {}).value || '';
      if (counted === '') return toast(t('till.enterCounted'));
      await guard(async () => {
        S.shiftResult = await call(`/v1/c/${S.companyId}/pos/shift/close`, { method: 'POST', body: JSON.stringify({ branch_id: S.branchId, counted_cash: Number(counted) || 0 }) });
        await loadShift(); await loadLog(); toast(t('till.shiftClosed')); render();
      });
    },
    async printTicket(el) {
      await guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/tickets/${el.dataset.id}/printed`, { method: 'POST' });
        await loadTickets(); render();
      });
    },
    async reprintTicket(el) {
      await guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/tickets/${el.dataset.id}/reprint`, { method: 'POST' });
        await loadTickets(); toast(t('till.ticketBack')); render();
      });
    },
    closeSheet() { S.sheet = null; render(); },
    async custPick(el) {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}`, { method: 'PATCH',
          body: JSON.stringify({ customer_id: el.dataset.id }) });
        S.custHits = []; S.custQ = '';
        render();
      });
    },
    async custNew() {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}`, { method: 'PATCH',
          body: JSON.stringify({ customer_phone: S.custQ }) });
        S.custHits = []; S.custQ = '';
        render();
      });
    },
    async custClear() {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}`, { method: 'PATCH',
          body: JSON.stringify({ customer_clear: true }) });
        S.custHits = []; S.custQ = '';
        render();
      });
    },
    async toggleRush() {
      await guard(async () => {
        S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}`, { method: 'PATCH', body: JSON.stringify({ rush: !S.order.rush }) });
        render();
      });
    },
    async markDelivered() {
      if (!window.confirm(t('delivery.markDeliveredQ'))) return;
      await guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/delivery/done`, { method: 'POST' });
        await loadOrder(S.order.id);
        render();
      });
    },
    async pinKey(el) {
      const k = el.dataset.key;
      if (k === 'C') S.pin.entry = '';
      else if (k === '↵') return verifyPin();
      else if (S.pin.entry.length < 8) S.pin.entry += k;
      S.pin.error = '';
      render();
    },
    async pinCreate() {
      const a = (document.getElementById('pinNew') || {}).value || '';
      const b = (document.getElementById('pinNew2') || {}).value || '';
      if (!/^\d{4,8}$/.test(a)) { S.pin.error = t('till.pinLength'); return render(); }
      if (a !== b) { S.pin.error = t('till.pinMismatch'); return render(); }
      await guard(async () => {
        await call(`/v1/c/${S.companyId}/pos/pin`, { method: 'POST', body: JSON.stringify({ pin: a }) });
        S.pin = { has: true, manager: true, ok: true, entry: '', confirm: '', stage: 'verify', error: '', busy: false };
        UNLOCKED = true;
        S.view = 'board';
        await loadBoard(); render();
      });
    },
  };

  async function verifyPin() {
    if (!S.pin.entry) return;
    await guard(async () => {
      try {
        const out = await call(`/v1/c/${S.companyId}/pos/pin/verify`, { method: 'POST', body: JSON.stringify({ pin: S.pin.entry }) });
        S.pin.ok = true; S.pin.manager = out.manager; S.pin.entry = ''; S.pin.error = '';
        UNLOCKED = true;
        S.view = 'board';
        await loadBoard(); render();
      } catch (e) {
        S.pin.entry = ''; S.pin.error = t('till.pinWrong'); render();
      }
    });
  }

  async function stepQty(lineId, delta) {
    const l = (S.order.lines || []).find((x) => x.id === lineId);
    if (!l) return;
    const qty = Number(l.qty) + delta;
    if (qty <= 0) { S.sheet = { kind: 'void', id: lineId }; return render(); }
    await guard(async () => {
      S.order = await call(`/v1/c/${S.companyId}/pos/orders/${S.order.id}/lines/${lineId}`,
        { method: 'PATCH', body: JSON.stringify({ qty }) });
      render();
    });
  }

  // one delegated listener, so re-rendering never loses handlers
  function onClick(ev) {
    const stop = ev.target.closest('[data-stop]');
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'closeSheet' && stop && ev.target.closest('[data-stop]')) return;
    if (!actions[act]) return;
    ev.preventDefault();
    ev.stopPropagation();
    actions[act](el);
  }

  async function bootTill() {
    S.loading = true; S.loadError = ''; render();
    const attempt = async () => {
      await loadMenu();
      await loadBoard();
      const pin = await call(`/v1/c/${S.companyId}/pos/pin`);
      S.pin.has = !!pin.has_pin;
      S.pin.manager = !!pin.manager;
    };
    try {
      await attempt();
    } catch (e) {
      // one automatic retry: the first call after a quiet spell wakes the API
      await new Promise((r) => setTimeout(r, 1200));
      try { await attempt(); } catch (e2) { S.loading = false; S.loadError = (e2 && e2.message) || t('till.serverDown'); render(); return; }
    }
    S.loading = false;
    // a re-mount after the PIN was accepted lands on the cashier home
    S.view = UNLOCKED ? 'home' : 'pin';
    render();
  }

  async function mount(container, opts) {
    S.companyId = opts.companyId;
    S.branchId = opts.branchId;
    S.companyName = opts.companyName || '';
    S.branchName = opts.branchName || '';
    S.userName = opts.userName || '';
    S.view = 'home';
    S.order = null; S.sheet = null; S.toast = '';
    S.loading = true; S.loadError = '';
    container.addEventListener('click', onClick);
    container.addEventListener('input', (ev) => {
      const el = ev.target;
      if (!el) return;
      if (el.id === 'ordQ') {
        S.orders.q = el.value;
        clearTimeout(mount._qT);
        mount._qT = setTimeout(() => { guard(async () => { await loadOrders(); render(); }); }, 350);
        return;
      }
      if (el.id === 'custQ') {
        S.custQ = el.value;
        clearTimeout(mount._cT);
        const term = String(el.value || '').trim();
        if (term.length < 3) { S.custHits = []; render(); return; }
        mount._cT = setTimeout(() => {
          guard(async () => {
            try {
              const out = await call(`/v1/c/${S.companyId}/crm/customers?q=${encodeURIComponent(term)}`);
              S.custHits = (out.customers || []).slice(0, 5);
            } catch (e) { S.custHits = []; }
            render();
            const again = document.getElementById('custQ');
            if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
          });
        }, 300);
      }
    });
    render();
    await bootTill();
  }

  window.CostraPOS = { mount, state: S, render };
})();
