# Demo Wilayah — Peta Interaktif React + Leaflet

Contoh aplikasi peta sederhana untuk menampilkan data wilayah dari API sandbox.
Di sebelah kiri ada panel pencarian dan tombol-tombol, di sebelah kanan ada peta.
Semua permintaan ke API lewat proxy Vite, jadi API key hanya disimpan di file `.env` dan tidak dikirim ke browser.

## Cara menjalankan (kurang dari 5 menit)

1. Clone repo ini, lalu masuk ke folder project:

   ```bash
   cd demo-wilayah
   ```

2. Salin file contoh pengaturan:

   ```bash
   cp .env.example .env
   ```

3. Buka file `.env`, lalu isi `API_KEY` dengan API key sandbox dari mentor (minta lewat private chat).
   `SANDBOX_BASE_URL` sudah terisi alamat sandbox, jadi tidak perlu diubah.

   Contoh isi `.env`:

   ```dotenv
   SANDBOX_BASE_URL=https://sandbox-api.hispatial.id/v1
   API_KEY=isi_api_key_sandbox_di_sini
   ```

   Jangan pernah membagikan atau meng-commit file `.env`. File itu sudah otomatis diabaikan oleh git.

4. Pasang kebutuhan aplikasi dan jalankan:

   ```bash
   npm install
   npm run dev
   ```

5. Buka `http://localhost:5173` di browser.

   Kalau kamu bekerja lewat SSH atau VS Code Remote, arahkan/forward port `5173` dulu ke komputer kamu (di VS Code: panel **Ports** → Forward a Port → `5173`), lalu buka `http://localhost:5173`.

Perintah lain:

```bash
npm run build    # cek tipe dan buat versi production
npm run lint     # cek kode dengan oxlint
npm run preview  # lihat hasil build
```

## Yang bisa dicoba di aplikasi

Data sandbox saat ini adalah **data contoh buatan** (bukan wilayah Indonesia asli) yang letaknya di sekitar lintang 0–1, bujur 0–2. Peta sudah diarahkan ke area itu.

1. **Klik peta** di area tengah (misalnya sekitar `lat 0.5, lng 0.5`).
   Akan muncul titik merah, nama wilayah dari provinsi sampai desa/kelurahan, dan angka elevasi.
2. **Tombol “Uji titik di luar cakupan / laut”**.
   Menunjukkan pesan yang jelas saat titik berada di luar area data.
3. **Kotak pencarian**.
   Ketik minimal 3 huruf, misalnya `Barat`, lalu tunggu sebentar. Klik salah satu hasil untuk menggambar batas wilayahnya di peta. Coba juga `Desa Tanpa Batas` untuk melihat wilayah yang tidak punya batas.
4. **Dropdown bertingkat**.
   Pilih provinsi, lalu kabupaten/kota, lalu kecamatan. Batas wilayah yang dipilih langsung digambar di peta.
5. **POI sekitar**.
   Pilih radius (maksimal 5.000 m) dan kategori, lalu klik **Cari POI sekitar**. Titik-titik POI akan muncul di peta.
6. **Mode uji**.
   Ganti ke `Simulasi 401` atau `Simulasi 429` untuk melihat tampilan pesan error saat API key salah atau kena batas permintaan. Kembalikan ke `Normal` untuk memakai sandbox lagi.
7. **Info di peta**.
   Di pojok kanan atas peta ada informasi mode, rate limit, versi data, dan nomor permintaan. Di pojok peta juga ada atribusi data.

## Penting: sandbox berbeda dengan kontrak v1

Waktu dicoba, alamat-alamat di kontrak v1 seperti `/meta/datasets`, `/reverse`, `/wilayah`, `/poi/nearby`, dan `/elevation` tidak ada di sandbox (membalas 404).
Ternyata sandbox menjalankan versi lain (v0.3.0) yang alamatnya berbeda. Aplikasi ini menyesuaikan diri memakai alamat yang benar-benar tersedia:

| Kebutuhan | Alamat yang dipakai | Keterangan |
| --- | --- | --- |
| Cari wilayah | `/v1/search` | minimal 3 huruf, jeda pencarian 350 ms |
| Dropdown wilayah | `/v1/regions` | urutan: provinsi → kabupaten/kota → kecamatan |
| Wilayah dari klik peta | `/v1/locate` | sandbox memakai `lon`, bukan `lng` |
| Batas wilayah | `/v1/regions/{kode}/boundary` | menggantikan `/wilayah/{kode}?include=geometry` |
| Info dataset | `/v1/releases` | menggantikan `/meta/datasets` |
| Elevasi | `/v1/elevation` lalu data mock | endpoint belum ada di sandbox |
| POI sekitar | `/v1/poi/nearby` lalu data mock | endpoint belum ada di sandbox |

Semua perbedaan ini dicatat lebih lengkap di file [`FEEDBACK.md`](./FEEDBACK.md).

## Bagian mana yang memakai data asli dan data mock?

- **Data asli dari sandbox:** daftar wilayah, pencarian wilayah, wilayah hasil klik peta, batas wilayah, dan info dataset. (Isinya tetap data contoh sintetis dari sandbox.)
- **Data mock lokal:** elevasi dan POI sekitar, karena endpoint-nya belum tersedia di sandbox. Hasilnya diberi tanda **Mock lokal** dan catatannya di layar.
- **Mode uji 401 / 429:** hanya simulasi untuk mencoba pesan error, bukan memanggil API sungguhan.

## Anggapan tentang bentuk response

Kontrak belum menjelaskan bentuk response secara rinci, jadi aplikasi dibuat bisa menyesuaikan beberapa kemungkinan:

- **Daftar wilayah:** dianggap berisi daftar wilayah dengan kode, nama, dan level. Nama field dari sandbox (`code`, `name`, `level` angka) maupun dari kontrak (`kode`, `nama`) sama-sama bisa dibaca.
- **Pencarian:** dianggap mengembalikan daftar wilayah yang cocok.
- **Wilayah hasil klik:** sandbox mengirim susunan wilayah dari negara sampai desa/kelurahan. Titik di luar cakupan ditangani baik saat API membalas `200` dengan data kosong maupun `404 outside_coverage`.
- **Batas wilayah:** dianggap berupa data peta GeoJSON. Kalau wilayah tidak punya batas, aplikasi menampilkan pesan biasa, bukan error yang membingungkan.
- **POI dan elevasi:** kalau nanti endpoint-nya sudah ada, aplikasi mencoba membaca beberapa nama field yang umum. Kalau endpoint masih 404, aplikasi memakai data mock yang selalu sama untuk titik yang sama.
- **Info dataset:** diambil dari `/releases`; kalau tidak ada, aplikasi mencoba `/meta/datasets`.
- **Atribusi:** dibaca dari `attribution` di response utama atau di dalam `meta`.
- **Rate limit:** dibaca dari header `X-RateLimit-*` kalau dikirim server. Karena sandbox sekarang tidak mengirimnya, layar menulis “tidak tersedia”.

## Isi folder penting

```
src/
  App.tsx                  panel kiri, tombol, pencarian, dropdown, status
  components/MapView.tsx   peta Leaflet, batas wilayah, titik, atribusi
  lib/api.ts               pemanggil API, penyesuai data, data mock, pesan error
  lib/types.ts             daftar tipe data
vite.config.ts             proxy /api ke sandbox + API key di sisi server
README.md                  panduan ini
FEEDBACK.md                catatan temuan selama mencoba API
```

## Catatan untuk production

Proxy di Vite hanya untuk saat pengembangan. Kalau aplikasi dipakai sungguhan, buat proxy serupa di server/backend sendiri supaya API key tetap aman dan tidak terlihat di browser.
