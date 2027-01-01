# Modul Kejuaraan Renang Rajawali

Modul renang dibangun sebagai modul terpisah di repository Rajawali Event Organizer. Modul memakai Supabase project dan konfigurasi browser REO yang sama, tetapi tabel, halaman, dan kebijakan aksesnya memakai awalan \`swim_\` agar tidak mencampuri tabel event umum.

## Halaman

- \`renang-admin.html\` — Master Admin.
- \`renang-panitia.html\` — Panel operasional panitia berdasarkan penugasan.
- \`renang-publik.html\` — informasi kejuaraan, jadwal, peserta, hasil resmi, dan medali.
- \`renang.css\` — gaya responsif untuk halaman renang.
- \`sql/renang_schema.sql\` — migrasi tabel, trigger validasi, RLS, fungsi persetujuan/publikasi, dan public views.
- \`renang-admin.js\`, \`renang-panitia.js\`, \`renang-publik.js\` — logika halaman.

## Syarat sebelum dipakai

1. Website REO yang sudah ada harus tetap menggunakan \`supabase-config.js\` yang sekarang. Jangan mengganti project URL atau publishable/anon key hanya untuk memasang modul renang.
2. Pastikan akun Master Admin sudah terdaftar pada tabel \`public.organizer_admins\`.
3. Buat backup database sebelum menjalankan migrasi.
4. Periksa isi \`sql/renang_schema.sql\`, kemudian jalankan seluruh file melalui Supabase SQL Editor. Migrasi ini menambah objek \`swim_*\` dan public views. Migrasi tidak menghapus atau mengubah tabel event umum REO.
5. Akun panitia dibuat lebih dahulu melalui Supabase Authentication. Master Admin menugaskan akun dengan UUID pengguna yang tepat pada menu Panitia.

## Alur penggunaan awal

1. Buka \`renang-admin.html\`, masuk dengan akun Master Admin REO.
2. Buat kejuaraan. Isi nama, slug, tanggal, kolam 25 m atau 50 m, jumlah lintasan, dan **Tanggal Acuan Usia (KU)**.
3. Buat klub dan sekolah, kemudian data atlet. Kode atlet harus unik jika digunakan.
4. Buat KU sesuai regulasi kejuaraan. Sistem tidak menetapkan rentang usia baku.
5. Buat nomor perlombaan dan kaitkan nomor lomba ke sesi melalui menu Sesi & Jadwal.
6. Masukkan peserta satu per satu atau unduh template Excel dan lakukan import. Untuk import, satu baris berarti satu atlet pada satu nomor lomba.
7. Buat akun panitia di Supabase Authentication, lalu masukkan UUID dan centang hak akses yang sesuai.
8. Panitia masuk melalui \`renang-panitia.html\`. Menu yang muncul dibatasi sesuai hak akses.
9. Panitia membuat heat otomatis berdasarkan seed time atau membuat heat dan penempatan lintasan secara manual.
10. Panitia mencatat waktu satu per satu atau memasukkan CSV dari sistem timing yang dapat mengekspor format umum di bawah.
11. Hasil diverifikasi, disetujui, kemudian dipublikasikan oleh petugas dengan hak yang tepat.
12. Halaman \`renang-publik.html\` menampilkan hanya data yang telah diizinkan untuk publik.

## Aturan KU dan validasi

- Umur dihitung pada tanggal acuan usia yang disimpan pada kejuaraan.
- Setiap entri diperiksa di sisi database: kejuaraan, rentang KU, jenis kelamin KU, dan jenis kelamin nomor lomba.
- Nomor lomba harus memakai KU dari kejuaraan yang sama.
- Entri harus memakai atlet aktif.
- Lintasan tidak boleh melebihi jumlah lintasan kolam.
- Atlet/entri tidak boleh ditempatkan pada heat dari nomor lomba atau kejuaraan yang berbeda.
- Data lahir, kontak, catatan admin, dan identitas internal atlet tidak disediakan pada public views.

## Template Excel pendaftaran

Header kolom yang dipakai oleh import Excel:

| Kolom | Wajib | Keterangan |
|---|---|---|
| \`athlete_code\` | Ya | Kode unik atlet |
| \`full_name\` | Ya | Nama lengkap |
| \`sex\` | Ya | \`male\` / \`female\` atau Putra / Putri |
| \`birth_date\` | Ya | Tanggal lahir \`YYYY-MM-DD\` |
| \`club\` | Tidak | Nama klub yang sudah terdaftar |
| \`school\` | Tidak | Nama sekolah yang sudah terdaftar |
| \`event_code\` | Ya | Kode nomor lomba yang sudah dibuat |
| \`seed_time\` | Tidak | Catatan waktu awal dalam detik, contoh \`35.42\` |

Import melakukan preview terlebih dahulu. Data atlet yang sudah ada tidak ditimpa; data klub/sekolah hanya diisi jika belum ada dan data import cocok. Baris valid dapat diimpor, sedangkan baris yang salah ditampilkan alasannya. Import bersifat bertahap, bukan transaksi database tunggal; jika koneksi terputus, periksa batch dan entri sebelum mengulang.

## Format CSV timing elektronik umum

Header wajib:

\`event_code,round_type,heat_number,lane_number,time_seconds,status\`

Contoh:

\`KU-I-50-FS-P,prelim,1,4,35.42,valid\`

- \`round_type\`: \`prelim\`, \`final\`, \`timed_final\`, atau \`swim_off\`.
- \`time_seconds\`: detik desimal (misalnya \`35.42\`) atau format \`MM:SS.CC\`.
- \`status\`: \`valid\`, \`DNS\`, \`DNF\`, \`DSQ\`, \`SCR\`, atau \`EXH\`.
- Nomor, heat, dan lintasan wajib cocok dengan susunan yang sudah ada di sistem.
- Baris duplikat, heat/lintasan tidak dikenal, atau hasil yang sudah diverifikasi/disetujui ditolak pada preview.

Format ini adalah adapter CSV umum, bukan driver khusus merek perangkat timing. Cocokkan kolom ekspor perangkat dengan header di atas sebelum impor.

## Siklus hasil dan medali

- Petugas pencatat waktu hanya menulis waktu/status.
- Perubahan hasil yang sudah diverifikasi dikunci. Verifikator dapat membatalkan verifikasi dengan alasan sebelum koreksi dilakukan.
- Persetujuan hasil hanya dapat dilakukan setelah verifikasi. Pembatalan persetujuan memerlukan alasan.
- Hasil publik hanya berasal dari status valid yang sudah disetujui dan dipublikasikan.
- Publikasi dapat ditarik dan dipulihkan melalui tindakan publikasi ulang.
- Perhitungan medali dijalankan saat publikasi hasil dan hanya memakai babak \`final\` atau \`timed_final\`. Hasil seri memakai peringkat kompetisi (\`rank\`), sehingga medali dapat dibagi apabila terjadi seri.

## Akses dan keamanan

- Master Admin diverifikasi menggunakan sesi Supabase Auth dan keanggotaan \`organizer_admins\`.
- Panitia diverifikasi melalui \`swim_committee_members\` per kejuaraan.
- RLS membatasi data sesuai kewenangan.
- Panitia pencatat waktu tidak diberi izin langsung untuk menulis kolom verifikasi, persetujuan, atau publikasi.
- Public page membaca view aman, bukan tabel atlet langsung.
- Tidak ada service-role key di HTML atau JavaScript browser.

## Status implementasi dan batasan

Sudah disiapkan pada cabang kerja:

- Master Admin untuk kejuaraan, klub, sekolah, atlet, KU, nomor lomba, sesi, pengaitan sesi/nomor, pendaftaran manual, import Excel, dan penugasan panitia.
- Panel Panitia untuk pendaftaran atlet yang sudah ada, pembuatan heat otomatis/manual, penempatan lintasan manual, pencatatan waktu manual, import CSV timing umum, verifikasi, persetujuan, publikasi, dan penarikan publikasi.
- Pembentukan final otomatis dari hasil penyisihan yang lengkap, valid, terverifikasi, dan disetujui. Sistem menahan proses bila terjadi seri pada batas kelolosan.
- Halaman publik dan view data aman.
- Perhitungan medali dari hasil final/timed final yang dipublikasikan.

Belum diaktifkan atau belum termasuk tahap ini:

- Nomor estafet/regu relay. Kontrol estafet sengaja dinonaktifkan sampai struktur regu dan anggota relay ditetapkan.
- Driver/protokol khusus perangkat timing tertentu. Saat ini tersedia format CSV umum.
- Laporan cetak PDF/Excel, sertifikat, papan skor live, klasemen juara umum klub/sekolah, serta aturan medali khusus yang berbeda dari peringkat waktu.
- Pembentukan heat final untuk lebih dari satu heat final atau final multi-seri. Saat ini pembentukan final otomatis membuat satu heat sesuai kuota dan jumlah lintasan.
- Pendaftaran publik langsung oleh atlet. Alur yang digunakan adalah klub/sekolah mengumpulkan data lalu memasukkan melalui Master Admin/import.

## Pengujian wajib sebelum digabung ke branch utama

- Login Master Admin dan penolakan akun non-admin.
- Pembuatan kejuaraan 25 m dan 50 m, KU dengan tanggal acuan yang ditentukan, nomor lomba, dan sesi.
- Validasi usia/jenis kelamin di database, termasuk entri yang sengaja tidak sesuai.
- Import Excel: data valid, data ganda, kode atlet sama dengan identitas berbeda, event code tidak dikenal, dan koneksi terputus.
- Panitia dengan izin berbeda: akun tanpa izin, pencatat waktu, verifikator, approver, publisher, dan petugas heat.
- Heat otomatis pada jumlah peserta kurang, sama, dan lebih besar dari lane count; seed time kosong; heat manual; benturan nomor lintasan.
- Pencatatan manual dan import CSV: waktu valid, DNS/DNF/DSQ, baris ganda, heat/lintasan salah, serta hasil yang sudah dikunci.
- Final otomatis: hasil belum lengkap, hasil belum disetujui, kuota final, dan tie pada batas kelolosan.
- Publikasi, penarikan publikasi, ranking tie, dan perhitungan medali.
- Halaman publik tidak boleh memunculkan tanggal lahir, nomor kontak, catatan admin, atau identitas internal atlet.
- Pastikan semua fungsi REO lama tetap berjalan.

## Deployment

Kode pada branch fitur belum otomatis tampil di GitHub Pages yang memakai branch utama. Jangan gabungkan ke \`main\` dan jangan jalankan migrasi produksi sebelum pemeriksaan dan pengujian wajib di atas selesai. Setelah migrasi Supabase diterapkan dan pengujian lulus, perubahan dapat diajukan melalui Pull Request untuk ditinjau sebelum digabung.
