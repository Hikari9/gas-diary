/* Android build only: gives app.js the same store calls it uses on the Claude page, backed by a file on the phone. */
{
  const later = f => setTimeout(f, 0), copy = o => JSON.parse(JSON.stringify(o)), subs = [];
  let data = null, seeded = false; const raw = Native.load();
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  const broken = !!raw && !data;
  if (!raw) { data = {}; for (const [id, f] of Object.entries(window.GAS_SEED || {})) data['fills/' + id] = f; seeded = true; }
  if (seeded) Native.save(JSON.stringify(data));
  const write = change => new Promise((ok, no) => { const next = { ...data }; change(next); if (Native.save(JSON.stringify(next))) { data = next; ok(); later(() => subs.forEach(f => f())); } else no({ code: 'unavailable' }); });
  const meta = { fromCache: false, hasPendingWrites: false };
  const snap = p => ({ id: p.split('/').pop(), exists: p in data, data: () => data[p] && copy(data[p]), metadata: meta });
  const watch = f => { subs.push(f); later(f); return () => subs.splice(subs.indexOf(f), 1); };
  const doc = p => ({ id: p.split('/').pop(), path: p, get: async () => snap(p), set: d => write(n => { n[p] = copy(d); }), delete: () => write(n => { delete n[p]; }), onSnapshot: f => watch(() => f(snap(p))) });
  const collection = c => { const q = { limit: () => q, doc: id => doc(c + '/' + id), onSnapshot: f => watch(() => f({ docs: Object.keys(data).filter(k => k.startsWith(c + '/')).map(snap), metadata: meta })) }; return q; };
  let pending = null; window.nativeSaved = how => { const p = pending; pending = null; if (p) how === 'saved' ? p.ok() : p.no({ code: how }); };
  const downloads = { save: ({ filename, data: text }) => new Promise((ok, no) => { pending = { ok, no }; Native.exportFile(filename, text); }) };
  window.claude = { use: async n => n === 'db' ? (broken ? null : { doc, collection }) : n === 'downloads' ? downloads : null };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => Native.copy(t) }, configurable: true });
}
