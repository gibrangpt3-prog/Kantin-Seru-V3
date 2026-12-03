# Paket pembaruan kode KantinHarmoni

Paket ini berisi pembaruan kode, bukan database. Jangan mengganti atau menghapus `kantin.db` milik proyek yang sedang digunakan.

## Isi
- `server.js` — nama tenant seed diperbarui dan endpoint daftar tenant hanya menampilkan ID 1–8; ditambahkan endpoint pendaftaran mahasiswa dengan NIM, nama, dan password.
- `public/index.html` + `public/app.js` — formulir pendaftaran mahasiswa dinamis, tombol Google dihapus, pencarian header dihapus, foto profil header mengikuti profil, menu Keluar dihapus.
- `public/professional-ui.css` — tata letak header disesuaikan.
- `public/seller-dashboard.html` — logo POLTEKNAKER memakai `/images/logo-polteknaker.jpg`; tombol Perbarui Data Dashboard menjalankan refresh data pesanan dan menu.
- `buat-akun-penjual.js` — membuat akun penjual tenant yang belum memiliki akun, tanpa mengubah akun yang sudah ada.

## Cara memasang
1. Tutup server dengan `Ctrl + C`.
2. Backup folder proyek dan `kantin.db`.
3. Salin `server.js` ke folder utama proyek.
4. Salin isi folder `public` ke folder `public` proyek, timpa file yang sama.
5. Jangan hapus folder `public/images/tenants`, `public/sounds`, atau `uploads` yang sudah ada.
6. Letakkan logo resmi POLTEKNAKER bernama `logo-polteknaker.jpg` di `public/images/`.
7. Pastikan logo tenant tersedia dengan nama `tenant-1.png` sampai `tenant-8.png` di `public/images/tenants/`.
8. Jalankan `node server.js`.
9. Untuk membuat akun tenant yang belum ada, buka terminal kedua di folder utama proyek dan jalankan `node buat-akun-penjual.js`. Skrip akan meminta password untuk setiap tenant yang belum memiliki akun. Akun tenant yang sudah ada tidak diubah.

## Username akun penjual
- Tenant 1 MAMASYP: akun lama tetap dipertahankan (database yang dikirim memakai username `penjual1`).
- Tenant 2 DIAMOND SNACK AND FOOD: `diamond`
- Tenant 3 KEDAI OMAHKU: `omahku`
- Tenant 4 KOPERASI MAHASISWA: `koperasi`
- Tenant 5 WARENG CHIBI: `chibi`
- Tenant 6 WARKOP XELERAKU: `xeleraku`
- Tenant 7 KANTIN BU FITRI: `bufitri`
- Tenant 8 WARGA: `warga`

Password tenant 2–8 ditentukan saat menjalankan skrip, disimpan dalam bentuk hash bcrypt, dan tidak ditulis di dalam source code.

## Catatan database
Database yang dikirim berisi tenant utama ID 1–8 dan data placeholder duplikat ID 441–448. Paket ini tidak menghapus data tersebut. Endpoint `/api/tenants` hanya menampilkan tenant aktif ID 1–8. Pemeriksaan isi database menunjukkan menu dan pesanan yang ada saat ini terkait dengan tenant ID 1, bukan ID duplikat.
