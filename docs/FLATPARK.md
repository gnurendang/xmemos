# Panduan Distribusi & Pendaftaran Xmemos ke FlatPark

Panduan ini mendokumentasikan cara memasang, mengemas, memvalidasi, mendaftarkan, dan memelihara **Xmemos** (`org.xmemos.app`) di [FlatPark](https://flatpark.org/docs/), yaitu *remote* Flatpak bertanda tangan untuk aplikasi desktop Linux. Dukungan ekspor `.deb` untuk jalur distribusi ini tersedia mulai rilis v1.0.11.

Dokumen ini memisahkan instruksi secara tegas berdasarkan peran: **Pengguna Akhir (End-User)**, **Pengemas FlatPark (Packager)**, dan **Pemelihara Xmemos (Maintainer)**.

---

## 1. Ringkasan & Perbedaan Jalur Distribusi Linux

Xmemos menyediakan beberapa jalur distribusi Linux dengan mekanisme instalasi dan *entrypoint* yang berbeda:

| Jalur Distribusi | Sumber / Manifes | Mekanisme Pengemasan | Runtime / Dependensi | *Launcher* / `Exec` |
| :--- | :--- | :--- | :--- | :--- |
| **FlatPark (`extra-data`)** | `registry/org.xmemos.app/org.xmemos.app.yml` (repo `flatpark/flatpark`) | FlatPark menghosting *wrapper* ringan. Saat instalasi, Flatpak mengunduh `.deb` resmi langsung dari GitHub Releases, memverifikasi `size` dan `sha256`, lalu mengekstraknya secara *offline* melalui `apply_extra.sh`. | `org.gnome.Platform//51` (diunduh dari Flathub) | `Exec=xmemos-wrapper` (`/app/bin/xmemos-wrapper` -> `/app/extra/xmemos/usr/bin/xmemos`) |
| **Flatpak Standalone (`.flatpak` dari CI)** | `packaging/flatpak/org.xmemos.app.yaml` (repo `gnurendang/xmemos`) | Dibangun oleh GitHub Actions sebagai berkas `.flatpak` tunggal untuk instalasi *offline* atau manual. | `org.gnome.Platform//51` | `Exec=xmemos` (`/app/bin/xmemos`) |
| **Debian / Ubuntu (`.deb`)** | `src-tauri/tauri.conf.json` (`bundle.linux.deb`) | Paket Tauri v2 native yang dipasang melalui `apt` atau `dpkg`. | Library sistem host (GTK3, WebKitGTK 4.1) | `/usr/bin/xmemos` |
| **AppImage (`.AppImage`)** | `src-tauri/tauri.conf.json` (`bundle.linux.appimage`) | Berkas portabel tunggal lintas distro (`bundleMediaFramework: false`). | Sebagian dependensi dibawa di dalam arsip | Biner AppImage langsung |

**Mengapa FlatPark menggunakan `.deb` (bukan `.flatpak` atau `.AppImage`)?**

- FlatPark tidak menggunakan ulang berkas `.flatpak` hasil build CI; resep FlatPark menggunakan mekanisme **`extra-data`** bawaan Flatpak ([dokumentasi FlatPark](https://flatpark.org/docs/packagers/basics/)).
- Paket `.deb` Tauri v2 tidak membundel ulang runtime WebKitGTK/Mesa karena dependensi tersebut sudah disediakan oleh **`org.gnome.Platform//51`**.
- Dibanding `.AppImage`, paket `.deb` tidak memerlukan *stack* `appimage-tools` tambahan saat ekstraksi di dalam sandbox.
- Setiap instalasi diverifikasi menggunakan ukuran byte (`size`) dan checksum `sha256` di sisi pengguna sebelum `apply_extra.sh` dijalankan secara *offline*.

---

## 2. Identitas Paket & Pra-Syarat Rilis Xmemos (Maintainer)

Tabel berikut mencantumkan metadata kanonis yang harus tetap selaras antara repositori Xmemos dan resep FlatPark:

| Atribut | Nilai Kanonis | Sumber Kebenaran |
| :--- | :--- | :--- |
| **Nama Aplikasi** | `Xmemos` | `src-tauri/tauri.conf.json` (`productName`) |
| **App ID (reverse-DNS)** | `org.xmemos.app` | `src-tauri/tauri.conf.json` (`identifier`) |
| **Lisensi Aplikasi** | `AGPL-3.0-or-later` | `src-tauri/tauri.conf.json` (`bundle.license`) |
| **Lisensi Metadata** | `FSFAP` | `packaging/flatpak/org.xmemos.app.metainfo.xml` |
| **Repositori Upstream** | `gnurendang/xmemos` | `https://github.com/gnurendang/xmemos` |
| **Runtime Flatpak** | `org.gnome.Platform//51` (`sdk: org.gnome.Sdk`) | `packaging/flatpak/org.xmemos.app.yaml` |
| **Arsitektur Linux** | `x86_64`, `aarch64` | `.github/workflows/release.yml` |
| **Pola Artefak `.deb`** | `Xmemos-v<VERSION>-linux-x86_64.deb`, `Xmemos-v<VERSION>-linux-aarch64.deb` | GitHub Releases `gnurendang/xmemos` |
| **Berkas Checksum** | `Xmemos-v<VERSION>-SHA256SUMS.txt` | GitHub Releases `gnurendang/xmemos` |
| **Atestasi Build** | SLSA (`actions/attest-build-provenance@v4`) | `.github/workflows/release.yml` |
| **Pemicu Rilis CI** | Manual `workflow_dispatch` | `.github/workflows/release.yml` |
| **Status Flathub** | Belum terdaftar di Flathub | Verifikasi upstream |

### Checklist Sebelum Mendaftarkan atau Memperbarui Paket

- [ ] Tag rilis `v<VERSION>` berstatus **Published** (bukan *draft* dan bukan *prerelease*) di `https://github.com/gnurendang/xmemos/releases`.
- [ ] Kedua berkas `Xmemos-v<VERSION>-linux-x86_64.deb` dan `Xmemos-v<VERSION>-linux-aarch64.deb` tersedia.
- [ ] Berkas `Xmemos-v<VERSION>-SHA256SUMS.txt` tersedia untuk verifikasi silang.
- [ ] `packaging/flatpak/org.xmemos.app.metainfo.xml` sudah disinkronkan melalui `pnpm version:sync`.

---

## 3. Instalasi untuk Pengguna Akhir (End-User)

FlatPark mendistribusikan aplikasi, sementara runtime `org.gnome.Platform//51` diambil dari Flathub. Oleh karena itu, kedua remote harus aktif.

### 3.1. Tambah Remote (`flatpark` + `flathub`)

**Instalasi per-pengguna (`--user`, disarankan tanpa `sudo`):**

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak remote-add --user --if-not-exists flatpark https://dl.flatpark.org/flatpark.flatpakrepo
flatpak install --user flatpark org.xmemos.app
```

**Instalasi sistem (*system-wide*):**

```bash
sudo flatpak remote-add --system --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
sudo flatpak remote-add --system --if-not-exists flatpark https://dl.flatpark.org/flatpark.flatpakrepo
sudo flatpak install --system flatpark org.xmemos.app
```

### 3.2. Menjalankan, Memperbarui, dan Menghapus

```bash
# Jalankan aplikasi
flatpak run org.xmemos.app

# Perbarui (ganti --user menjadi --system jika dipasang sistem)
flatpak update --user org.xmemos.app

# Hapus aplikasi (data lokal di ~/.var/app/org.xmemos.app/ tetap aman kecuali --delete-data dipakai)
flatpak uninstall --user org.xmemos.app
```

### 3.3. Alternatif Offline / Non-FlatPark

Jika tidak ingin menggunakan remote FlatPark, gunakan aset langsung dari GitHub Releases:

```bash
# Opsi A: Flatpak standalone hasil build CI (menggunakan Exec=xmemos)
flatpak install --user ./Xmemos-v<VERSION>-linux-x86_64.flatpak

# Opsi B: Paket Debian/Ubuntu native
sudo apt install ./Xmemos-v<VERSION>-linux-x86_64.deb
```

---

## 4. Pra-Syarat Lingkungan Lokal (Packager)

Bagian ini hanya berlaku untuk kontributor atau pemelihara yang membuat dan memvalidasi resep di repositori `flatpark/flatpark`.

### 4.1. Utilitas CLI yang Diperlukan

Pastikan seluruh utilitas berikut tersedia di sistem Linux lokal:

- `git`
- `curl`
- `sha256sum`
- `stat`
- `jq`
- `bsdtar` (biasanya dari paket `libarchive-tools` di Debian/Ubuntu atau `libarchive` di Fedora/Arch)
- `flatpak`
- `flatpak-builder`
- `appstreamcli`
- `desktop-file-validate`
- `dpkg-deb`

### 4.2. Pasang Runtime dan SDK GNOME 51

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user flathub org.gnome.Platform//51 org.gnome.Sdk//51
```

### 4.3. Catatan Ubuntu 24.04+ (AppArmor User Namespaces)

Pada Ubuntu 24.04 atau turunannya, pembatasan *unprivileged user namespaces* oleh AppArmor dapat membuat `bubblewrap` (`bwrap`) gagal saat `flatpak-builder` atau `./scripts/check-apply-extra.sh` dijalankan. Jika terjadi error izin namespace saat build lokal, periksa atau aktifkan sementara:

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

Gunakan pengaturan ini hanya bila diperlukan pada lingkungan build lokal, lalu kembalikan ke nilai awal (`1`) atau terapkan profil AppArmor sesuai kebijakan keamanan mesin Anda.

---

## 5. Alur Pendaftaran ke FlatPark

Terdapat dua jalur resmi: **Jalur A (buka Issue)** agar tim FlatPark menyusun resep, atau **Jalur B (buka Pull Request)** bila Anda ingin menulis dan memvalidasi resep sendiri.

### Jalur A: Buka Issue Resmi di `flatpark/flatpark`

1. Pastikan rilis `v<VERSION>` berstatus *Published* di `https://github.com/gnurendang/xmemos/releases`.
2. Buka `https://github.com/flatpark/flatpark/issues/new`.
3. Gunakan **Judul** dan **Isi Issue** berbahasa Inggris di bawah ini, lalu ganti `<VERSION>` dengan versi rilis stabil terbaru.

**Judul Issue:**

```text
Add Xmemos (org.xmemos.app)
```

**Isi Issue:**

```markdown
Hi FlatPark team,

I am the upstream developer of **Xmemos** and would like to request adding it to FlatPark.
This issue serves as my explicit upstream approval for listing Xmemos on FlatPark and showing the blue `developer-approved` shield.

### App details
- **Name:** Xmemos
- **App ID:** `org.xmemos.app`
- **Repository:** https://github.com/gnurendang/xmemos
- **Latest release:** `v<VERSION>`
- **License:** `AGPL-3.0-or-later`
- **Category:** Office
- **Summary:** Privacy-first, 100% offline microblogging and knowledge-capture app with 1:1 Official FOSS Memos SQLite compatibility.

### Packaging notes
- **Recommended upstream artifacts:**
  - `Xmemos-v<VERSION>-linux-x86_64.deb`
  - `Xmemos-v<VERSION>-linux-aarch64.deb`
  (Tauri v2 `.deb` packages that reuse `org.gnome.Platform//51` instead of bundling WebKitGTK/Mesa runtimes.)
- **Runtime:** `org.gnome.Platform//51`
- **Checksums & provenance:** Each release publishes `Xmemos-v<VERSION>-SHA256SUMS.txt` and SLSA build provenance attestations.
- **Permissions:**
  - `--socket=wayland`, `--socket=fallback-x11`, `--device=dri`, `--share=ipc`, `--socket=pulseaudio`
  - `--share=network` (strictly for CSP-locked FOSS OpenStreetMap tiles and Nominatim/Photon geocoding)
  - `--filesystem=xdg-desktop:create` (export/save convenience alongside `xdg-desktop-portal`)
  - `--talk-name=org.kde.KWin` (window keep-on-top integration on KDE Plasma Wayland)
- **Flathub status:** Not listed on Flathub.

Thank you!
```

### Jalur B: Kirim Pull Request (`add/org.xmemos.app`)

#### Langkah 1: Fork, Clone, dan Buat Branch

```bash
git clone https://github.com/<GITHUB_USERNAME>/flatpark.git
cd flatpark
git checkout -b add/org.xmemos.app
```

#### Langkah 2: Unduh `.deb`, Verifikasi Silang Checksum, dan Ambil `size`

Tetapkan `APP_VERSION=<VERSION>` tanpa awalan `v`. Flatpak memvalidasi ukuran byte (`size`) sebelum `sha256`, sehingga satu byte yang tidak cocok akan menggagalkan instalasi.

```bash
APP_VERSION=<VERSION>
mkdir -p /tmp/xmemos-deb && cd /tmp/xmemos-deb

curl -fsSL "https://github.com/gnurendang/xmemos/releases/download/v${APP_VERSION}/Xmemos-v${APP_VERSION}-linux-x86_64.deb" \
  -o "Xmemos-v${APP_VERSION}-linux-x86_64.deb"
curl -fsSL "https://github.com/gnurendang/xmemos/releases/download/v${APP_VERSION}/Xmemos-v${APP_VERSION}-linux-aarch64.deb" \
  -o "Xmemos-v${APP_VERSION}-linux-aarch64.deb"
curl -fsSL "https://github.com/gnurendang/xmemos/releases/download/v${APP_VERSION}/Xmemos-v${APP_VERSION}-SHA256SUMS.txt" \
  -o "Xmemos-v${APP_VERSION}-SHA256SUMS.txt"

# Verifikasi silang SHA-256 terhadap berkas checksum resmi
grep -E "Xmemos-v${APP_VERSION}-linux-(x86_64|aarch64)\.deb$" "Xmemos-v${APP_VERSION}-SHA256SUMS.txt" | sha256sum -c -

# Sanity check isi paket (pastikan usr/bin/xmemos ada)
dpkg-deb --contents "Xmemos-v${APP_VERSION}-linux-x86_64.deb" | grep 'usr/bin/xmemos'
dpkg-deb --contents "Xmemos-v${APP_VERSION}-linux-aarch64.deb" | grep 'usr/bin/xmemos'

# Cetak sha256 dan size (byte) untuk org.xmemos.app.yml
echo "=== x86_64 ==="
sha256sum "Xmemos-v${APP_VERSION}-linux-x86_64.deb"
stat -c%s "Xmemos-v${APP_VERSION}-linux-x86_64.deb"

echo "=== aarch64 ==="
sha256sum "Xmemos-v${APP_VERSION}-linux-aarch64.deb"
stat -c%s "Xmemos-v${APP_VERSION}-linux-aarch64.deb"
```

#### Langkah 3: Siapkan 9 Berkas di `registry/org.xmemos.app/`

```bash
cd /path/to/flatpark
mkdir -p registry/org.xmemos.app
cp /path/to/xmemos/src-tauri/icons/icon.png registry/org.xmemos.app/org.xmemos.app.png
cp /path/to/xmemos/src-tauri/icons/icon.svg registry/org.xmemos.app/org.xmemos.app.svg
```

Daftar lengkap 9 berkas yang wajib ada:

```text
registry/org.xmemos.app/
├── flatpark.yml
├── org.xmemos.app.yml
├── apply_extra.sh
├── xmemos-wrapper
├── org.xmemos.app.desktop
├── org.xmemos.app.metainfo.xml
├── resolve-update.sh
├── org.xmemos.app.png
└── org.xmemos.app.svg
```

> **Catatan `Exec=xmemos-wrapper` vs `Exec=xmemos`:** Di repositori Xmemos, manifes Flatpak standalone (`packaging/flatpak/org.xmemos.app.yaml`) memasang biner langsung ke `/app/bin/xmemos` (`Exec=xmemos`). Pada FlatPark `extra-data`, biner berada di `/app/extra/xmemos/usr/bin/xmemos` hasil ekstraksi `apply_extra.sh`, sehingga FlatPark menggunakan launcher **`xmemos-wrapper`** (tanpa ekstensi `.sh`) di `/app/bin/xmemos-wrapper` dan **`Exec=xmemos-wrapper`** pada berkas `.desktop`.

##### 5.1. `registry/org.xmemos.app/flatpark.yml`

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

##### 5.2. `registry/org.xmemos.app/org.xmemos.app.yml`

Ganti `<VERSION>`, `<SHA256_X86_64>`, `<SIZE_BYTES_X86_64>`, `<SHA256_AARCH64>`, dan `<SIZE_BYTES_AARCH64>` dengan hasil dari **Langkah 2**.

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
  - --share=network
  - --socket=pulseaudio
  - --filesystem=xdg-desktop:create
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
        url: https://github.com/gnurendang/xmemos/releases/download/v<VERSION>/Xmemos-v<VERSION>-linux-x86_64.deb
        sha256: <SHA256_X86_64>
        size: <SIZE_BYTES_X86_64>
      - type: extra-data
        filename: app.deb
        only-arches:
          - aarch64
        url: https://github.com/gnurendang/xmemos/releases/download/v<VERSION>/Xmemos-v<VERSION>-linux-aarch64.deb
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

> **Penting:** Pertahankan penanda `# BEGIN MANAGED EXTRA-DATA` dan `# END` persis seperti di atas karena skrip pembaruan otomatis FlatPark menulis ulang blok di antaranya.

##### 5.3. `registry/org.xmemos.app/apply_extra.sh`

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

##### 5.4. `registry/org.xmemos.app/xmemos-wrapper`

```sh
#!/bin/sh
set -eu
exec /app/extra/xmemos/usr/bin/xmemos "$@"
```

##### 5.5. `registry/org.xmemos.app/org.xmemos.app.desktop`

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

##### 5.6. `registry/org.xmemos.app/org.xmemos.app.metainfo.xml`

Ganti `<VERSION>` dan `<YYYY-MM-DD>` dengan versi dan tanggal rilis yang sesuai.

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
    <release version="<VERSION>" date="<YYYY-MM-DD>">
      <url type="details">https://github.com/gnurendang/xmemos/releases/tag/v<VERSION></url>
    </release>
  </releases>
</component>
```

##### 5.7. `registry/org.xmemos.app/resolve-update.sh`

Skrip ini hanya mencetak JSON (`version`, `releaseDate`, `sources[]` dengan `filename` dan `url`) ke `stdout`, menulis error ke `stderr`, tidak menulis berkas apa pun, dan tidak menghitung hash.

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

##### 5.8. Beri Izin Eksekusi pada Ketiga Skrip

```bash
chmod +x \
  registry/org.xmemos.app/apply_extra.sh \
  registry/org.xmemos.app/xmemos-wrapper \
  registry/org.xmemos.app/resolve-update.sh
```

#### Langkah 4: Commit, Push, dan Format Pull Request

Gunakan format Conventional Commits pada subjek commit dan judul PR ([dokumentasi submitting](https://flatpark.org/docs/packagers/submitting/)):

```bash
git add registry/org.xmemos.app
git commit -m "feat(xmemos): add Xmemos, privacy-first offline microblogging app (org.xmemos.app)"
git push -u origin add/org.xmemos.app
```

**Judul PR:**

```text
feat(xmemos): add Xmemos, privacy-first offline microblogging app (org.xmemos.app)
```

**Template Isi PR:**

```markdown
What:
Adds Xmemos (`org.xmemos.app`) v<VERSION>, a privacy-first, 100% offline microblogging and knowledge-capture app with 1:1 Official FOSS Memos SQLite compatibility (`AGPL-3.0-or-later`).

Packaging:
- Uses `extra-data` with the official `.deb` packages (`Xmemos-v<VERSION>-linux-x86_64.deb` and `Xmemos-v<VERSION>-linux-aarch64.deb`) unpacked offline via `apply_extra.sh` onto `org.gnome.Platform//51`.
- Launches `/app/extra/xmemos/usr/bin/xmemos` via `xmemos-wrapper`.
- Least-privilege sandbox: `--share=network` strictly for CSP-locked FOSS OpenStreetMap tiles/geocoding, `--filesystem=xdg-desktop:create` alongside `xdg-desktop-portal`, and `--talk-name=org.kde.KWin`.
- Includes `resolve-update.sh` querying GitHub Releases API (`gnurendang/xmemos`).
- Upstream developer submission (`catalog.upstream_approved: true`).

Testing:
- `sh -n` passed on `apply_extra.sh`, `xmemos-wrapper`, and `resolve-update.sh`.
- `./registry/org.xmemos.app/resolve-update.sh | jq .` returned valid JSON.
- `desktop-file-validate` and `appstreamcli validate --explain` passed.
- `./scripts/check-apply-extra.sh org.xmemos.app` passed.
- `./scripts/publish.sh --verify org.xmemos.app` passed.
- Real-run GUI test via `flatpak run org.xmemos.app`: launched cleanly, created a memo, restarted app and verified SQLite persistence, checked `$HOME` cleanliness, terminated with `flatpak kill org.xmemos.app`.
```

---

## 6. Validasi Lokal & Pengujian Wajib Sebelum PR

Jalankan seluruh perintah berikut dari direktori root repositori `flatpark`:

```bash
# 1. Cek sintaks shell
sh -n registry/org.xmemos.app/apply_extra.sh
sh -n registry/org.xmemos.app/xmemos-wrapper
sh -n registry/org.xmemos.app/resolve-update.sh

# 2. Uji output JSON resolve-update.sh
./registry/org.xmemos.app/resolve-update.sh | jq .

# 3. Validasi .desktop dan AppStream metainfo
desktop-file-validate registry/org.xmemos.app/org.xmemos.app.desktop
appstreamcli validate --explain registry/org.xmemos.app/org.xmemos.app.metainfo.xml

# 4. Uji skrip resmi FlatPark
./scripts/check-apply-extra.sh org.xmemos.app
./scripts/publish.sh --verify org.xmemos.app
```

### Checklist Uji GUI Wajib

Jalankan aplikasi hasil build lokal menggunakan `flatpak run org.xmemos.app`, lalu verifikasi:

- [ ] Jendela aplikasi terbuka normal tanpa layar kosong atau crash.
- [ ] Nama **Xmemos** dan ikon tampil sesuai.
- [ ] Buat 1 memo baru, tutup aplikasi, lalu buka kembali; memo tetap tersimpan di SQLite lokal.
- [ ] Periksa kebersihan `$HOME`: tidak ada berkas baru di luar `~/.var/app/org.xmemos.app/`.
- [ ] Hentikan aplikasi setelah pengujian:

```bash
flatpak kill org.xmemos.app
```

---

## 7. Persetujuan Developer (Upstream Approval Shield)

Ketika `catalog.upstream_approved: true` disetel pada `registry/org.xmemos.app/flatpark.yml`, CI FlatPark (`scripts/registry/check-approvals.sh`) mewajibkan entri yang sesuai di **`docs/reference/upstream-approvals.md`** ([dokumentasi upstream-approvals](https://flatpark.org/docs/reference/upstream-approvals/)).

1. Buka PR `add/org.xmemos.app` terlebih dahulu untuk memperoleh nomor PR (misalnya `flatpark#<PR>`).
2. Tambahkan satu baris pada tabel **`Approved`** di `docs/reference/upstream-approvals.md` yang menautkan Issue atau PR publik otorisasi developer:

```markdown
| Xmemos | `org.xmemos.app` | Approved by construction - submitted and maintained by its own developer (flatpark#<PR>) | <YYYY-MM-DD> |
```

3. Commit dan push perubahan tersebut ke branch `add/org.xmemos.app` yang sama agar pemeriksaan CI lulus:

```bash
git add docs/reference/upstream-approvals.md
git commit -m "docs(approvals): record upstream approval for org.xmemos.app (flatpark#<PR>)"
git push
```

---

## 8. Otomatisasi Rilis Berikutnya (Maintenance)

FlatPark mendukung dua mekanisme pembaruan otomatis setelah `org.xmemos.app` aktif di katalog:

1. **Polling otomatis dua kali sehari:** FlatPark menjalankan `resolve-update.sh` setiap hari pada **`06:17 UTC`** dan **`18:17 UTC`** untuk mendeteksi rilis stabil terbaru di GitHub Releases.
2. **Push instan tanpa secret (`flatpark/publish-action@v1`):** Setelah PR diterima dan halaman `https://flatpark.org/apps/org.xmemos.app/` aktif, maintainer dapat mengaktifkan job `publish-flatpark` yang saat ini dikomentari di `.github/workflows/release.yml` (baris `433-446`):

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

Catatan penting:

- Tidak memerlukan GitHub secret atau token. Endpoint FlatPark memverifikasi secara independen bahwa `org.xmemos.app` terdaftar dengan upstream `gnurendang/xmemos` dan tag sudah berstatus *published* ([dokumentasi publish-action](https://flatpark.org/docs/developers/publish-action/)).
- Kondisi `if: inputs.publish_release && inputs.build_linux_flatpak && inputs.release_channel == 'stable'` memastikan notifikasi hanya dikirim untuk rilis stabil yang dipublikasikan.
- Parameter `tag:` wajib disertakan karena `.github/workflows/release.yml` dipicu melalui `workflow_dispatch`.

Setelah aktif di katalog, badge resmi FlatPark yang dapat dipasang di `README.md`:

```markdown
[![Get it on FlatPark](https://flatpark.org/badges/get-it-on-flatpark.svg)](https://flatpark.org/apps/org.xmemos.app/)
```

---

## 9. Rincian Keamanan & Izin Sandbox (`finish-args`)

Seluruh 8 izin berikut berasal langsung dari `packaging/flatpak/org.xmemos.app.yaml` (tanpa `--filesystem=home` maupun `--filesystem=host`):

| Flag `finish-args` | Tujuan Teknis | Batasan / Catatan Keamanan |
| :--- | :--- | :--- |
| `--socket=wayland` | Rendering jendela pada sesi Wayland | Standar aplikasi desktop GUI. |
| `--socket=fallback-x11` | Kompatibilitas sesi X11 bila Wayland tidak tersedia | Hanya aktif sebagai *fallback*. |
| `--device=dri` | Akselerasi grafis GPU (WebKitGTK) | Tidak memberikan akses perangkat USB/blok lain. |
| `--share=ipc` | Memori bersama X11/Wayland untuk performa tampilan | Diperlukan oleh toolkit GTK/WebKitGTK. |
| `--share=network` | Peta OpenStreetMap dan geocoding Nominatim/Photon | Dibatasi CSP Tauri (`src-tauri/tauri.conf.json`) hanya ke `tile.openstreetmap.org`, `*.tile.openstreetmap.org`, `nominatim.openstreetmap.org`, dan `photon.komoot.io`. |
| `--socket=pulseaudio` | Dukungan audio webview / notifikasi bila diperlukan | Standar desktop Linux. |
| `--filesystem=xdg-desktop:create` | Akses pembuatan berkas ekspor/pintasan ke Desktop | Dialog buka/simpan umum tetap melewati `xdg-desktop-portal` (`GtkFileChooserNative`). Tidak ada akses `--filesystem=home` atau `--filesystem=host`. |
| `--talk-name=org.kde.KWin` | Integrasi *keep-on-top* jendela pada KDE Plasma Wayland | Terbatas pada layanan D-Bus KWin. |

### Aturan `policy.dangerous_permissions` di FlatPark

Berdasarkan kebijakan [izin FlatPark](https://github.com/flatpark/flatpark/blob/main/docs/packagers/permissions.md), setiap izin yang ditandai merah pada `scripts/permission-levels.mjs` serta `--filesystem=home` wajib dideklarasikan pada blok `policy.dangerous_permissions` di `registry/org.xmemos.app/flatpark.yml`. Xmemos **tidak** menggunakan `--filesystem=home` atau `--filesystem=host`. Saat membuka PR, packager tetap disarankan memeriksa **`--talk-name=org.kde.KWin`** dan **`--filesystem=xdg-desktop:create`** terhadap versi terbaru `scripts/permission-levels.mjs` di repo `flatpark/flatpark` untuk memastikan apakah keduanya memerlukan deklarasi tambahan.

### Audit & Pengetatan Izin oleh Pengguna Akhir

```bash
# Lihat izin aktif paket terpasang
flatpak info --show-permissions org.xmemos.app

# Nonaktifkan akses jaringan sepenuhnya (mode offline penuh tanpa tile peta/geocoding)
flatpak override --user --unshare=network org.xmemos.app
```

---

## 10. Troubleshooting & FAQ

- **`"Wrong size for extra data"` saat `flatpak install` atau `./scripts/publish.sh --verify`:**
  Nilai `size` (dalam byte) atau `sha256` di `org.xmemos.app.yml` tidak cocok dengan aset `.deb` di GitHub Releases. Unduh ulang berkas `.deb`, jalankan ulang `stat -c%s` dan `sha256sum`, lalu periksa kesesuaiannya terhadap `Xmemos-v${APP_VERSION}-SHA256SUMS.txt`.
- **Error `bubblewrap` / `unprivileged user namespaces` di Ubuntu 24.04+:**
  Aktifkan sementara `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` saat menjalankan build lokal (`flatpak-builder` atau `./scripts/check-apply-extra.sh`).
- **Error runtime `org.gnome.Platform//51` tidak ditemukan:**
  Remote Flathub belum ditambahkan pada cakupan yang sama (`--user` vs `--system`). Tambahkan `https://dl.flathub.org/repo/flathub.flatpakrepo` lalu pasang `org.gnome.Platform//51` (dan `org.gnome.Sdk//51` untuk build).
- **`bsdtar: command not found` atau `jq: command not found`:**
  Pasang paket `libarchive-tools` (untuk `bsdtar` di Debian/Ubuntu; `libarchive` di Fedora/Arch) dan `jq` menggunakan manajer paket distro Anda.
- **GitHub API *rate limit* (`HTTP 403`) saat menjalankan `./resolve-update.sh`:**
  API publik tanpa autentikasi memiliki batas per IP. Tunggu jendela reset API atau jalankan pengujian ulang dengan token baca GitHub di lingkungan lokal sementara (jangan pernah menyematkan token ke dalam `resolve-update.sh`).
- **Job `publish-flatpark` dilewati (*skipped*) di GitHub Actions:**
  Periksa apakah job tersebut sudah di-*uncomment* di `.github/workflows/release.yml` (baris `433-446`) dan pastikan ketiga input berikut bernilai benar: `publish_release == true`, `build_linux_flatpak == true`, dan `release_channel == 'stable'`.

### Referensi Resmi

- [FlatPark Documentation](https://flatpark.org/docs/)
- [FlatPark: Choosing a format & Debian packages](https://flatpark.org/docs/packagers/formats/deb/)
- [FlatPark: What a package is (`extra-data` & `apply_extra.sh`)](https://flatpark.org/docs/packagers/basics/)
- [FlatPark: Permissions policy](https://github.com/flatpark/flatpark/blob/main/docs/packagers/permissions.md)
- [FlatPark: Submitting an app](https://flatpark.org/docs/packagers/submitting/)
- [FlatPark: Upstream approvals (`docs/reference/upstream-approvals.md`)](https://github.com/flatpark/flatpark/blob/main/docs/reference/upstream-approvals.md)
- [FlatPark: Instant updates (`flatpark/publish-action`)](https://github.com/flatpark/publish-action)
- [Flatpak Conventions](https://docs.flatpak.org/en/latest/conventions.html)
- [Tauri v2: Flatpak Distribution](https://v2.tauri.app/distribute/flatpak/)
- [Tauri v2: Debian Distribution](https://v2.tauri.app/distribute/debian/)
