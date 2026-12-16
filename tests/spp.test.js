// Tes logika uang SPP (angsuran, pelunasan, pembatalan, keranjang).
// Jalankan: node tests/spp.test.js   — tanpa dependensi, tanpa browser.
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');

const noop = () => null;
const ctx = { console, localStorage: { getItem: noop, setItem: noop },
  document: { addEventListener: noop, getElementById: noop }, window: {} };
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/helpers.js', 'js/input.js', 'js/audit.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);
const eq = (a, b, msg) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, msg);

// ── SPP tahun berjalan: angsur → pelunasan → batal ──
run(`var s = { spp: 100000, spp_paid_months: ['Jul'], spp_angsur: {} }`);
run(`applySppCurDelta(s, 'Agt', 40000)`);
eq(run('s'), { spp: 100000, spp_paid_months: ['Jul'], spp_angsur: { Agt: 40000 } }, 'angsur tercatat');
assert.strictEqual(run(`sppBulanSisa(s, 'Agt')`), 60000, 'sisa angsuran');
run(`applySppCurDelta(s, 'Agt', 60000)`);
eq(run('s.spp_paid_months'), ['Jul', 'Agt'], 'angsuran genap → lunas');
eq(run('s.spp_angsur'), {}, 'angsuran dihapus setelah lunas');
run(`applySppCurDelta(s, 'Agt', -60000)`);
eq(run('[s.spp_paid_months, s.spp_angsur]'), [['Jul'], { Agt: 40000 }], 'batal pelunasan → kembali angsur');
run(`applySppCurDelta(s, 'Agt', -40000)`);
eq(run('s.spp_angsur'), {}, 'batal angsur → kosong');

// Tunggakan hanya menghitung sisa (bulan-bulan yang sudah jatuh tempo).
run(`var t = { spp: 100000, spp_paid_months: [], spp_angsur: { Jul: 30000 } }`);
const due = run('sppDueMonthsFor(t).length');
assert.strictEqual(run('sppTunggakan(t)'), due ? due * 100000 - 30000 : 0, 'tunggakan dikurangi angsuran');

// ── Tunggakan TA lama ──
run(`var h = { spp_history: { '2024/2025': { spp: 50000, spp_paid_months: ['Jul'] } } }`);
run(`applySppHistDelta(h, '2024/2025', 'Agt', 50000, 50000)`);
assert.strictEqual(run(`h.spp_history['2024/2025'].months`), undefined, 'lunas penuh tetap bentuk ringkas');
run(`applySppHistDelta(h, '2024/2025', 'Sep', 20000, 50000)`);
eq(run(`h.spp_history['2024/2025'].months.Sep`), { n: 50000, d: 20000 }, 'angsuran TA lama');
assert.strictEqual(run(`sppTunggakanPrev(h)`), 9 * 50000 + 30000, 'tunggakan TA lama = sisa');
run(`applySppHistDelta(h, '2024/2025', 'Sep', Infinity, 50000)`);
assert.ok(run(`h.spp_history['2024/2025'].spp_paid_months.includes('Sep')`), 'Infinity = lunasi');

// ── Membalik item kuitansi ──
eq(run(`sppRevertOp({ name: 'SPP Tunggakan TA 2024/2025', bulan: 'Jul', amount: 5 }, -1)`),
  { hist: { ta: '2024/2025', m: 'Jul', delta: -5 } }, 'item TA lama dikenali dari nama');
eq(run(`sppRevertOp({ name: 'SPP Bulanan (Angsur)', bulan: 'Nov', amount: 150000, angsur: true }, -1)`),
  { cur: { m: 'Nov', delta: -150000 } }, 'angsuran dibatalkan sebesar nominalnya');
eq(run(`sppRevertOp({ name: 'SPP Bulanan', bulan: 'Sep', amount: 100000 }, -1)`),
  { cur: { m: 'Sep', remove: true } }, 'bulan lunas biasa dibatalkan utuh');

// ── Keranjang → item kuitansi ──
const items = run(`linesToItems([
  { kind: 'cur', id: 'spp', base: 'SPP Bulanan', m: 'Sep', amount: 400000, max: 400000, paidBefore: 0 },
  { kind: 'cur', id: 'spp', base: 'SPP Bulanan', m: 'Okt', amount: 400000, max: 400000, paidBefore: 0 },
  { kind: 'cur', id: 'spp', base: 'SPP Bulanan', m: 'Nov', amount: 150000, max: 400000, paidBefore: 0 },
  { kind: 'cur', id: 'spp', base: 'SPP Bulanan', m: 'Des', amount: 250000, max: 250000, paidBefore: 150000 },
  { kind: 'prev', id: 'spp', ta: '2024/2025', rate: 80000, m: 'Mei', amount: 25000, max: 80000, paidBefore: 0 },
  { kind: 'tetap', id: 'pangkal', base: 'Uang Pangkal', amount: 500000, max: 2500000 },
])`);
eq(items.map(i => [i.name, i.amount, i.bulanList || null, i.angsurMonths || null]), [
  ['SPP Bulanan', 800000, ['Sep', 'Okt'], []],
  ['SPP Bulanan (Angsur)', 150000, ['Nov'], ['Nov']],
  ['SPP Bulanan (Pelunasan Angsur)', 250000, ['Des'], ['Des']],
  ['SPP Tunggakan TA 2024/2025 (Angsur)', 25000, ['Mei'], ['Mei']],
  ['Uang Pangkal (Angsur)', 500000, null, null],
], 'keranjang dikelompokkan & ditandai benar');
assert.strictEqual(items[3].ta, '2024/2025', 'item TA lama membawa ta');

// ── Pembayaran item tetap/custom mengurangi tagihan ──
(async () => {
  run(`
    var _tg = [{ id: 1, nama: 'A', item_id: 'kas', nominal: 300000, paid_amount: 0 }];
    appState.payItems = [{ id: 'buku', amount: 200000, type: 'tetap' }];
    findTagihan = (n, id) => _tg.find(t => t.nama === n && t.item_id === id) || null;
    addTagihanPaid = async (id, d) => { _tg.find(t => t.id === id).paid_amount += d; };
    upsertStudentTagihan = async (s, id, nominal) => { _tg.push({ id: 2, nama: s.nama, item_id: id, nominal, paid_amount: 0 }); };
  `);
  await run(`applyTagihanPayments({ nama: 'A' }, [
    { item_id: 'kas', type: 'custom', delta: 100000 },
    { item_id: 'buku', type: 'tetap', delta: 200000 },
    { item_id: 'lain', type: 'custom', delta: 5000 },
  ])`);
  eq(run('_tg.map(t => [t.item_id, t.nominal, t.paid_amount])'),
    [['kas', 300000, 100000], ['buku', 200000, 200000]],
    'custom ber-tagihan berkurang; tetap tanpa tagihan dibuatkan & lunas; custom tanpa tagihan diabaikan');

  // ── Periksa & Pulihkan: angsuran tunggakan lama & tagihan ikut terhitung ──
  run(`
    appState.payItems = [{ id: 'buku', name: 'Buku', amount: 200000, type: 'tetap' }];
    getProfil = () => ({ ta: '2025/2026' });
    showSyncIndicator = () => {};
    var _kw = [
      { no_kuitansi: 'K1', nama: 'A', created_at: '2025-08-01', ta_label: '2025/2026', items: [
        { item_id: 'spp', name: 'SPP Tunggakan TA 2024/2025 (Angsur)', amount: 40000, bulan: 'Sep', angsur: true, ta: '2024/2025', rate: 100000 },
        { item_id: 'spp', name: 'SPP Tunggakan TA 2024/2025', amount: 100000, bulan: 'Okt', ta: '2024/2025', rate: 100000 },
        { item_id: 'spp', name: 'SPP Bulanan (Angsur)', amount: 30000, bulan: 'Jul', angsur: true },
        { item_id: 'kas', name: 'Kas', amount: 50000 },
        { item_id: 'buku', name: 'Buku', amount: 200000 } ] },
      { no_kuitansi: 'BI-00001', nama: 'A', items: [{ item_id: 'kas', amount: 999 }] },
    ];
    var _tgRaw = [{ id: 9, nama: 'A', item_id: 'kas', item_name: 'Kas', nominal: 300000, paid_amount: 0, created_at: '2025-07-01' }];
    sbAll = async q => q.startsWith('kuitansi') ? _kw : _tgRaw;
    loadStudents = async () => [{ nama: 'A', spp: 100000, spp_paid_months: [], spp_angsur: {},
      spp_history: { '2024/2025': { spp: 100000, spp_paid_months: [] } } }];
  `);
  const r = await run('auditLedger()');
  eq(r.temuanSpp.map(t => [t.ta, t.ops]).sort(), [
    ['2024/2025', [{ m: 'Sep', delta: 40000 }, { m: 'Okt', delta: 100000 }]],
    [null, [{ m: 'Jul', delta: 30000 }]],
  ].sort(), 'angsuran TA lama, pelunasan TA lama & angsuran berjalan terdeteksi');
  eq(r.temuanTagihan.map(t => [t.item_id, t.id, t.selisih, t.sebelum]),
    [['kas', 9, 50000, 0], ['buku', null, 200000, 0]], 'tagihan custom & item tetap tanpa tagihan; BI- dilewati');
  assert.strictEqual(r.dilewatiBI, 1);
  console.log('✅ Semua tes SPP lulus');
})().catch(e => { console.error(e); process.exit(1); });
