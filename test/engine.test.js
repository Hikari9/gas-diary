const G = require('../web/engine.js'), A = require('assert'), S = require('./sample.js');
const now = new Date(2026, 1, 25, 12), live = new Map(Object.entries(S)), rows = G.compute([...live].map(([id, f]) => ({ ...f, id })));
// shorthand lines
A.deepEqual(G.parseLine('Feb 3 XCS - 2,000 180.5km - 6.2km/L - 68.9 Pasig', now), { date: '2026-02-03', fuel: 'XCS', car: 6.2, km: 180.5, price: 68.9, pesos: 2000, station: 'Pasig' });
A.equal(G.parseLine('Dec 30 - 1800 + 200 - 70', now).pesos, 2000); A.equal(G.parseLine('Dec 30 - 1800 - 70', now).date, '2025-12-30');
A.equal(G.parseLine('full tank 1975.00 120.4km 6.0km/L 65.00', now).full, true);
// pump maths: only between full tanks; a running total has the last reading taken off
A.equal(rows[1].tankKmL.toFixed(3), (180.1 / 30.02).toFixed(3)); A.equal(rows[2].tankKmL, null); A.equal(rows[4].leg, 310 - 165.5);
A.equal(G.totals(rows).pesos, 1510.5 + 1801.2 + 2000 + 2000 + 1800);
// live checks
A(G.checks({ pesos: 200 }, null)[0].fix.set.pesos === 2000); A.equal(G.checks({ pesos: 2100, price: 68, litres: 30 }, null)[0].fix.set.price, 70);
// CSV: out and back unchanged, onto itself and onto an empty diary, and after a spreadsheet has rewritten the dates
const c = p => [p.add.length, p.change.length, p.same, p.skip.length], csv = G.toCSV([...live].map(([id, f]) => ({ ...f, id })));
A.deepEqual(c(G.planImport(csv, live)), [0, 0, 5, 0]); const back = G.planImport(csv, new Map()); A.deepEqual(c(back), [5, 0, 0, 0]);
for (const [id, f] of back.add) for (const k of ['k', 'date', 'fuel', 'pesos', 'price', 'litres', 'km', 'acc', 'car', 'station', 'full', 'note']) A.deepEqual(f[k], S[id][k], id + k);
A.deepEqual(c(G.planImport(csv.replace(/^(\d{4})-(\d\d)-(\d\d),/gm, (_, y, m, d) => `${+m}/${+d}/${y},`), live)), [0, 0, 5, 0]);
const other = 'Date;Amount;Liters;Trip;Location\n27/02/2026;"2,000.00";28.5;150 km;Gamma\n31/02/2026;500;;;\n', p = G.planImport(other, live);
A.deepEqual(c(p), [1, 0, 0, 1]); A.equal(p.add[0][1].date, '2026-02-27'); A.deepEqual(c(G.planImport(other, new Map([...live, ...p.add]))), [0, 0, 1, 1]);
A(G.planImport('a,b\n1,2', live).error);
console.log('engine ok');
