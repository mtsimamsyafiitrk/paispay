# SiPay — Sistem Pembayaran Santri
## Struktur Proyek (Hasil Refactoring)

```
sipay/
├── index.html              # Shell HTML: head, semua halaman & modals
├── css/
│   └── main.css            # Semua styling (440 baris)
├── js/
│   ├── config.js           # Konstanta, state awal, Supabase config
│   ├── database.js         # Layer database: REST helper, CRUD siswa/transaksi/settings
│   ├── tahun-ajaran.js     # Manajemen tahun ajaran & wizard pindah TA
│   ├── helpers.js          # Utility, navigasi, fuzzy-matching nama siswa
│   ├── dashboard.js        # Render halaman dashboard & statistik
│   ├── input.js            # Input pembayaran (pilih siswa, SPP, kalkulasi)
│   ├── siswa.js            # Halaman data siswa & log riwayat
│   ├── tunggakan.js        # Halaman rekapitulasi tunggakan
│   ├── items.js            # Manajemen item pembayaran & modal detail
│   ├── cetak.js            # Cetak surat pernyataan & PDF rekapitulasi
│   ├── profil.js           # Profil madrasah (nama, alamat, logo)
│   ├── manajemen-siswa.js  # Tambah/edit/hapus/bulk siswa
│   ├── import.js           # Import siswa dari Excel/CSV
│   ├── import-tunggakan.js # Import tunggakan lama lintas tahun ajaran
│   ├── tunggakan-lama.js   # Editor tunggakan SPP TA sebelumnya per santri
│   ├── auth.js             # Login admin via Supabase Auth
│   ├── guest.js            # Modal logout (sisa mode wali telah dihapus)
│   ├── kuitansi.js         # Modal kuitansi, hapus, cetak, riwayat
│   ├── koreksi.js          # Alur koreksi pembayaran (multi-step)
│   ├── template-kuitansi.js# Builder & preview template kuitansi
│   ├── audit.js            # Periksa & pulihkan data dari buku besar kuitansi
│   ├── realtime.js         # Langganan Supabase Realtime (WebSocket)
│   ├── sync.js             # Auto-sync lintas device (polling + on-focus)
│   ├── init.js             # DOMContentLoaded & inisialisasi app
│   └── app.min.js (+ .map) # HASIL BUILD: gabungan + minify semua file di atas (dimuat index.html)
├── scripts/build.js        # Penggabung + minify js/*.js -> js/app.min.js (terser)
├── tests/                  # npm test (logika SPP + cek hasil build terbaru)
├── package.json            # skrip build/test & dev-dependency terser
└── README.md
```

### Mengubah kode JavaScript

`index.html` hanya memuat **satu file**, `js/app.min.js` — gabungan seluruh
file di `js/` yang sudah diperkecil (±79 KB terkompresi, bukan 27 permintaan).
Edit file sumbernya di `js/`, lalu buat ulang hasil build sebelum commit:

```
npm install        # sekali saja (memasang terser)
npm run build      # menulis js/app.min.js + js/app.min.js.map
npm test           # gagal bila hasil build belum dibuat ulang
```

Source map (`app.min.js.map`) membuat error di konsol browser tetap menunjuk ke
file & baris asli di `js/`. Menambah file JS baru: daftarkan namanya di `FILES`
pada `scripts/build.js` (urutan = urutan muat).

## Perubahan dari Versi Sebelumnya

| Sebelum | Sesudah |
|---------|---------|
| 1 file `index.html` (7.005 baris) | `index.html` (1.703 baris) + 23 JS module + 1 CSS |
| CSS inline di `<style>` | `css/main.css` (440 baris) |
| 2 blok `<script>` monolitik | 23 file JS modular |
| Sulit di-debug & di-maintain | Setiap modul punya tanggung jawab jelas |

## Buku Induk — Arsip Pembayaran Lama

Menu **Buku Induk** dipakai untuk memasukkan pembayaran dari angkatan / tahun
ajaran sebelumnya sebagai **arsip / catatan induk**. Karakteristik:

- Data disimpan ke tabel `kuitansi` yang sama, bernomor **`BI-…`** (berbeda dari
  kuitansi berjalan `KWT-…`), sehingga otomatis **bisa dicari & dibuka detailnya**
  di halaman **Riwayat Kuitansi**.
- **Tidak** menyentuh tabel `tagihan` / statistik tahun berjalan (murni arsip).
- Dua cara input: **Input Manual** (satu per satu) dan **Upload Massal** (Excel/CSV,
  kolom: `TAHUN_AJARAN, NAMA, KELAS, NISN, ITEM, NOMINAL, BULAN, TANGGAL, CATATAN`).
- **Data tidak lengkap tetap boleh disimpan**: entri ditandai otomatis (catatan
  diawali `[DATA TIDAK LENGKAP]` + alasan) dan ditampilkan sebagai peringatan di
  modal detail serta badge di Riwayat Kuitansi — sehingga tidak salah dibaca
  sebagai tunggakan. Tidak perlu perubahan skema database.

## Import Tunggakan Lintas Tahun Ajaran

Menu **Tunggakan → 📥 Import Tunggakan** memasukkan tunggakan lama (SPP per bulan
dari beberapa tahun ajaran sekaligus, uang pangkal, uang pembangunan, dll) dari
file rekap. Setelah diimport, **semua tunggakan seorang santri langsung muncul**
saat namanya dipilih di **Input Pembayaran** — tidak peduli tunggakan itu berasal
dari tahun ajaran yang mana.

**Format file yang didukung**

| Format | Isi |
|--------|-----|
| `.json` per santri | Array objek: `nama`, `status`, `kelas_terakhir`, `ta_masuk`, `ta_terakhir`, `tunggakan_pangkal`, `tunggakan_pembangunan`, `tagihan_spp[]` |
| `.csv` / `.xlsx` / `.json` baris-per-bulan | Kolom `nama_santri`, `tahun_ajaran`, `kelas`, `bulan` (atau `periode`), `nominal`, `dibayar`, `sisa` |

Setiap field/kolom bernama `tunggakan_<item>` otomatis menjadi tagihan item
dengan id `<item>` (mis. `tunggakan_pembangunan` → item `pembangunan`). Definisi
item yang belum ada ditambahkan otomatis ke *Kelola Item Bayar*.

**Ke mana data masuk**

- Tahun ajaran **berjalan** (bisa dipilih di layar pratinjau; default = TA terbaru
  di file) → kolom SPP normal: `students.spp` + `spp_paid_months`.
- Tahun ajaran **lainnya** → `students.spp_history[TA]` sebagai tunggakan tahun lalu.
- `tunggakan_<item>` → tabel `tagihan` (nominal disetel agar sisanya sama dengan
  angka di file).

**Pengaman yang perlu diketahui**

- **Import ulang aman.** Bulan yang sudah dilunasi lewat aplikasi tidak akan
  dijadikan tunggakan lagi. Nominal tagihan item yang sudah ada juga tidak
  ditimpa kecuali kotak *"Timpa nominal tagihan item yang sudah ada"* dicentang.
- **Nama kembar.** Bila file memuat dua santri berbeda dengan nama persis sama,
  layar pratinjau memberi peringatan dan (secara default) memisahkannya dengan
  menambahkan keterangan angkatan pada nama — karena satu nama = satu baris di
  database.
- **Pencocokan nama mirip** dipakai untuk menyambung ke santri yang sudah
  terdaftar, tapi satu santri lama hanya bisa diklaim satu baris file. Daftar
  hasil pencocokan mirip ditampilkan di pratinjau untuk diperiksa.
- **Angsuran pada TA berjalan.** Alur SPP tahun berjalan hanya mengenal
  lunas/belum per bulan, jadi bulan yang baru terbayar sebagian dicatat *belum
  lunas* (nominal penuh) dan dilaporkan di pratinjau.
- **Nilai tunggakan negatif** (kelebihan bayar) dianggap **0** dan dilaporkan.

## Editor Tunggakan TA Sebelumnya (per santri, tanpa file)

Untuk satu-dua santri, tunggakan tahun ajaran lama tidak perlu lewat file.
Buka lewat salah satu dari:

- **Tunggakan → cari santri → 🗓️ Tunggakan TA Lama**
- **Data Siswa → ✏️ Edit Data → 🗓️ Atur Tunggakan TA Sebelumnya**

Tiap tahun ajaran jadi satu kartu berisi label TA, kelas saat itu, SPP per bulan,
dan 12 baris bulan. Centang bulan yang **ditagih** pada TA tersebut, isi
nominalnya, lalu isi kolom **Sudah dibayar** (0 = belum bayar sama sekali,
sebagian = angsuran, sama dengan nominal = lunas). Sisanya langsung muncul
sebagai tunggakan di **Input Pembayaran**. Tombol cepat tersedia untuk menagih
12 bulan sekaligus, menyamakan nominal, serta menandai semua lunas/belum bayar.

Yang perlu diketahui:

- Data ditulis dalam **bentuk rinci** (`spp_history[TA].months = { Jul: {n,d}, … }`)
  sehingga nominal boleh berbeda antar bulan dan angsuran sebagian tercatat utuh.
  `spp`, `kelas`, dan `spp_paid_months` tetap ikut ditulis agar pembacaan bentuk
  ringkas (mis. *Periksa & Pulihkan Data*) tetap jalan.
- Editor **selalu memuat dari server**, bukan dari salinan di browser. Bila
  riwayat berubah dari perangkat lain sejak modal dibuka, penyimpanan dibatalkan
  dan isian dimuat ulang untuk diperiksa — bukan diam-diam ditimpa.
- Menyimpan hanya menyentuh kolom `students.spp_history`; kolom lain (nama,
  kelas, SPP berjalan, `spp_paid_months`) tidak ikut ditulis.
- Label TA wajib berformat `2024/2025` dengan tahun berurutan, tidak boleh
  kembar, dan tiap kartu wajib punya minimal satu bulan yang ditagih —
  menghapus satu tahun ajaran dilakukan lewat tombol 🗑️, bukan dengan
  mengosongkan centangnya.

## Tunggakan SPP Tahun Berjalan (dihitung s/d bulan aktif)

Tunggakan SPP tahun ajaran berjalan dihitung **berjalan**, bukan langsung satu
tahun penuh: yang dianggap menunggak hanya bulan yang **sudah tiba**, yaitu dari
Juli (awal tahun ajaran) sampai **bulan aktif saat ini**. Bulan yang belum tiba
tidak menambah tunggakan.

> Contoh: TA 2025/2026, hari ini Oktober 2025, santri belum bayar sama sekali →
> tunggakan = **4 bulan** (Jul–Okt), bukan 12 bulan.

- Awal tahun ajaran diambil dari **Profil Madrasah → Tahun Ajaran** (mis.
  `2025/2026` → mulai Juli 2025). Bila profil kosong/tidak terbaca, tahun ajaran
  disimpulkan dari tanggal hari ini (Juli sebagai awal tahun).
- Bila tanggal hari ini sudah **melewati** tahun ajaran di profil, seluruh 12
  bulan dihitung jatuh tempo (perilaku lama) — jadi tunggakan tahun yang sudah
  selesai tetap utuh sampai promosi kelas dijalankan.
- **Bayar di muka tetap bisa.** Di form Input Pembayaran, bulan dipisah menjadi
  dua kelompok: *Tunggakan* (jatuh tempo, chip merah) dan *Bayar di muka* (belum
  jatuh tempo, chip abu-abu). Tombol **"✔️ Centang semua tunggakan"** hanya
  mencentang bulan yang sudah jatuh tempo.
- Penanda status bulan di tabel santri, detail santri, dan modal detail: hijau =
  lunas, merah = menunggak (jatuh tempo), abu-abu/garis putus-putus = belum jatuh
  tempo.
- **Surat tagihan** ikut menyesuaikan: kolom tagihan/terbayar SPP dihitung
  sebatas bulan yang sudah jatuh tempo, dan bulan yang dibayar di muka
  dicantumkan terpisah pada keterangan.

Fungsi terkait ada di `js/helpers.js`: `sppDueMonths()`, `isSppDue()`,
`sppUnpaidDueMonths()`, `sppUpcomingMonths()`, `sppDueMonthLabel()`.

## Santri Baru dari SPMB (SPP mulai bulan santri masuk)

Santri yang **masuk di tengah tahun ajaran** — mis. calon SPMB yang dimasukkan
ke aplikasi pada bulan November — tidak boleh ditagih SPP bulan-bulan sebelum ia
masuk. Tanpa penanda ini, ia langsung tampil menunggak Juli s/d Oktober.

> Contoh: TA 2025/2026, calon santri dipromosikan November 2025, hari ini
> Januari 2026 → tunggakan = **3 bulan** (Nov, Des, Jan), bukan 7 bulan.

- Bulan mulai disimpan di kolom `students.spp_mulai` dengan bentuk
  `"<TA>|<kode bulan>"`, mis. `"2025/2026|Nov"`. Kosong = ditagih penuh dari Juli
  (perilaku santri lama).
- **Diisi otomatis** memakai bulan berjalan saat calon santri didaftarkan/diimport
  di menu **SPMB**, dan dikonfirmasi lagi lewat pilihan **"SPP mulai bulan"** pada
  modal **Promosi** (tunggal maupun massal) — bisa diubah bila santri sebenarnya
  masuk di bulan lain.
- Bisa dikoreksi kapan saja lewat **Data Santri → Edit** (pilihan *SPP mulai
  bulan*); pilih *"Juli — awal tahun ajaran"* untuk mengembalikan tagihan penuh.
- **Berlaku satu tahun ajaran saja.** Label TA ikut disimpan, dan penanda
  dikosongkan saat **Promosi Kelas** — di TA berikutnya santri tersebut ditagih
  penuh 12 bulan seperti santri lain.
- **Arsip tunggakan ikut menyesuaikan**: saat promosi kelas, SPP tahun berjalan
  santri ini diarsipkan ke `spp_history` dalam bentuk rinci (`months`) hanya untuk
  bulan sejak ia masuk — jadi tunggakan tahun lalunya tidak ikut menghitung bulan
  sebelum ia terdaftar.
- Tampilan menyesuaikan: bulan sebelum santri masuk tampil **pudar** (bukan merah)
  di tabel/detail santri, tidak muncul sebagai tunggakan maupun pilihan bayar di
  muka pada Input Pembayaran, tidak ikut jadi penyebut ringkasan bulanan di
  Dashboard, dan surat tagihan menulis *"SPP Bulanan (mulai November s/d …)"*.

**Migrasi database:** jalankan `supabase_migration_spp_mulai.sql` (menambah kolom
`spp_mulai text` — aman, tidak menghapus data). **Wajib** agar pilihan bulan
tersimpan; skripnya sekalian memanggil `NOTIFY pgrst, 'reload schema'` supaya
schema cache PostgREST tidak tertinggal sesaat setelah migrasi.

> **Gejala bila kolomnya belum ada:** bulan yang dipilih saat Promosi SPMB
> terlihat benar sesaat, tetapi begitu santrinya dibuka di **Input Pembayaran**,
> SPP kembali muncul dari **Juli**. Penyebabnya penanda tidak pernah sampai ke
> database, lalu nilainya di memori tertimpa baris server saat disegarkan.
>
> Aplikasi kini menandainya dengan jelas alih-alih diam: peringatan merah muncul
> di modal **Promosi** dan **Data Santri → Edit**, indikator simpan berbunyi
> *"Tersimpan, tapi bulan mulai SPP belum bisa disimpan"*, dan penanda di memori
> tidak lagi dihapus oleh baris server yang memang tidak memuat kolom itu — jadi
> data yang sudah dipilih bertahan sampai migrasinya dijalankan. Status kolom
> diperiksa ulang tiap kali data dimuat, sehingga aplikasi pulih sendiri setelah
> migrasi tanpa perlu reload.

## Angsuran SPP per Bulan

Wali kadang membayar SPP satu bulan hanya **sebagian**. Di **Input Pembayaran**,
item SPP Bulanan dan blok *Tunggakan SPP Tahun Ajaran Sebelumnya* kini punya
pilihan mode:

- **💰 Lunas per bulan** — seperti sebelumnya, pilih chip bulan. Bulan yang sudah
  diangsur ditandai garis putus-putus + *"sisa Rp …"*, dan bila dipilih hanya
  **sisanya** yang ditagih (tercatat *pelunasan angsuran*).
- **📆 Angsur** — pilih **satu bulan** lalu isi nominal bebas (dibatasi sisa bulan
  itu). Bulan tersebut tetap **menunggak** dengan nominal tinggal sisanya; begitu
  total angsurannya mencapai nominal SPP, bulan otomatis menjadi **lunas**.

Pencatatan:
- SPP tahun berjalan → kolom baru `students.spp_angsur` = `{ "Agt": 50000 }`.
- Tunggakan TA lalu → `spp_history[TA].months[bulan] = { n, d }` (bentuk rinci
  yang sudah ada).
- Item kuitansi angsuran membawa penanda `angsur: true` (dan `ta` untuk TA lalu),
  sehingga **hapus kuitansi / koreksi "batalkan"** mengurangi tepat sebesar
  nominalnya — bulan yang lunas berkat angsuran itu kembali jadi belum lunas.
  Sekalian diperbaiki: menghapus kuitansi tunggakan TA lalu kini membalik
  `spp_history` TA tersebut, bukan bulan SPP tahun berjalan.
- Tunggakan, Dashboard, detail santri, surat tagihan & ekspor Excel ikut
  menghitung angsuran. Saat **Promosi Kelas / Lulus**, angsuran yang belum lunas
  ikut diarsipkan ke `spp_history` sebagai tunggakan tahun lalu.

**Keranjang pembayaran (gaya kasir):** di halaman Input Pembayaran, klik chip bulan
atau tombol **Lunas** pada kartu tagihan → langsung masuk keranjang (animasi
terbang); klik lagi untuk mengeluarkan. **✎ Bayar sebagian** / ubah nominal baris
di keranjang = angsuran (sisanya tetap menunggak). **⚡ Masukkan semua** memasukkan
seluruh tunggakan. Keranjang, metode bayar & tombol **Bayar & Simpan** selalu
terlihat di kanan (di HP: bar melayang di bawah). Satu kali simpan = satu kuitansi.
Ganti santri mengosongkan keranjang (dengan konfirmasi).

**Migrasi database:** jalankan `supabase_migration_spp_angsur.sql` (menambah kolom
`spp_angsur jsonb` — aman). Tanpa kolom ini, mode angsur SPP tahun berjalan
ditolak dengan peringatan (angsuran tunggakan TA lalu tetap bisa, karena memakai
`spp_history`).

Fungsi terkait di `js/helpers.js`: `buildSppMulai()`, `parseSppMulai()`,
`sppMulaiBulan()`, `sppBillableMonths()`, `sppDueMonthsFor()`, `isSppDueFor()`,
`isSppSebelumMasuk()`, `sppMulaiLabel()`, `sppMulaiOptionsHtml()`.

## Tunggakan SPP Tahun Ajaran Sebelumnya

Saat **Promosi Kelas** (pindah tahun ajaran), `spp_paid_months` tahun berjalan
direset. Agar tunggakan SPP tahun lalu tidak hilang, sistem menyimpan **snapshot**
tahun yang ditutup ke kolom `students.spp_history`:

```json
{ "2024/2025": { "spp": 100000, "spp_paid_months": ["Jul","Agt"] } }
```

Entri juga bisa berbentuk **rinci** — dipakai bila nominal SPP berubah di tengah
tahun atau ada bulan yang baru diangsur sebagian (`n` = nominal bulan itu,
`d` = sudah dibayar). Bulan yang tidak ada di `months` berarti tidak ditagih:

```json
{ "2024/2025": {
    "spp": 700000, "spp_paid_months": ["Jul"], "kelas": "7",
    "months": { "Jul": { "n": 700000, "d": 700000 },
                "Agt": { "n": 700000, "d": 200000 } } } }
```

Dampaknya:

- **Input Pembayaran** menampilkan kartu **"⚠️ Tunggakan SPP Tahun Ajaran
  Sebelumnya"** berisi chip bulan yang belum dibayar per tahun ajaran (bisa dipilih
  sebagian atau semua), lengkap dengan sisa per bulan bila nominalnya berbeda-beda.
  Pembayaran dicatat balik ke `spp_history` tahun terkait (tidak mengubah SPP tahun
  berjalan) dan tetap tercetak di kuitansi dengan nominal asli tiap bulan.
- **Tunggakan** (dashboard, tabel santri, detail, halaman Tunggakan) kini menghitung
  tunggakan SPP tahun lalu ke dalam total, dengan rincian terpisah per tahun ajaran.

**Migrasi database:** jalankan `supabase_migration_spp_history.sql` (menambah kolom
`spp_history jsonb` — aman, tidak menghapus data). Bila migrasi belum dijalankan,
aplikasi tetap berfungsi normal (fitur riwayat SPP nonaktif otomatis) sampai kolom
tersedia. Bentuk `months` di atas hanya menambah isi JSON — **tidak** perlu migrasi
tambahan.

### Panel "Semua Tunggakan" di Input Pembayaran

Begitu nama santri dipilih, di atas daftar item muncul panel ringkas berisi
**seluruh kewajiban** santri tersebut — SPP tahun berjalan, SPP tiap tahun ajaran
sebelumnya, dan setiap item tagihan yang masih bersisa (uang pangkal, pembangunan,
dll) — beserta tombol **"✔️ Centang semua tunggakan"** untuk melunasi semuanya
sekaligus. Tunggakan item dari item yang sudah dinonaktifkan tetap ikut muncul
(ditandai badge *tunggakan lama*), termasuk untuk santri lulus/pindah/keluar.

## Detail Pembayaran (Tanggal, Metode, Penyetor)

Form **Input Pembayaran** mencatat detail tiap transaksi:

- **Tanggal & Jam** — default *Hari ini* (terkunci), atau pilih **Tanggal lain**
  untuk mencatat pembayaran mundur/berbeda. Jam bisa disesuaikan.
- **Metode** — **Tunai** atau **Transfer**.
- **Dibayar oleh** — nama pembayar / pengirim transfer (opsional).

Detail ini disimpan di tabel `transactions` & `kuitansi`, tampil di **kuitansi
cetak**, kolom Tanggal **Riwayat Kuitansi**, dan modal detail **Buku Induk**.
Tanggal yang dipilih (`tgl_bayar`) dipakai saat cetak-ulang, bukan waktu server.

**Migrasi database:** jalankan `supabase_migration_payment_meta.sql` (menambah
kolom `metode`, `dibayar_oleh`, `tgl_bayar` — aman, tidak menghapus data). Bila
belum dijalankan, aplikasi tetap berfungsi (detail pembayaran nonaktif otomatis).

## Deploy ke GitHub Pages

1. Push seluruh isi folder `sipay-merged/` ke repository GitHub Anda (langsung di root repo, bukan dalam subfolder).
2. Masuk ke **Settings → Pages** di repository tersebut.
3. Pada bagian *Source*, pilih branch `main` (atau `master`) dan folder `/ (root)`.
4. Klik **Save** — GitHub Pages akan otomatis meng-host `index.html` sebagai halaman utama.

```
Branch        : main
Folder        : / (root)
Build command : (none — js/app.min.js sudah ikut di-commit; buat ulang dengan npm run build)
URL hasil     : https://<username>.github.io/<repo-name>/
```

> **Catatan:** Tidak diperlukan file `_config.yml` karena tidak ada Jekyll. Jika ada masalah routing, tambahkan file kosong bernama `.nojekyll` di root repo.

## Peran Akun: Admin & Petugas

Akun yang boleh masuk (tabel `admin_users`) punya salah satu peran:

| Fitur | Petugas | Admin |
|-------|:-------:|:-----:|
| Input pembayaran, cetak kuitansi & surat, Export | ✅ | ✅ |
| Hapus / koreksi kuitansi, lihat & cari Buku Induk | ✅ | ✅ |
| Lihat Dashboard, Data Santri, Tunggakan, SPMB | ✅ | ✅ |
| Ganti password sendiri | ✅ | ✅ |
| Tambah / edit / hapus santri, promosi kelas, ubah status | ❌ | ✅ |
| SPMB: tambah calon | bila akses dinyalakan admin¹ | ✅ |
| SPMB: edit/hapus/import/promosi calon | ❌ | ✅ |
| Import tunggakan, tunggakan TA lama, edit pembayaran | ❌ | ✅ |
| Buku Induk: Input Manual & Upload Massal | ❌ | ✅ |
| Kelola Item Bayar, Template Kuitansi, Profil madrasah & akun | ❌ | ✅ |

¹ Toggle di menu SPMB, perlu `supabase_migration_spmb_petugas.sql`.

Batasan ditegakkan **di server** oleh `supabase_migration_peran.sql` (aplikasi
hanya menyembunyikan tombolnya). Petugas hanya bisa mengubah kolom pembayaran
santri (`spp_paid_months`, `spp_angsur`, `spp_history`) dan `paid_amount` tagihan.

**Memasang (sekali):** Supabase → SQL Editor → tempel isi
`supabase_migration_peran.sql` → Run. Semua akun yang sudah ada tetap **admin**.

**Menjadikan seseorang petugas / admin:**

```sql
UPDATE admin_users SET peran = 'petugas' WHERE email = 'petugas@contoh.com';
UPDATE admin_users SET peran = 'admin'   WHERE email = 'petugas@contoh.com';
SELECT email, peran FROM admin_users ORDER BY peran, email;
```

**Akun petugas baru:** Authentication → Users → Add user (centang *Auto Confirm
User*), lalu:

```sql
INSERT INTO admin_users (user_id, email, peran)
  SELECT id, email, 'petugas' FROM auth.users WHERE email = 'petugas.baru@contoh.com';
```

Peran dibaca saat login / membuka aplikasi — minta pengguna memuat ulang halaman
setelah perannya diubah.

## Keamanan (RLS + Supabase Auth) — Admin Only

Sejak versi ini, akses data ditegakkan **di sisi server** lewat Row Level Security,
dan aplikasi bersifat **admin-only** (mode wali/pengunjung telah dihapus):

| Peran | Hak akses |
|-------|-----------|
| Admin (Supabase Auth) | Akses penuh (baca, tulis, ubah, hapus) |
| Publik (anon) | **Tidak ada** — kecuali membaca branding layar login (nama madrasah, logo, item bayar) |

Login admin memakai **email + password terverifikasi Supabase Auth** — bukan lagi
cek di sisi klien. Password admin **tidak lagi disimpan** di database/localStorage.
Seluruh data santri tertutup dari publik.

> ⚙️ **Setup wajib sekali jalan:** jalankan `supabase_migration_auth.sql` di
> Supabase SQL Editor, lalu buat 1 akun admin di *Authentication → Users* dan
> **matikan pendaftaran publik**. Langkah lengkap ada di komentar file SQL tersebut.

### Kenapa dua langkah setup itu tidak boleh dilewat

Aplikasi ini berjalan penuh di browser, jadi URL Supabase dan *anon key* di
`js/config.js` memang terbaca siapa pun — itu wajar dan bukan kebocoran (anon
key dirancang untuk publik). Konsekuensinya: **satu-satunya kunci pintu adalah
RLS di server**. Kalau `supabase_migration_auth.sql` belum dijalankan, atau
pendaftaran publik masih menyala, seluruh data santri terbuka untuk internet.

Verifikasi cepat — buka di jendela penyamaran, ganti `<ANON_KEY>` dengan nilai
`SB_KEY`. Keduanya harus tertutup:

```
<SB_URL>/rest/v1/students?select=nama&limit=1&apikey=<ANON_KEY>
  → harus "permission denied", BUKAN daftar nama santri
<SB_URL>/auth/v1/settings?apikey=<ANON_KEY>
  → harus memuat "disable_signup": true
```

`supabase_migration.sql` (reset penuh) kini **ikut memasang kebijakan
admin-only sejak awal**. Sebelumnya file itu memasang `anon_all … USING (true)`,
sehingga reset penuh diam-diam membuka kembali seluruh data ke publik walau
migrasi auth sudah pernah dijalankan.

### Data di perangkat & layar login

Salinan data untuk mode offline (`sipay_state` di localStorage) kini:

* hanya **ditulis** bila ada sesi admin,
* hanya **dipulihkan** bila ada sesi admin,
* dan **dihapus** saat logout maupun saat halaman dibuka tanpa sesi yang sah —
  bersama `sipay_akun` (email & HP admin). Branding madrasah (`sipay_profil`,
  `sipay_logo`) dipertahankan karena memang publik dan dipakai layar login.

Ini menutup jalur masuk tanpa password: dulu halaman yang dibuka tanpa login
tetap memulihkan cache dan menggambar seluruh dashboard di balik layar login —
sementara layar login sendiri hanyalah lapisan CSS yang bisa dihapus lewat menu
*Inspect*. Sesi yang tokennya sudah kadaluarsa juga tidak lagi dipertahankan
saat Supabase tak terjangkau, supaya token basi tidak bisa dipakai membuka cache
dalam keadaan offline. Sesi yang **masih berlaku** tetap boleh memakai cache,
jadi pemakaian saat internet putus tidak terganggu.

## Sinkronisasi Multi-Device

SiPay memakai Supabase sebagai satu-satunya sumber data — semua device (HP
bendahara, laptop TU, komputer kantor) membaca dan menulis ke database yang
sama. Yang dulu bermasalah adalah **kapan** data itu ditarik ulang: data hanya
dimuat **satu kali saat halaman dibuka**, sehingga tab yang dibiarkan terbuka
di device B tetap menampilkan kondisi lama walau device A sudah menginput — dan
penyimpanan berikutnya dari device B bisa **menimpa** hasil input device A.

Sekarang ada dua lapis pengaman.

### 1. Realtime (WebSocket) + polling sebagai jaring pengaman

**Jalur utama — `js/realtime.js`.** Satu channel Supabase Realtime mendengarkan
perubahan pada tabel `students`, `tagihan`, `transactions`, `kuitansi`, dan
`settings`. Begitu ada perubahan dari device mana pun, device lain menarik
ulang data — dalam pengujian **±0,4 detik**, tanpa refresh halaman.

> ⚠️ **Wajib dijalankan sekali:** `supabase_migration_realtime.sql` di Supabase
> Dashboard → SQL Editor. Tanpa itu tabel belum terdaftar di publication
> `supabase_realtime` dan tidak ada event yang mengalir. Ulangi juga setiap
> kali `supabase_migration.sql` (reset penuh) dijalankan.

Cek berhasil atau tidak lewat indikator di kanan atas:

| Tampilan | Artinya |
|----------|---------|
| 🟢 **Realtime** | WebSocket aktif — perubahan masuk seketika |
| 🟢 **Terhubung** | Realtime tidak tersedia — memakai polling berkala |
| 🔴 **Offline** | Server tidak terjangkau |

**Jalur cadangan — `js/sync.js`.** Polling tetap berjalan sebagai jaring
pengaman, hanya jedanya menyesuaikan:

| Kondisi | Jeda polling |
|---------|--------------|
| Realtime aktif | 2 menit |
| Realtime tidak aktif | 20 detik |
| Ada perubahan tertunda | 1,2 detik |

Ditambah pemicu langsung: tab kembali aktif (`visibilitychange`), jendela
di-fokus, koneksi pulih (`online`), tombol 🔄 di topbar, dan saat santri
dipilih di Input Pembayaran (`refreshStudent`).

Aplikasi **tidak rusak** bila Realtime gagal: CDN diblokir, WebSocket ditutup
jaringan sekolah, atau migrasi publication belum dijalankan — semuanya otomatis
jatuh kembali ke polling 20 detik.

**Yang dilewati tidak hilang.** Sinkron sengaja ditahan saat ada modal terbuka
atau saat proses panjang berjalan (import, promosi kelas —
`pauseAutoSync()` / `resumeAutoSync()`), dan form Input Pembayaran tidak
digambar ulang bila sudah ada centangnya. Setiap sinkron yang dilewati ditandai
"tertunda" dan otomatis dicoba lagi 1,2 detik kemudian. Bila data santri yang
sedang dikerjakan berubah di server, muncul peringatan
`🔄 Data santri ini berubah di device lain` alih-alih menghapus isian.

**Keamanan.** Realtime tunduk pada RLS yang sama (admin-only, `TO
authenticated`), jadi koneksi WebSocket memakai **access token admin**, bukan
anon key — hanya sesi admin yang login yang menerima event. Pustaka Supabase
dimuat dengan `persistSession: false` agar tidak mengganggu sesi yang dikelola
`config.js`; token diperbarui otomatis tiap kali sesi di-refresh.

### 2. Tulis-gabung (merge), bukan tulis-timpa

Penulisan tidak lagi mengirim hasil hitungan dari salinan lokal (yang bisa
usang), melainkan **membaca kondisi terbaru di server lalu menambahkan selisih**:

| Operasi | Fungsi | Cara kerja |
|---------|--------|------------|
| Bayar SPP | `commitSppPayment()` | gabungkan (union) bulan yang sudah lunas di server dengan bulan baru |
| Bayar item tetap | `addTagihanPaid(id, delta)` | `paid_amount` server **+ selisih**, bukan angka lokal |
| Hapus kuitansi / koreksi | `adjustSppPaidMonths()` | tambah/hapus bulan tertentu di atas kondisi server |
| Import, promosi kelas, ubah status massal | `saveStudentsBatch(touched)` | kirim **hanya santri yang disentuh**, bukan seluruh tabel |
| Profil / akun / logo | `saveSettings()` | tidak dikirim bila settings server belum sempat terbaca (cegah menimpa dengan nilai kosong) |

> `saveState()` (kirim seluruh `appState.students`) sengaja **tidak dipakai lagi**
> oleh alur mana pun karena berpotensi menimpa perubahan device lain.

**Efek nyata:** dua orang bisa menginput bersamaan di device berbeda. Bila
device A melunasi SPP September dan device B (yang datanya masih lama)
melunasi Oktober, hasil akhirnya **Sep + Okt keduanya tersimpan** — bukan yang
satu menghapus yang lain.

### Yang masih perlu diketahui

- Bila dua orang membayar **item yang sama** untuk santri yang sama dalam
  hitungan detik yang bersamaan, keduanya tetap tercatat sebagai dua kuitansi.
  Yang dicegah adalah **data hilang**, bukan input ganda yang disengaja.
- Indikator status dan jam "Tersinkron HH:MM" di topbar ikut diperbarui tiap
  kali sinkron berhasil.
- Realtime butuh WebSocket keluar ke `*.supabase.co`. Bila jaringan sekolah
  memblokirnya, indikator tetap "Terhubung" dan aplikasi memakai polling —
  datanya tetap benar, hanya tidak seketika.

## Santri Aktif vs Baris Database

Tabel `students` **tidak pernah menghapus baris**: santri yang lulus/pindah/
keluar hanya berubah `status_kelulusan`-nya, dan calon santri SPMB tinggal di
tabel yang sama dengan status `calon`. Jadi **jumlah baris ≠ jumlah santri
aktif**.

Konvensi di seluruh aplikasi: **`status_kelulusan` kosong = aktif**. Helper
bersamanya ada di `js/helpers.js`:

```js
isSantriAktif(s)   // true bila santri sedang belajar sekarang
santriAktif(list)  // saring daftar jadi santri aktif saja
```

Dashboard dulu memakai `appState.students.length` mentah dan melabelinya
"Santri Aktif" — jadi 108 santri aktif + 60 alumni + 20 calon + 14 pindah/keluar
tampil sebagai **202**. Sekarang yang disaring:

| Bagian | Perlakuan |
|--------|-----------|
| Kartu **Total Santri** | santri aktif saja; jumlah non-aktif ditulis di sub-label, rinciannya muncul saat kursor diarahkan ke kartu |
| Kartu **Total Tunggakan** | tunggakan santri aktif; tunggakan santri non-aktif ditampilkan terpisah agar tidak hilang dari pandangan |
| **Rekap Per Kelas** | santri aktif saja — alumni tidak lagi menumpuk di baris kelas 9 |
| **Bulan Aktif SPP** | pembandingnya santri aktif |
| **Rekap cetak / PDF** | santri aktif saja |
| Kartu **Total Terkumpul** | **tidak** disaring — pembayaran santri yang sudah tidak aktif tetap pemasukan yang nyata |

Untuk melihat baris non-aktifnya: **Data Siswa** → filter status.

## Periksa & Pulihkan Data (Pengaturan → 🩺)

Alat rekonsiliasi untuk **memulihkan pembayaran yang hilang** karena input dari
dua device saling menimpa (sebelum perbaikan sinkronisasi di atas).

**Kenapa masih bisa dipulihkan.** Tabel `kuitansi` bersifat *tambah-saja* —
tiap pembayaran menulis satu baris kuitansi dan baris itu tidak pernah ditimpa
oleh device lain. Yang dulu tertimpa hanyalah data **turunannya**:
`students.spp_paid_months`, `students.spp_history`, dan `tagihan.paid_amount`.
Jadi kuitansi berfungsi sebagai buku besar yang bisa dibaca ulang untuk mencari
pembayaran yang kuitansinya ada tapi tidak tercatat lunas.

**Cara pakai:** Pengaturan → 🩺 Periksa & Pulihkan Data → *Mulai Periksa*.
Pemeriksaan **hanya membaca**. Hasilnya ditampilkan per santri, lalu Anda pilih
mana yang mau diterapkan.

**Prinsip keamanan — hanya menambah, tidak pernah mengurangi.** Bug-nya
menyebabkan data hilang, bukan data palsu. Jadi pemulihan hanya menandai yang
belum tertandai: tidak ada bulan yang dibatalkan, tidak ada nominal yang
diturunkan. Alat ini tidak bisa merusak data yang sudah benar, dan aman
dijalankan berulang kali (idempoten).

Yang sudah ditangani dengan benar saat membaca buku besar:

| Kasus | Perlakuan |
|-------|-----------|
| Kuitansi Buku Induk (`BI-…`) | dilewati — murni arsip, bukan pembayaran TA berjalan |
| Kuitansi koreksi "batalkan" | efeknya dinetralkan, bulan tidak ikut ditandai lunas |
| Kuitansi koreksi "ubah nilai" | selisihnya dihitung dari kuitansi asal (`ref_no_kuitansi`) |
| `SPP Tunggakan TA 2024/2025` | TA-nya dibaca dari nama item → masuk `spp_history`, bukan TA berjalan |
| Santri baru bayar SPP di muka | tidak dilaporkan hilang — lihat catatan `ta_label` di bawah |

**Catatan penting soal `ta_label`.** Kolom `ta_label` pada kuitansi hanya
merekam isi *Profil Madrasah → Tahun Ajaran* **pada saat pembayaran disimpan** —
bukan tahun ajaran yang dibayar. Contoh nyata: calon santri kelas 7 TA 2026/2027
membayar SPP Juli–Oktober lebih awal, saat profil masih tertulis 2025/2026.
Kuitansinya ber-`ta_label` 2025/2026 padahal bulan yang dibayar milik 2026/2027.

Karena itu `ta_label` hanya dipakai sebagai **dugaan**, tidak pernah sebagai
dasar menyimpulkan data hilang. Hanya nama item (`SPP Tunggakan TA 2024/2025`)
yang dianggap sumber pasti. Bulan yang sudah tercatat lunas **di mana pun**
(tahun berjalan maupun riwayat TA mana saja) tidak akan dilaporkan sebagai
temuan.

**Yang tidak bisa dipulihkan** (tidak ada jejaknya di buku besar) — dilaporkan
sebagai peringatan, tidak diperbaiki otomatis:

- Perubahan identitas santri (nama/kelas/NISN/nominal SPP) yang tertimpa.
- Nominal tagihan (`tagihan.nominal`) yang tertimpa.
- Profil madrasah yang sempat terkosongkan.
- Pembayaran tunggakan TA lama untuk santri yang belum punya entri riwayat SPP
  tahun tersebut — memulihkannya berarti menebak nominal SPP tahun itu.
- Isian yang belum sempat disimpan sama sekali (browser ditutup di tengah form).

> ⚠️ Bagian **tagihan item** perlu diperiksa manual dulu dan tidak dicentang
> secara default. Bila Anda pernah memakai *Import Tunggakan*, nominal terbayar
> sebagian santri disetel langsung dari file (bukan dari kuitansi), sehingga
> selisih yang muncul bisa saja bukan data hilang.

## Batas 1000 Baris Supabase (paginasi)

Supabase membatasi jumlah baris per respons API — bawaannya **1000**
(Dashboard → Settings → API → *Max rows*). Batas ini **tidak memunculkan error
apa pun**, datanya hanya terpotong diam-diam.

Sebelumnya `loadStudents()`, `loadTagihan()`, dan `loadTransactions()` mengambil
data tanpa paginasi. Untuk madrasah dengan >1000 baris tagihan (mis. 300 santri
× 4 item = 1.200 baris) atau >1000 transaksi, sisanya **tidak ikut termuat** —
tagihan sebagian santri terlihat kosong dan tunggakannya salah hitung. Ini bisa
jadi penyebab lain dari gejala "data seperti tidak masuk".

Sekarang ketiganya memakai `sbAll()` yang mengambil per 1.000 baris sampai
habis, dengan urutan stabil (`created_at.asc,id.asc`) supaya tidak ada baris
yang terlewat atau terhitung dua kali.

## Urutan Load JS

File JS di-load secara berurutan (bukan ES modules). Urutan penting karena modul belakang bergantung pada variabel/fungsi dari modul sebelumnya:

1. `config.js` — harus pertama (state global, konstanta)
2. `database.js` — bergantung pada SB_URL, SB_KEY dari config
3. `tahun-ajaran.js` — bergantung pada database layer
4. `helpers.js` — utility & nav
5. Halaman-halaman (`dashboard`, `input`, `siswa`, dst.)
6. `auth.js`, `guest.js` — auth layer
7. `audit.js` — periksa & pulihkan data dari buku besar kuitansi
8. `realtime.js` — langganan WebSocket (butuh `SB_URL`, `SB_KEY`, `sbSession`)
9. `sync.js` — auto-sync lintas device (butuh `loadDataForTA`, `isLoggedIn`, `isRealtimeActive`)
10. `init.js` — harus terakhir (DOMContentLoaded)

## Beberapa Admin Bersamaan

**Migrasi database:** jalankan `supabase_migration_konkurensi.sql` (aman dijalankan
ulang). Isinya:

- **Nomor kuitansi unik.** Indeks unik pada `kuitansi.no_kuitansi`. Bila dua admin
  menyimpan di detik yang sama, yang kedua otomatis mendapat nomor berikutnya.
  Nomor kembar yang *sudah ada* dirapikan sekali: kuitansi tertua tetap, yang
  lebih baru diberi akhiran `B`, `C`, … (daftarnya tampil sebagai NOTICE).
- **Versi baris santri** (`students.versi_baris`, naik otomatis lewat trigger).
  Simpan pembayaran SPP hanya menulis bila santri itu tidak diubah perangkat lain
  sejak dibaca; bila diubah, aplikasi membaca ulang lalu mengulang.
- **`tambah_tagihan_paid(id, delta)`**: pembayaran tagihan ditambahkan dalam satu
  perintah database, bukan baca → tambah → tulis.

Tanpa migrasi ini aplikasi tetap jalan dengan perilaku lama (tanpa penjagaan).

## Tes

```
node tests/spp.test.js
```

Menguji logika uang SPP (angsuran, pelunasan, pembatalan, tunggakan TA lama,
keranjang → item kuitansi). Tanpa dependensi dan tanpa browser.

## Hanya Daftar Admin yang Bisa Mengakses Data

**Migrasi database:** jalankan `supabase_migration_admin.sql` (aman dijalankan ulang).

- Akses data kini dibatasi ke akun di tabel `admin_users`, bukan lagi ke *semua*
  akun yang bisa login. Akun hasil pendaftaran publik tidak mendapat akses walau
  toggle "Allow new users to sign up" lupa dimatikan (tetap sebaiknya dimatikan).
- Saat pertama dijalankan, semua akun yang sudah ada dimasukkan sebagai admin —
  periksa daftarnya di tab *Messages* dan hapus akun yang tidak dikenal.
- Tambah admin baru: buat user di Authentication → Users, lalu
  `INSERT INTO admin_users (user_id, email) SELECT id, email FROM auth.users WHERE email = '…';`
- Login dengan akun yang bukan admin ditolak dengan pesan *"Akun ini belum
  terdaftar sebagai admin SiPay"*.
- Menjalankan ulang `supabase_migration.sql` / `supabase_migration_auth.sql`
  mengembalikan aturan lama — jalankan lagi `supabase_migration_admin.sql` sesudahnya.
