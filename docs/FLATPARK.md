# Panduan Mendaftarkan Xmemos ke FlatPark

Panduan langkah demi langkah ini menjelaskan cara mendaftarkan **Xmemos** (`org.xmemos.app`, mulai rilis **`v1.0.11`**) ke [FlatPark](https://flatpark.org/docs/), sebuah *remote* Flatpak bertanda tangan untuk aplikasi desktop Linux.

## 1. Ringkasan & Mengapa `.deb` (Bukan `.flatpak`)

FlatPark tidak memakai file `.flatpak` hasil build dari GitHub Releases. Sebagai gantinya, FlatPark memakai mekanisme **`extra-data`** bawaan Flatpak ([dokumentasi FlatPark](https://flatpark.org/docs/packagers/basics/)):

1. FlatPark hanya membangun dan menghosting *wrapper* ringan (skrip, ikon, `.desktop`, `.metainfo.xml`, dan `apply_extra.sh`).
2. Saat pengguna menjalankan `flatpak install flatpark org.xmemos.app`, Flatpak di komputer pengguna mengunduh paket resmi **`Xmemos-v{versi}-linux-{x86_64,aarch64}.deb`** (~4 MB) langsung dari GitHub Releases `gnurendang/xmemos`.
3. Flatpak memverifikasi kecocokan `size` (ukuran byte) dan `sha256` file `.deb` tersebut.
4. Setelah unduhan selesai, Flatpak menjalankan **`/app/bin/apply_extra`** secara *offline* di dalam sandbox untuk mengekstrak isi `.deb` ke atas runtime **`org.gnome.Platform//51`**.

**Keuntungan memakai `.deb` dibanding `.AppImage`:**

- **Unduhan jauh lebih kecil:** ~4 MB (`.deb`) dibanding ~80 MB (`.AppImage`).
- **Tanpa stack `appimage-tools` tambahan:** Library GTK3 dan WebKitGTK 4.1 sudah tersedia dari `org.gnome.Platform//51`.
- **Verifikasi ketat & transparan:** Setiap rilis diverifikasi dengan `size` + `sha256` di sisi pengguna.

### Checklist Pra-Syarat (Terpenuhi Mulai `v1.0.11`)

- [x] **App ID valid (reverse-DNS):** `org.xmemos.app` (sesuai `identifier` di `src-tauri/tauri.conf.json`).
- [x] **Rilis publik multi-arsitektur:** Aset `x86_64` dan `aarch64` tersedia di `https://github.com/gnurendang/xmemos/releases` (status *Published*, bukan *draft*).
- [x] **Pola nama aset konsisten:** `Xmemos-v{version}-linux-x86_64.deb` dan `Xmemos-v{version}-linux-aarch64.deb`.
- [x] **Lisensi FOSS jelas:** `AGPL-3.0-or-later`.
- [x] **Integritas & provenance:** Tersedia `Xmemos-v{version}-SHA256SUMS.txt` dan atestasi SLSA (`actions/attest-build-provenance@v4`).
- [x] **Belum ada di Flathub:** Tidak ada konflik listing di Flathub.

---

## 2. Cara 1 (Tercepat untuk Developer): Buka Issue di `flatpark/flatpark`

Jika Anda ingin tim FlatPark yang membuatkan resep paketnya, cukup buka *Issue* dari akun GitHub developer (`gnurendang`). Cara ini juga langsung menjadi bukti persetujuan *upstream* untuk mendapatkan lencana biru **`developer-approved`**.

### Langkah-langkah

1. Pastikan rilis **`v1.0.11`** (yang berisi `Xmemos-v1.0.11-linux-x86_64.deb` dan `Xmemos-v1.0.11-linux-aarch64.deb`) sudah dipublikasikan di `https://github.com/gnurendang/xmemos/releases`.
2. Buka halaman pembuatan issue baru: `https://github.com/flatpark/flatpark/issues/new`
3. Pilih template permintaan aplikasi baru (jika ada) atau *blank issue*.
4. Salin dan tempel **Judul** serta **Isi Issue** di bawah ini, lalu klik **Submit new issue**.

### Template Judul Issue

```text
Add Xmemos (org.xmemos.app)
```

### Template Isi Issue

```markdown
Hi FlatPark team,

I am the upstream developer of **Xmemos** and would like to request adding it to FlatPark.
This issue serves as my explicit upstream approval for listing Xmemos on FlatPark and showing the blue `developer-approved` shield.

### App details
- **Name:** Xmemos
- **App ID:** `org.xmemos.app`
- **Repository:** https://github.com/gnurendang/xmemos
- **Latest release:** `v1.0.11`
- **License:** `AGPL-3.0-or-later`
- **Category:** Office
- **Summary:** Privacy-first, 100% offline microblogging and knowledge-capture app with 1:1 Official FOSS Memos SQLite compatibility.

### Packaging notes
- **Recommended upstream artifacts:**
  - `Xmemos-v1.0.11-linux-x86_64.deb`
  - `Xmemos-v1.0.11-linux-aarch64.deb`
  (Lean Tauri v2 `.deb` packages, ~4 MB each, instead of the ~80 MB AppImage.)
- **Runtime:** `org.gnome.Platform//51`
- **Checksums & provenance:** Each release publishes `Xmemos-v{version}-SHA256SUMS.txt` and SLSA build provenance attestations.
- **Permissions:**
  - `--socket=wayland`, `--socket=fallback-x11`, `--device=dri`, `--share=ipc`, `--socket=pulseaudio`
  - `--share=network` (strictly for CSP-locked FOSS OpenStreetMap tiles & Nominatim/Photon geocoding)
  - `--filesystem=xdg-desktop:create` (export/save convenience alongside `xdg-desktop-portal`)
  - `--talk-name=org.kde.KWin` (window keep-on-top integration on KDE Plasma Wayland)
- **Flathub status:** Not listed on Flathub.

Thank you!
```

---

## 3. Cara 2 (Mandiri / Full Control): Kirim Pull Request ke `flatpark/flatpark`

Gunakan cara ini jika Anda ingin menulis resep FlatPark sendiri, memverifikasinya secara lokal, dan mengirim *Pull Request* (PR) langsung ke `flatpark/flatpark`.

### Langkah 1: Fork, Clone, dan Buat Branch

1. Buka `https://github.com/flatpark/flatpark` lalu klik **Fork** ke akun GitHub Anda.
2. Clone fork Anda dan buat branch `add/org.xmemos.app`:

```bash
git clone https://github.com/<USERNAME_GITHUB_ANDA>/flatpark.git
cd flatpark
git checkout -b add/org.xmemos.app
```

### Langkah 2: Ambil Nilai `sha256` dan `size` (Byte) File `.deb`

Flatpak memeriksa ukuran byte (`size`) sebelum `sha256` — jika salah 1 byte saja, instalasi akan gagal dengan `"Wrong size for extra data"`. Ambil nilai eksak dari rilis `v1.0.11`:

```bash
mkdir -p /tmp/xmemos-deb && cd /tmp/xmemos-deb

curl -sSL "https://github.com/gnurendang/xmemos/releases/download/v1.0.11/Xmemos-v1.0.11-linux-x86_64.deb" \
  -o Xmemos-v1.0.11-linux-x86_64.deb

curl -sSL "https://github.com/gnurendang/xmemos/releases/download/v1.0.11/Xmemos-v1.0.11-linux-aarch64.deb" \
  -o Xmemos-v1.0.11-linux-aarch64.deb

echo "=== x86_64 ==="
sha256sum Xmemos-v1.0.11-linux-x86_64.deb
stat -c%s Xmemos-v1.0.11-linux-x86_64.deb

echo "=== aarch64 ==="
sha256sum Xmemos-v1.0.11-linux-aarch64.deb
stat -c%s Xmemos-v1.0.11-linux-aarch64.deb
```

### Langkah 3: Buat Folder `registry/org.xmemos.app/`

Kembali ke direktori repo `flatpark`, buat folder paket, dan salin kedua ikon dari repositori Xmemos:

```bash
cd /path/ke/flatpark
mkdir -p registry/org.xmemos.app
cp /path/ke/xmemos/src-tauri/icons/icon.png registry/org.xmemos.app/org.xmemos.app.png
cp /path/ke/xmemos/src-tauri/icons/icon.svg registry/org.xmemos.app/org.xmemos.app.svg
```

Struktur folder akhir:

```text
registry/org.xmemos.app/
├── flatpark.yml
├── org.xmemos.app.yml
├── apply_extra.sh
├── xmemos-wrapper
├── org.xmemos.app.desktop
├── org.xmemos.app.metainfo.xml
├── org.xmemos.app.png
├── org.xmemos.app.svg
└── resolve-update.sh
```

Buat 7 file berikut di dalam `registry/org.xmemos.app/`.

#### 3.1. `registry/org.xmemos.app/flatpark.yml`

```yaml
catalog:
  upstream_approved: true
  category: Office
  stars_repo: gnurendang/xmemos
build:
  arches:
    - x86_64
    - aarch64
update:
  command: ./resolve-update.sh
source_url: https://github.com/gnurendang/xmemos
```

#### 3.2. `registry/org.xmemos.app/org.xmemos.app.yml`

Ganti `<SHA256_X86_64>`, `<SIZE_BYTES_X86_64>`, `<SHA256_AARCH64>`, dan `<SIZE_BYTES_AARCH64>` dengan angka dari **Langkah 2**.

```yaml
id: org.xmemos.app
runtime: org.gnome.Platform
runtime-version: '51'
sdk: org.gnome.Sdk
command: xmemos-wrapper
finish-args:
  - --socket=wayland
  - --socket=fallback-x11
  - --device=dri
  - --share=ipc
  - --socket=pulseaudio
  # Strictly for CSP-locked FOSS OpenStreetMap tiles and Nominatim/Photon geocoding
  - --share=network
  # Allows saving desktop shortcuts/exports alongside xdg-desktop-portal (GtkFileChooserNative)
  - --filesystem=xdg-desktop:create
  # Enables KDE Plasma Wayland KWin keep-on-top for floating sticky notes
  - --talk-name=org.kde.KWin
modules:
  - name: xmemos
    buildsystem: simple
    build-commands:
      - install -Dm755 apply_extra.sh /app/bin/apply_extra
      - install -Dm755 xmemos-wrapper /app/bin/xmemos-wrapper
      - install -Dm644 org.xmemos.app.desktop /app/share/applications/org.xmemos.app.desktop
      - install -Dm644 org.xmemos.app.metainfo.xml /app/share/metainfo/org.xmemos.app.metainfo.xml
      - install -Dm644 org.xmemos.app.png /app/share/icons/hicolor/512x512/apps/org.xmemos.app.png
      - install -Dm644 org.xmemos.app.svg /app/share/icons/hicolor/scalable/apps/org.xmemos.app.svg
    sources:
      # BEGIN MANAGED EXTRA-DATA
      - type: extra-data
        filename: app.deb
        only-arches:
          - x86_64
        url: https://github.com/gnurendang/xmemos/releases/download/v1.0.11/Xmemos-v1.0.11-linux-x86_64.deb
        sha256: <SHA256_X86_64>
        size: <SIZE_BYTES_X86_64>
      - type: extra-data
        filename: app.deb
        only-arches:
          - aarch64
        url: https://github.com/gnurendang/xmemos/releases/download/v1.0.11/Xmemos-v1.0.11-linux-aarch64.deb
        sha256: <SHA256_AARCH64>
        size: <SIZE_BYTES_AARCH64>
      # END
      - type: file
        path: apply_extra.sh
      - type: file
        path: xmemos-wrapper
      - type: file
        path: org.xmemos.app.desktop
      - type: file
        path: org.xmemos.app.metainfo.xml
      - type: file
        path: org.xmemos.app.png
      - type: file
        path: org.xmemos.app.svg
```

> **Penting:** Jangan ubah komentar `# BEGIN MANAGED EXTRA-DATA` dan `# END` karena updater otomatis FlatPark menulis ulang blok tersebut setiap kali versi baru rilis.

#### 3.3. `registry/org.xmemos.app/apply_extra.sh`

```sh
#!/bin/sh
set -eu
(set -o pipefail) 2>/dev/null && set -o pipefail || true

extra_root="${EXTRA_ROOT:-/app/extra}"
cd "$extra_root"

rm -rf stage xmemos
mkdir -p stage xmemos

# Two-stage offline extraction using bsdtar (handles data.tar.gz / data.tar.xz / data.tar.zst)
# --no-same-owner is required for system-wide installs where apply_extra runs with dropped capabilities
bsdtar -xOf app.deb 'data.tar*' | bsdtar --no-same-owner -xf - -C stage

mv stage/usr xmemos/usr
rm -rf stage app.deb
```

#### 3.4. `registry/org.xmemos.app/xmemos-wrapper`

```sh
#!/bin/sh
set -eu
exec /app/extra/xmemos/usr/bin/xmemos "$@"
```

Jadikan kedua skrip executable:

```bash
chmod +x registry/org.xmemos.app/apply_extra.sh registry/org.xmemos.app/xmemos-wrapper
```

#### 3.5. `registry/org.xmemos.app/org.xmemos.app.desktop`

```ini
[Desktop Entry]
Type=Application
Name=Xmemos
Comment=Privacy-first, 100% offline microblogging and knowledge-capture app
Exec=xmemos-wrapper
Icon=org.xmemos.app
Terminal=false
Categories=Office;Utility;
Keywords=notes;memos;markdown;sqlite;offline;
StartupWMClass=xmemos
StartupNotify=true
```

#### 3.6. `registry/org.xmemos.app/org.xmemos.app.metainfo.xml`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!--
  Copyright (C) 2026 Xmemos Contributors
  SPDX-License-Identifier: AGPL-3.0-or-later
-->
<component type="desktop-application">
  <id>org.xmemos.app</id>
  <launchable type="desktop-id">org.xmemos.app.desktop</launchable>
  <name>Xmemos</name>
  <summary>Privacy-first, 100% offline microblogging and knowledge-capture app</summary>
  <developer id="org.xmemos">
    <name>Xmemos Contributors</name>
  </developer>
  <metadata_license>FSFAP</metadata_license>
  <project_license>AGPL-3.0-or-later</project_license>
  <url type="homepage">https://github.com/gnurendang/xmemos</url>
  <url type="vcs-browser">https://github.com/gnurendang/xmemos</url>
  <url type="bugtracker">https://github.com/gnurendang/xmemos/issues</url>
  <content_rating type="oars-1.1" />
  <branding>
    <color type="primary" scheme_preference="light">#007aff</color>
    <color type="primary" scheme_preference="dark">#0a84ff</color>
  </branding>
  <recommends>
    <display_length compare="ge">360</display_length>
  </recommends>
  <supports>
    <control>pointing</control>
    <control>keyboard</control>
    <control>touch</control>
  </supports>
  <keywords>
    <keyword>notes</keyword>
    <keyword>memos</keyword>
    <keyword>markdown</keyword>
    <keyword>sqlite</keyword>
    <keyword>offline</keyword>
    <keyword>privacy</keyword>
  </keywords>
  <description>
    <p>
      Xmemos is a privacy-first, 100% offline microblogging, journaling, and personal
      knowledge-capture desktop and mobile application featuring 1:1 SQLite database
      compatibility with Official FOSS Memos.
    </p>
    <p>
      All data is stored locally in a WAL-mode SQLite database with full-text search (FTS5),
      rich Markdown/KaTeX rendering, atomic backup/restore, and zero telemetry or cloud
      dependencies.
    </p>
    <p>
      Distributed on FlatPark by extracting the official upstream .deb release at install time.
    </p>
  </description>
  <releases>
    <release version="1.0.11" date="2026-12-30">
      <url type="details">https://github.com/gnurendang/xmemos/releases/tag/v1.0.11</url>
    </release>
  </releases>
</component>
```

#### 3.7. `registry/org.xmemos.app/resolve-update.sh`

Skrip ini mematuhi kontrak ketat FlatPark: **hanya mencetak JSON** (`version`, `releaseDate`, `sources[]` berisi `filename` dan `url`) ke `stdout`, mencetak error ke `stderr`, tidak menulis file apa pun, dan tidak menghitung hash.

```sh
#!/bin/sh
set -eu
(set -o pipefail) 2>/dev/null && set -o pipefail || true

API_URL="https://api.github.com/repos/gnurendang/xmemos/releases/latest"

if ! command -v jq >/dev/null 2>&1; then
  echo "error: jq is required" >&2
  exit 1
fi

curl -fsSL \
  -H "Accept: application/vnd.github+json" \
  "$API_URL" \
| jq -ce '
  (.tag_name | sub("^v"; "")) as $ver |
  (.published_at[0:10]) as $date |
  (.assets | map(select(.name == "Xmemos-v\($ver)-linux-x86_64.deb" or .name == "Xmemos-v\($ver)-linux-aarch64.deb"))) as $debs |
  if ($debs | length) < 2 then
    error("expected both x86_64 and aarch64 .deb assets for v\($ver)")
  else
    {
      version: $ver,
      releaseDate: $date,
      sources: ($debs | map({
        filename: .name,
        url: .browser_download_url
      }))
    }
  end
'
```

Jadikan executable dan uji cepat:

```bash
chmod +x registry/org.xmemos.app/resolve-update.sh
./registry/org.xmemos.app/resolve-update.sh
```

### Langkah 4: Wajib Validasi Lokal & Uji Jalankan Nyata

Jalankan dua skrip verifikasi resmi dari direktori root repo `flatpark`:

```bash
./scripts/check-apply-extra.sh org.xmemos.app
./scripts/publish.sh --verify org.xmemos.app
```

Lalu jalankan aplikasi secara nyata (`flatpak run org.xmemos.app`) dan pastikan semua cek berikut lulus:

- [ ] Aplikasi terbuka normal tanpa *crash* atau layar kosong.
- [ ] Ikon dan nama **Xmemos** tampil benar.
- [ ] Buat 1 memo baru, tutup aplikasi, lalu buka ulang — memo tetap tersimpan di SQLite lokal.
- [ ] Cek kebersihan `$HOME`: tidak ada file nyasar di luar `~/.var/app/org.xmemos.app/`.
- [ ] Akhiri aplikasi setelah selesai menguji:

```bash
flatpak kill org.xmemos.app
```

### Langkah 5: Commit, Push, dan Buka Pull Request

```bash
git add registry/org.xmemos.app
git commit -m "feat(xmemos): add Xmemos, privacy-first offline microblogging app (org.xmemos.app)"
git push -u origin add/org.xmemos.app
```

Buka Pull Request ke `flatpark/flatpark` dengan:

- **Judul PR (wajib Conventional Commits dan cocok dengan subjek commit):**
  ```text
  feat(xmemos): add Xmemos, privacy-first offline microblogging app (org.xmemos.app)
  ```
- **Isi PR (wajib mencantumkan `What:`, `Packaging:`, dan laporan `Testing:` nyata):**
  ```markdown
  What:
  Adds Xmemos (`org.xmemos.app`) v1.0.11, a privacy-first, 100% offline microblogging and knowledge-capture app with 1:1 Official FOSS Memos SQLite compatibility (`AGPL-3.0-or-later`).

  Packaging:
  - Uses `extra-data` with the official lean `.deb` packages (`Xmemos-v1.0.11-linux-x86_64.deb` and `Xmemos-v1.0.11-linux-aarch64.deb`) unpacked offline via `apply_extra.sh` onto `org.gnome.Platform//51`.
  - Least-privilege sandbox: `--share=network` strictly for CSP-locked FOSS OpenStreetMap tiles/geocoding, `--filesystem=xdg-desktop:create` alongside `xdg-desktop-portal`, and `--talk-name=org.kde.KWin`.
  - Includes `resolve-update.sh` querying GitHub Releases API (`gnurendang/xmemos`).
  - Upstream developer submission (`catalog.upstream_approved: true`).

  Testing:
  - `./scripts/check-apply-extra.sh org.xmemos.app` passed.
  - `./scripts/publish.sh --verify org.xmemos.app` passed.
  - Real-run GUI test via `flatpak run org.xmemos.app`: launched cleanly, created a memo, restarted app and verified SQLite persistence, checked `$HOME` cleanliness, terminated with `flatpak kill org.xmemos.app`.
  ```

### Langkah 6: Aturan 2 Langkah `Upstream approvals` (Wajib!)

Setiap aplikasi dengan `catalog.upstream_approved: true` **wajib** memiliki baris di tabel **`Approved`** pada dokumen `Upstream approvals` FlatPark ([dokumentasi Upstream approvals](https://flatpark.org/docs/reference/upstream-approvals/)). Tanpa baris ini, CI `scripts/registry/check-approvals.sh` akan gagal.

1. **Buka PR terlebih dahulu** agar mendapatkan nomor PR (misalnya `flatpark#1234`).
2. **Tambahkan 1 baris untuk `org.xmemos.app`** pada tabel **`Approved`** di dokumen `Upstream approvals` repo `flatpark` dengan mencantumkan nomor PR tersebut (*approved by construction*):
   ```markdown
   | Xmemos | `org.xmemos.app` | Approved by construction — submitted and maintained by its own developer (flatpark#<PR>) | 2026-12-30 |
   ```
3. Commit dan push ke branch `add/org.xmemos.app` yang sama agar CI lulus:
   ```bash
   git add <path-ke-dokumen-upstream-approvals>
   git commit -m "docs(approvals): record upstream approval for org.xmemos.app (flatpark#<PR>)"
   git push
   ```

---

## 4. Cara 3 (Pasca-Terdaftar di Katalog FlatPark): Auto-Update Instan & Badge Resmi

Lakukan langkah ini **hanya setelah** PR diterima dan halaman `https://flatpark.org/apps/org.xmemos.app/` sudah aktif.

### 4.1. Aktifkan Job `publish-flatpark` di `.github/workflows/release.yml`

Blok job `publish-flatpark` sudah disiapkan dalam bentuk komentar di bagian paling bawah `.github/workflows/release.yml`. Cukup hapus tanda `#` (*uncomment*) sehingga menjadi aktif seperti berikut:

```yaml
  publish-flatpark:
    name: Notify FlatPark (Instant Update)
    needs: [preflight, publish-release]
    if: inputs.publish_release && inputs.build_linux_flatpak && inputs.release_channel == 'stable'
    runs-on: ubuntu-latest
    continue-on-error: true
    permissions:
      contents: read
    steps:
      - uses: flatpark/publish-action@v1
        with:
          app-id: org.xmemos.app
          tag: v${{ needs.preflight.outputs.app_version }}
```

- **Tanpa GitHub secret atau token:** Webhook FlatPark memverifikasi secara independen bahwa `org.xmemos.app` terdaftar di katalog dengan upstream `gnurendang/xmemos` dan tag rilis sudah berstatus *published* ([dokumentasi publish-action](https://flatpark.org/docs/developers/publish-action/)).
- **Wajib menyertakan `tag:`** karena `.github/workflows/release.yml` dipicu lewat `workflow_dispatch` (bukan `on: release`).
- Tanpa action ini pun, FlatPark tetap mengecek rilis baru secara otomatis dua kali sehari melalui `resolve-update.sh`.

### 4.2. Tambahkan Badge Resmi FlatPark di `README.md`

```markdown
[![Get it on FlatPark](https://flatpark.org/badges/get-it-on-flatpark.svg)](https://flatpark.org/apps/org.xmemos.app/)
```

### Referensi Resmi

- [FlatPark Documentation](https://flatpark.org/docs/)
- [Choosing a format & Debian packages](https://flatpark.org/docs/packagers/formats/deb/)
- [What a package is (`extra-data` & `apply_extra.sh`)](https://flatpark.org/docs/packagers/basics/)
- [Can it be packaged?](https://flatpark.org/docs/packagers/can-it-be-packaged/)
- [Submitting an app](https://flatpark.org/docs/packagers/submitting/)
- [Your app on FlatPark](https://flatpark.org/docs/developers/your-app/)
- [Instant updates with `publish-action`](https://flatpark.org/docs/developers/publish-action/)
- [Upstream approvals (`check-approvals.sh`)](https://flatpark.org/docs/reference/upstream-approvals/)
