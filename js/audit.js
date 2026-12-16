// ── SiPay · Periksa & Pulihkan Data ──
// ══════════════════════════════════════════
// Alat rekonsiliasi untuk memulihkan pembayaran yang HILANG karena bug
// tulis-timpa lintas device (sebelum perbaikan sinkronisasi).
//
// KENAPA BISA DIPULIHKAN:
//   Tabel `kuitansi` bersifat TAMBAH-SAJA — tiap pembayaran menulis satu baris
//   kuitansi dan baris itu tidak pernah ditimpa oleh device lain. Yang dulu
//   tertimpa hanyalah data TURUNAN-nya: `students.spp_paid_months`,
//   `students.spp_history`, dan `tagihan.paid_amount`.
//
//   Jadi kuitansi adalah buku besar (ledger) yang bisa dibaca ulang untuk
//   mencari pembayaran yang kuitansinya ada tapi tidak tercatat lunas.
//
// PRINSIP KEAMANAN — HANYA MENAMBAH, TIDAK PERNAH MENGURANGI:
//   Bug-nya menyebabkan data HILANG, bukan data palsu. Jadi pemulihan hanya
//   boleh menandai yang belum tertandai. Bulan yang sudah lunas tidak akan
//   dibatalkan, nominal terbayar tidak akan diturunkan. Dengan begitu alat ini
//   tidak bisa merusak data yang sudah benar.
//
// YANG TIDAK BISA DIPULIHKAN (tidak ada jejaknya di buku besar):
//   • Perubahan identitas santri (nama/kelas/NISN/nominal SPP) yang tertimpa.
//   • Nominal tagihan (`tagihan.nominal`) yang tertimpa.
//   • Profil madrasah yang sempat terkosongkan.
//   • Isian yang belum sempat disimpan sama sekali (browser ditutup di tengah).
// ══════════════════════════════════════════

const AUDIT_BI_PREFIX = 'BI-';   // kuitansi Buku Induk = arsip, jangan diputar ulang

let auditResult = null;   // hasil pemeriksaan terakhir

// TA tujuan bulan SPP pada satu baris kuitansi — beserta seberapa yakin.
//
// Ada dua sumber informasi, dan keandalannya JAUH berbeda:
//
//   'nama'  — nama item bertuliskan "SPP Tunggakan TA 2024/2025". Ini ditulis
//             oleh alur pembayaran tunggakan, jadi TA-nya PASTI.
//
//   'label' — kolom `ta_label` kuitansi. Ini hanya merekam isi Profil Madrasah
//             → Tahun Ajaran PADA SAAT pembayaran disimpan, BUKAN tahun ajaran
//             yang dibayar. Contoh nyata: calon santri kelas 7 TA 2026/2027
//             membayar SPP Juli–Oktober lebih awal, saat profil masih tertulis
//             2025/2026 → kuitansinya ber-ta_label 2025/2026 padahal bulan yang
//             dibayar milik 2026/2027. Jadi label hanya boleh dipakai sebagai
//             DUGAAN, tidak pernah sebagai dasar menyimpulkan data hilang.
function _auditTargetTA(kwt, item, currentTA) {
  const m = String(item.name || '').match(/Tunggakan\s+TA\s+([0-9]{4}\s*\/\s*[0-9]{4})/i);
  if (m) return { ta: m[1].replace(/\s+/g, ''), sumber: 'nama' };
  const label = String(kwt.ta_label || '').trim();
  if (label && label !== currentTA) return { ta: label, sumber: 'label' };
  return { ta: null, sumber: 'berjalan' };
}

// Baca buku besar kuitansi & hitung kondisi yang SEHARUSNYA tercatat.
// Dihitung dalam RUPIAH per bulan, bukan sekadar "bulan lunas": pembayaran
// angsuran & pelunasan angsur (sering dipakai untuk tunggakan lama) dulu
// dilewati sehingga tidak pernah bisa dipulihkan.
async function auditLedger() {
  const currentTA = (getProfil().ta || '').trim();

  showSyncIndicator('🔍 Membaca buku besar kuitansi...');
  const kwts = await sbAll('kuitansi?select=*&order=created_at.asc,id.asc');

  const byNo = {};
  kwts.forEach(k => { if (k.no_kuitansi) byNo[k.no_kuitansi] = k; });

  // nama → { bulan: { 'ta|m': {ta, sumber, m, amt, full, rate} }, tagihan: { itemId: [{amt, at}] } }
  //   ta null  : SPP tahun ajaran berjalan
  //   sumber   : 'nama' = TA pasti (item "SPP Tunggakan TA …"), 'label' = dugaan
  //              dari ta_label, lihat _auditTargetTA()
  //   amt      : total rupiah yang dibayar untuk bulan itu menurut kuitansi
  //   full     : ada pembayaran non-angsur = bulan itu dilunasi
  const exp = {};
  const slot = nama => (exp[nama] || (exp[nama] = { bulan: {}, tagihan: {} }));

  const addBulan = (kwt, item, amount, full) => {
    const { ta, sumber } = _auditTargetTA(kwt, item, currentTA);
    const b = slot(kwt.nama).bulan, key = (ta || '') + '|' + item.bulan;
    const e = b[key] || (b[key] = { ta, sumber, m: item.bulan, amt: 0, full: false, rate: 0 });
    if (sumber === 'nama') e.sumber = 'nama';
    e.amt += amount;
    if (full !== undefined) e.full = full;
    if (Number(item.rate) > 0) e.rate = Number(item.rate);
  };
  const addTagihan = (nama, itemId, amount, at) => {
    if (!itemId || itemId === 'spp') return;
    const t = slot(nama).tagihan;
    (t[itemId] || (t[itemId] = [])).push({ amt: amount, at });
  };

  let dilewatiBI = 0;
  kwts.forEach(kwt => {
    if (String(kwt.no_kuitansi || '').toUpperCase().startsWith(AUDIT_BI_PREFIX)) { dilewatiBI++; return; }
    if (!kwt.nama || !Array.isArray(kwt.items)) return;
    const ref = byNo[kwt.ref_no_kuitansi];
    const at = (kwt.is_koreksi && ref ? ref : kwt).created_at;

    kwt.items.forEach(item => {
      const dibatalkan = item._dibatalkan || item._tipe === 'batalkan';
      const dikoreksi  = item._koreksi    || item._tipe === 'koreksi_nilai';
      const amount = Number(item.amount) || 0;
      let delta = 0, full;

      if (kwt.is_koreksi) {
        if (dibatalkan) {
          // item.amount pada kuitansi koreksi "batalkan" = nominal asli
          delta = -amount;
          if (!item.angsur) full = false;
        } else if (dikoreksi) {
          // item.amount = nilai BARU; selisihnya perlu nominal asli dari
          // kuitansi yang dikoreksi.
          const asal = ref && Array.isArray(ref.items)
            ? ref.items.find(x => x.item_id === item.item_id && (x.bulan || null) === (item.bulan || null))
            : null;
          if (!asal) return;
          delta = amount - (Number(asal.amount) || 0);
        } else return;
      } else {
        delta = amount;
        if (!item.angsur) full = true;
      }

      if (item.bulan) addBulan(kwt, item, delta, full);
      else addTagihan(kwt.nama, item.item_id, delta, at);
    });
  });

  // ── Bandingkan dengan kondisi tercatat sekarang ──
  showSyncIndicator('🔍 Membandingkan dengan data tercatat...');
  const students = await loadStudents();
  // Baris mentah: butuh created_at untuk mengenali kuitansi yang lebih tua dari tagihannya.
  const tagihan  = await sbAll('tagihan?select=*&order=created_at.asc,id.asc');
  const byNama   = {};
  students.forEach(s => { byNama[s.nama] = s; });

  const temuanSpp = [];      // { nama, ta, bulan: [], ops: [{ m, delta }], rate }
  const temuanTagihan = [];  // { nama, item_id, item_name, id, tercatat, seharusnya, selisih, sebelum, nominalBaru? }
  const tanpaSantri = [];    // kuitansi atas nama yang tidak ada di tabel santri
  const histTanpaRecord = [];// bulan TA lama yang belum punya entri spp_history

  Object.entries(exp).forEach(([nama, e]) => {
    const s = byNama[nama];
    if (!s) { tanpaSantri.push(nama); return; }

    const hist = (s.spp_history && typeof s.spp_history === 'object') ? s.spp_history : {};
    const bulanBerjalan = new Set(s.spp_paid_months || []);
    // Sudah tercatat lunas di riwayat TA mana pun juga dianggap beres: bisa jadi
    // bulan itu memang milik tahun lalu dan sudah diarsipkan promosi kelas.
    const adaDiRiwayatManapun = m => Object.values(hist)
      .some(rec => (rec && rec.spp_paid_months || []).includes(m));

    const grup = {};
    const catat = (ta, m, delta, rate) => {
      const k = ta || '';
      const g = grup[k] || (grup[k] = { nama, ta, bulan: [], ops: [], rate });
      g.bulan.push(m); g.ops.push({ m, delta });
    };

    Object.values(e.bulan).forEach(b => {
      if (!b.ta) {
        // ── SPP tahun ajaran berjalan ──
        if (bulanBerjalan.has(b.m) || adaDiRiwayatManapun(b.m)) return;
        if (b.full) { catat(null, b.m, Infinity); return; }   // Infinity = lunasi
        const target = Math.min(Number(s.spp) || 0, b.amt);
        const delta = Math.round(target - sppBulanDibayar(s, b.m));
        if (delta > 0) catat(null, b.m, delta);
        return;
      }
      // ── Tunggakan TA lama ──
      // TA dari ta_label hanya DUGAAN (rekaman isi profil saat bayar, bukan TA
      // yang dibayar): bulan yang sudah lunas di mana pun dianggap beres, agar
      // santri baru yang membayar di muka tidak dilaporkan sebagai data hilang.
      if (b.sumber !== 'nama' && (bulanBerjalan.has(b.m) || adaDiRiwayatManapun(b.m))) return;
      const rec = hist[b.ta];
      const info = rec && sppHistMonths(rec).find(x => x.m === b.m);
      if (!info) {
        // Tanpa entri TA / bulan itu tak ditagih: memulihkannya berarti menebak
        // tagihan tahun tersebut. Dilaporkan saja, tidak diperbaiki otomatis.
        if (b.full || b.amt > 0) histTanpaRecord.push({ nama, ta: b.ta, bulan: [b.m], sebab: 'tanpa-entri' });
        return;
      }
      const target = b.full ? info.nominal : Math.min(info.nominal, b.amt);
      const delta = Math.round(target - info.dibayar);
      if (delta > 0) catat(b.ta, b.m, delta, Number(rec.spp) || b.rate || info.nominal);
    });
    temuanSpp.push(...Object.values(grup));

    Object.entries(e.tagihan).forEach(([itemId, list]) => {
      const total = Math.round(list.reduce((a, x) => a + x.amt, 0));
      if (total <= 0) return;
      const t = tagihan.find(x => x.nama === nama && x.item_id === itemId);
      if (!t) {
        // Item tetap dibayar saat belum ditagihkan: tagihannya dibuat & dicatat
        // terbayar, supaya tak muncul lagi sebagai tunggakan penuh kelak.
        const def = (appState.payItems || []).find(i => i.id === itemId);
        if (!def || def.type !== 'tetap') return;
        temuanTagihan.push({
          nama, item_id: itemId, item_name: def.name, id: null, tercatat: 0,
          seharusnya: total, selisih: total, sebelum: 0, nominalBaru: Math.max(Number(def.amount) || 0, total),
        });
        return;
      }
      const tercatat = Number(t.paid_amount) || 0;
      const selisih = total - tercatat;
      if (selisih <= 0) return;
      // Kuitansi yang lebih tua dari baris tagihannya bisa jadi sudah
      // diperhitungkan ke nominal (mis. Import Tunggakan mengisi SISA) — ditandai
      // supaya admin memutuskan sendiri.
      const sejak = Date.parse(t.created_at);
      const sebelum = isNaN(sejak) ? 0 : Math.round(list
        .filter(x => Date.parse(x.at) < sejak).reduce((a, x) => a + x.amt, 0));
      temuanTagihan.push({
        nama, item_id: itemId, item_name: t.item_name, id: t.id,
        tercatat, seharusnya: total, selisih, sebelum: Math.max(0, sebelum),
      });
    });
  });

  showSyncIndicator('✅ Pemeriksaan selesai', 2000);
  auditResult = {
    diperiksa: kwts.length, dilewatiBI,
    temuanSpp, temuanTagihan, tanpaSantri, histTanpaRecord,
    waktu: new Date(),
  };
  return auditResult;
}

// ══ UI ══
function openAuditModal() {
  document.getElementById('auditModal').classList.add('open');
  document.getElementById('auditBody').innerHTML =
    '<div class="p-24 text-center text-muted fs-13">'
    + 'Klik <strong>Mulai Periksa</strong> untuk membaca ulang seluruh kuitansi dan '
    + 'membandingkannya dengan data yang tercatat.<br><br>'
    + 'Pemeriksaan ini <strong>hanya membaca</strong> — tidak mengubah apa pun.</div>';
  document.getElementById('auditApplyBtn').style.display = 'none';
}
function closeAuditModal() {
  document.getElementById('auditModal').classList.remove('open');
}

async function runAudit() {
  const btn = document.getElementById('auditRunBtn');
  if (btn) { btn.disabled = true; setIconText(btn, '⏳ Memeriksa...'); }
  document.getElementById('auditBody').innerHTML =
    '<div class="p-24 text-center text-muted fs-13"><svg class="ic"><use href="#i-clock"/></svg> Membaca buku besar kuitansi...</div>';
  pauseAutoSync();
  try {
    const r = await auditLedger();
    renderAuditResult(r);
  } catch(e) {
    console.error('runAudit:', e);
    document.getElementById('auditBody').innerHTML =
      `<div class="warn-box"><svg class="ic"><use href="#i-alert"/></svg> Gagal memeriksa: ${esc(e.message)}</div>`;
  } finally {
    resumeAutoSync();
    if (btn) { btn.disabled = false; btn.innerHTML = '<svg class="ic"><use href="#i-search"/></svg> Periksa Ulang'; }
  }
}

function renderAuditResult(r) {
  const totalBulan = r.temuanSpp.reduce((a, t) => a + t.bulan.length, 0);
  const totalRupiah = r.temuanTagihan.reduce((a, t) => a + t.selisih, 0);
  const bersih = !totalBulan && !r.temuanTagihan.length && !r.tanpaSantri.length && !r.histTanpaRecord.length;

  let html = `<div class="info-box mb-14">
    Diperiksa <strong>${r.diperiksa}</strong> kuitansi
    ${r.dilewatiBI ? `(<strong>${r.dilewatiBI}</strong> kuitansi Buku Induk dilewati — murni arsip)` : ''}.
  </div>`;

  if (bersih) {
    html += `<div class="info-box info-box-ok">
      <svg class="ic"><use href="#i-check"/></svg> <strong>Tidak ada pembayaran yang hilang.</strong> Semua kuitansi cocok dengan data yang tercatat.
    </div>`;
    document.getElementById('auditBody').innerHTML = html;
    document.getElementById('auditApplyBtn').style.display = 'none';
    return;
  }

  if (totalBulan) {
    html += `<div class="group-title">
      <svg class="ic"><use href="#i-cal"/></svg> Bulan SPP berkuitansi tapi pembayarannya belum tercatat penuh — <span class="text-danger">${totalBulan} bulan</span>
    </div>
    <div class="scroll-box-200">
    <table class="table-compact">
      <thead><tr class="bg-bg sticky top-0">
        <th class="text-left p-6-10">Santri</th>
        <th class="text-left p-6-10">Tahun Ajaran</th>
        <th class="text-left p-6-10">Bulan</th>
      </tr></thead><tbody>`;
    r.temuanSpp.forEach(t => {
      html += `<tr class="border-t-1-border">
        <td class="p-6-10">${esc(t.nama)}</td>
        <td class="p-6-10">${t.ta ? esc(t.ta) : 'Berjalan'}</td>
        <td class="p-6-10">${esc(t.ops.map(o => (MONTH_FULL[o.m] || o.m) + (o.delta === Infinity ? '' : ` (+${rp(o.delta)})`)).join(', '))}</td>
      </tr>`;
    });
    html += '</tbody></table></div>';
  }

  if (r.temuanTagihan.length) {
    html += `<div class="group-title">
      <svg class="ic"><use href="#i-card"/></svg> Tagihan item: kuitansi mencatat lebih besar dari yang tersimpan — <span class="text-danger">${rp(totalRupiah)}</span>
    </div>
    <div class="warn-box mb-8">
      <svg class="ic"><use href="#i-alert"/></svg> Baris bertanda <strong>⚠</strong> memuat kuitansi yang
      lebih tua dari tagihannya. Bila tagihan itu dibuat lewat <strong>Import Tunggakan</strong>
      (yang mengisi SISA), pembayaran tersebut sudah diperhitungkan — jangan dicentang.
      Baris lain sudah dicentang.
    </div>
    <div class="scroll-box-200">
    <table class="table-compact">
      <thead><tr class="bg-bg sticky top-0">
        <th class="p-6-10"></th>
        <th class="text-left p-6-10">Santri</th>
        <th class="text-left p-6-10">Item</th>
        <th class="text-right p-6-10">Tercatat</th>
        <th class="text-right p-6-10">Menurut kuitansi</th>
        <th class="text-right p-6-10">Selisih</th>
      </tr></thead><tbody>`;
    r.temuanTagihan.forEach((t, i) => {
      html += `<tr class="border-t-1-border">
        <td class="p-6-10"><input class="accent-primary audit-tg" type="checkbox" data-i="${i}" ${t.sebelum ? '' : 'checked'} aria-label="Pulihkan ${esc(t.nama)} — ${esc(t.item_name)}"></td>
        <td class="p-6-10">${esc(t.nama)}</td>
        <td class="p-6-10">${esc(t.item_name)}${t.id ? '' : ' <span class="text-muted">(belum ditagihkan — tagihan dibuat)</span>'}${t.sebelum ? ` <span class="text-danger" title="Kuitansi sebelum tagihan dibuat">⚠ ${rp(t.sebelum)} sebelum tagihan dibuat</span>` : ''}</td>
        <td class="p-6-10 text-right">${rp(t.tercatat)}</td>
        <td class="p-6-10 text-right">${rp(t.seharusnya)}</td>
        <td class="p-6-10 text-right text-danger fw-600">+${rp(t.selisih)}</td>
      </tr>`;
    });
    html += '</tbody></table></div>';
  }

  if (r.histTanpaRecord.length) {
    html += `<div class="group-title"><svg class="ic"><use href="#i-pin"/></svg> Perlu diperiksa sendiri</div>
    <div class="warn-box">
    Ada ${r.histTanpaRecord.length} bulan SPP berkuitansi yang <strong>tidak bisa dipastikan</strong>
    milik tahun ajaran mana, dan santrinya belum punya entri riwayat SPP untuk tahun tersebut.
    <strong>Tidak diperbaiki otomatis</strong> — silakan dicocokkan sendiri:<br><br>
    ${r.histTanpaRecord.slice(0, 12).map(h => `• ${esc(h.nama)} — TA ${esc(h.ta)} (${esc(h.bulan.map(b => MONTH_FULL[b] || b).join(', '))})`).join('<br>')}
    ${r.histTanpaRecord.length > 12 ? `<br>• …dan ${r.histTanpaRecord.length - 12} lainnya` : ''}
    <br><br>
    <strong>Sering kali ini bukan masalah.</strong> Tahun ajaran di sini ditebak dari kolom
    <code>ta_label</code> kuitansi, yang hanya merekam isi <em>Profil Madrasah → Tahun Ajaran</em>
    pada saat pembayaran disimpan — bukan tahun ajaran yang dibayar. Jadi kalau santri baru
    membayar SPP di muka sebelum profil diganti ke tahun ajaran berikutnya, namanya akan muncul
    di sini padahal pembayarannya sudah tercatat benar. Cek saja santrinya di
    <em>Input Pembayaran</em>: bila bulan-bulan itu sudah tercentang lunas, abaikan baris ini.
    </div>`;
  }

  if (r.tanpaSantri.length) {
    html += `<div class="warn-box mt-12">
      ${r.tanpaSantri.length} kuitansi atas nama yang tidak ada lagi di data santri
      (kemungkinan santri sudah dihapus atau namanya diubah):
      ${esc(r.tanpaSantri.slice(0, 8).join(', '))}${r.tanpaSantri.length > 8 ? ', …' : ''}
    </div>`;
  }

  html += `<div class="mt-16 border-t-1-border pt-12">
    <div class="fw-700 fs-13 mb-8">Pilih yang akan dipulihkan:</div>
    <label class="flex items-center gap-8 fs-13 pointer mb-6">
      <input class="accent-primary" type="checkbox" id="auditFixSpp" ${totalBulan ? 'checked' : 'disabled'}>
      Pulihkan ${totalBulan} bulan SPP di atas
    </label>
    ${r.temuanTagihan.length ? `<div class="fs-13 mb-6">Tagihan item: baris yang dicentang di tabel di atas.</div>` : ''}
    <div class="fs-12 text-muted mt-10">
      Pemulihan hanya <strong>menambah</strong>: tidak ada bulan yang dibatalkan dan
      tidak ada nominal yang diturunkan.
    </div>
  </div>`;

  document.getElementById('auditBody').innerHTML = html;
  const applyBtn = document.getElementById('auditApplyBtn');
  applyBtn.hidden = false; applyBtn.style.display = '';
  applyBtn.disabled = false;
  applyBtn.innerHTML = '<svg class="ic"><use href="#i-save"/></svg> Terapkan Pemulihan';
}

async function applyAuditFix() {
  if (!auditResult) return;
  const fixSpp     = !!document.getElementById('auditFixSpp')?.checked;
  const pilihTagihan = [...document.querySelectorAll('#auditBody .audit-tg:checked')]
    .map(c => auditResult.temuanTagihan[+c.dataset.i]).filter(Boolean);
  const fixTagihan = pilihTagihan.length > 0;
  if (!fixSpp && !fixTagihan) { toast('⚠️ Pilih dulu yang mau dipulihkan'); return; }

  const btn = document.getElementById('auditApplyBtn');
  btn.disabled = true; setIconText(btn, '⏳ Memulihkan...');
  pauseAutoSync();

  let okSpp = 0, okTagihan = 0, gagal = 0;
  try {
    if (fixSpp) {
      // Satu santri cukup satu kali tulis. Delta dihitung terhadap data saat
      // diperiksa & commitSppOps membatasinya di nominal bulan — tak bisa lebih bayar.
      const perSantri = {};
      auditResult.temuanSpp.forEach(t => {
        const p = perSantri[t.nama] || (perSantri[t.nama] = { cur: [], hist: [] });
        t.ops.forEach(o => t.ta
          ? p.hist.push({ ta: t.ta, m: o.m, delta: o.delta, rate: t.rate })
          : p.cur.push({ m: o.m, delta: o.delta }));
      });
      const namaList = Object.keys(perSantri);
      for (let i = 0; i < namaList.length; i++) {
        const nama = namaList[i];
        showSyncIndicator(`⏳ Memulihkan SPP ${i + 1}/${namaList.length}...`);
        try { await commitSppOps(nama, perSantri[nama]); okSpp++; }
        catch(e) { console.error('applyAuditFix spp', nama, e); gagal++; }
      }
    }

    if (fixTagihan) {
      for (let i = 0; i < pilihTagihan.length; i++) {
        const t = pilihTagihan[i];
        showSyncIndicator(`⏳ Memulihkan tagihan ${i + 1}/${pilihTagihan.length}...`);
        try {
          let id = t.id;
          if (!id) {
            const s = appState.students.find(x => x.nama === t.nama);
            if (!s) throw new Error('santri tidak ditemukan');
            await upsertStudentTagihan(s, t.item_id, t.nominalBaru);
            id = (findTagihan(t.nama, t.item_id) || {}).id;
            if (!id) throw new Error('tagihan gagal dibuat');
          }
          await addTagihanPaid(id, t.selisih);
          okTagihan++;
        }
        catch(e) { console.error('applyAuditFix tagihan', t, e); gagal++; }
      }
    }
  } finally {
    resumeAutoSync();
  }

  showSyncIndicator('✅ Pemulihan selesai', 2500);
  toast(`✅ Dipulihkan: ${okSpp} santri (SPP), ${okTagihan} tagihan${gagal ? ` — ${gagal} gagal, coba lagi` : ''}`);

  await syncNow(true);
  closeAuditModal();
}
