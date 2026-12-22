# Panduan Deployment CasaOS (Ubuntu Server) & Android TWA
**GKI Efata Malanu — Portal Jemaat**

Aplikasi ini sudah disiapkan agar berjalan penuh di **CasaOS (Ubuntu Server)** sebagai **Node.js + Docker Compose**, siap menjadi aplikasi **Android (TWA)** lewat Bubblewrap, dan otomatis menarik data dari **Google Sheets** begitu URL Google Apps Script ditempelkan.

---

## 1. Menjalankan di CasaOS (Ubuntu Server)

1. Salin seluruh folder proyek ini ke Ubuntu Server, misalnya ke:
   ```bash
   /DATA/AppData/gki-efata-portal
   ```
2. Masuk ke folder tersebut, lalu buat file `.env` dari contoh:
   ```bash
   cd /DATA/AppData/gki-efata-portal
   cp .env.example .env
   nano .env
   ```
3. Isi bagian yang sudah Anda punya (yang belum punya boleh dikosongkan dulu):
   - `APP_URL=https://efatamalanu.my.id`
   - `GEMINI_API_KEY=...` *(opsional — jika kosong, Kuis & Renungan memakai bank lokal)*
   - `GOOGLE_APPS_SCRIPT_URL=...` *(boleh dikosongkan dulu, nanti tinggal tempel)*
   - `ANDROID_SHA256_CERT_FINGERPRINT=...` *(diisi nanti setelah APK TWA dibuat)*
4. Jalankan skrip deployment satu perintah:
   ```bash
   chmod +x deploy-casaos.sh
   bash deploy-casaos.sh
   ```
   *(Skrip ini otomatis mengecek Docker, membuat `.env` jika belum ada, membangun container, lalu memverifikasi `http://127.0.0.1:8090/api/health`.)*

> **Tips CasaOS & MikroTik:**
> - Di **Cloudflare Zero Trust Tunnel**, arahkan `efatamalanu.my.id` ke `http://<IP-SERVER>:8090` (mis. `http://10.10.10.8:8090`).
> - Di **MikroTik**, pastikan IP server dikunci statis (*IP → DHCP Server → Leases → Make Static*) dan di-*bypass* di *IP → Hotspot → IP Bindings* (`Type: bypassed`).

---

## 2. Memasang URL Google Apps Script (Kapan Pun Sudah Siap)

1. Buka file **Google Sheets** database gereja.
2. Klik **Ekstensi (Extensions) → Apps Script**.
3. Hapus kode lama, lalu tempel kode dari **Dashboard Admin → Sinkronisasi → Salin Code.gs** (sudah mendukung perlindungan `WRITE_TOKEN` opsional untuk `doPost`).
4. *(Disarankan untuk keamanan)* Di Apps Script, buka **Project Settings → Script Properties → Add script property**:
   - **Property:** `WRITE_TOKEN`
   - **Value:** kode rahasia pilihan Anda.
5. Klik **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone
6. Salin URL yang muncul (`https://script.google.com/macros/s/....../exec`).
7. Tempelkan URL tersebut ke file `.env` di server CasaOS pada baris:
   ```env
   GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/....../exec
   ```
8. Restart container (tanpa perlu build ulang):
   ```bash
   docker compose restart
   ```

Selesai! Semua HP Android jemaat otomatis mendapatkan jadwal, warta, liturgi, keuangan, statistik, dan galeri terbaru dengan **cache server 5 menit** (`PORTAL_CACHE_TTL_MS`).

---

## 3. Membuat File APK / AAB Android (TWA)

### Cara A — Tanpa Install Android SDK (Otomatis via GitHub Actions) — *Paling Mudah*
1. Kirim/sync kode proyek ini ke repository **GitHub** Anda.
2. Buka tab **Actions** di GitHub → pilih **Build Android TWA (APK & AAB)** → klik **Run workflow**.
3. Setelah selesai (±3–5 menit), unduh hasil artifact **`gki-efata-malanu-android-twa`** yang berisi:
   - **`app-release-signed.apk`** (siap langsung di-install di HP Android!)
   - **`app-release-bundle.aab`** (siap diunggah ke Google Play Console)
   - **`sha256-fingerprint.txt`** (salin nilainya ke `.env` CasaOS: `ANDROID_SHA256_CERT_FINGERPRINT=...`)
4. *(Opsional untuk rilis Play Store)* Agar tanda tangan APK tidak berubah saat pembaruan, simpan keystore Anda di **GitHub → Settings → Secrets and variables → Actions**:
   - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

### Cara B — Manual di Komputer Lokal (Bubblewrap CLI)
Pastikan `https://efatamalanu.my.id` sudah aktif HTTPS dan sudah ada **Node.js 20+**, **JDK 17**, dan **Android SDK**.

1. Install Bubblewrap CLI (sekali saja):
   ```bash
   npm install -g @bubblewrap/cli
   ```
2. Di folder proyek yang sudah berisi `twa-manifest.json`, jalankan:
   ```bash
   bubblewrap build
   ```
   Bubblewrap akan membuat file `app-release-signed.apk`, `app-release-bundle.aab`, serta `android.keystore`. *(Simpan `android.keystore` dan password-nya di tempat aman!)*
3. Ambil **SHA-256 fingerprint** dari keystore:
   ```bash
   keytool -list -v -keystore ./android.keystore -alias efata-malanu
   ```
4. Salin nilai `SHA256` (format `AA:BB:CC:...`), lalu tempel ke file `.env` di CasaOS:
   ```env
   ANDROID_SHA256_CERT_FINGERPRINT=AA:BB:CC:...
   ```
   *(Atau edit langsung `public/.well-known/assetlinks.json`.)*
5. Restart container (`docker compose restart`) dan cek di browser:
   ```
   https://efatamalanu.my.id/.well-known/assetlinks.json
   ```
   Begitu fingerprint terbaca benar, aplikasi Android akan terbuka **layar penuh tanpa bar alamat browser**!
