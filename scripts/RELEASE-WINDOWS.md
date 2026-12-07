# Releasing Solapuri Streams (Windows)

Matches the Android release workflow (`tools/release/README.md`).

## Signing key (created once)
- Private key: `E:\WindowsBuildTools\signing\solapuri-windows.key`
- Public key embedded in `packages/app/src-tauri/tauri.conf.json`
- Passphrase file (outside git): `E:\WindowsBuildTools\signing\passphrase.txt`
- Every Windows update must be signed with this key so Tauri's in-app updater accepts it.

## Publishing a release (one command)

Initial launch (`1.0.0`, What's New hidden):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\REA\projects\Windows\solapuristreams-windows\scripts\release-windows.ps1 -VersionName 1.0.0 -Notes ""
```

Subsequent updates (`1.0.1+`, What's New shows only that version):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\REA\projects\Windows\solapuristreams-windows\scripts\release-windows.ps1 -VersionName 1.0.1 -Notes "### Fixed`n- Your release notes here."
```

Flags:
- `-NoUpload`: builds, signs, archives under `release\<VersionName>\`, and prepares `E:\REA\projects\website\release-windows-<VersionName>\` without uploading.
- `-UploadOnly`: uploads and verifies a previously staged `E:\REA\projects\website\release-windows-<VersionName>\` folder.

## Server layout (`root@94.26.41.112:/var/www/html`)
- Installer: `/var/www/html/assets/apps/SolapuriStreams-Setup.exe` (uploaded first, atomically)
- Updater manifest: `/var/www/html/app/windows-update.json` (uploaded second, atomically)
- Live download URL referenced in `windows-update.json`: `https://solapuristreams.iptv18.top/assets/apps/SolapuriStreams-Setup.exe?v=<VersionName>`
