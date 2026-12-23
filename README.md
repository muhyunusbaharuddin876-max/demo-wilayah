# Demo Wilayah — Peta Interaktif React + Leaflet

Aplikasi contoh untuk memakai API **HI Spatial Geo API**. Klik peta untuk melihat titik itu masuk desa, kecamatan, kabupaten/kota, dan provinsi mana. Cari nama wilayah untuk menggambar batasnya di peta.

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

Catatan:

- `code` hanya unik di dalam satu `release`. Aplikasi membaca `meta.release` dari response dan menampilkannya; untuk penyimpanan jangka panjang, simpan `code` bersama `release`.
- Cek `has_boundary` dulu. Kalau `false`, jangan minta polygon.
- `page` dimulai dari 1. Jumlah halaman dihitung dari `pagination.total / pagination.limit`.
- `/v1/regions` hanya berisi daftar wilayah, bukan polygon. Polygon diambil dari endpoint boundary.

## Yang bisa dicoba

Data sandbox saat ini memakai rilis **2027.Q1**, berisi data wilayah Indonesia.

| Titik | Koordinat | Hasil yang diharapkan |
| --- | --- | --- |
| Monas, Jakarta | `-6.1754, 106.8272` | `matched_level: 4`; hierarki Indonesia → DKI Jakarta → Jakarta Pusat → Gambir → Gambir; status batas `indicative` |
| Bandung | `-6.9175, 107.6191` | `matched_level: 4`; hierarki Indonesia → Jawa Barat → Kota Bandung → Sumur Bandung → Kebon Pisang; status batas `indicative` |
| Laut / luar cakupan | `0, 0` | Pesan `outside_coverage`: titik berada di luar cakupan data |

Cara mencoba:

1. Klik peta di sekitar Monas atau Bandung. Panel kiri menampilkan hierarki wilayah dan status batasnya.
2. Klik tombol **Uji titik di luar cakupan / laut** untuk melihat pesan `outside_coverage`.
3. Cari `adu`, lalu pilih hasil **Kecamatan adu** (`12.04.35`) untuk melihat wilayah yang tidak punya polygon. Aplikasi menampilkan catatan dan tidak memanggil endpoint boundary.
4. Ketik minimal 3 huruf di kotak pencarian (`Gambir`, `Bandung`, `adu`) untuk mencari nama wilayah dan menggambar batasnya.
5. Pilih provinsi, kabupaten/kota, lalu kecamatan dari dropdown untuk memuat **batas anak wilayah** dengan tombol **Sebelumnya** / **Berikutnya**.

## Pagination

`/regions` dan `/boundaries` memakai pola yang sama (`page`, `limit`, `total`), dengan satu perbedaan di `/boundaries`:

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

- `total` = jumlah fitur yang punya polygon.
- `without_boundary` = jumlah anak wilayah yang tidak punya polygon.
- Perhitungan halaman tetap memakai `total`, bukan `total + without_boundary`.

```text
totalHalaman = Math.ceil(pagination.total / pagination.limit)
```

Dropdown memakai `limit` besar (100–200) karena jumlah provinsi, kabupaten/kota, dan kecamatan per induk relatif kecil. Untuk desa/kelurahan yang jumlahnya puluhan ribu, gunakan `/search` atau pagination.

## Keamanan: mengapa memakai proxy?

Browser tidak boleh memanggil Geo API secara langsung karena:

1. **API key bisa dicuri.** Kalau key ditulis di kode frontend, siapa pun bisa membukanya lewat DevTools atau bundle JavaScript.
2. **Key terikat kuota.** Key yang bocor bisa dipakai orang lain sampai kuota habis.
3. **CORS.** Proxy membuat request menjadi same-origin ke `/api`.
4. **Kontrol terpusat.** Header `X-API-Key`, rotasi key, dan logging dilakukan di server.

Karena itu browser hanya memanggil `/api/...`, `vite.config.ts` menambahkan `X-API-Key` di sisi server, dan `.env` sudah di-ignore oleh git.

Untuk production, proxy Vite tidak cukup. Buat backend/proxy sendiri yang menyimpan key dan meneruskan request ke Geo API.

## Penanganan error dan kuota

| Kode error | Arti | Tindakan di aplikasi |
| --- | --- | --- |
| `outside_coverage` | Titik di luar cakupan data/rilis | Menampilkan pesan agar memilih titik lain |
| `boundary_unavailable` | Wilayah ada, polygon tidak tersedia | Menampilkan catatan “tanpa polygon” |
| `not_found` | Kode/resource tidak ada di rilis itu | Menampilkan pesan tidak ditemukan |
| `invalid_params` | Parameter tidak valid | Menampilkan pesan dari server |
| `release_unavailable` | Rilis tidak tersedia | Menampilkan pesan rilis tidak tersedia |
| `response_too_large` | Permintaan boundary terlalu besar | Menyarankan mengecilkan `limit` |
| `rate_limited` / HTTP 429 | Batas permintaan tercapai | Membaca `Retry-After` dan menampilkan saran waktu tunggu |

Batas API: 30 request per menit dan 5.000 request per bulan. Sandbox tidak selalu mengirim header `X-RateLimit-*`, jadi sisa kuota bisa tampil “tidak tersedia”.

## Atribusi dan disclaimer

Atribusi dan disclaimer dari `meta.attribution` dan `meta.disclaimer` ditampilkan di peta (pojok kiri bawah) dan di panel hasil. Data kode dan nama wilayah berasal dari `cahyadsn/wilayah`, polygon dari `cahyadsn/wilayah_boundaries` (keduanya MIT). Polygon bersifat indikatif, bukan acuan hukum resmi.

## Tangkapan layar

### 1. Klik peta: hierarki wilayah (`/locate`)

![Klik peta dan hierarki wilayah](docs/screenshots/locate.png)

Klik di Sulawesi Selatan menghasilkan hierarki Indonesia → Sulawesi Selatan → Kabupaten Enrekang → Kecamatan Maiwa → Desa Puncak Harapan, dengan `matched_level: 4`, status batas `indicative`, dan rilis `2027.Q1`. Atribusi dan disclaimer tampil di peta dan panel.

### 2. Pencarian dan batas wilayah

![Pencarian dan batas wilayah](docs/screenshots/search-boundary.png)

Pencarian kata kunci `Sulawesi` mengembalikan daftar wilayah; memilih **Sulawesi Selatan** memanggil `/regions/73/boundary` lalu menggambar polygon dan melakukan zoom ke wilayah tersebut.

### 3. Titik di luar cakupan (`outside_coverage`)

![Pesan titik di luar cakupan](docs/screenshots/outside-coverage.png)

Klik di laut menampilkan pesan `outside_coverage`: titik berada di luar cakupan data rilis yang dipakai. Kode error, penjelasan, dan rilis ditampilkan di panel.

### 4. Batas anak wilayah dan pagination (`/boundaries`)

![Batas anak wilayah halaman 1](docs/screenshots/child-boundaries1.png)

![Batas anak wilayah halaman 2](docs/screenshots/child-boundaries2.png)

![Batas anak wilayah halaman 3](docs/screenshots/child-boundaries3.png)

Memuat batas anak wilayah Provinsi Sulawesi Selatan: `Halaman 1 dari 3`, `Total anak 24`, `Tanpa polygon 0`, rilis `2027.Q1`. Tombol **Sebelumnya** nonaktif di halaman pertama dan **Berikutnya** nonaktif di halaman terakhir. Jumlah halaman dihitung dari `ceil(pagination.total / pagination.limit)`.

## Jawaban untuk pertanyaan pemahaman

### 1. Apa perbedaan `/locate`, `/search`, dan `/regions`?

Ketiga endpoint tersebut memiliki fungsi yang berbeda:

- `/locate` berfungsi untuk melakukan pencarian terbalik (reverse). Misalnya dalam WebGIS kita mengklik satu titik, maka API akan menjawab titik itu masuk wilayah mana, beserta status indikatif, definitif, atau yang lain.
- `/search` berfungsi untuk melakukan pencarian berdasarkan nama. Pada kotak pencarian kita memasukkan kata kunci, semisal “selatan”, maka API akan mengembalikan daftar wilayah yang namanya mengandung kata “selatan”, misal Sulawesi Selatan, Sumatra Selatan, dan lain-lain.
- `/regions` merupakan endpoint yang berisi daftar wilayah. Dengan `parent` kita bisa mengambil wilayah di bawahnya yang masuk di wilayah induk tersebut. Karena jumlahnya bisa bervariasi dan bisa banyak—apalagi untuk level yang lebih kecil, misal level 3—dibuat pagination agar anak-anak wilayah yang jumlahnya terlalu banyak bisa ditampilkan dalam beberapa halaman.

### 2. Mengapa `code` harus selalu dibaca bersama versi rilis?

Karena `code` bukan informasi mutlak. `code` yang sama di dua rilis data yang berbeda bisa merujuk pada dua data yang berbeda, sehingga saat menyimpan harus dipastikan menyimpan `code` beserta `release`-nya.

### 3. Mengapa `/locate` bisa berhenti di `matched_level: 3`?

Karena pada wilayah titik tersebut tidak tersedia data atau informasi mengenai level 4 (desa/kelurahan), sehingga `/locate`—yang memberikan informasi atribut seperti masuk wilayah mana—hanya bisa sampai level 3 atau kecamatan.

### 4. Apa beda error `boundary_unavailable`, `outside_coverage`, dan `not_found`?

- `boundary_unavailable` disebabkan oleh titik tersebut berada pada wilayah yang tidak memiliki polygon batas pada rilis data tersebut.
- `outside_coverage` berarti titik yang diminta berada di luar cakupan geografis dataset/rilis, sehingga API tidak bisa menentukan wilayahnya.
- `not_found` berarti batas wilayahnya tidak ada, yaitu kode atau resource yang diminta tidak ada di rilis tersebut.
