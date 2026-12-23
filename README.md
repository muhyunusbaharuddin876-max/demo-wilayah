# Demo Wilayah — Peta Interaktif React + Leaflet

Aplikasi contoh untuk memakai **HI Spatial Geo API**. Klik peta untuk melihat titik itu masuk desa, kecamatan, kabupaten/kota, dan provinsi mana. Cari nama wilayah untuk menggambar batasnya di peta.

Semua permintaan ke API lewat proxy Vite. API key disimpan di `.env` dan tidak pernah dikirim ke browser.

## Cara menjalankan

Yang perlu disiapkan:

- Node.js versi LTS (20/22 atau lebih baru) dan npm
- API key dari dashboard HI Spatial

Langkahnya:

1. Masuk ke folder project:

   ```bash
   cd demo-wilayah
   ```

2. Salin file contoh environment:

   ```bash
   cp .env.example .env
   ```

3. Buka `.env`, lalu isi API key:

   ```dotenv
   SANDBOX_BASE_URL=https://sandbox-api.hispatial.id/v1
   API_KEY=isi_api_key_di_sini
   ```

   API key dibuat di dashboard HI Spatial setelah daftar dan verifikasi email. Key hanya ditampilkan sekali, jadi langsung simpan. Jangan pernah commit file `.env`.

4. Pasang dependency:

   ```bash
   npm install
   ```

5. Jalankan aplikasi:

   ```bash
   npm run dev
   ```

6. Buka alamat yang muncul di terminal, biasanya:

   ```text
   http://localhost:5173
   ```

Untuk menghentikan server, tekan `Ctrl+C`.

Kalau mengakses lewat SSH atau VS Code Remote, forward port `5173` dulu, lalu buka `http://localhost:5173`.

Kalau mengubah `.env`, restart `npm run dev` supaya perubahan terbaca.

Perintah lain:

```bash
npm run build    # cek tipe dan buat versi production
npm run preview  # lihat hasil build
npm run lint     # cek kode
```

## Endpoint yang dipakai

Browser memanggil `/api/...`, lalu proxy Vite meneruskan ke Geo API dengan header `X-API-Key`. Jadi request langsung ke Geo API tidak pernah dibuat oleh browser.

| Kebutuhan | Endpoint | Keterangan |
| --- | --- | --- |
| Tahu wilayah dari satu titik | `GET /v1/locate?lat=...&lon=...&release=...` | Dipakai saat klik peta. Mengembalikan hierarki, `matched_level`, dan `boundary_status` |
| Cari wilayah berdasarkan nama | `GET /v1/search?q=...&level=...&limit=...&release=...` | Minimal 3 huruf |
| Daftar wilayah untuk dropdown | `GET /v1/regions?level=...&parent=...&page=...&limit=...&release=...` | Provinsi → kabupaten/kota → kecamatan |
| Batas satu wilayah | `GET /v1/regions/{code}/boundary?detail=full&release=...` | Dipakai setelah wilayah dipilih |
| Batas anak-anak wilayah | `GET /v1/boundaries?parent=...&level=...&page=...&limit=...&detail=full&release=...` | Fitur nilai tambah, memakai pagination |
| Info rilis dan lisensi | `GET /v1/releases` | Mengambil rilis aktif, atribusi, dan disclaimer |

Catatan penting:

- Kontrak menyediakan parameter `release`. Aplikasi ini memakai rilis aktif dari server dan menampilkan `meta.release`; untuk penyimpanan jangka panjang, sertakan `release` secara eksplisit supaya kode tidak tercampur antar-rilis.
- Cek `has_boundary` dulu. Kalau `false`, jangan minta polygon.
- `page` dimulai dari 1. Jumlah halaman dihitung dari `pagination.total / pagination.limit`.
- `/v1/regions` hanya berisi daftar wilayah, bukan polygon. Polygon diambil dari endpoint boundary.

## Yang bisa dicoba

Data sandbox saat ini memakai rilis **2027.Q1**, berisi data wilayah Indonesia. Peta sudah diarahkan ke Indonesia.

### Tiga titik uji

| Titik | Koordinat | Hasil yang diharapkan |
| --- | --- | --- |
| Monas, Jakarta | `-6.1754, 106.8272` | `matched_level: 4`; hierarki Indonesia → DKI Jakarta → Jakarta Pusat → Gambir → Gambir; status batas `indicative` |
| Bandung | `-6.9175, 107.6191` | `matched_level: 4`; hierarki Indonesia → Jawa Barat → Kota Bandung → Sumur Bandung → Kebon Pisang; status batas `indicative` |
| Laut / luar cakupan | `0, 0` | Pesan `outside_coverage`: titik berada di luar cakupan data |

Cara mencoba:

1. Klik peta di sekitar Monas atau Bandung. Panel kiri akan menampilkan hierarki wilayah dan status batasnya.
2. Klik tombol **Uji titik di luar cakupan / laut** untuk melihat pesan `outside_coverage`.
3. Untuk wilayah tanpa polygon, cari `adu`, lalu pilih hasil **Kecamatan adu** (`12.04.35`). Aplikasi akan menampilkan catatan bahwa wilayah itu tidak punya polygon dan tidak memanggil endpoint boundary.

### Pencarian dan batas wilayah

Ketik minimal 3 huruf di kotak pencarian, misalnya `Gambir`, `Bandung`, atau `adu`. Saat salah satu hasil dipilih, aplikasi memanggil `/regions/{code}/boundary`, menggambar polygon, dan melakukan zoom ke wilayah tersebut.

Kalau wilayah yang dipilih tidak punya polygon, aplikasi menampilkan pesan yang jelas dan tidak meminta boundary.

### Batas anak wilayah dan pagination

Pilih provinsi, kabupaten/kota, atau kecamatan dari dropdown. Setelah wilayah terpilih, bagian **Batas anak wilayah (/boundaries)** bisa dipakai untuk:

- memuat batas semua anak wilayah,
- memilih jumlah per halaman (5/10/25/50),
- berpindah halaman dengan tombol **Sebelumnya** dan **Berikutnya**,
- melihat total anak, jumlah `without_boundary`, dan rilis data.

### Atribusi dan disclaimer

Atribusi dan disclaimer tampil di peta (pojok kiri bawah) dan juga di panel hasil. Datanya diambil dari `meta.attribution` dan `meta.disclaimer` pada response API.

## Keamanan: mengapa memakai proxy?

Browser tidak boleh memanggil Geo API secara langsung karena:

1. **API key bisa dicuri.** Kalau key ditulis di kode frontend, siapa pun bisa membukanya lewat DevTools atau bundle JavaScript.
2. **Key terikat kuota.** Key yang bocor bisa dipakai orang lain sampai kuota 30 request/menit dan 5.000 request/bulan habis.
3. **CORS.** Browser membatasi request lintas origin. Proxy membuat request menjadi same-origin ke `/api`.
4. **Kontrol terpusat.** Header `X-API-Key`, rotasi key, logging, dan rate limiting dilakukan di server, bukan di browser.

Karena itu:

- Browser hanya memanggil `/api/...`.
- `vite.config.ts` meneruskan request ke `SANDBOX_BASE_URL` dan menambahkan header `X-API-Key` di sisi server.
- API key hanya ada di `.env` atau variabel lingkungan.
- `.env` sudah di-ignore oleh git dan tidak boleh di-commit.

Untuk production, proxy Vite tidak cukup. `npm run preview` hanya untuk pengecekan lokal. Kalau aplikasi dipakai sungguhan, buat backend/proxy sendiri yang menyimpan key dan meneruskan request ke Geo API.

## Penanganan error dan kuota

| Kode error | Arti | Tindakan di aplikasi |
| --- | --- | --- |
| `outside_coverage` | Titik berada di luar cakupan data/rilis | Menampilkan pesan bahwa titik di luar cakupan dan meminta pengguna memilih titik lain |
| `boundary_unavailable` | Wilayah ada, tetapi tidak punya polygon pada rilis itu | Menampilkan catatan “tanpa polygon”; aplikasi juga mengecek `has_boundary` sebelum meminta boundary |
| `not_found` | Kode/resource tidak ada di rilis tersebut | Menampilkan pesan tidak ditemukan |
| `invalid_params` | Parameter request tidak valid | Menampilkan pesan dari server |
| `release_unavailable` | Rilis yang diminta tidak tersedia | Menampilkan pesan rilis tidak tersedia |
| `response_too_large` | Permintaan boundary terlalu besar | Menyarankan mengecilkan jumlah data per halaman |
| `rate_limited` / HTTP 429 | Batas permintaan tercapai | Membaca `Retry-After` dan menampilkan saran waktu tunggu |

Batas API:

- 30 request per menit
- 5.000 request per bulan

Sandbox saat ini tidak selalu mengirim header `X-RateLimit-*`, jadi sisa kuota bisa tampil “tidak tersedia”. Kalau header tersedia, aplikasi menampilkannya. Untuk pengembangan, jangan melakukan request berulang tanpa jeda.

## Pagination

### `/regions`

Endpoint ini menerima `page` dan `limit`, lalu mengembalikan:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 100,
    "total": 38
  }
}
```

Jumlah halaman dihitung dengan:

```text
totalHalaman = Math.ceil(pagination.total / pagination.limit)
```

Dropdown di aplikasi ini memakai `limit` besar karena jumlah provinsi, kabupaten/kota, dan kecamatan per induk relatif kecil. Untuk desa/kelurahan yang jumlahnya puluhan ribu, gunakan `/search` atau pagination.

### `/boundaries`

Endpoint ini mengembalikan `pagination` dengan tambahan `without_boundary`:

```json
{
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 8,
    "without_boundary": 2
  }
}
```

`total` adalah jumlah fitur yang punya polygon, sedangkan `without_boundary` adalah jumlah anak wilayah yang tidak punya polygon. Perhitungan halaman tetap memakai `total`.

## Data, atribusi, dan disclaimer

Rilis aktif saat ini adalah **2027.Q1**. Data kode dan nama wilayah berasal dari `cahyadsn/wilayah`, sedangkan polygon berasal dari `cahyadsn/wilayah_boundaries` (keduanya MIT). Polygon bersifat indikatif, bukan acuan hukum resmi.

Atribusi dan disclaimer dari API ditampilkan di peta dan di panel hasil. Setiap data wilayah sebaiknya dibaca bersama `meta.release` agar kode tidak tercampur antar-rilis.

Fitur elevasi dan POI di aplikasi ini adalah tambahan demo. Endpoint-nya tidak termasuk kontrak `/openapi.json`, jadi aplikasi langsung memakai data mock lokal tanpa melakukan request ke endpoint tersebut. Fitur wajib tidak bergantung pada dua fitur tambahan ini.

## Struktur folder

```text
src/
  App.tsx                  panel kiri, pencarian, dropdown, status, error
  components/MapView.tsx   peta Leaflet, klik, boundary, zoom, atribusi
  lib/api.ts               pemanggil API, parsing response, pesan error
  lib/types.ts             tipe data response
vite.config.ts             proxy /api ke Geo API + header X-API-Key
.env.example               contoh konfigurasi environment
README.md                  panduan ini
```

## Pertanyaan pemahaman

### 1. Apa beda `/locate`, `/search`, dan `/regions`?

`/locate` dipakai saat kita punya titik dan ingin tahu titik itu berada di wilayah mana. `/search` dipakai saat kita punya nama dan ingin mencari wilayah yang namanya cocok. `/regions` dipakai untuk mengambil daftar wilayah, misalnya untuk mengisi dropdown provinsi, kabupaten/kota, dan kecamatan.

Singkatnya:

- `/locate` = dari titik ke wilayah.
- `/search` = dari nama ke wilayah.
- `/regions` = daftar wilayah.

### 2. Mengapa `code` harus selalu dibaca bersama versi rilis?

Karena `code` hanya unik di dalam satu rilis data. Antar-rilis, kode, nama, dan batas wilayah bisa berubah. Kode yang sama belum tentu merujuk ke wilayah yang sama di rilis lain. Karena itu, simpan dan tampilkan `code` bersama `release`, kirim `release` saat request, dan cocokkan dengan `meta.release` dari response.

### 3. Mengapa `/locate` bisa berhenti di `matched_level: 3`?

Karena API hanya bisa memastikan titik itu sampai tingkat kecamatan. Desa/kelurahan mungkin tidak punya polygon pada rilis tersebut, atau titiknya tidak berada di dalam polygon desa mana pun. API tidak menebak desa. `matched_level: 3` bukan error, tetapi informasi bahwa hasil terdalam yang bisa dipastikan adalah kecamatan.

### 4. Apa beda `boundary_unavailable`, `outside_coverage`, dan `not_found`?

- `boundary_unavailable`: wilayahnya ada, tetapi polygon batasnya tidak tersedia pada rilis itu.
- `outside_coverage`: titik berada di luar cakupan data, misalnya di laut atau di luar wilayah yang dicakup rilis.
- `not_found`: kode atau wilayah yang diminta tidak ada di rilis tersebut.

Ketiganya bisa memakai HTTP 404. Bedanya dilihat dari `error.code`, bukan dari status HTTP.

## Tangkapan layar

Tambahkan hasil tangkapan layar ke folder `docs/screenshots/`, lalu tampilkan di bagian ini. Contoh nama file:

- `locate.png` — klik peta dan hierarki wilayah
- `search-boundary.png` — pencarian dan batas wilayah
- `outside-coverage.png` — pesan titik di luar cakupan
- `child-boundaries.png` — batas anak wilayah dan pagination

Contoh menampilkannya:

```md
![Klik peta dan hierarki wilayah](docs/screenshots/locate.png)
![Pencarian dan batas wilayah](docs/screenshots/search-boundary.png)
```

## Catatan untuk production

Proxy di Vite hanya untuk pengembangan dan pengecekan lokal. Untuk production:

- simpan API key di server,
- buat endpoint proxy sendiri,
- tambahkan rate limiting dan logging,
- jangan pernah mengirim API key ke browser.
