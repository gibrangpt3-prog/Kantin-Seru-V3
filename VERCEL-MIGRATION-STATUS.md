# KantinHijau — Persiapan Migrasi Vercel

## Fondasi migrasi yang sudah disiapkan
- [x] Salinan kerja terpisah dari proyek asli.
- [x] Konfigurasi koneksi PostgreSQL menggunakan `pg` dan Supabase Transaction Pooler.
- [x] Helper transaksi PostgreSQL (`BEGIN` / `COMMIT` / `ROLLBACK`).
- [x] Konfigurasi session store PostgreSQL menggunakan `connect-pg-simple`.
- [x] Helper Supabase Storage untuk upload dan hapus gambar.
- [x] Contoh pemeriksaan koneksi database.
- [x] Dependensi PostgreSQL dan Supabase dicantumkan pada `package.json`.

## Belum siap deploy
Backend utama `server.js` masih memakai API sinkron `better-sqlite3`. Seluruh route dan transaksi harus diubah menjadi asynchronous PostgreSQL sebelum helper di atas diintegrasikan. Upload multer juga masih memakai disk storage. Belum ada entry point Vercel aktif.

## Larangan sementara
- Jangan deploy ke Vercel dulu.
- Jangan menjalankan ulang SQL migrasi data.
- Jangan menghapus atau mengubah tabel/data Supabase.
- Jangan commit `.env`, database password, atau `SUPABASE_SERVICE_ROLE_KEY`.
- Jangan hapus SQLite dari proyek sebelum seluruh route selesai dimigrasikan dan diuji.
