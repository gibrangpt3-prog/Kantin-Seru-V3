# KantinKita — prototipe web

Fitur: 8 tenant, pilih tenant sebelum memilih menu, pesanan masuk ke dashboard tenant terkait, suara pesanan baru di dashboard penjual, suara ketika pesanan siap diambil di sisi pembeli, status pesanan, verifikasi pengembalian alat makan, dan tepat 5 poin setelah pengembalian diverifikasi.

## Menjalankan
1. Instal Node.js LTS dari https://nodejs.org/
2. Ekstrak folder ini lalu buka terminal/CMD di folder `KantinKita_App`.
3. Jalankan `npm install`, kemudian `npm start`.
4. Buka `http://localhost:3000` untuk pembeli dan `http://localhost:3000/seller.html` untuk penjual.
5. Pada dashboard penjual, pilih tenant dan klik **Aktifkan suara notifikasi**. Browser perlu interaksi tersebut agar audio diizinkan.

## Nama tenant dan menu
Data awal memakai nama contoh Tenant 1–8 dan menu contoh. Pada pemakaian pertama, database `kantinkita.db` dibuat otomatis. Untuk mengubah seed tenant/menu sebelum penggunaan, edit bagian seed di `server.js`. Jika database sudah terisi, jangan hapus kecuali siap kehilangan data pesanan demo.

## Batas prototipe
- QRIS masih simulasi: tombol konfirmasi pembayaran hanya mengubah status, tidak memproses uang sungguhan. Integrasi pembayaran riil memerlukan penyedia pembayaran resmi.
- Suara berbunyi ketika halaman terkait terbuka, tersambung, dan browser mengizinkan audio. Notifikasi saat tab tertutup memerlukan PWA/push notification.
- QR pengembalian saja tidak membuktikan piring kembali. Petugas harus memverifikasi sebelum sistem memberi 5 poin.
- Belum ada autentikasi/otorisasi produksi. Sebelum penggunaan sungguhan, tambahkan login penjual, kontrol akses server, HTTPS, dan perlindungan data.
FITUR FOTO MENU PER TENANT

Ganti server.js, app.js, dan seller-dashboard.html di folder proyek.
Folder uploads sudah digunakan oleh server; jangan dihapus.
Penjual dapat memilih foto saat menambah menu dan mengganti foto saat mengedit menu.
Foto disimpan di uploads dengan nama acak; mahasiswa melihat foto dari data menu tenant.
Format: JPG, PNG, WebP. Maksimal 5 MB.
Backup kantin.db dan file lama sebelum mengganti.
Restart server dengan node server.js, lalu Ctrl+F5 di browser mahasiswa dan penjual.
