# FEEDBACK — Pengalaman Memakai Sandbox API

Saya mencoba membuat aplikasi peta sederhana hanya dengan berbekal API key dan dokumen kontrak v1. Berikut hal-hal yang membingungkan, data yang kurang, dan pesan error yang sulit dipahami.

## 1. Alamat endpoint di kontrak v1 tidak ada di sandbox

- **Yang saya coba:** memanggil alamat sesuai kontrak, misalnya `/meta/datasets`, `/reverse`, `/wilayah`, `/wilayah/search`, `/poi/nearby`, dan `/elevation`.
- **Yang terjadi:** semuanya membalas `404 Not Found` berupa teks biasa (`404 Not Found`), bukan pesan error JSON.
- **Kenapa membingungkan:** awalnya saya mengira salah konfigurasi alamat sandbox atau proxy. Ternyata sandbox yang dipakai adalah versi lain (v0.3.0), yang alamat aslinya berbeda: `/v1/regions`, `/v1/search`, `/v1/locate`, `/v1/releases`, dan `/v1/regions/{kode}/boundary`. Informasi ini tidak ada di kontrak, hanya terlihat di `/openapi.json`.
- **Saran:** samakan alamat sandbox dengan kontrak, atau kalau memang berbeda, beri pesan 404 yang jelas (“alamat ini tidak ada, gunakan alamat X”) dan tautan ke dokumentasi versi yang benar.

## 2. Nama field di API berbeda dengan kontrak (dan tidak konsisten antar-endpoint)

- **Yang saya coba:** mencocokkan hasil response dengan contoh di kontrak.
- **Yang terjadi:**
  - Kontrak memakai `lat`/`lng`, tetapi endpoint lokasi memakai `lon`.
  - Kontrak memakai `level=provinsi/kabupaten/kecamatan`, tetapi sandbox meminta angka `1–4`.
  - Kontrak memakai `kode`/`nama` dan `versi_data`, sedangkan di sandbox ada yang memakai `code`/`name`, `kode`/`jenis`, dan `release`.
  - Letak `attribution` berbeda: di kontrak di luar, di sandbox di dalam `meta`.
  - Endpoint `locate` mengembalikan data sampai tingkat desa/kelurahan, padahal kontrak bilang desa masih `null`.
- **Saran:** gunakan satu nama field yang konsisten di semua endpoint dan samakan dengan kontrak, atau tulis daftar padanan nama field di dokumentasi.

## 3. Titik di laut / luar cakupan tidak sesuai kontrak

- **Yang saya coba:** mencari wilayah untuk titik di luar area data (contoh di kontrak: `-7.3167, 110.1747`).
- **Yang terjadi:** API membalas `404` dengan kode `outside_coverage` dan pesan bahasa Inggris `"Point is outside the area covered by this release."`
- **Kenapa membingungkan:** kontrak menyebut kondisi ini harusnya `HTTP 200` dengan `data: null` dan alasan di `meta.alasan`. Karena sama-sama `404`, saya sulit membedakan “titik di luar wilayah” dengan “alamat endpoint salah”.
- **Saran:** ikuti kontrak (`200`, `data: null`, `meta.alasan` berbahasa Indonesia), atau kalau tetap 404, jelaskan dengan tegas di dokumentasi dan bedakan bentuk response-nya dari 404 alamat tidak ditemukan.

## 4. Pesan error saat parameter salah tidak jelas

- **Yang saya coba:** mengirim beberapa parameter yang salah, misalnya:
  - `level=province` → `400` dengan pesan `"Invalid list parameters."`
  - `limit=1000` atau `limit=0` → `400` dengan pesan yang sama, tanpa menyebut batas yang benar.
  - `lat` dengan `lng` (bukan `lon`) → `400` berisi `ZodError` mentah berupa array JSON di dalam teks.
  - `/wilayah/search?q=Barat` → `400` dengan pesan `"Invalid code or parameters."` karena kata “search” dianggap sebagai kode wilayah.
  - `/search?q=Ba` (2 huruf) → `200` dengan hasil kosong, padahal kontrak bilang minimal 3 huruf.
- **Kenapa membingungkan:** pesan tidak memberi tahu parameter mana yang salah, nilai apa yang diperbolehkan, atau cara memperbaikinya. Format error `ZodError` juga tidak ramah untuk ditampilkan ke pengguna.
- **Saran:** beri pesan per parameter, misalnya “Parameter `level` harus salah satu dari 1, 2, 3, 4” atau “`limit` maksimal 500”, dan seragamkan format error JSON.

## 5. Endpoint POI sekitar dan elevasi belum tersedia

- **Yang saya coba:** memanggil `/poi/nearby` dan `/elevation` (baik dengan `lat`/`lng` maupun `points`).
- **Yang terjadi:** keduanya selalu `404 Not Found` teks biasa dan tidak tercantum di `/openapi.json`.
- **Dampak:** dua fitur yang diminta di tugas tidak bisa diuji dengan data asli. Saya terpaksa membuat data tiruan (mock) sendiri di aplikasi.
- **Saran:** sediakan endpoint sederhana meskipun datanya terbatas, atau tulis jelas di kontrak bahwa endpoint ini belum aktif di sandbox. Jelaskan juga rencana sumber data dan lisensinya.

## 6. Informasi rate limit tidak bisa dilihat

- **Yang saya coba:** mengecek header response pada beberapa endpoint yang berhasil maupun yang gagal.
- **Yang terjadi:** header `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, dan `X-Data-Version` tidak ada. Kondisi `429` juga tidak bisa dicoba.
- **Kenapa membingungkan:** saya tidak tahu sisa kuota saya, kapan reset, dan apakah `X-Data-Version` sama dengan `meta.release`.
- **Saran:** kirim header tersebut di semua response, jelaskan satuan waktunya, dan sediakan `Retry-After` saat membalas `429`.

## 7. `include=geometry` diterima tapi tidak memberi hasil

- **Yang saya coba:** `GET /v1/wilayah/99?include=geometry`.
- **Yang terjadi:** response `200`, tetapi tidak ada data `geometry`. Batas wilayah ternyata harus diambil dari `/v1/regions/{kode}/boundary` yang tidak disebut di kontrak.
- **Kenapa membingungkan:** parameter `include=geometry` seolah didukung, padahal diabaikan tanpa peringatan. Selain itu, desa yang tidak punya batas membalas `404 boundary_unavailable` dengan bentuk JSON, sementara alamat yang tidak ada membalas `404` teks biasa.
- **Saran:** dukung `include=geometry` atau balas error yang jelas kalau belum didukung. Dokumentasikan endpoint batas wilayah, dan bedakan kode error untuk “wilayah tanpa batas” dan “endpoint tidak ditemukan”.

## 8. Data sandbox sintetis dan lisensi belum terstruktur

- **Yang saya coba:** melihat daftar wilayah dan informasi dataset.
- **Yang terjadi:** semua wilayah adalah data contoh (`Provinsi Fixture`, `Kota Barat`, `Kota Timur`) dengan lokasi di sekitar lintang 0–1 dan bujur 0–2, serta rilis `2098.Q4`. Contoh Temanggung di kontrak justru dianggap di luar cakupan. Informasi lisensi hanya berupa teks bebas di `citation`, tidak ada field `license`, `license_url`, atau `/meta/datasets`.
- **Dampak:** sulit dipakai untuk demo wilayah Indonesia nyata, dan aplikasi tidak bisa menampilkan lisensi secara rapi dan seragam.
- **Saran:** beri label besar bahwa data sandbox adalah data contoh, sediakan sedikit data wilayah nyata untuk demo, dan lengkapi field lisensi/atribusi yang terstruktur.
