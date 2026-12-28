{
const G = Gas, { has, num } = G, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n, d = 0) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: d, maximumFractionDigits: d });
const fx = (n, d = 1) => Number(n).toLocaleString('en-PH', { minimumFractionDigits: d, maximumFractionDigits: d });
const plain = n => String(Math.round(n * 1000) / 1000);
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const today = () => G.isoLocal(new Date());
const TABS = ['log', 'stats', 'history', 'check'];
const BLANK = { pesos: '', price: '', litres: '', km: '', car: '', fuel: '', station: '', date: '', time: '', full: false, acc: false, note: '', raw: '' };

const dlg = $('dlg');
let db = null, state = 'loading', confirmed = false;     /* loading | ready | off */
let docs = new Map();                                    /* what the store last told us */
let outbox = store.get('gas.outbox') || {};              /* new fills not yet confirmed as saved */
let rows = [], tab = 'log', range = '365', query = '', editId = null, settings = {};
const FRESH = { ...BLANK, fuel: 'XCS' };
let draft = { ...FRESH, ...(store.get('gas.draft') || {}) }, edit = null;

/* ---------- data ---------- */
const all = () => { const m = new Map(docs); for (const [id, f] of Object.entries(outbox)) if (!m.has(id)) m.set(id, f); return m; };
const refresh = () => { rows = G.compute([...all()].map(([id, f]) => ({ ...f, id }))); render(); };
const fail = e => toast(e?.code === 'quota_exceeded' ? 'The diary is full, so this did not save.' : e?.code === 'invalid_argument' ? 'This view can only read the diary, so nothing was saved.' : Object.keys(outbox).length ? 'No connection, so it is kept on this phone and will save next time you open this.' : 'Not saved. Check your signal and try again.');
const ref = id => db.collection('fills').doc(id);
async function put(id, data) { try { await ref(id).set(data); return true; } catch (e) { fail(e); return false; } }
async function flush() {
  for (const [id, f] of Object.entries(outbox)) {
    if (docs.has(id) && confirmed) { delete outbox[id]; store.set('gas.outbox', outbox); continue; }
    if (await put(id, f)) { delete outbox[id]; docs.set(id, f); store.set('gas.outbox', outbox); } else return false;
  }
  return true;
}
async function boot() {
  const slow = setTimeout(() => { if (state === 'loading') { $('last').textContent = 'Your diary is slow to load. You can still fill this in; it is kept on this phone.'; } }, 10000);
  db = await (window.claude?.use?.('db') ?? null);
  if (!db) { clearTimeout(slow); state = 'off'; return refresh(); }
  db.collection('fills').limit(1000).onSnapshot(s => {
    docs = new Map(s.docs.map(d => [d.id, d.data()]));
    if (!s.metadata.fromCache) { clearTimeout(slow); const first = !confirmed; confirmed = true; state = 'ready'; if (first) flush().then(refresh); }
    else if (docs.size) state = 'ready';
    refresh();
  }, () => { clearTimeout(slow); state = 'off'; refresh(); });
  db.doc('settings/app').onSnapshot(s => { settings = s.exists ? s.data() : {}; if (state === 'ready') renderCheck(); }, () => {});
  const dl = await window.claude.use('downloads').catch(() => null);
  if (dl) { $('csv').hidden = false; $('csv').onclick = () => dl.save({ filename: `gas-diary-${today()}.csv`, data: csv() }).then(() => toast('Exported.'), e => { if (e?.code === 'failed') toast('That file couldn’t be saved. Try another folder.'); }); }
}
const clean = f => { const { id, L, leg, prevFuel, prevPrice, tankKmL, tankN, tankKm, tankL, kmL, basis, ...d } = f; return JSON.parse(JSON.stringify(d)); };

/* ---------- toast ---------- */
let tt; function toast(msg, act, fn) {
  const t = $('toast'); t.textContent = msg; clearTimeout(tt);
  if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  const host = $('dlg').open ? $('dlg') : document.body; host.append(t); t.hidden = false; tt = setTimeout(() => t.hidden = true, 8000);
}

/* ---------- the form, used by Log and by the edit sheet ---------- */
const NUMS = ['pesos', 'price', 'litres', 'km', 'car'];
function stationsByUse() {
  const m = new Map();
  for (const f of rows) if (f.station) { const k = f.station.toLowerCase(), x = m.get(k) || { name: f.station, n: 0, spent: 0, last: '' }; x.n++; x.spent += f.pesos || 0; if (f.k > x.last) { x.last = f.k; x.name = f.station; x.price = f.price; } m.set(k, x); }
  return [...m.values()];
}
function form(el, p, d, onChange) {
  const lcd = (k, lab, ph, cls = '') => `<label class="lcd ${cls}"><span>${lab}</span><input id="${p}-${k}" inputmode="decimal" autocomplete="off" placeholder="${ph}"></label>`;
  el.innerHTML = `<div class="logcols"><div class="pump">
    ${lcd('pesos', 'Paid ₱', '0')}
    <div class="chips" id="${p}-amts" role="group" aria-label="Usual amounts"></div>
    ${lcd('price', 'Price<br>per litre', '0.00')}${lcd('litres', 'Litres', '0.0')}
    <div class="two">${lcd('km', 'Trip km', '0.0')}${lcd('car', 'Dashboard km/L', '0.0')}</div></div>
    <div class="more"><div class="warns" id="${p}-warns"></div>
    <div class="field"><span id="${p}-lf">Fuel</span><div class="chips" role="group" aria-labelledby="${p}-lf"><button type="button" class="chip" data-fuel="XCS">XCS</button><button type="button" class="chip" data-fuel="Blaze">Blaze</button></div></div>
    <div class="field"><label for="${p}-station">Station</label><input class="txt" id="${p}-station" autocomplete="off" placeholder="Where"><div class="chips" id="${p}-stns"></div></div>
    <div class="field"><span id="${p}-lt">Tick what applies</span><div class="chips" role="group" aria-labelledby="${p}-lt"><button type="button" class="chip" data-flag="full">Full tank</button><button type="button" class="chip" data-flag="acc">Trip meter not reset</button></div></div>
    <div class="field"><label for="${p}-date">Date and time${p === 'l' ? ' <span class="sub">(blank means now)</span>' : ''}</label><div class="dt"><input class="txt" type="date" id="${p}-date"><input class="txt" type="time" id="${p}-time" aria-label="Time"></div></div>
    <div class="field"><label for="${p}-note">Note</label><input class="txt" id="${p}-note" autocomplete="off"></div>
    <div id="${p}-end"></div></div></div>`;
  const q = k => $(`${p}-${k}`);
  const api = {
    val() { const v = { ...d }; for (const k of NUMS) v[k] = num(d[k]); if (!has(v.price) && v.pesos && v.litres) v.price = Math.round(v.pesos / v.litres * 100) / 100; return v; },
    fill() { for (const k of [...NUMS, 'station', 'date', 'time', 'note']) if (q(k).value !== (d[k] ?? '')) q(k).value = d[k] ?? ''; api.sync(); },
    sync() {
      const v = api.val(), L = G.litres({ pesos: v.pesos, price: v.price });
      q('litres').placeholder = L ? fx(L, 2) : '0.0'; q('litres').closest('.lcd').classList.toggle('on', !!L);
      const was = num(d.litres); q('price').placeholder = !has(num(d.price)) && was && v.pesos ? fx(v.pesos / was, 2) : '0.00';
      el.querySelectorAll('[data-fuel]').forEach(b => b.setAttribute('aria-pressed', d.fuel === b.dataset.fuel));
      el.querySelectorAll('[data-flag]').forEach(b => b.setAttribute('aria-pressed', !!d[b.dataset.flag]));
      el.querySelectorAll('[data-amt]').forEach(b => b.setAttribute('aria-pressed', v.pesos === +b.dataset.amt));
      el.querySelectorAll('[data-stn]').forEach(b => b.setAttribute('aria-pressed', (d.station || '').toLowerCase() === b.dataset.stn.toLowerCase()));
      const bad = NUMS.filter(k => has(d[k]) && String(d[k]).trim() && !has(num(d[k])));
      const at = d.date ? G.keyOf(d.date, d.time || '23:59') : '9', before = rows.filter(f => f.id !== d.id && f.k < (d.k && p === 'e' && !d.date ? d.k : at));
      const w = bad.length ? [{ text: `Use numbers only for ${bad.map(k => ({ pesos: 'the amount', price: 'the price', litres: 'litres', km: 'trip km', car: 'km/L' }[k])).join(' and ')}.` }] : G.checks(v, before[before.length - 1]);
      const box = q('warns'); box.replaceChildren(...w.map(x => { const r = document.createElement('div'), t = document.createElement('p'); r.className = 'warn'; t.textContent = x.text; r.append(t); if (x.fix) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = x.fix.label; b.onclick = () => { for (const [k, y] of Object.entries(x.fix.set)) d[k] = typeof y === 'number' ? plain(y) : y; api.fill(); onChange(); }; r.append(b); } return r; }));
    },
    chips() {
      const freq = {}; rows.slice(-15).forEach(f => { if (f.pesos && f.pesos % 100 === 0 && f.pesos >= 500 && f.pesos <= 5000) freq[f.pesos] = (freq[f.pesos] || 0) + 1; });
      const amts = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => +x[0]).sort((a, b) => a - b);
      q('amts').innerHTML = (amts.length ? amts : [1000, 2000]).map(a => `<button type="button" class="chip" data-amt="${a}">${a.toLocaleString('en-PH')}</button>`).join('');
      q('stns').innerHTML = stationsByUse().sort((a, b) => b.last < a.last ? -1 : 1).slice(0, 5).map(s => `<button type="button" class="chip" data-stn="${esc(s.name)}">${esc(s.name)}</button>`).join('');
      api.sync();
    },
  };
  el.oninput = e => { const k = e.target.id.slice(p.length + 1); if (k in BLANK) { d[k] = e.target.value; api.sync(); onChange(); } };
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const s = b.dataset;
    if (s.amt) d.pesos = d.pesos === s.amt ? '' : s.amt; else if (s.fuel) d.fuel = d.fuel === s.fuel ? '' : s.fuel; else if (s.stn) d.station = d.station === s.stn ? '' : s.stn; else if (s.flag) d[s.flag] = !d[s.flag]; else return;
    api.fill(); onChange();
  };
  api.set = nd => { d = nd; api.fill(); };
  api.fill(); return api;
}
const toEntry = (v, base = {}) => ({
  k: base.k, date: v.date || null, time: v.time || null, fuel: v.fuel || null, pesos: v.pesos ?? null, price: v.price ?? null, litres: v.litres ?? null, km: v.km ?? null, acc: !!v.acc, car: v.car ?? null,
  station: (v.station || '').trim() || null, full: !!v.full, fullGuess: !!(base.fullGuess && v.full), kind: base.kind || 'fill', note: (v.note || '').trim() || null, raw: base.raw ?? (v.raw || null), src: base.src || 'app', line: base.line ?? null, flags: [] });

/* ---------- log ---------- */
let log;
const keepDraft = () => { store.set('gas.draft', draft); const b = $('save'); if (b) b.disabled = !has(num(draft.pesos)) && !has(num(draft.litres)); };
function setupLog() {
  log = form($('logform'), 'l', draft, keepDraft);
  $('logform').insertAdjacentHTML('beforeend', `<div class="savebar"><button class="save" id="save" type="button">Save fill-up</button></div>
    <div class="field paste"><label for="paste">Or type it the way you do in your notes</label><input class="txt" id="paste" autocomplete="off" placeholder="2000 180.5km 6.2km/L 68.90 Pasig"><button type="button" class="btn" id="read">Fill in from this line</button></div>`);
  const read = () => {
    const t = $('paste').value.trim(); if (!t) return;
    const r = G.parseLine(t);
    if (!has(r.pesos) && !has(r.km) && !has(r.price)) return toast('No amounts found in that line.');
    Object.assign(draft, FRESH, { raw: t });
    for (const [k, v] of Object.entries(r)) draft[k] = typeof v === 'number' ? plain(v) : v;
    log.fill(); keepDraft(); $('paste').value = ''; toast('Filled in. Check it, then save.');
    $('l-pesos').scrollIntoView({ block: 'center' });
  };
  $('read').onclick = read; $('paste').onkeydown = e => { if (e.key === 'Enter') read(); };
  $('save').onclick = saveNew; keepDraft();
}
async function saveNew() {
  const v = log.val(), now = new Date(), kept = { ...draft };
  if ($('l-warns').textContent.startsWith('Use numbers')) return toast($('l-warns').textContent);
  if (!v.date) { v.date = today(); if (!v.time) v.time = now.toTimeString().slice(0, 5); }
  const id = 'a' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
  const f = toEntry(v, { k: G.keyOf(v.date, v.time) });
  outbox[id] = f; store.set('gas.outbox', outbox);
  for (const k in draft) delete draft[k]; Object.assign(draft, FRESH); log.fill(); keepDraft(); refresh();
  const me = rows.find(r => r.id === id), bits = ['Saved.'];
  if (me?.L) bits.push(`${fx(me.L)} L.`);
  if (has(me?.kmL) && me.leg) { const c = rows.filter(r => r !== me && has(r.kmL) && r.leg >= 40).slice(-5); if (c.length > 2) { const a = G.pooled(c); bits.push(`${fx(me.kmL)} km/L, ${Math.abs(me.kmL / a - 1) < .05 ? 'about your recent average' : `${Math.round(Math.abs(me.kmL / a - 1) * 100)}% ${me.kmL > a ? 'above' : 'below'} your last ${c.length}`}.`); } }
  const undo = async () => { delete outbox[id]; store.set('gas.outbox', outbox); docs.delete(id); refresh(); Object.assign(draft, kept); log.fill(); keepDraft(); if (db) ref(id).delete().catch(fail); };
  scrollTo({ top: 0 });
  toast(bits.join(' '), 'Undo', undo);
  if (db) { await flush(); refresh(); } else toast('Kept on this phone only. It will save when your diary loads.');
}
function renderLog() {
  const l = rows[rows.length - 1], w = Object.keys(outbox).length;
  $('last').textContent = state === 'off' ? window.GAS_OFF || 'Your diary can’t be reached in this view. Open this page in Claude while signed in.' : state === 'loading' ? 'Opening your diary…' : !l ? 'No fill-ups yet. Log your first one here.' :
    `Last fill: ${l.date ? (l.date === today() ? 'today' : G.day(l.date)) : 'undated'}${has(l.pesos) ? `, ${peso(l.pesos)}` : ''}${has(l.price) ? ` at ₱${fx(l.price, 2)}` : ''}${l.station ? `, ${l.station}` : ''}${w ? `. ${w} waiting to save` : ''}`;
  log.chips();
}

/* ---------- charts ---------- */
const tip = $('tip');
function showTip(x, y, text) { tip.textContent = text; tip.hidden = false; const b = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, x - b.width / 2)) + 'px'; tip.style.top = Math.max(8, y - b.height - 14) + 'px'; }
addEventListener('scroll', () => tip.hidden = true, { passive: true });
function hover(svg, pts, W) { /* pts: [{x, y, tip}] */
  const mark = svg.querySelector('.cur');
  const at = e => { const r = svg.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; if (!pts.length) return; const p = pts.reduce((a, b) => Math.hypot(b.x - px, (b.y - py) / 4) < Math.hypot(a.x - px, (a.y - py) / 4) ? b : a); if (mark) { mark.setAttribute('x1', p.x); mark.setAttribute('x2', p.x); mark.style.opacity = 1; } showTip(r.left + p.x, r.top + p.y, p.tip); };
  svg.onpointermove = at; svg.onpointerdown = at; svg.onpointerleave = e => { if (e.pointerType === 'mouse') { tip.hidden = true; if (mark) mark.style.opacity = 0; } };
}
const ticks = (lo, hi, n = 4) => { const raw = (hi - lo) / n, m = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map(x => x * m).find(x => x >= raw), out = []; for (let v = Math.floor(lo / s) * s; v < hi + s * .999; v += s) out.push(Math.round(v * 100) / 100); return out; };
function frame(svg, t, fmt) {
  const W = svg.clientWidth, H = 210, l = 44, r = 10, top = 18, bot = 26, lo = t[0], hi = t[t.length - 1], y = v => H - bot - (v - lo) / (hi - lo) * (H - bot - top);
  return { W, H, l, r, y, base: H - bot, grid: t.map(v => `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('') };
}
function drawMonths() {
  const svg = $('c-month'); if (!svg.clientWidth) return;
  const by = {}; rows.forEach(f => { if (f.date && f.pesos) (by[f.date.slice(0, 7)] ??= []).push(f); });
  const cur = today().slice(0, 7), list = []; let [y, m] = cur.split('-').map(Number);
  const n = svg.clientWidth < 520 ? 12 : 13; for (let i = 0; i < n; i++) { list.unshift(`${y}-${String(m).padStart(2, '0')}`); if (!--m) { m = 12; y--; } }
  const v = list.map(k => G.sum(by[k] || [], f => f.pesos)), past = v.slice(0, -1).filter(x => x), avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0, now = v[v.length - 1];
  $('mhead').textContent = `${peso(now)} on gas so far in ${G.month(cur + '-1').split(' ')[0]}`;
  const und = rows.filter(f => !f.date && f.pesos);
  $('msub').textContent = `${(by[cur] || []).length} fills. Your average month is ${peso(avg)}.${und.length ? ` ${und.length} undated fills (${peso(G.sum(und, f => f.pesos))}) are not in this chart.` : ''}`;
  const f = frame(svg, ticks(0, Math.max(...v, 1000)), x => x >= 1000 ? x / 1000 + 'K' : x), slot = (f.W - f.l - f.r) / n, bw = Math.min(24, slot - 4), pts = [], max = v.indexOf(Math.max(...v));
  const bars = v.map((x, i) => { const cx = f.l + slot * (i + .5), t = f.y(x); pts.push({ x: cx, y: t, tip: `${G.month(list[i] + '-1')}\n${peso(x)}, ${(by[list[i]] || []).length} fills` });
    const h = f.base - t, r = Math.min(4, h), name = G.month(list[i] + '-1');
    return (h > 0 ? `<path d="M${cx - bw / 2} ${f.base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z" fill="${i === n - 1 ? 'var(--s2)' : 'var(--s1)'}"/>` : '') + `<text x="${cx}" y="${f.H - 8}" text-anchor="middle">${f.W < 520 ? name[0] : name.slice(0, 3)}</text>` + (i === n - 1 || i === max ? `<text class="v" x="${cx}" y="${t - 6}" text-anchor="middle">${fx(x / 1000)}K</text>` : ''); }).join('');
  svg.innerHTML = f.grid + bars + `<line x1="${f.l}" x2="${f.W - f.r}" y1="${f.base}" y2="${f.base}" stroke="var(--soft)"/>`;
  svg.setAttribute('aria-label', 'Spend per month: ' + pts.map(p => p.tip.replace('\n', ' ')).join('; ')); hover(svg, pts);
}
const inRange = () => { if (range === 'all') return rows; const from = G.dayNo(today()) - +range; return rows.filter(f => f.date && G.dayNo(f.date) > from); };
function xAxis(fr, list) {
  const d = list.map(f => G.dayNo(f.date)), lo = Math.min(...d), hi = Math.max(...d, lo + 1), x = f => fr.l + 8 + (G.dayNo(f.date) - lo) / (hi - lo) * (fr.W - fr.l - fr.r - 16);
  const step = Math.max(1, Math.ceil((hi - lo) / 30 / 4)), lab = []; const a = new Date(lo * 864e5); let y = a.getUTCFullYear(), m = a.getUTCMonth() + 1;
  if ((hi - lo) < 70) { const seen = [lo, Math.round((lo + hi) / 2), hi]; seen.forEach((n, i) => { const t = new Date(n * 864e5); const iso = `${t.getUTCFullYear()}-${t.getUTCMonth() + 1}-${t.getUTCDate()}`; lab.push(`<text x="${fr.l + 8 + (n - lo) / (hi - lo) * (fr.W - fr.l - fr.r - 16)}" y="${fr.H - 8}" text-anchor="${['start', 'middle', 'end'][i]}">${G.day(iso)}</text>`); }); }
  else for (let i = 0; i < 40; i++) { m += i ? step : 1; while (m > 12) { m -= 12; y++; } const iso = `${y}-${m}-1`, n = G.dayNo(iso); if (n > hi) break; const px = fr.l + 8 + (n - lo) / (hi - lo) * (fr.W - fr.l - fr.r - 16); if (px < fr.W - 24) lab.push(`<text x="${px}" y="${fr.H - 8}" text-anchor="middle">${G.day(iso).slice(0, 3)}</text>`); }
  return { x, labels: lab.join('') };
}
const none = (svg, t) => { svg.innerHTML = `<text x="0" y="40">${t}</text>`; svg.onpointermove = svg.onpointerdown = null; };
const CUR = '<line class="cur" y1="18" y2="184" stroke="var(--soft)" style="opacity:0"/>';
function drawEff() {
  const svg = $('c-eff'); if (!svg.clientWidth) return;
  const list = inRange().filter(f => f.date && (has(f.car) || f.tankKmL)); if (list.length < 2) return none(svg, 'Log two fills with km to see this.');
  const v = list.flatMap(f => [f.car, f.tankKmL]).filter(has), f = frame(svg, ticks(0, Math.max(...v)), x => x), ax = xAxis(f, list), pts = [];
  const dot = (x, y, c) => `<circle cx="${x}" cy="${y}" r="5" fill="var(${c})" stroke="var(--bg)" stroke-width="2"/>`;
  let s = `<line x1="${f.l}" x2="${f.W - f.r}" y1="${f.y(G.LONG)}" y2="${f.y(G.LONG)}" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${f.l + (f.W - f.l) * .68}" y="${f.y(G.LONG) - 6}" text-anchor="middle">long drives, ${G.LONG} and up</text>`;
  s += `<polyline points="${list.filter(q => has(q.car)).map(q => `${ax.x(q)},${f.y(q.car)}`).join(' ')}" fill="none" stroke="var(--s1)" stroke-width="2" opacity=".3"/>`;
  for (const q of list) { const x = ax.x(q); if (q.tankKmL) s += dot(x, f.y(q.tankKmL), '--s2'); if (has(q.car)) s += dot(x, f.y(q.car), '--s1');
    pts.push({ x, y: f.y(q.car ?? q.tankKmL), tip: `${G.day(q.date, 1)}${has(q.car) ? `\nDashboard ${fx(q.car)} km/L${q.acc ? ' (since reset)' : ''}` : ''}${q.tankKmL ? `\nPump ${fx(q.tankKmL)} km/L${q.tankN > 1 ? ` over ${q.tankN} fills` : ''}` : ''}${has(q.leg) ? `\n${fx(q.leg)} km` : ''}` }); }
  svg.innerHTML = f.grid + CUR + s + ax.labels; svg.setAttribute('aria-label', `Km per litre for ${list.length} fills. Every value is in History.`); hover(svg, pts);
}
function drawPrice() {
  const svg = $('c-price'); if (!svg.clientWidth) return;
  const list = inRange().filter(f => f.date && has(f.price)); if (list.length < 2) return none(svg, 'Log two prices to see this.');
  const v = list.map(f => f.price), f = frame(svg, ticks(Math.min(...v) - 2, Math.max(...v) + 2), x => '₱' + x), ax = xAxis(f, list), pts = [], x = list.filter(q => q.fuel !== 'Blaze'), last = x[x.length - 1];
  let s = `<polyline points="${x.map(q => `${ax.x(q)},${f.y(q.price)}`).join(' ')}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>`;
  for (const q of list) { const b = q.fuel === 'Blaze', px = ax.x(q), py = f.y(q.price); if (b || q === last) s += `<circle cx="${px}" cy="${py}" r="5" fill="var(${b ? '--s2' : '--s1'})" stroke="var(--bg)" stroke-width="2"/>`; pts.push({ x: px, y: py, tip: `${G.day(q.date, 1)}\n₱${fx(q.price, 2)} ${q.fuel || 'fuel not noted'}${q.station ? `\n${q.station}` : ''}` }); }
  svg.innerHTML = f.grid + CUR + s + ax.labels; svg.setAttribute('aria-label', `Price per litre for ${list.length} fills. Every value is in History.`); hover(svg, pts);
}

/* ---------- stats ---------- */
const RANGES = [['30', '30 days'], ['90', '90 days'], ['365', '12 months'], ['all', 'All']];
$('range').innerHTML = RANGES.map(([k, t]) => `<button class="chip" data-r="${k}">${t}</button>`).join('');
$('range').onclick = e => { const r = e.target.closest('[data-r]')?.dataset.r; if (r) { range = r; renderStats(); } };
function renderStats() {
  if (tab !== 'stats') return;
  document.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === range));
  drawMonths();
  const now = inRange(), t = G.totals(now); let prev = null;
  if (range !== 'all') { const hi = G.dayNo(today()) - +range, p = rows.filter(f => f.date && G.dayNo(f.date) <= hi && G.dayNo(f.date) > hi - range); if (p.length >= 3 && +range <= 90) prev = G.totals(p); }
  const ch = (a, b) => prev && a && b ? `${a >= b ? 'Up' : 'Down'} ${Math.round(Math.abs(a / b - 1) * 100)}% on the ${range} days before` : '';
  const figs = [['Spent', peso(t.pesos), ch(t.pesos, prev?.pesos)], ['Per km', has(t.perKm) ? peso(t.perKm, 2) : '–', ch(t.perKm, prev?.perKm)], ['Km per litre', has(t.kmL) ? fx(t.kmL) : '–', ch(t.kmL, prev?.kmL)], ['Driven', fx(t.km, 0) + ' km', ''], ['Litres', fx(t.L, 0), has(t.avgPrice) ? `at ${peso(t.avgPrice, 2)} on average` : ''], ['Between fills', has(t.gap) ? fx(t.gap) + ' days' : '–', `${t.n} fills`]];
  $('figs').innerHTML = figs.map(([a, b, c]) => `<div><span>${a}</span><span class="big">${b}</span><small>${c}</small></div>`).join('');
  const open = now.filter(f => f.flags?.some(x => x.level === 'ask')).length;
  $('fignote').textContent = open ? `${open} of these fills have an open question in Check, so the totals may shift a little.` : '';
  drawEff(); drawPrice();
  const ins = G.insights(rows);
  $('ins').innerHTML = ins.length ? ins.map(i => `<article><h3>${esc(i.title)}</h3><p>${esc(i.text)}</p><p class="sub">${esc(i.basis)}</p></article>`).join('') : '<article><p>Insights show up after a few fills with km and price.</p></article>';
  const st = stationsByUse().sort((a, b) => b.n - a.n || b.spent - a.spent).slice(0, 6), mx = st[0]?.n || 1, no = rows.filter(f => !f.station).length;
  $('stations').innerHTML = (st.length ? st.map(s => `<div><p><b>${esc(s.name)}</b><span class="sub">${s.n} fill${s.n > 1 ? 's' : ''}${has(s.price) ? `, last ₱${fx(s.price, 2)}` : ''}</span></p><i style="width:${s.n / mx * 100}%"></i></div>`).join('') : '') + (no ? `<p class="sub">${no} fills have no station written.</p>` : '');
}
const ro = new ResizeObserver(() => { if (tab === 'stats') { drawMonths(); drawEff(); drawPrice(); } }); ro.observe($('p-stats'));

/* ---------- history ---------- */
const csv = () => G.toCSV([...all()].map(([id, f]) => ({ ...f, id })));
/* Import: read the file, show what would change, then write on a yes. */
$('imp').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!confirmed) return toast('Your diary is still loading. Try again in a moment.');
  if (f.size > 5e6) return toast('That file is too big for a gas diary.');
  previewImport(f.name, await f.text().catch(() => ''));
};
function previewImport(name, text) {
  const p = G.planImport(text, all()), n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const li = (a, f) => a.slice(0, 5).map(f).join('') + (a.length > 5 ? `<p class="sub">and ${a.length - 5} more</p>` : '');
  const say = f => `${f.date ? G.day(f.date, 1) : 'No date'}, ${has(f.pesos) ? peso(f.pesos) : 'no amount'}${has(f.km) ? `, ${fx(f.km)} km` : ''}${f.station ? `, ${f.station}` : ''}`;
  const NAME = { date: 'date', time: 'time', fuel: 'fuel', pesos: 'amount', price: 'price', litres: 'litres', km: 'trip km', acc: 'trip meter', car: 'km/L', station: 'station', full: 'full tank', kind: 'type', note: 'note', raw: 'diary line', flags: 'question settled' };
  const diff = (f, o) => Object.keys(NAME).filter(k => JSON.stringify(f[k] ?? null) !== JSON.stringify(o[k] ?? null)).map(k => NAME[k]).join(', ');
  const todo = p.add.length + p.change.length;
  dlg.innerHTML = `<div class="sheet"><header><h2 id="dlgt">Import CSV</h2><button class="btn" id="i-x" type="button">Close</button></header><p class="sub">${esc(name)}</p>
    ${p.error ? `<p>${esc(p.error)}</p>` : `<p><b>${n(p.add.length, 'new fill')}, ${p.change.length} changed, ${p.same} already here${p.skip.length ? `, ${p.skip.length} skipped` : ''}.</b> Nothing gets deleted.</p>
    ${p.add.length ? `<div><h3>New</h3>${li(p.add, ([, f]) => `<p>${esc(say(f))}</p>`)}</div>` : ''}
    ${p.change.length ? `<div><h3>Changed</h3>${li(p.change, ([, f, o]) => `<p>${esc(say(f))} <span class="sub">(${esc(diff(f, o))})</span></p>`)}</div>` : ''}
    ${p.skip.length ? `<div><h3>Skipped</h3>${li(p.skip, x => `<p>Row ${x.row}: ${esc(x.why)}</p>`)}</div>` : ''}
    ${todo ? `<button class="save" id="i-go" type="button">Import ${n(todo, 'fill')}</button>` : '<p>There is nothing new to import.</p>'}`}</div>`;
  $('i-x').onclick = () => dlg.close();
  if ($('i-go')) $('i-go').onclick = async e => {
    e.target.disabled = true; $('i-x').disabled = true; const done = []; let ok = true;
    for (const [id, f, old] of [...p.add, ...p.change]) { e.target.textContent = `Saving ${done.length + 1} of ${todo}`; if (!(ok = await put(id, f))) break; done.push([id, old]); }
    dlg.close(); if (!ok && !done.length) return;
    toast(ok ? `Imported ${n(done.length, 'fill')}.` : `Stopped after ${done.length} of ${todo}. Import the file again to finish.`, 'Undo', async () => { for (const [id, old] of done.reverse()) { if (old) { if (!await put(id, old)) return; } else try { await ref(id).delete(); } catch (x) { return fail(x); } } toast('Import undone.'); });
  };
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
$('copy').onclick = () => navigator.clipboard.writeText(csv()).then(() => toast('Copied. Paste it into a sheet.'), () => toast('Copying was blocked here.'));
$('q').oninput = e => { query = e.target.value.trim().toLowerCase(); renderHistory(); };
function rowHTML(f) {
  const bits = [has(f.leg) ? `${fx(f.leg)} km` : null, has(f.kmL) ? `${fx(f.kmL)} km/L` : null, f.L ? `${fx(f.L)} L` : null, f.fuel, f.station].filter(Boolean);
  return `<button class="row" data-id="${esc(f.id)}"><b>${f.date ? G.day(f.date) : 'No date'}</b><span>${has(f.pesos) ? peso(f.pesos, f.pesos % 1 ? 2 : 0) : 'No amount'} ${f.flags?.length ? `<span class="tag">${f.flags[0].level === 'ask' ? 'Check' : 'Assumed'}</span>` : ''}${outbox[f.id] ? '<span class="tag">Saving</span>' : ''}</span><span class="r">${has(f.price) ? `₱${fx(f.price, 2)}/L` : ''}</span><span class="s">${esc(bits.join(' · '))}</span></button>`;
}
function renderHistory() {
  if (tab !== 'history') return;
  const extra = [...all()].filter(([, f]) => f.kind === 'price').map(([id, f]) => ({ ...f, id, flags: [] }));
  const list = [...rows, ...extra].sort((a, b) => a.k < b.k ? 1 : -1).filter(f => !query || [f.date && G.day(f.date, 1), f.date && G.month(f.date), f.fuel, f.station, f.note, f.raw, f.pesos].join(' ').toLowerCase().includes(query));
  let h = '', g = null; const first = rows.find(f => f.date); const grp = f => f.date ? G.month(f.date) : first && f.src === 'diary' && f.k < first.k ? `Before ${G.day(first.date, 1)}` : 'No date yet';
  for (const f of list) { const n = grp(f); if (n !== g) { g = n; const s = list.filter(x => grp(x) === n); h += `<div class="mon"><h3>${n}</h3><span class="sub">${peso(G.sum(s, x => x.pesos))}, ${s.length} ${s.length > 1 ? 'entries' : 'entry'}</span></div>`; } h += rowHTML(f); }
  $('list').innerHTML = h || `<p class="sub">${query ? 'Nothing matches that search.' : 'Your fills will be listed here.'}</p>`;
}
$('list').onclick = e => { const id = e.target.closest('[data-id]')?.dataset.id; if (id) openEdit(id); };

/* ---------- check ---------- */
function renderCheck() {
  const fl = [...rows].reverse().filter(f => f.flags?.length), ask = fl.filter(f => f.flags[0].level === 'ask'), asm = fl.filter(f => f.flags[0].level !== 'ask');
  $('badge').hidden = !ask.length; $('badge').textContent = ask.length; $('badge').setAttribute('aria-label', `${ask.length} to check`);
  if (tab !== 'check') return;
  const nofuel = settings.fuelAsk === false ? [] : rows.filter(f => !f.fuel);
  $('chead').textContent = ask.length ? `${ask.length} entries only you can settle` : fl.length ? 'A few readings to confirm' : 'Nothing to check';
  $('csub').textContent = fl.length ? 'Your original line is kept with every entry, whatever you pick.' : 'New fills are checked as you log them.';
  const card = f => { const q = f.flags[0]; return `<article class="ask" data-id="${esc(f.id)}"><p class="sub">${f.date ? G.day(f.date, 1) : 'No date'}</p><h3>${esc(q.q)}</h3><p class="raw">${esc(f.raw)}</p><p>${esc(q.why)}</p><div class="acts">${q.fixes.map((x, i) => `<button class="btn${i ? '' : ' main'}" data-fix="${i}">${esc(x.label)}</button>`).join('')}<button class="btn" data-edit>Edit entry</button></div></article>`; };
  $('asks').innerHTML = ask.map(card).join('')
    + (nofuel.length ? `<article class="ask"><h3>${nofuel.length} fills don’t say which fuel</h3><p>They are left as “not noted” for now. Where one shares a day with Blaze, its price is well below Blaze, which fits XCS.</p><div class="acts"><button class="btn main" id="allxcs">Mark them all XCS</button><button class="btn" id="nofuel">Leave them</button></div></article>` : '')
    + (asm.length ? `<h2 style="margin:30px 0 14px">Assumed for now</h2>` + asm.map(card).join('') : '');
  if ($('allxcs')) $('allxcs').onclick = async e => { e.target.disabled = true; const old = nofuel.map(f => [f.id, docs.get(f.id)]).filter(x => x[1]); for (const [id, d] of old) if (!await put(id, { ...d, fuel: 'XCS' })) break; toast('Marked as XCS.', 'Undo', async () => { for (const [id] of old) if (docs.get(id)) if (!await put(id, { ...docs.get(id), fuel: null })) break; }); };
  if ($('nofuel')) $('nofuel').onclick = () => db.doc('settings/app').set({ ...settings, fuelAsk: false }).catch(fail);
}
$('asks').onclick = async e => {
  const a = e.target.closest('.ask[data-id]'); if (!a) return; const id = a.dataset.id, old = docs.get(id); if (!old) return;
  if (e.target.closest('[data-edit]')) return openEdit(id);
  const b = e.target.closest('[data-fix]'); if (!b) return;
  const fx1 = old.flags[0].fixes[+b.dataset.fix]; b.disabled = true;
  if (await put(id, { ...old, ...fx1.set, flags: old.flags.slice(1) })) toast(`${fx1.label}. Done.`, 'Undo', () => put(id, old)); else b.disabled = false;
};

/* ---------- edit sheet ---------- */
function openEdit(id, from) {
  const f = all().get(id); if (!f) return; editId = id;
  edit = from || { ...BLANK, id, k: f.k, ...Object.fromEntries(Object.entries(f).filter(([k]) => k in BLANK).map(([k, v]) => [k, typeof v === 'number' ? plain(v) : v ?? ''])) };
  const q = f.flags?.[0];
  dlg.innerHTML = `<div class="sheet"><header><h2 id="dlgt">Edit fill</h2><button class="btn" id="e-x" type="button">Close</button></header>
    ${q ? `<div class="warn"><p><b>${esc(q.q)}</b> ${esc(q.why)}</p></div>` : ''}${f.raw ? `<div><p class="sub">Your diary line</p><p class="raw">${esc(f.raw)}</p></div>` : ''}${f.fullGuess ? '<p class="sub">Marked as a full tank because the amount isn’t a round number. Untick it if that’s wrong.</p>' : ''}${f.kind === 'price' ? '<p class="sub">Kept as a price note, so it isn’t counted as a fill. Add an amount and save to count it.</p>' : ''}
    <div id="e-form"></div><div class="acts"><button class="save" id="e-save" type="button">Save changes</button><button class="btn bad" id="e-del" type="button">Delete</button></div></div>`;
  const fm = form($('e-form'), 'e', edit, () => {}); fm.chips(); $('e-form').firstChild.style.gridTemplateColumns = 'minmax(0,1fr)'; $('e-form').querySelector('.more').style.paddingTop = 0;
  $('e-x').onclick = () => dlg.close();
  $('e-save').onclick = async e => {
    const v = fm.val(), base = all().get(id); if ($('e-warns').textContent.startsWith('Use numbers')) return toast($('e-warns').textContent);
    if (base.price == null && !has(num(edit.price)) && !has(num(edit.litres))) v.price = null;
    const d = toEntry(v, { ...base, kind: has(v.pesos) ? 'fill' : base.kind }); d.k = d.date && (d.date !== base.date || d.time !== base.time) ? G.keyOf(d.date, d.time) : base.k;
    e.target.disabled = true;
    if (outbox[id]) { outbox[id] = d; store.set('gas.outbox', outbox); }
    if (await put(id, d)) { dlg.close(); toast('Changes saved.', 'Undo', () => put(id, base)); } else e.target.disabled = false;
  };
  $('e-del').onclick = async e => {
    if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to delete'; return; }
    const base = all().get(id); delete outbox[id]; store.set('gas.outbox', outbox);
    try { await ref(id).delete(); docs.delete(id); dlg.close(); refresh(); toast('Fill deleted.', 'Undo', () => put(id, base)); } catch (x) { fail(x); }
  };
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
dlg.onclose = () => { document.body.append($('toast')); dlg.replaceChildren(); editId = edit = null; };
dlg.onclick = e => { if (e.target === dlg) dlg.close(); };

/* ---------- shell ---------- */
function render() { renderLog(); renderStats(); renderHistory(); renderCheck(); }
function show(t, push) {
  tab = TABS.includes(t) ? t : 'log';
  for (const k of TABS) { $('p-' + k).hidden = k !== tab; $('t-' + k).setAttribute('aria-selected', k === tab); }
  tip.hidden = true; if (push) { try { location.hash = tab; } catch {} scrollTo(0, 0); }
  render();
}
for (const k of TABS) $('t-' + k).onclick = () => show(k, true);
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== tab) show(h); });
addEventListener('online', () => { if (db) flush().then(refresh); });
window.gasBack = () => { if (dlg.open) dlg.close(); else if (tab !== 'log') show('log', true); else return false; return true; }; /* the Android back button */
/* The Android widgets open the page here: "log", "log-2000" or "stats" */
window.gasOpen = what => {
  const [t, a] = what.split('-'); if (dlg.open) dlg.close(); show(t, true); if (t !== 'log') return;
  if (a) { draft.pesos = a; log.fill(); keepDraft(); }
  $(a ? 'l-price' : 'l-pesos').focus();
};
setupLog();
if (window.Native?.updateInfo) {
  /* Android only: what the updater is doing, redrawn whenever it says something changed */
  $('last').insertAdjacentHTML('afterend', '<div class="warn upd" id="upd" hidden><p id="updt"></p><button type="button" class="btn" id="updb"></button></div>');
  $('logform').insertAdjacentHTML('beforeend', '<div class="field paste"><span id="ver"></span><p class="sub" id="verm"></p><div class="chips"><button type="button" class="btn" id="vchk">Check for updates</button><button type="button" class="btn" id="vauto"></button></div></div>');
  document.querySelector('.top h1').insertAdjacentHTML('beforeend', ' <small id="topv" style="font-size:17px;font-weight:600;opacity:.8"></small>');
  let asked = false;
  window.gasUpdate = () => {
    const u = JSON.parse(window.Native.updateInfo()), busy = ['checking', 'downloading', 'installing'].includes(u.state);
    $('upd').hidden = !(u.ready || (u.auto && !u.allowed));
    $('updt').textContent = u.ready ? `Version ${u.ready} is ready.${u.notes ? ' ' + u.notes : ''}` : 'Let Gas diary install its own updates. Android asks you to switch this on once.';
    $('updb').textContent = !u.allowed ? 'Open the setting' : u.state === 'installing' ? 'Updating' : 'Update now'; $('updb').disabled = u.state === 'installing';
    $('ver').textContent = `Gas diary ${u.version}`; $('topv').textContent = u.version;
    $('verm').textContent = { checking: 'Checking for updates.', downloading: 'Downloading the update.', installing: 'Updating. The app closes for a moment, then open it again.', current: 'You have the latest version.', none: 'No release to compare with yet.', offline: 'Couldn’t check, no connection.', failed: 'The update didn’t work. Your diary is untouched.' }[u.state] || (u.ready ? `Version ${u.ready} is ready to install.` : '');
    $('vchk').disabled = busy; $('vauto').textContent = u.auto ? 'Updates by itself: on' : 'Updates by itself: off'; $('vauto').setAttribute('aria-pressed', u.auto);
    const was = store.get('gas.version'); if (was !== u.version) { store.set('gas.version', u.version); if (was && !asked) toast(`Updated to ${u.version}. Your entries are all here.`); asked = true; }
  };
  $('updb').onclick = () => { keepDraft(); window.Native.updateNow(); };
  $('vchk').onclick = () => window.Native.updateCheck();
  $('vauto').onclick = () => { window.Native.updateAuto(!JSON.parse(window.Native.updateInfo()).auto); window.gasUpdate(); };
  window.gasUpdate();
}
if (window.Native?.pin) {
  $('logform').insertAdjacentHTML('beforeend', '<div class="field paste"><span>Put it on your home screen</span><div class="chips"><button type="button" class="btn" data-pin="wide">Widget with amounts</button><button type="button" class="btn" data-pin="button">Log button only</button></div></div>');
  $('logform').addEventListener('click', e => { const w = e.target.closest('[data-pin]')?.dataset.pin; if (w && !window.Native.pin(w)) toast('Hold an empty spot on your home screen, choose Widgets, then Gas diary.'); });
}
show(location.hash.slice(1));
window.claude?.hot?.snapshot(() => ({ draft: { ...draft }, paste: $('paste').value, tab, range, query, editId, edit }));
window.claude?.hot?.ready?.(s => { if (!s?.draft) return; Object.assign(draft, s.draft); log.fill(); keepDraft(); $('paste').value = s.paste || ''; range = s.range || range; query = s.query || ''; $('q').value = query; if (s.tab) show(s.tab); if (s.editId) { const t = setInterval(() => { if (all().has(s.editId)) { clearInterval(t); openEdit(s.editId, s.edit); } }, 300); setTimeout(() => clearInterval(t), 15000); } });
boot();
}
