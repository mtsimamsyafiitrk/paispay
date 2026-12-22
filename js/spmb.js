// ── SiPay · SPMB (Sistem Penerimaan Murid Baru) ──

let spmbSelectedRows = new Set();

// Nominal & terbayar pangkal calon — utamakan tagihan (persisten & otomatis
// terbawa saat promosi jadi santri aktif); fallback field lama bila belum ada.
function _calonPangkal(c) {
  const t = (typeof findTagihan === 'function') ? findTagihan(c.nama, 'pangkal') : null;
  return t
    ? { nominal: t.nominal || 0, paid: t.paid_amount || 0 }
    : { nominal: c.pangkal || 0, paid: c.pangkal_paid || 0 };
}
// Idem untuk uang pendaftaran calon (tagihan-first, fallback field lama).
function _calonPendaftaran(c) {
  const t = (typeof findTagihan === 'function') ? findTagihan(c.nama, 'pendaftaran') : null;
  return t
    ? { nominal: t.nominal || 0, paid: t.paid_amount || 0 }
    : { nominal: c.uang_pendaftaran || 0, paid: c.uang_pendaftaran_paid || 0 };
}

// ══════════════════════════════════════════
// TAUTAN DARI APLIKASI SPMB
// Tombol "Lanjut ke Pembayaran" di aplikasi SPMB membuka
//   #bayar?nama=..&kelas=..&pendaftaran=..&pangkal=..&penyetor=..&pilihan=..
// Bagian setelah # tidak ikut terkirim ke server. Isinya hanya mengisi form;
// tidak ada yang tersimpan sebelum tombol simpan ditekan. SPP sengaja tidak dibawa:
// SPP calon langsung tertagih sejak bulan ini, dan bulan yang terbayar dikosongkan
// saat promosi. Nominalnya diisi saat promosi.
// ══════════════════════════════════════════
let spmbTautan = null;           // tautan yang menunggu login / data selesai dimuat
let spmbLanjutPenyetor = null;   // terisi: setelah calon disimpan, lanjut ke Input Pembayaran

function ambilTautanSpmb() {
  if (!location.hash.startsWith('#bayar?')) return;
  const q = new URLSearchParams(location.hash.slice('#bayar?'.length));
  const angka = k => Math.max(0, parseInt(q.get(k), 10) || 0);
  const nama = (q.get('nama') || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (nama) spmbTautan = { nama, kelas: q.get('kelas') || '', pendaftaran: angka('pendaftaran'),
    pangkal: angka('pangkal'), penyetor: (q.get('penyetor') || '').trim(), pilihan: q.get('pilihan') || '' };
}

function bukaInputSantri(nama, penyetor) {
  showPage('input');
  selectInputNama(nama);
  document.getElementById('inputDibayarOleh').value = penyetor;
}

async function bukaTautanSpmb() {
  if (!spmbTautan || !isLoggedIn()) return;
  const t = spmbTautan;
  spmbTautan = null;
  // Baru dihapus setelah login, supaya memuat ulang layar login tidak menghilangkannya
  history.replaceState(null, '', location.pathname + location.search);
  if (inputCart.length && !confirm(`Keranjang ${document.getElementById('inputNama').value} belum disimpan dan akan dikosongkan. Lanjut ke pembayaran ${t.nama}?`)) return;

  const cari = () => appState.students.find(x => x.nama.trim().replace(/\s+/g, ' ').toUpperCase() === t.nama);
  let s = cari();
  if (!s) {
    // Menyimpan calon menimpa baris bernama sama, jadi "belum ada" harus dipastikan ke server
    try { await loadDataForTA({ silent: true }); }
    catch { toast('⚠️ Data santri gagal dimuat. Cek koneksi, lalu buka lagi dari aplikasi SPMB.', 8000); return; }
    s = cari();
  }
  if (s) {
    bukaInputSantri(s.nama, t.penyetor);
    if (s.status_kelulusan !== 'calon') toast(`⚠️ ${s.nama} sudah tercatat sebagai ${kelasLabel(s)}, bukan calon santri. Pastikan orangnya sama.`, 8000);
    return;
  }
  showPage('spmb');
  if (!(await bolehTambahCalon())) {
    toast(`⚠️ ${t.nama} belum ada di daftar calon santri. Minta admin menyalakan akses petugas di menu SPMB.`, 8000);
    return;
  }
  openAddCalonModal();
  for (const k of ['nama', 'kelas', 'pendaftaran', 'pangkal']) document.getElementById('calon_' + k).value = t[k] || '';
  spmbLanjutPenyetor = t.penyetor;
  const info = document.getElementById('calonPilihan');
  info.textContent = t.pilihan;
  info.hidden = !t.pilihan;
}

// ── Akses petugas menambah calon (ditegakkan server: supabase_migration_spmb_petugas.sql) ──
async function bolehTambahCalon() {
  if (isAdminPenuh()) return true;
  try { return (await sb('rpc/boleh_tambah_calon', 'POST', {})) === true; } catch { return false; }
}

async function muatAksesPetugasSpmb() {
  if (!isAdminPenuh()) return;
  try {
    const r = await sb('settings?select=value&key=eq.spmb_petugas');
    document.getElementById('spmbAksesPetugas').checked = r[0]?.value === true;
  } catch (e) { console.error('muatAksesPetugasSpmb:', e); }
}

async function simpanAksesPetugasSpmb(chk) {
  const nyala = chk.checked;
  chk.disabled = true;
  try {
    await sb('settings?on_conflict=key', 'POST', [{ key: 'spmb_petugas', value: nyala }],
      { 'Prefer': 'resolution=merge-duplicates,return=minimal' });
    toast(nyala ? '✅ Petugas sekarang bisa menambah calon santri' : '🔒 Akses petugas dimatikan');
  } catch (e) {
    console.error('simpanAksesPetugasSpmb:', e);
    chk.checked = !nyala;
    toast('⚠️ Pengaturan akses gagal disimpan. Coba lagi.');
  } finally { chk.disabled = false; }
}

ambilTautanSpmb();
// Aplikasi SPMB memakai ulang tab yang sama, jadi halaman ini tidak dimuat ulang
window.addEventListener('hashchange', () => { ambilTautanSpmb(); bukaTautanSpmb(); });

// ══════════════════════════════════════════
// RENDER HALAMAN SPMB
// ══════════════════════════════════════════
function renderSpmbPage() {
  const calonList = _getCalonList();
  _renderSpmbStats(calonList);
  _renderSpmbTable(calonList);
  _updateSpmbBulkBar();
}

function _getCalonList() {
  const q = (document.getElementById('searchSpmb')?.value || '').toLowerCase().trim();
  return appState.students
    .filter(s => s.status_kelulusan === 'calon')
    .filter(s => !q || s.nama.toLowerCase().includes(q) || (s.nisn && s.nisn.includes(q)))
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

function _renderSpmbStats(list) {
  const el = document.getElementById('spmbStats');
  if (!el) return;
  const totalCalon = list.length;
  const totalPendaftaran = list.reduce((s, c) => s + _calonPendaftaran(c).paid, 0);
  const totalPangkal = list.reduce((s, c) => s + _calonPangkal(c).paid, 0);
  const totalSisaPendaftaran = list.reduce((s, c) => s + pendaftaranTunggakan(c), 0);

  el.innerHTML = `
    <div class="stat-card">
      <div class="stat-icon bg-accent-pale text-accent"><svg class="ic"><use href="#i-star"/></svg></div>
      <div class="stat-info">
        <div class="stat-label">Total Calon Santri</div>
        <div class="stat-value">${totalCalon} orang</div>
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-icon bg-primary-pale text-primary-light"><svg class="ic"><use href="#i-card"/></svg></div>
      <div class="stat-info">
        <div class="stat-label">Terkumpul Pendaftaran</div>
        <div class="stat-value fs-15">${rp(totalPendaftaran)}</div>
        ${totalSisaPendaftaran > 0 ? `<div class="fs-12 text-danger mt-2">Sisa: ${rp(totalSisaPendaftaran)}</div>` : ''}
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-icon bg-primary-pale text-primary-light"><svg class="ic"><use href="#i-bank"/></svg></div>
      <div class="stat-info">
        <div class="stat-label">Terkumpul Pangkal</div>
        <div class="stat-value fs-15">${rp(totalPangkal)}</div>
      </div>
    </div>
  `;
}

function _renderSpmbTable(list) {
  const tbody = document.getElementById('spmbTableBody');
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = `<tr><td class="text-center p-32 text-muted" colspan="8">
      Belum ada calon santri.<br>
      <span class="fs-12">Klik <strong>Tambah Calon</strong> atau <strong>Import Excel</strong> untuk mulai.</span>
    </td></tr>`;
    const chkAll = document.getElementById('spmbChkAll');
    if (chkAll) chkAll.checked = false;
    return;
  }

  tbody.innerHTML = list.map((s, i) => {
    const _pd = _calonPendaftaran(s);
    const sisaPendaftaran = Math.max(0, _pd.nominal - _pd.paid);
    const _pk = _calonPangkal(s);
    const sisaPangkal = Math.max(0, _pk.nominal - _pk.paid);
    const pendaftaranOk = sisaPendaftaran <= 0 && _pd.nominal > 0;
    const pangkalOk = sisaPangkal <= 0 && _pk.nominal > 0;
    const sel = spmbSelectedRows.has(s.nama);
    const nameSafe = escJs(s.nama);

    const pendaftaranBadge = _pd.nominal > 0
      ? (pendaftaranOk
        ? `<span class="fs-12 fw-700 text-primary-light"><svg class="ic"><use href="#i-check"/></svg> Lunas</span>`
        : `<div class="fs-12">${rp(_pd.paid)} / ${rp(_pd.nominal)}</div>
           <div class="fs-12 text-danger">Sisa ${rp(sisaPendaftaran)}</div>`)
      : `<span class="hint">—</span>`;

    const pangkalBadge = _pk.nominal > 0
      ? (pangkalOk
        ? `<span class="fs-12 fw-700 text-primary-light"><svg class="ic"><use href="#i-check"/></svg> Lunas</span>`
        : `<div class="fs-12">${rp(_pk.paid)} / ${rp(_pk.nominal)}</div>
           <div class="fs-12 text-danger">Sisa ${rp(sisaPangkal)}</div>`)
      : `<span class="hint">—</span>`;

    const sppLabel = s.spp > 0
      ? `<span class="fw-600">${rp(s.spp)}</span>`
      : `<span class="hint">—</span>`;

    return `<tr>
      <td><input type="checkbox" class="spmb-row-chk w-15 h-15 accent-primary" data-nama="${esc(s.nama)}"
        ${sel ? 'checked' : ''} onchange="toggleSpmbRowSelect(this)"
       ></td>
      <td>${i + 1}</td>
      <td>
        <div class="fw-600 fs-13">${esc(s.nama)}</div>
        ${s.nisn ? `<div class="hint">NISN: ${esc(s.nisn)}</div>` : ''}
      </td>
      <td><span class="fw-700 fs-14">Kelas ${esc(s.kelas)}</span></td>
      <td>${sppLabel}</td>
      <td>${pendaftaranBadge}</td>
      <td>${pangkalBadge}</td>
      <td class="nowrap">
        <button class="btn btn-sm btn-accent fs-12 admin-only" onclick="confirmPromoteSingle('${nameSafe}')" title="Promosikan ke siswa aktif"><svg class="ic"><use href="#i-grad"/></svg> Promosi</button>
        <button class="btn btn-sm btn-outline fs-12 admin-only" onclick="openEditCalonModal('${nameSafe}')" title="Edit data"><svg class="ic"><use href="#i-edit"/></svg> Edit</button>
        <button class="btn btn-sm btn-danger act-del fs-12 admin-only" onclick="deleteCalonSantri('${nameSafe}')" title="Hapus"><svg class="ic"><use href="#i-trash"/></svg> Hapus</button>
      </td>
    </tr>`;
  }).join('');
}

// ══════════════════════════════════════════
// BULK SELECTION
// ══════════════════════════════════════════
function toggleSpmbSelectAll(chk) {
  const allChks = document.querySelectorAll('.spmb-row-chk');
  allChks.forEach(c => {
    c.checked = chk.checked;
    if (chk.checked) spmbSelectedRows.add(c.dataset.nama);
    else spmbSelectedRows.delete(c.dataset.nama);
  });
  _updateSpmbBulkBar();
}

function toggleSpmbRowSelect(chk) {
  if (chk.checked) spmbSelectedRows.add(chk.dataset.nama);
  else spmbSelectedRows.delete(chk.dataset.nama);
  const allChks = document.querySelectorAll('.spmb-row-chk');
  const chkAll = document.getElementById('spmbChkAll');
  if (chkAll) chkAll.checked = allChks.length > 0 && [...allChks].every(c => c.checked);
  _updateSpmbBulkBar();
}

function _updateSpmbBulkBar() {
  const bar = document.getElementById('spmbBulkBar');
  const promBtn = document.getElementById('spmbPromoteBtn');
  if (spmbSelectedRows.size > 0) {
    if (bar) bar.classList.add('show');
    document.getElementById('spmbBulkCount').textContent = spmbSelectedRows.size + ' calon dipilih';
  } else {
    if (bar) bar.classList.remove('show');
  }
  if (promBtn) promBtn.disabled = spmbSelectedRows.size === 0;
}

function clearSpmbSelection() {
  spmbSelectedRows.clear();
  document.querySelectorAll('.spmb-row-chk').forEach(c => c.checked = false);
  const chkAll = document.getElementById('spmbChkAll');
  if (chkAll) chkAll.checked = false;
  _updateSpmbBulkBar();
}

// ══════════════════════════════════════════
// TAMBAH CALON SANTRI
// ══════════════════════════════════════════
function openAddCalonModal() {
  ['calon_nama','calon_nisn','calon_spp','calon_pendaftaran','calon_pangkal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('calon_kelas').value = '';
  spmbLanjutPenyetor = null;
  document.getElementById('calonPilihan').hidden = true;
  document.getElementById('addCalonModal').classList.add('open');
  setTimeout(() => document.getElementById('calon_nama')?.focus(), 100);
}

async function saveCalonSantri() {
  const nama = (document.getElementById('calon_nama').value || '').trim().toUpperCase();
  const kelas = document.getElementById('calon_kelas').value;
  if (!nama) { toast('⚠️ Nama calon santri wajib diisi!'); return; }
  if (!kelas) { toast('⚠️ Kelas target wajib dipilih!'); return; }

  if (appState.students.find(s => s.nama === nama)) {
    toast('⚠️ Nama sudah ada di data santri!'); return;
  }

  const nisn = (document.getElementById('calon_nisn').value || '').trim();
  const spp = Number(document.getElementById('calon_spp').value) || 0;
  const uang_pendaftaran = Number(document.getElementById('calon_pendaftaran').value) || 0;
  const pangkal = Number(document.getElementById('calon_pangkal').value) || 0;

  const newCalon = {
    nama, kelas, nisn,
    spp, spp_paid_months: [], spp_history: {},
    pangkal, pangkal_paid: 0,
    uang_pendaftaran, uang_pendaftaran_paid: 0,
    status_kelulusan: 'calon',
    // SPP baru berlaku sejak bulan santri ini dimasukkan ke aplikasi — bulan
    // sebelumnya tidak boleh ikut terhitung sebagai tunggakan.
    spp_mulai: buildSppMulai(getProfil().ta || '', bulanBerjalanCode()),
  };

  appState.students.push(newCalon);
  appState.students.sort((a, b) => a.nama.localeCompare(b.nama));
  // Tanpa kepastian ini, pembayaran bisa diterima untuk calon yang tidak tersimpan
  if (!(await saveSiswa(newCalon))) {
    appState.students = appState.students.filter(s => s !== newCalon);
    toast('⚠️ Calon santri gagal disimpan. Cek koneksi atau akses akun ini, lalu coba lagi.', 8000);
    return;
  }
  // Simpan pangkal sebagai tagihan (persisten & terbawa saat promosi nanti)
  if (pangkal > 0) { try { await upsertPangkalTagihan(newCalon, pangkal); } catch(e) { console.error('pangkal calon:', e); } }
  if (uang_pendaftaran > 0) { try { await upsertPendaftaranTagihan(newCalon, uang_pendaftaran); } catch(e) { console.error('pendaftaran calon:', e); } }
  document.getElementById('addCalonModal').classList.remove('open');
  renderSpmbPage();
  if ((pangkal > 0 && !findTagihan(nama, 'pangkal')) || (uang_pendaftaran > 0 && !findTagihan(nama, 'pendaftaran'))) {
    toast(`⚠️ ${nama} tersimpan, tapi tagihannya gagal dibuat. Minta admin melengkapinya lewat Edit di menu SPMB sebelum menerima pembayaran.`, 12000);
    return;
  }
  toast(`✅ ${nama} berhasil ditambahkan sebagai calon santri!`);
  if (spmbLanjutPenyetor !== null) bukaInputSantri(nama, spmbLanjutPenyetor);
}

// ══════════════════════════════════════════
// EDIT CALON SANTRI
// ══════════════════════════════════════════
function openEditCalonModal(nama) {
  const s = appState.students.find(x => x.nama === nama);
  if (!s) return;
  document.getElementById('edit_calon_original_nama').value = s.nama;
  document.getElementById('edit_calon_nama').value = s.nama;
  document.getElementById('edit_calon_nisn').value = s.nisn || '';
  document.getElementById('edit_calon_kelas').value = s.kelas;
  document.getElementById('edit_calon_spp').value = s.spp || '';
  const pdNom = (typeof getPendaftaranNominal === 'function') ? getPendaftaranNominal(s.nama) : 0;
  document.getElementById('edit_calon_pendaftaran').value = (pdNom || s.uang_pendaftaran) || '';
  const pkNom = (typeof getPangkalNominal === 'function') ? getPangkalNominal(s.nama) : 0;
  document.getElementById('edit_calon_pangkal').value = (pkNom || s.pangkal) || '';
  document.getElementById('editCalonModal').classList.add('open');
}

async function saveEditCalonSantri() {
  const origNama = document.getElementById('edit_calon_original_nama').value;
  const newNama = (document.getElementById('edit_calon_nama').value || '').trim().toUpperCase();
  const kelas = document.getElementById('edit_calon_kelas').value;
  if (!newNama) { toast('⚠️ Nama wajib diisi!'); return; }
  if (!kelas)   { toast('⚠️ Kelas target wajib dipilih!'); return; }
  if (newNama !== origNama && appState.students.find(s => s.nama === newNama)) {
    toast('⚠️ Nama sudah ada!'); return;
  }

  const idx = appState.students.findIndex(s => s.nama === origNama);
  if (idx < 0) { toast('⚠️ Data tidak ditemukan!'); return; }

  const old = appState.students[idx];
  appState.students[idx] = {
    ...old,
    nama: newNama,
    kelas,
    nisn: (document.getElementById('edit_calon_nisn').value || '').trim(),
    spp: Number(document.getElementById('edit_calon_spp').value) || 0,
    uang_pendaftaran: Number(document.getElementById('edit_calon_pendaftaran').value) || 0,
    pangkal: Number(document.getElementById('edit_calon_pangkal').value) || 0,
  };

  const pangkal = Number(document.getElementById('edit_calon_pangkal').value) || 0;
  const pendaftaran = Number(document.getElementById('edit_calon_pendaftaran').value) || 0;
  if (newNama !== origNama) {
    appState.transactions.forEach(t => { if (t.nama === origNama) t.nama = newNama; });
    appState.tagihan.forEach(t => { if (t.nama === origNama) t.nama = newNama; });
  }

  appState.students.sort((a, b) => a.nama.localeCompare(b.nama));
  const saved = appState.students.find(s => s.nama === newNama);
  if (newNama !== origNama) renameStudentInDB(origNama, saved);
  else saveSiswa(saved);
  // Simpan nominal pangkal per-calon ke tagihan
  try {
    await upsertPangkalTagihan(saved, pangkal);
    await upsertPendaftaranTagihan(saved, pendaftaran);
  } catch(e) { console.error('tagihan calon edit:', e); }
  document.getElementById('editCalonModal').classList.remove('open');
  renderSpmbPage();
  toast(`✅ Data ${newNama} berhasil diperbarui!`);
}

// ══════════════════════════════════════════
// HAPUS CALON SANTRI
// ══════════════════════════════════════════
function deleteCalonSantri(nama) {
  document.getElementById('deleteMsg').textContent =
    `Hapus calon santri "${nama}"? Seluruh data pembayaran calon ini juga akan dihapus.`;
  document.getElementById('deleteConfirmBtn').onclick = async function() {
    appState.students = appState.students.filter(s => s.nama !== nama);
    appState.transactions = appState.transactions.filter(t => t.nama !== nama);
    appState.tagihan = appState.tagihan.filter(t => t.nama !== nama);
    spmbSelectedRows.delete(nama);
    document.getElementById('deleteModal').classList.remove('open');
    renderSpmbPage();
    toast(`🗑️ ${nama} berhasil dihapus`);
    await deleteStudentFromDB(nama);
    await deleteTransactionsByNama(nama);
    await deleteTagihanByNama(nama);
  };
  document.getElementById('deleteModal').classList.add('open');
}

function deleteSelectedCalon() {
  if (!spmbSelectedRows.size) return;
  const names = [...spmbSelectedRows];
  document.getElementById('deleteMsg').textContent =
    `Hapus ${names.length} calon santri: ${names.slice(0,3).join(', ')}${names.length > 3 ? ' dan ' + (names.length - 3) + ' lainnya' : ''}? Data pembayaran mereka juga akan dihapus.`;
  document.getElementById('deleteConfirmBtn').onclick = async function() {
    appState.students = appState.students.filter(s => !spmbSelectedRows.has(s.nama));
    appState.transactions = appState.transactions.filter(t => !spmbSelectedRows.has(t.nama));
    appState.tagihan = appState.tagihan.filter(t => !spmbSelectedRows.has(t.nama));
    spmbSelectedRows.clear();
    document.getElementById('deleteModal').classList.remove('open');
    renderSpmbPage();
    toast(`🗑️ ${names.length} calon santri berhasil dihapus`);
    await Promise.all(names.flatMap(n => [deleteStudentFromDB(n), deleteTransactionsByNama(n), deleteTagihanByNama(n)]));
  };
  document.getElementById('deleteModal').classList.add('open');
}

// ══════════════════════════════════════════
// PROMOSI CALON → SANTRI AKTIF
// ══════════════════════════════════════════
function confirmPromoteSingle(nama) {
  const s = appState.students.find(x => x.nama === nama);
  if (!s) return;
  document.getElementById('promosiCalonNama').textContent = nama;
  document.getElementById('promosiCalonKelas').textContent = s.kelas;
  document.getElementById('promosiCalonSppInput').value = s.spp || '';
  const hint = document.getElementById('promosiCalonSppHint');
  if (hint) hint.textContent = s.spp > 0 ? `Nominal dari pendaftaran: ${rp(s.spp)}` : 'Belum diisi saat pendaftaran';
  // Bulan mulai tagih SPP: bawaannya bulan berjalan (bulan santri ini
  // diaktifkan), atau penanda yang sudah tersimpan sejak ia didaftarkan.
  const mulaiSel = document.getElementById('promosiCalonMulaiInput');
  if (mulaiSel) mulaiSel.innerHTML = sppMulaiOptionsHtml(sppMulaiBulan(s) || bulanBerjalanCode());
  renderSppMulaiWarn('promosiCalonMulaiWarn');
  document.getElementById('promosiCalonBtn').onclick = () => _doPromoteSingle(nama);
  document.getElementById('promosiCalonModal').classList.add('open');
}

async function _doPromoteSingle(nama) {
  const idx = appState.students.findIndex(s => s.nama === nama);
  if (idx < 0) return;
  const spp = Number(document.getElementById('promosiCalonSppInput').value) || 0;
  const mulai = document.getElementById('promosiCalonMulaiInput')?.value || '';
  appState.students[idx].status_kelulusan = '';
  appState.students[idx].spp = spp;
  appState.students[idx].spp_paid_months = [];
  appState.students[idx].spp_angsur = {};
  appState.students[idx].spp_history = {};
  appState.students[idx].spp_mulai = buildSppMulai(getProfil().ta || '', mulai);
  spmbSelectedRows.delete(nama);
  document.getElementById('promosiCalonModal').classList.remove('open');
  await saveSiswa(appState.students[idx]);
  // Lengkapi tagihan item tetap lain (pangkal sudah ada dari data calon → terbawa)
  try { await createTagihanForStudent(appState.students[idx]); } catch(e) { console.error('tagihan promosi:', e); }
  renderSpmbPage();
  renderSiswaTable();
  renderDashboard();
  // Hanya janjikan "SPP dihitung mulai X" bila penandanya memang tersimpan;
  // kalau kolomnya belum ada, peringatan migrasi yang tampil (lihat saveSiswa).
  const mulaiInfo = sppMulaiKolomAda() ? sppMulaiLabel(appState.students[idx]) : '';
  toast(`🎓 ${nama} berhasil dipromosikan ke Kelas ${appState.students[idx].kelas}!`
    + (mulaiInfo ? ` SPP dihitung mulai ${mulaiInfo}.` : ''), 3500);
}

function promoteSelectedCalon() {
  if (!spmbSelectedRows.size) return;
  const names = [...spmbSelectedRows];
  document.getElementById('promosiMassalCount').textContent = names.length;
  document.getElementById('promosiMassalNames').textContent =
    names.slice(0, 5).join(', ') + (names.length > 5 ? ` dan ${names.length - 5} lainnya` : '');
  document.getElementById('promosiMassalSppInput').value = '';
  const mulaiSel = document.getElementById('promosiMassalMulaiInput');
  if (mulaiSel) mulaiSel.innerHTML = sppMulaiOptionsHtml(bulanBerjalanCode());
  renderSppMulaiWarn('promosiMassalMulaiWarn');
  document.getElementById('promosiMassalBtn').onclick = () => _doPromoteMassal(names);
  document.getElementById('promosiMassalModal').classList.add('open');
}

async function _doPromoteMassal(names) {
  const overrideSpp = document.getElementById('promosiMassalSppInput').value.trim();
  const globalSpp = overrideSpp !== '' ? Number(overrideSpp) : null;
  const mulai = buildSppMulai(getProfil().ta || '',
    document.getElementById('promosiMassalMulaiInput')?.value || '');
  const updated = [];
  names.forEach(nama => {
    const idx = appState.students.findIndex(s => s.nama === nama);
    if (idx < 0) return;
    appState.students[idx].status_kelulusan = '';
    // Pakai override jika diisi, jika tidak pakai SPP masing-masing calon
    if (globalSpp !== null) appState.students[idx].spp = globalSpp;
    appState.students[idx].spp_paid_months = [];
    appState.students[idx].spp_angsur = {};
    appState.students[idx].spp_history = {};
    appState.students[idx].spp_mulai = mulai;
    updated.push(appState.students[idx]);
    spmbSelectedRows.delete(nama);
  });
  document.getElementById('promosiMassalModal').classList.remove('open');
  clearSpmbSelection();
  await Promise.all(updated.map(s => saveSiswa(s)));
  // Lengkapi tagihan item tetap lain untuk tiap santri (pangkal sudah terbawa)
  await Promise.all(updated.map(s => createTagihanForStudent(s).catch(() => {})));
  renderSpmbPage();
  renderSiswaTable();
  renderDashboard();
  const mulaiInfo = (updated.length && sppMulaiKolomAda()) ? sppMulaiLabel(updated[0]) : '';
  toast(`🎓 ${updated.length} calon santri berhasil dipromosikan!`
    + (mulaiInfo ? ` SPP dihitung mulai ${mulaiInfo}.` : ''), 3500);
}

// ══════════════════════════════════════════
// IMPORT EXCEL CALON SANTRI
// ══════════════════════════════════════════
let spmbImportBuffer = [];

function openImportCalonModal() {
  spmbImportBuffer = [];
  const fileInput = document.getElementById('spmbImportFile');
  if (fileInput) fileInput.value = '';
  document.getElementById('spmbImportPreview').innerHTML = '';
  document.getElementById('spmbImportStep1').style.display = 'block';
  document.getElementById('spmbImportStep2').style.display = 'none';
  document.getElementById('importCalonModal').classList.add('open');
}

function handleSpmbImportFile(input) {
  const file = input.files[0];
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'csv') {
    const reader = new FileReader();
    reader.onload = e => _parseSpmbCSV(e.target.result);
    reader.readAsText(file);
  } else {
    // Pustaka Excel ditarik saat dibutuhkan saja (lihat xlsxReady di config.js).
    xlsxReady(() => {
      if (typeof XLSX === 'undefined') {
        toast('⚠️ Library Excel gagal dimuat. Cek koneksi atau gunakan format CSV.');
        return;
      }
      const reader = new FileReader();
      reader.onload = e => {
        try {
          const wb = XLSX.read(e.target.result, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          _parseSpmbRows(XLSX.utils.sheet_to_json(ws, { defval: '' }));
        } catch(err) { toast('⚠️ Gagal membaca file: ' + err.message); }
      };
      reader.readAsArrayBuffer(file);
    });
  }
}

function _parseSpmbCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines[0].split(',').map(h => h.trim().toUpperCase().replace(/"/g,''));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',').map(c => c.trim().replace(/"/g,''));
    const obj = {};
    headers.forEach((h, idx) => obj[h] = cells[idx] || '');
    rows.push(obj);
  }
  _parseSpmbRows(rows);
}

function _parseSpmbRows(rows) {
  spmbImportBuffer = [];
  const findKey = (obj, keys) => {
    for (const k of keys) {
      for (const v of [k, k.toLowerCase(), k.toUpperCase()]) {
        if (obj[v] !== undefined && obj[v] !== '') return obj[v];
      }
    }
    return '';
  };
  const normalizeKelas = k => {
    k = String(k).trim();
    if (/VIII/i.test(k)) return '8';
    if (/IX/i.test(k))   return '9';
    if (/VII/i.test(k))  return '7';
    return k;
  };

  rows.forEach(row => {
    const nama = String(findKey(row, ['NAMA','NAME','NAMA LENGKAP']) || '').trim().toUpperCase();
    if (!nama || nama === 'NO' || nama === 'NAMA LENGKAP') return;
    const kelas = normalizeKelas(findKey(row, ['KELAS','CLASS','GRADE']));
    if (!['7','8','9'].includes(kelas)) return;
    const nisn = String(findKey(row, ['NISN']) || '').trim().replace(/'/g,'');
    const spp = Number(String(findKey(row, ['SPP','SPP_BULANAN','SPP BULANAN']) || '0').replace(/[^0-9]/g,'')) || 0;
    const uang_pendaftaran = Number(String(findKey(row, ['UANG_PENDAFTARAN','PENDAFTARAN','UANG PENDAFTARAN']) || '0').replace(/[^0-9]/g,'')) || 0;
    const pangkal = Number(String(findKey(row, ['PANGKAL','UANG_PANGKAL','UANG PANGKAL']) || '0').replace(/[^0-9]/g,'')) || 0;
    spmbImportBuffer.push({ nama, kelas, nisn, spp, uang_pendaftaran, pangkal });
  });

  if (!spmbImportBuffer.length) { toast('⚠️ Tidak ada data valid di file'); return; }

  document.getElementById('spmbImportPreview').innerHTML = `
    <div class="fs-13 fw-600 text-primary mb-10">
      <svg class="ic"><use href="#i-check"/></svg> ${spmbImportBuffer.length} calon santri siap diimport:
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>No</th><th>Nama</th><th>Kelas</th><th>NISN</th><th>SPP/bln</th><th>Uang Pendaftaran</th><th>Pangkal</th></tr></thead>
        <tbody>
          ${spmbImportBuffer.map((s, i) => `
            <tr>
              <td>${i + 1}</td>
              <td><strong>${esc(s.nama)}</strong></td>
              <td>${esc(s.kelas)}</td>
              <td>${esc(s.nisn || '—')}</td>
              <td>${s.spp ? rp(s.spp) : '—'}</td>
              <td>${s.uang_pendaftaran ? rp(s.uang_pendaftaran) : '—'}</td>
              <td>${s.pangkal ? rp(s.pangkal) : '—'}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('spmbImportStep1').style.display = 'none';
  document.getElementById('spmbImportStep2').style.display = 'block';
}

async function confirmSpmbImport() {
  let ditambah = 0, dilewati = 0;
  const added = [];
  spmbImportBuffer.forEach(row => {
    if (appState.students.find(s => s.nama === row.nama)) { dilewati++; return; }
    const calon = {
      nama: row.nama, kelas: row.kelas, nisn: row.nisn,
      spp: row.spp || 0, spp_paid_months: [], spp_history: {},
      pangkal: row.pangkal, pangkal_paid: 0,
      uang_pendaftaran: row.uang_pendaftaran, uang_pendaftaran_paid: 0,
      status_kelulusan: 'calon',
      // Sama seperti input manual: SPP berlaku sejak bulan import dilakukan.
      spp_mulai: buildSppMulai(getProfil().ta || '', bulanBerjalanCode()),
    };
    appState.students.push(calon);
    added.push(calon);
    ditambah++;
  });
  appState.students.sort((a, b) => a.nama.localeCompare(b.nama));
  document.getElementById('importCalonModal').classList.remove('open');
  spmbImportBuffer = [];
  // Simpan hanya calon yang baru ditambahkan — mengirim seluruh tabel berisiko
  // menimpa perubahan santri lain yang dibuat dari device lain.
  pauseAutoSync();
  try {
    for (let i = 0; i < added.length; i += 50) await saveStudentsBatch(added.slice(i, i + 50));
  } catch (e) {
    console.error('importCalon save:', e);
    toast('⚠️ Import calon gagal tersimpan — cek koneksi lalu ulangi');
    resumeAutoSync();
    return;
  }
  resumeAutoSync();
  // Buat tagihan pangkal untuk calon yang punya nominal (persisten & terbawa)
  await Promise.all(added.filter(c => (c.pangkal || 0) > 0).map(c => upsertPangkalTagihan(c, c.pangkal).catch(() => {})));
  await Promise.all(added.filter(c => (c.uang_pendaftaran || 0) > 0).map(c => upsertPendaftaranTagihan(c, c.uang_pendaftaran).catch(() => {})));
  renderSpmbPage();
  toast(`✅ Import: ${ditambah} ditambahkan${dilewati ? ', ' + dilewati + ' dilewati (nama duplikat)' : ''}`);
}

function downloadTemplateCalonExcel() { xlsxReady(_downloadTemplateCalonExcel); }
function _downloadTemplateCalonExcel() {
  if (typeof XLSX !== 'undefined') {
    const headers = ['NAMA', 'KELAS', 'NISN', 'SPP', 'UANG_PENDAFTARAN', 'PANGKAL'];
    const ex1 = ['AHMAD FAUZI', '7', '1234567890', 500000, 400000, 3000000];
    const ex2 = ['SITI AMINAH', '7', '', 500000, 400000, 3000000];
    const ex3 = ['BUDI SANTOSO', '8', '', 600000, 400000, 0];
    const ws = XLSX.utils.aoa_to_sheet([headers, ex1, ex2, ex3]);
    ws['!cols'] = [{wch:30},{wch:8},{wch:14},{wch:12},{wch:18},{wch:14}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Calon Santri SPMB');
    XLSX.writeFile(wb, 'template_import_calon_spmb.xlsx');
    toast('📋 Template Excel berhasil didownload');
  } else {
    const csv = `NAMA,KELAS,NISN,SPP,UANG_PENDAFTARAN,PANGKAL\nAHMAD FAUZI,7,1234567890,500000,400000,3000000\nSITI AMINAH,7,,500000,400000,3000000\n`;
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    a.download = 'template_import_calon_spmb.csv';
    a.click();
    toast('📋 Template CSV berhasil didownload');
  }
}

// ── Init modal click-outside + drag-drop zone ──
document.addEventListener('DOMContentLoaded', () => {
  ['addCalonModal','editCalonModal','importCalonModal','promosiCalonModal','promosiMassalModal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', function(e) { if (e.target === this) this.classList.remove('open'); });
  });

  const spmbZone = document.getElementById('spmbImportZone');
  if (spmbZone) {
    spmbZone.addEventListener('click', () => document.getElementById('spmbImportFile')?.click());
    spmbZone.addEventListener('dragover', e => { e.preventDefault(); spmbZone.style.borderColor = 'var(--primary-light)'; spmbZone.style.background = 'var(--primary-pale)'; });
    spmbZone.addEventListener('dragleave', () => { spmbZone.style.borderColor = ''; spmbZone.style.background = ''; });
    spmbZone.addEventListener('drop', e => {
      e.preventDefault(); spmbZone.style.borderColor = ''; spmbZone.style.background = '';
      const file = e.dataTransfer.files[0];
      if (file) handleSpmbImportFile({ files: [file] });
    });
  }
});
