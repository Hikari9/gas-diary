/* Made-up entries for tests. Real diary data never goes in this repo. */
const f = (k, o) => ({ k: `${k}T00:01`, date: k, time: null, fuel: 'XCS', pesos: null, price: null, litres: null, km: null, acc: false, car: null, station: null, full: false, fullGuess: false, kind: 'fill', note: null, raw: null, src: 'app', line: null, flags: [], ...o });
module.exports = {
  s01: f('2026-01-05', { pesos: 1510.5, price: 60, litres: 25.175, km: 150, car: 6.2, full: true, station: 'Alpha' }),
  s02: f('2026-01-15', { pesos: 1801.2, price: 60, litres: 30.02, km: 180.1, car: 6.1, full: true, station: 'Alpha' }),
  s03: f('2026-01-28', { pesos: 2000, price: 62, km: 170, car: 5.8, station: 'Beta' }),
  s04: f('2026-02-10', { pesos: 2000, price: 64, km: 165.5, car: 5.5, station: 'Beta', flags: [{ level: 'ask', q: 'Was it 2,000?', why: 'Test', fixes: [{ label: 'Yes', set: {} }], edit: true }] }),
  s05: f('2026-02-20', { pesos: 1800, price: 65, km: 310, acc: true, car: 5.6, fuel: null, note: '=1+1, "quoted"' }),
};
