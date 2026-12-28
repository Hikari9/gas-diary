/* Gas diary engine: pure functions, no DOM. Used by app.js. */
const Gas = (() => {
  const MON = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const pad = n => String(n).padStart(2, '0');
  const has = v => v !== null && v !== undefined && v !== '';
  const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayNo = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };

  /* "2,000", "₱2000", "2000+1900" -> number or null */
  function num(s) {
    if (typeof s === 'number') return isFinite(s) ? s : null;
    if (!has(s)) return null;
    const parts = String(s).replace(/[₱,\s]/g, '').split('+').filter(Boolean);
    if (!parts.length || parts.some(p => !/^\d*\.?\d+$|^\d+\.$/.test(p))) return null;
    return Math.round(parts.reduce((a, p) => a + Number(p), 0) * 1000) / 1000;
  }

  /* Litres: as written, otherwise pesos / price. */
  const litres = f => has(f.litres) ? f.litres : (has(f.pesos) && f.price ? f.pesos / f.price : null);

  /* One diary line in shorthand -> fields. Year is the latest one that is not in the future. */
  function parseLine(line, now = new Date()) {
    let s = ' ' + line.trim() + ' ';
    const out = {};
    const take = (re, fn) => { const m = s.match(re); if (m) { s = s.replace(m[0], ' '); fn(m); } return !!m; };
    take(/^\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})(?!\d)(?:,?\s+(20\d\d)(?!\s*(?:-|\+|\d|php))(?=\s))?/i, m => {
      const mo = MON.indexOf(m[1].slice(0, 3).toLowerCase()), d = +m[2];
      let y = m[3] ? +m[3] : now.getFullYear();
      if (!m[3] && new Date(y, mo, d) > now) y--;
      out.date = `${y}-${pad(mo + 1)}-${pad(d)}`;
    });
    take(/\bfull(?:\s*tank)?\b/i, () => { out.full = true; });
    take(/\(\s*acc[a-z]*\s*\)|\bacc\b/i, () => { out.acc = true; });
    take(/\bxcs\b/i, () => { out.fuel = 'XCS'; }) || take(/\bblaz[e]?\b/i, () => { out.fuel = 'Blaze'; });
    take(/(\d+(?:\.\d+)?)\s*km\s*\/?\s*l\b\*?/i, m => { out.car = +m[1]; });
    take(/(\d+(?:\.\d+)?)\s*reading\b/i, m => { out.car = +m[1]; });
    take(/(\d+(?:\.\d+)?)\s*km\b(\*?)/i, m => { out.km = +m[1]; if (m[2]) out.acc = true; });
    take(/(?:php|p|₱)?\s*(\d+(?:\.\d+)?)\s*\/\s*l\b/i, m => { out.price = +m[1]; });
    take(/(\d+(?:\.\d+)?)\s*l\b/i, m => { out.litres = +m[1]; });
    take(/(?:php|₱)\s*([\d,]+(?:\.\d+)?)/i, m => { out.pesos = num(m[1]); });
    take(/(\d{3,}(?:\.\d+)?(?:\s*\+\s*\d{3,}(?:\.\d+)?)+)/, m => { out.pesos = num(m[1]); });
    for (const m of s.match(/(?<![a-z\d.])\d[\d,]*(?:\.\d+)?(?![a-z\d])/gi) || []) {
      const v = num(m);
      if (!has(out.price) && v >= 35 && v < 150) { out.price = v; s = s.replace(m, ' '); }
      else if (!has(out.pesos) && v >= 150) { out.pesos = v; s = s.replace(m, ' '); }
    }
    const st = s.replace(/\bphp\b/gi, ' ').replace(/[()*]/g, ' ').replace(/(^|\s)-+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[a-z]{2}/i.test(st)) out.station = st;
    return out;
  }

  /* Sort key. Undated diary lines carry their own k, so an edit that adds a date replaces it. */
  const keyOf = (date, time) => `${date}T${time || '12:00'}`;

  /* Adds computed values to every entry, oldest first.
     leg      km driven since the previous fill (a running-total entry has the previous reading taken off)
     tankKmL  pump km/L between two full tanks, set on the closing full tank
     kmL      best km/L for this entry: pump figure if it covers this one tank, else the dashboard reading */
  function compute(fills) {
    const a = fills.filter(f => f.kind !== 'price').map(f => ({ ...f })).sort((x, y) => x.k < y.k ? -1 : x.k > y.k ? 1 : 0);
    let prev = null, open = null;
    for (const f of a) {
      f.L = litres(f);
      f.leg = !has(f.km) ? null : !f.acc ? f.km : prev && has(prev.km) && f.km > prev.km ? f.km - prev.km : null;
      f.prevFuel = prev ? prev.fuel || null : null;
      f.prevPrice = prev && has(prev.price) ? prev.price : null;
      f.tankKmL = null; f.tankN = 0;
      if (open) {
        if (has(f.leg) && has(f.L)) { open.km += f.leg; open.L += f.L; open.n++; }
        else open = null;
      }
      if (f.full && has(f.L)) {
        if (open && open.L) { f.tankKmL = open.km / open.L; f.tankN = open.n; f.tankKm = open.km; f.tankL = open.L; }
        open = { km: 0, L: 0, n: 0 };
      }
      f.kmL = f.tankN === 1 ? f.tankKmL : has(f.car) && !f.acc ? f.car : has(f.car) ? f.car : null;
      f.basis = f.tankN === 1 ? 'pump' : has(f.car) ? 'dash' : null;
      prev = f;
    }
    return a;
  }

  const LONG = 9; /* km/L from which a tank counts as a long drive */
  const sum = (a, g) => a.reduce((t, x) => t + (g(x) || 0), 0);

  function totals(rows) {
    const both = rows.filter(f => has(f.leg) && has(f.L)), paid = rows.filter(f => has(f.leg) && has(f.pesos));
    const dates = rows.filter(f => f.date).map(f => dayNo(f.date));
    return {
      n: rows.length, pesos: sum(rows, f => f.pesos), L: sum(rows, f => f.L), km: sum(rows, f => f.leg),
      kmL: both.length ? sum(both, f => f.leg) / sum(both, f => f.L) : null,
      perKm: paid.length && sum(paid, f => f.leg) ? sum(paid, f => f.pesos) / sum(paid, f => f.leg) : null,
      gap: dates.length > 1 ? (Math.max(...dates) - Math.min(...dates)) / (dates.length - 1) : null,
      avgPrice: (p => p.length ? sum(p, f => f.pesos) / sum(p, f => f.L) : null)(rows.filter(f => has(f.pesos) && f.L)),
    };
  }

  /* km/L over a set of tanks: distance over fuel burned, not a mean of ratios. */
  const pooled = t => t.length ? sum(t, f => f.leg) / sum(t, f => f.leg / f.kmL) : null;

  function insights(rows) {
    const out = [], f1 = n => n.toFixed(1), f2 = n => n.toFixed(2), p0 = n => Math.round(n).toLocaleString('en-PH');
    const pct = x => `${Math.round(Math.abs(x) * 100)}%`;
    const tanks = rows.filter(f => has(f.kmL) && has(f.leg) && f.leg >= 40);
    const city = tanks.filter(f => f.kmL < LONG), far = tanks.filter(f => f.kmL >= LONG);
    const priced = rows.filter(f => has(f.price) && f.date);
    const last = priced[priced.length - 1];

    /* 1. Blaze against XCS on back-to-back full tanks */
    const pairs = [];
    rows.forEach((b, i) => {
      const x = rows[i + 1];
      if (b.prevFuel === 'Blaze' && b.basis === 'pump' && has(b.prevPrice) && x && b.fuel === 'XCS' && x.basis === 'pump' && has(b.price))
        pairs.push({ date: b.date, blaze: b.prevPrice / b.kmL, xcs: b.price / x.kmL, bk: b.kmL, xk: x.kmL });
    });
    if (pairs.length) {
      const worse = pairs.filter(p => p.blaze > p.xcs).length;
      out.push({ id: 'blaze', title: worse === pairs.length ? 'Blaze has cost more per km than XCS every time' : worse ? 'Blaze costs more per km more often than not' : 'Blaze has cost less per km than XCS',
        text: pairs.map(p => `${Gas.month(p.date)}: Blaze ₱${f2(p.blaze)} per km at ${f1(p.bk)} km/L, then XCS ₱${f2(p.xcs)} at ${f1(p.xk)} km/L.`).join(' '),
        basis: `Pump maths on ${pairs.length} back-to-back pair${pairs.length > 1 ? 's' : ''} of full tanks. A small sample, so more Blaze tanks would firm it up.` });
    }
    /* 2. City against long drives */
    if (city.length > 2 && far.length > 1 && last) {
      const c = pooled(city), l = pooled(far);
      out.push({ id: 'city', title: `City tanks burn ${f1(l / c)} times the fuel of long drives`,
        text: `Around town you get about ${f1(c)} km/L, on long drives ${f1(l)}. At ₱${f2(last.price)} a litre that is ₱${f1(last.price / c)} against ₱${f1(last.price / l)} per km.`,
        basis: `${city.length} tanks under ${LONG} km/L and ${far.length} at ${LONG} or more. Calling them city and long drive is a guess from the km/L.` });
    }
    /* 3. Worst three-month stretch for city economy, and where it stands now */
    const dated = city.filter(f => f.date), mon = f => { const [y, m] = f.date.split('-').map(Number); return y * 12 + m - 1; };
    if (dated.length >= 12) {
      let worst = null;
      for (let m = mon(dated[0]); m <= mon(dated[dated.length - 1]) - 2; m++) {
        const w = dated.filter(f => mon(f) >= m && mon(f) <= m + 2);
        if (w.length >= 5 && (!worst || pooled(w) < pooled(worst.w))) worst = { m, w };
      }
      const rest = worst ? dated.filter(f => !worst.w.includes(f)) : [];
      if (worst && rest.length >= 5 && pooled(worst.w) / pooled(rest) < 0.93) {
        const w = pooled(worst.w), r = pooled(rest), now = dated.slice(-3), n = pooled(now);
        const name = m => month(`${Math.floor(m / 12)}-${m % 12 + 1}-1`);
        out.push({ id: 'trend', title: `City economy was ${pct(w / r - 1)} lower in ${name(worst.m).split(' ')[0]} to ${name(worst.m + 2)}`,
          text: `It averaged ${f1(w)} km/L then and ${f1(r)} the rest of the time. Your last three city tanks averaged ${f1(n)}.${n < (w + r) / 2 ? ' That is back near the low, so a tyre pressure or service check may be worth it.' : ''}`,
          basis: `${worst.w.length} city tanks in that stretch, ${rest.length} outside it. The diary can't show the cause; traffic does this too.` });
      }
    }
    /* 4. Dashboard against the pump, single full tanks only */
    const dash = rows.filter(f => f.basis === 'pump' && has(f.car) && !f.acc);
    if (dash.length >= 3) {
      const real = sum(dash, f => f.leg) / sum(dash, f => f.L), says = sum(dash, f => f.leg) / sum(dash, f => f.leg / f.car), d = says / real - 1;
      out.push({ id: 'dash', title: Math.abs(d) < 0.05 ? 'Your dashboard km/L can be trusted' : `Your dashboard reads ${pct(d)} too ${d > 0 ? 'high' : 'low'}`,
        text: `Over ${dash.length} full tanks it said ${f1(says)} km/L and the pump said ${f1(real)}. Single tanks swing more, because no two fill-ups stop at the same level.`,
        basis: `${p0(sum(dash, f => f.leg))} km and ${p0(sum(dash, f => f.L))} litres of full tanks.` });
    }
    /* 5. Price */
    const xcs = priced.filter(f => f.fuel !== 'Blaze');
    if (xcs.length > 3) {
      const hi = xcs.reduce((a, b) => b.price > a.price ? b : a), lo = xcs.reduce((a, b) => b.price < a.price ? b : a), l = xcs[xcs.length - 1];
      out.push({ id: 'price', title: `₱2,000 now buys ${f1(2000 / l.price)} litres`,
        text: `At the peak on ${Gas.day(hi.date)} (₱${f2(hi.price)}) it bought ${f1(2000 / hi.price)}, and at the low on ${Gas.day(lo.date)} (₱${f2(lo.price)}) ${f1(2000 / lo.price)}.`,
        basis: `${xcs.length} dated prices, Blaze left out.` });
    }
    return out;
  }

  /* Live checks while logging. ctx.prev is the fill before this one. */
  function checks(f, prev) {
    const w = [], p0 = n => Math.round(n).toLocaleString('en-PH');
    if (has(f.pesos) && f.pesos < 500) w.push({ text: `Only ₱${p0(f.pesos)}?`, fix: f.pesos * 10 <= 5000 && f.pesos >= 100 ? { label: `Make it ₱${p0(f.pesos * 10)}`, set: { pesos: f.pesos * 10 } } : null });
    if (has(f.litres) && has(f.price) && has(f.pesos) && Math.abs(f.litres * f.price / f.pesos - 1) > 0.01) {
      const p = Math.round(f.pesos / f.litres * 100) / 100;
      w.push({ text: `${f.litres} L at ₱${f.price} is ₱${p0(f.litres * f.price)}, not ₱${p0(f.pesos)}.`, fix: { label: `Price ₱${p.toFixed(2)}`, set: { price: p } } });
    }
    if (has(f.price) && prev && has(prev.price) && Math.abs(f.price / prev.price - 1) > 0.25) w.push({ text: `Price is ${Math.round(Math.abs(f.price / prev.price - 1) * 100)}% ${f.price > prev.price ? 'above' : 'below'} your last fill (₱${prev.price.toFixed(2)}).`, fix: null });
    if (has(f.km) && has(f.car) && f.car > 0 && !f.acc && f.km / f.car > 45) w.push({ text: `${f.km} km at ${f.car} km/L burns ${p0(f.km / f.car)} litres. Did the trip meter keep running from last time?`, fix: { label: 'Yes, running total', set: { acc: true } } });
    if (f.acc && prev && has(prev.km) && has(f.km) && f.km <= prev.km) w.push({ text: `A running total should be above the last reading (${prev.km} km).`, fix: { label: 'It was reset', set: { acc: false } } });
    return w;
  }

  /* ---------- CSV ---------- */
  /* Export columns: [heading, field]. Import finds them by heading, and accepts the usual other names. */
  const COLS = [['Date', 'date'], ['Time', 'time'], ['Fuel', 'fuel'], ['Paid PHP', 'pesos'], ['Price per litre', 'price'], ['Litres', 'litres'], ['Trip km', 'km'], ['Trip meter not reset', 'acc'], ['Dashboard km/L', 'car'], ['Station', 'station'], ['Full tank', 'full'], ['Note', 'note'], ['Diary line', 'raw'], ['To check', 'ask'], ['Type', 'kind'], ['Order', 'k'], ['Entry ID', 'id']];
  const ALIAS = { date: 'date day filldate', time: 'time', fuel: 'fuel fueltype type gas product', pesos: 'paidphp paid amount total totalcost cost pesos php amountpaid totalpaid price', price: 'priceperlitre priceperliter pricel unitprice priceltr phpl priceperl', litres: 'litres liters litre liter l volume qty quantity', km: 'tripkm km trip distance kilometers kilometres tripdistance', acc: 'tripmeternotreset runningtotal acc', car: 'dashboardkml kml carkml dashboard mileage economy fueleconomy', station: 'station location place where', full: 'fulltank full', note: 'note notes remarks comment comments', raw: 'diaryline', ask: 'tocheck', kind: 'entrytype', k: 'order', id: 'entryid id' };
  const norm = h => h.toLowerCase().replace(/₱/g, 'php').replace(/[^a-z0-9]/g, '');

  function toCSV(entries) {
    const c = v => { let s = v === true ? 'yes' : v === false ? 'no' : String(v ?? ''); if (/^[=+@\-\t]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [...entries].sort((a, b) => a.k < b.k ? 1 : a.k > b.k ? -1 : 0);
    return '\ufeff' + [COLS.map(x => x[0]).join(','), ...rows.map(f => COLS.map(([, k]) => c(k === 'ask' ? (f.flags || []).map(x => (x.level === 'assumed' ? 'Assumed: ' : '') + x.q).join(' / ') : k === 'kind' ? (f.kind === 'price' ? 'price note' : 'fill') : f[k])).join(','))].join('\r\n') + '\r\n';
  }

  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    const head = text.split(/\r?\n/, 1)[0], sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
    const out = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"' && !cell) q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out.filter(r => r.some(x => x.trim()));
  }

  /* "2026-12-27", "12/27/2026", "Dec 27, 2026", "27-Dec-26" -> ISO, or null when it is no real date */
  function readDate(s, dayFirst) {
    s = s.trim(); let y, m, d, x;
    if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
    else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s.*)?$/))) { [m, d, y] = [+x[1], +x[2], +x[3]]; if (dayFirst) [m, d] = [d, m]; }
    else if ((x = s.match(/^([a-z]{3})[a-z]*\.?\s*(\d{1,2}),?\s+(\d{4})$/i))) [m, d, y] = [MON.indexOf(x[1].toLowerCase()) + 1, +x[2], +x[3]];
    else if ((x = s.match(/^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-\s,]+(\d{2}|\d{4})$/i))) [d, m, y] = [+x[1], MON.indexOf(x[2].toLowerCase()) + 1, +x[3]];
    else return null;
    if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, m - 1, d));
    return m >= 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y > 1990 && y < 2100 ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  function readTime(s) { const x = s.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?$/i); if (!x) return null; let h = +x[1]; if (x[3]) h = h % 12 + (x[3].toLowerCase() === 'p' ? 12 : 0); return h < 24 && +x[2] < 60 ? `${pad(h)}:${x[2]}` : null; }
  const hash = s => { let a = 5381, b = 52711; for (const c of s) { const n = c.codePointAt(0); a = (a * 33 ^ n) >>> 0; b = (b * 31 + n) >>> 0; } return a.toString(36) + b.toString(36); };

  /* Works out what an import would do, without doing it. Nothing is ever deleted by an import. */
  function planImport(text, existing) {
    const grid = parseCSV(text), plan = { add: [], change: [], same: 0, skip: [], error: null };
    if (grid.length < 2) return { ...plan, error: 'That file has no rows to import.' };
    const heads = grid[0].map(norm), at = {};
    for (const [h, f] of COLS) { const i = heads.indexOf(norm(h)); if (i >= 0) at[f] = i; }
    const taken = new Set(Object.values(at));
    for (const [f, names] of Object.entries(ALIAS)) if (!(f in at)) for (const n of names.split(' ')) { const i = heads.findIndex((h, j) => h === n && !taken.has(j)); if (i >= 0) { at[f] = i; taken.add(i); break; } }
    if (!('pesos' in at) && !('litres' in at) || !('date' in at)) return { ...plan, error: 'I need at least a Date column and a Paid or Litres column. Export a CSV first to see the headings.' };
    const cell = (r, f) => f in at ? (r[at[f]] ?? '').trim().replace(/^'(?=[=+@\-\t])/, '') : undefined;
    const dayFirst = grid.slice(1).some(r => { const x = (cell(r, 'date') || '').match(/^(\d{1,2})[-/.]\d{1,2}[-/.]\d+/); return x && +x[1] > 12; });
    const sig = f => [f.date, f.pesos, f.km, f.price, f.litres].map(v => v ?? '').join('|'), seen = new Map([...existing].map(([id, f]) => [sig(f), id])), used = new Set();
    grid.slice(1).forEach((r, n) => {
      const row = n + 2, bad = [], v = {};
      const D = cell(r, 'date'); v.date = D ? readDate(D, dayFirst) : null; if (D && !v.date) bad.push(`date "${D}"`);
      const T = cell(r, 'time'); if (T !== undefined) { v.time = T ? readTime(T) : null; if (T && !v.time) bad.push(`time "${T}"`); }
      for (const f of ['pesos', 'price', 'litres', 'km', 'car']) { const s = cell(r, f); if (s === undefined) continue; const x = s.replace(/php|km\/l|\/l|km|liters?|litres?|\bl\b/gi, ''); v[f] = num(x); if (s && !has(v[f])) bad.push(`"${s}"`); }
      for (const f of ['acc', 'full']) { const s = cell(r, f); if (s !== undefined) v[f] = /^(yes|y|true|1|x|full)$/i.test(s); }
      for (const f of ['station', 'note', 'raw']) { const s = cell(r, f); if (s !== undefined) v[f] = s || null; }
      const F = cell(r, 'fuel'); if (F !== undefined) v.fuel = /blaz/i.test(F) ? 'Blaze' : /xcs/i.test(F) ? 'XCS' : F || null;
      const K = cell(r, 'kind'); if (K !== undefined) v.kind = /price/i.test(K) ? 'price' : 'fill';
      const ID = cell(r, 'id'), known = ID && existing.has(ID) && !used.has(ID), old = known ? existing.get(ID) : null;
      if (bad.length) return plan.skip.push({ row, why: `can't read ${bad.join(' and ')}` });
      if (!known && !['pesos', 'litres', 'price', 'km'].some(k => has(v[k]))) return plan.skip.push({ row, why: 'no amount, litres, price or km' });
      const order = cell(r, 'k'), ask = cell(r, 'ask');
      const keyFor = () => { if (order && /^\d{4}-\d\d-\d\dT[\w:]+$/.test(order) && (!v.date || order.startsWith(v.date))) return order; return v.date ? keyOf(v.date, v.time) : '1990-01-01T00:00'; };
      if (known) {
        used.add(ID);
        const f = { ...old, ...v }; delete f.ask;
        if ('raw' in v && !v.raw) f.raw = old.raw;
        if (f.full !== old.full) f.fullGuess = false;
        if ((v.date ?? null) !== (old.date ?? null) || ('time' in v && (v.time ?? null) !== (old.time ?? null))) f.k = keyFor();
        if (ask === '') f.flags = [];
        return JSON.stringify(sortKeys(f)) === JSON.stringify(sortKeys(old)) ? plan.same++ : plan.change.push([ID, f, old]);
      }
      const f = { k: keyFor(), date: null, time: null, fuel: null, pesos: null, price: null, litres: null, km: null, acc: false, car: null, station: null, full: false, fullGuess: false, kind: 'fill', note: null, raw: null, src: 'csv', line: null, flags: [], ...v };
      if (!ID && !has(f.price) && f.pesos && f.litres) f.price = Math.round(f.pesos / f.litres * 100) / 100;
      if (seen.has(sig(f))) return plan.same++;
      if (ask || !f.date) f.flags = [{ level: /^assumed: /i.test(ask || '') ? 'assumed' : 'ask', q: (ask || 'What date was this?').replace(/^assumed: /i, ''), why: `From your imported file, row ${row}.`, fixes: [{ label: 'Nothing to change', set: {} }], edit: true }];
      let id = ID && /^[\w-]{1,60}$/.test(ID) && !existing.has(ID) && !used.has(ID) ? ID : 'i' + hash(sig(f) + '|' + (f.time || '') + '|' + (f.station || '')); if (used.has(id) || existing.has(id)) return plan.same++;
      used.add(id); seen.set(sig(f), id); plan.add.push([id, f]);
    });
    return plan;
  }
  const sortKeys = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort((a, b) => a[0] < b[0] ? -1 : 1));

  const day = (iso, yr) => { const [y, m, d] = iso.split('-').map(Number); return `${MON[m - 1][0].toUpperCase()}${MON[m - 1].slice(1)} ${d}${yr ? ', ' + y : ''}`; };
  const month = iso => { const [y, m] = iso.split('-').map(Number); return `${MON[m - 1][0].toUpperCase()}${MON[m - 1].slice(1)} ${y}`; };
  return { num, has, litres, parseLine, keyOf, compute, totals, insights, checks, isoLocal, dayNo, day, month, pooled, sum, LONG, toCSV, parseCSV, planImport, readDate };
})();
if (typeof module !== 'undefined') module.exports = Gas;
