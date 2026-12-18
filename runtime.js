// Bid Compass standalone runtime.
// Signs people in with Supabase, then gives the page the same small interface it has inside Claude:
//   dash.data / onData / params / setParams / resetParams / setLink, and claude.use('db' | 'user').
// Data files come from the private storage bucket; saved records go to Supabase tables.
// Every read and write is checked by Supabase's row level security, not by this file.
(() => {
  'use strict';
  const C = window.BC_CONFIG;
  const sb = window.supabase.createClient(C.url, C.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
  const $ = id => document.getElementById(id);
  const nk = x => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ckey = c => (c && c !== 'Generalist') ? '__' + String(c).toLowerCase().replace(/[^a-z0-9]+/g, '') : '';
  let booted = false, AUTH = null, UID = null;

  // ---------- Sign-in screens ----------
  function screen(html) { const g = $('bc-gate'); g.hidden = false; g.replaceChildren(); g.append(html); $('bc-app').hidden = true; }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function linkError() {
    // A link that failed (already used, or expired) comes back with the reason in the address.
    const q = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
    const bad = q.get('error_code') || q.get('error');
    if (bad) history.replaceState(null, '', location.origin + location.pathname);
    return bad ? 'That sign-in link had already been used or had expired. Email security can open links before you do. Use the code from the email instead, or ask for a new one.' : '';
  }

  function showSignIn(note) {
    const box = el('div', 'bc-card');
    box.append(el('h1', null, 'Bid Compass'), el('p', 'bc-lead', 'Sign in with the email address CoAct invited.'));
    const f = el('form', 'bc-form'), lab = el('label', null, 'Email address'), inp = el('input');
    inp.type = 'email'; inp.required = true; inp.autocomplete = 'email'; inp.id = 'bc-email';
    lab.htmlFor = 'bc-email';
    const btn = el('button', 'bc-primary', 'Email me a sign-in code'); btn.type = 'submit';
    const msg = el('p', 'bc-msg', note || ''); msg.setAttribute('role', 'status');
    f.append(lab, inp, btn, msg);
    // Step 2: type the code from the email. Email scanners cannot use a code up, as they can a link.
    const f2 = el('form', 'bc-form'), lab2 = el('label', null, 'Code from the email'), code = el('input');
    code.id = 'bc-code'; code.inputMode = 'numeric'; code.autocomplete = 'one-time-code'; code.required = true; code.pattern = '[0-9]{6,10}';
    lab2.htmlFor = 'bc-code';
    const btn2 = el('button', 'bc-primary', 'Sign in'); btn2.type = 'submit';
    const msg2 = el('p', 'bc-msg'); msg2.setAttribute('role', 'status');
    f2.append(lab2, code, btn2, msg2); f2.hidden = true;
    let sentTo = '';
    f.addEventListener('submit', async e => {
      e.preventDefault(); btn.disabled = true; msg.textContent = 'Sending…';
      sentTo = inp.value.trim().toLowerCase();
      const { error } = await sb.auth.signInWithOtp({
        email: sentTo,
        options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname }
      });
      // The same answer whether or not the address is invited, so the page never confirms who has access.
      msg.textContent = error && /rate|too many/i.test(error.message)
        ? 'Too many attempts. Wait a few minutes and try again.'
        : 'If this address has been invited, an email is on its way. Type the code from it below.';
      btn.disabled = false; btn.textContent = 'Send a new code';
      f2.hidden = false; code.focus();
    });
    f2.addEventListener('submit', async e => {
      e.preventDefault(); btn2.disabled = true; msg2.textContent = 'Checking…';
      const { error } = await sb.auth.verifyOtp({ email: sentTo, token: code.value.replace(/\D/g, ''), type: 'email' });
      if (error) { msg2.textContent = 'That code did not work. Check it, or send a new code. Codes expire after an hour.'; btn2.disabled = false; return; }
      msg2.textContent = 'Signed in. Loading…';
    });
    box.append(f, f2, el('p', 'bc-small', 'Access is by invitation only. Contact CoAct if you need access.'));
    screen(box);
  }

  function showNoAccess(email) {
    const box = el('div', 'bc-card');
    box.append(el('h1', null, 'Bid Compass'),
      el('p', 'bc-lead', `${email} is signed in, but this account has no access to Bid Compass.`),
      el('p', null, 'Contact CoAct if you think this is wrong.'));
    const out = el('button', 'bc-primary', 'Sign out'); out.type = 'button';
    out.addEventListener('click', () => sb.auth.signOut().then(() => location.reload()));
    box.append(out); screen(box);
  }

  let starting = null;
  const start = () => starting || (starting = start0());
  async function start0() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { starting = null; return showSignIn(linkError()); }
    const { data: prof } = await sb.from('profiles').select('user_id,full_name,organisation,org_key,role,is_decision_maker,active').eq('user_id', session.user.id).maybeSingle();
    if (!prof || !prof.active) { starting = null; return showNoAccess(session.user.email); }
    UID = prof.user_id;
    AUTH = Object.freeze({ role: prof.role, organisation: prof.organisation, org_key: prof.org_key, is_decision_maker: !!prof.is_decision_maker, name: prof.full_name });
    window.BC_AUTH = AUTH;
    booted = true; await boot(session.user.email);
  }
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_IN' && !booted) start(); if (ev === 'SIGNED_OUT') location.reload(); });

  // ---------- Data: dash.* ----------
  const cache = {}, subs = [];
  let P = (() => { try { return JSON.parse(localStorage.getItem('bc_params') || '{}') || {}; } catch { return {}; } })();
  let queued = false;
  function fire() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => {
      queued = false;
      subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
      clearSkeletons();
    });
  }
  function parseCsv(text) {
    const rows = d3.csvParse(text);
    rows.forEach(r => { for (const k in r) if (r[k] === '') r[k] = null; });
    return rows;
  }
  async function load(id) {
    const d = C.datasets[id];
    try {
      const { data, error } = await sb.storage.from(C.bucket).download(d.file);
      if (error || !data) throw error || new Error('No file');
      const text = await data.text();
      const out = d.format === 'json' ? JSON.parse(text) : d.format === 'text' ? text : parseCsv(text);
      cache[id] = { status: 'ok', data: out, columns: out && out.columns, refreshing: false, truncated: false };
      if (out && out.columns) cache[id].data.columns = out.columns;
    } catch (e) {
      cache[id] = { status: 'error', data: [], message: 'This information is not available to your account.' };
    }
    fire();
  }
  const dash = {
    data(id) {
      if (!C.datasets[id]) return { status: 'missing', data: [], message: 'Unknown source' };
      // Files kept off the site on purpose (employer names): the page leaves out what uses them, with no error.
      if ((C.withheld || []).includes(id)) return { status: 'withheld', data: [] };
      if (!cache[id]) { cache[id] = { status: 'loading', data: [] }; load(id); }
      return cache[id];
    },
    onData(fn) { subs.push(fn); try { fn(); } catch (e) { console.error(e); } },
    params() { return { ...P }; },
    setParams(o) { P = { ...P, ...o }; try { localStorage.setItem('bc_params', JSON.stringify(P)); } catch {} fire(); },
    resetParams() { P = {}; try { localStorage.removeItem('bc_params'); } catch {} fire(); },
    setLink(name) { try { history.replaceState(null, '', '#' + name); } catch {} },
    colors: ['var(--bc-c0)', 'var(--bc-c1)', 'var(--bc-c2)', 'var(--bc-c3)']
  };
  // Load what an element says it shows, as the dashboard does.
  function wantSources(rootEl) {
    rootEl.querySelectorAll('[data-source]').forEach(e => String(e.getAttribute('data-source')).split(/\s+/).filter(Boolean).forEach(id => dash.data(id)));
  }
  function clearSkeletons() {
    const busy = Object.values(cache).some(c => c.status === 'loading');
    document.querySelectorAll('#dash-root .dash-skeleton').forEach(e => {
      const ids = String(e.getAttribute('data-source') || '').split(/\s+/).filter(Boolean);
      const waiting = ids.length ? ids.some(id => (cache[id] || {}).status === 'loading') : busy;
      if (!waiting) e.classList.remove('dash-skeleton');
    });
  }

  // ---------- Saved records: claude.use('db') ----------
  const RI_COLS = ['rationale', 'opportunities', 'risks', 'partnerships', 'case_studies', 'employers', 'evidence_gaps', 'questions'];
  const riListeners = new Set();
  const riId = doc => `${nk(doc.org)}__${doc.region}${ckey(doc.contract)}`;
  function riDoc(row) {
    const d = row.doc && typeof row.doc === 'object' ? { ...row.doc } : {
      schema: 3, kind: 'partner_decision', org: row.organisation, org_key: row.org_key, region: row.region_code,
      region_name: row.region_name, outcome: row.outcome, evidence_snapshot: row.evidence_snapshot,
      created_at: row.created_at, created_by: row.created_by, updated_at: row.updated_at, updated_by: row.updated_by
    };
    if (!d.contract && row.contract && row.contract !== 'Generalist') d.contract = row.contract;
    RI_COLS.forEach(c => { if (d[c] == null && row[c] != null) d[c] = row[c]; });
    if (d.notes == null && row.further_notes != null) d.notes = row.further_notes;
    return d;
  }
  async function riRows(orgKey) {
    let q = sb.from('region_interest').select('*').eq('visibility', 'shared');
    if (orgKey) q = q.eq('org_key', orgKey);
    const { data, error } = await q; if (error) throw error; return data || [];
  }
  async function riFind(id) { const rows = await riRows(); return rows.find(r => riId(riDoc(r)) === id) || null; }
  async function riSet(docv) {
    const row = {
      region_code: docv.region, region_name: docv.region_name, organisation: docv.org, org_key: docv.org_key,
      contract: docv.contract || 'Generalist', visibility: 'shared', outcome: docv.outcome,
      evidence_snapshot: docv.evidence_snapshot || null, doc: docv
    };
    RI_COLS.forEach(c => { row[c] = docv[c] == null ? null : String(docv[c]); });
    row.further_notes = docv.notes == null ? null : String(docv.notes);
    const { data: ex, error: e1 } = await sb.from('region_interest').select('id')
      .eq('visibility', 'shared').eq('org_key', row.org_key).eq('region_code', row.region_code).eq('contract', row.contract).maybeSingle();
    if (e1) throw e1;
    const { error } = ex ? await sb.from('region_interest').update(row).eq('id', ex.id) : await sb.from('region_interest').insert(row);
    if (error) throw error;
    riListeners.forEach(f => f());
  }
  const snapOf = docs => ({ docs: docs.map(([id, d]) => ({ id, data: () => d, exists: true })), size: docs.length, empty: !docs.length });
  const docSnap = d => ({ exists: d != null, data: () => d });
  const userPath = p => { const m = new RegExp(`^data/users/${UID}/(.+)$`).exec(p); return m ? m[1] : null; };

  const noteListeners = new Set();
  const noteDoc = r => ({ kind: 'org_note', id: r.doc_id, thread: r.thread, org: r.organisation, org_key: r.org_key, region: r.region_code,
    region_name: r.region_name, contract: r.contract, step: r.step, step_no: r.step_no, text: r.body, author: r.author_id,
    author_name: r.author_name, created_at: r.created_at, updated_at: r.updated_at });
  async function noteSet(id, n) {
    const row = { doc_id: id, thread: n.thread, org_key: n.org_key, organisation: n.org, region_code: n.region, region_name: n.region_name,
      contract: n.contract || 'Generalist', step: n.step, step_no: n.step_no, body: String(n.text || '') };
    const { data: ex, error: e1 } = await sb.from('region_notes').select('id').eq('doc_id', id).maybeSingle();
    if (e1) throw e1;
    const { error } = ex ? await sb.from('region_notes').update({ body: row.body }).eq('id', ex.id) : await sb.from('region_notes').insert(row);
    if (error) throw error;
    noteListeners.forEach(f => f());
  }
  function doc(path) {
    const nm = /^org_notes\/(.+)$/.exec(path);
    if (nm) return {
      get: async () => { const { data } = await sb.from('region_notes').select('*').eq('doc_id', nm[1]).maybeSingle(); return docSnap(data ? noteDoc(data) : null); },
      set: async d => noteSet(nm[1], d),
      delete: async () => { const { error } = await sb.from('region_notes').delete().eq('doc_id', nm[1]); if (error) throw error; noteListeners.forEach(f => f()); }
    };
    const up = userPath(path);
    const riKey = /^partner_decisions\/(.+)$/.exec(path) || (up && /^pdec__(.+)$/.exec(up));
    if (riKey) return {
      get: async () => { const r = await riFind(riKey[1]); return docSnap(r ? riDoc(r) : null); },
      set: async d => riSet(d),
      delete: async () => { const r = await riFind(riKey[1]); if (r) { const { error } = await sb.from('region_interest').delete().eq('id', r.id); if (error) throw error; riListeners.forEach(f => f()); } }
    };
    if (up) return {
      get: async () => { const { data, error } = await sb.from('user_docs').select('data').eq('path', up).maybeSingle(); if (error) throw error; return docSnap(data ? data.data : null); },
      set: async d => { const { error } = await sb.from('user_docs').upsert({ user_id: UID, path: up, data: d, updated_at: new Date().toISOString() }); if (error) throw error; },
      delete: async () => { const { error } = await sb.from('user_docs').delete().eq('path', up); if (error) throw error; }
    };
    return { get: async () => docSnap(null), set: async () => { throw new Error('Not available'); }, delete: async () => {} };
  }
  function collection(path) {
    const where = [];
    const api = {
      where(f, op, v) { where.push([f, op, v]); return api; },
      onSnapshot(cb, err) {
        let alive = true;
        const run = async () => {
          try {
            if (path === 'org_notes') {
              const th = where.find(w => w[0] === 'thread');
              const { data, error } = await sb.from('region_notes').select('*').eq('thread', th ? th[2] : '');
              if (error) throw error;
              if (alive) cb(snapOf((data || []).map(r => [r.doc_id, noteDoc(r)])));
            } else if (path === 'partner_decisions') {
              const ok = where.find(w => w[0] === 'org_key');
              const rows = await riRows(ok ? ok[2] : null);
              if (alive) cb(snapOf(rows.map(r => { const d = riDoc(r); return [riId(d), d]; })));
            } else if (alive) cb(snapOf([])); // private copies and legacy records are not used here
          } catch (e) { if (err) err(e); }
        };
        run(); (path === 'org_notes' ? noteListeners : riListeners).add(run);
        const onFocus = () => run(); window.addEventListener('focus', onFocus);
        return () => { alive = false; riListeners.delete(run); noteListeners.delete(run); window.removeEventListener('focus', onFocus); };
      },
      get: async () => snapOf([])
    };
    return api;
  }
  const DB = { doc, collection };
  const USER = {
    id: async () => UID,
    canEdit: async () => AUTH && AUTH.role === 'coact_editor',
    profiles: async ids => {
      const { data } = await sb.from('profiles').select('user_id,full_name').in('user_id', ids);
      const o = {}; (data || []).forEach(p => { o[p.user_id] = { name: p.full_name }; }); return o;
    }
  };

  // ---------- Start the page ----------
  async function boot(email) {
    window.dash = dash;
    window.claude = { use: async name => name === 'db' ? DB : name === 'user' ? USER : null };
    $('bc-gate').hidden = true; $('bc-app').hidden = false;
    $('bc-who').textContent = `${AUTH.name} · ${AUTH.role === 'coact_editor' ? 'CoAct' : AUTH.organisation}${AUTH.is_decision_maker ? ' (decision-maker)' : ''}`;
    $('bc-out').addEventListener('click', () => sb.auth.signOut().then(() => location.reload()));
    const html = (await (await fetch('page.html', { cache: 'no-cache' })).text()).replace(/\/_blob\/([0-9a-f]+)/g, 'assets/$1.png'); // artifact images are copied into assets/
    const root = $('dash-root'); root.innerHTML = html; // the page's own markup, from this site
    new MutationObserver(ms => ms.forEach(m => { if (m.type === 'attributes') wantSources(m.target.parentNode || root); else m.addedNodes.forEach(n => n.nodeType === 1 && wantSources(n.parentNode || root)); }))
      .observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-source'] });
    wantSources(root);
    for (const src of ['app2.js', 'app.js']) {
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.body.append(s); });
    }
    window.addEventListener('resize', () => fire());
  }
  start();
})();
