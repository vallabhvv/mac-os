<#
.SYNOPSIS
  One-command release of Solapuri Streams (Windows x64 NSIS): version sync, changelog, signed build, windows-update.json, website stage & upload.

.DESCRIPTION
  Mirrors the Android release workflow (tools/release/release.ps1):
  1. Sets the app version to -VersionName across Tauri, Cargo, and workspace package.json files.
  2. Writes CHANGELOG.md cleanly:
     - Initial 1.0.0 launch stays empty (`# Changelog`) so What's New does not appear.
     - Updates from 1.0.1+ write only the current version (`## v<VersionName>`) so previous versions' What's New details are not shown.
  3. Builds the signed Windows NSIS installer (`solapuristreams` + Tauri updater `.exe.sig`).
  4. Archives versioned artifacts under `release\<VersionName>\`.
  5. Stages website files under `E:\REA\projects\website\release-windows-<VersionName>\`:
     - `assets/apps/SolapuriStreams-Setup.exe`
     - `app/windows-update.json` (url -> `https://solapuristreams.iptv18.top/assets/apps/SolapuriStreams-Setup.exe?v=<VersionName>`)
     - `deploy.sh` (installs the .exe first, then windows-update.json atomically)
  6. Unless `-NoUpload`, uploads via scp + ssh (`root@94.26.41.112`) and verifies the live manifest and download.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\release-windows.ps1 -VersionName 1.0.0 -Notes "" -NoUpload

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\release-windows.ps1 -VersionName 1.0.1 -Notes "### Fixed`n- Improved live stream startup speed."
#>
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$VersionName,
    [AllowEmptyString()][string]$Notes = "",
    [switch]$NoUpload,
    [switch]$UploadOnly,
    [switch]$SkipBuild,
    [string]$Server = 'root@94.26.41.112'
)
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$site = 'https://solapuristreams.iptv18.top'
$releaseDir = Join-Path $repoRoot "release\$VersionName"
$latestReleaseDir = Join-Path $repoRoot "release"
$stage = "E:\REA\projects\website\release-windows-$VersionName"
$envScript = 'E:\WindowsBuildTools\env.ps1'
$keyPath = 'E:\WindowsBuildTools\signing\solapuri-windows.key'
$passFile = 'E:\WindowsBuildTools\signing\passphrase.txt'

function Write-Step([string]$text) { Write-Host "`n== $text" -ForegroundColor Cyan }

function Write-Utf8NoBom([string]$path, [string]$text) {
    $dir = Split-Path -Parent $path
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
}

if (-not $UploadOnly) {
    if ($VersionName -ne '1.0.0' -and [string]::IsNullOrWhiteSpace($Notes)) {
        throw "Releases after 1.0.0 require -Notes so What's New displays for v$VersionName."
    }

    if (-not (Test-Path $envScript)) { throw "Missing build environment script: $envScript" }
    . $envScript | Out-Null

    if (-not (Test-Path $keyPath)) { throw "Missing Tauri signing key: $keyPath" }
    $env:TAURI_SIGNING_PRIVATE_KEY = [IO.File]::ReadAllText($keyPath).Trim()
    if (-not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
        if (Test-Path $passFile) {
            $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ([IO.File]::ReadAllText($passFile)).Trim()
        } else {
            throw "TAURI_SIGNING_PRIVATE_KEY_PASSWORD is not set and $passFile is missing."
        }
    }

    if (-not $SkipBuild) {
        # ---- 1. Version & Changelog ----
        Write-Step "Version $VersionName & Changelog"

        $tauriConf = Join-Path $repoRoot 'packages\app\src-tauri\tauri.conf.json'
        $cargoToml = Join-Path $repoRoot 'packages\app\src-tauri\Cargo.toml'
        $pkgFiles = @(
            (Join-Path $repoRoot 'package.json'),
            (Join-Path $repoRoot 'packages\app\package.json'),
            (Join-Path $repoRoot 'packages\ui\package.json'),
            (Join-Path $repoRoot 'packages\core\package.json'),
            (Join-Path $repoRoot 'packages\local-adapter\package.json')
        )

        $confText = [IO.File]::ReadAllText($tauriConf)
        $confText = [regex]::Replace($confText, '("version"\s*:\s*")[^"]*(")', "`${1}$VersionName`${2}", 1)
        Write-Utf8NoBom $tauriConf $confText

        $cargoText = [IO.File]::ReadAllText($cargoToml)
        $cargoText = [regex]::Replace($cargoText, '(?m)^(version\s*=\s*")[^"]*(")', "`${1}$VersionName`${2}", 1)
        Write-Utf8NoBom $cargoToml $cargoText

        foreach ($pkg in $pkgFiles) {
            if (Test-Path $pkg) {
                $pkgText = [IO.File]::ReadAllText($pkg)
                $pkgText = [regex]::Replace($pkgText, '("version"\s*:\s*")[^"]*(")', "`${1}$VersionName`${2}", 1)
                Write-Utf8NoBom $pkg $pkgText
            }
        }

        $changelogPath = Join-Path $repoRoot 'CHANGELOG.md'
        if ($VersionName -eq '1.0.0') {
            Write-Utf8NoBom $changelogPath "# Changelog`n"
        } else {
            $normalizedNotes = ($Notes -replace "`r`n", "`n").Trim()
            Write-Utf8NoBom $changelogPath "# Changelog`n`n## v$VersionName`n`n$normalizedNotes`n"
        }

        # ---- 2. Build signed NSIS installer ----
        Write-Step "Building signed Windows NSIS installer ($VersionName)"
        Push-Location $repoRoot
        try {
            $prevPref = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            & pnpm tauri build --bundles nsis
            $buildExit = $LASTEXITCODE
            $ErrorActionPreference = $prevPref
            if ($buildExit -ne 0) {
                throw "Tauri build failed with exit code $buildExit"
            }
        } finally {
            Pop-Location
        }
    }

    $nsisDir = Join-Path $repoRoot 'packages\app\src-tauri\target\release\bundle\nsis'
    $installerOut = Join-Path $nsisDir "Solapuri Streams_${VersionName}_x64-setup.exe"
    $sigOut = "$installerOut.sig"
    if (-not (Test-Path $installerOut)) { throw "Expected installer missing: $installerOut" }
    if (-not (Test-Path $sigOut)) { throw "Expected updater signature missing: $sigOut" }
    $installerSha = (Get-FileHash -LiteralPath $installerOut -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "Verified signed installer ($VersionName) sha256: $installerSha"

    # ---- 3. Archive versioned release ----
    New-Item -ItemType Directory -Force $releaseDir | Out-Null
    $archivedExeName = "Solapuri-Streams_${VersionName}_x64-setup.exe"
    Copy-Item -Force $installerOut (Join-Path $releaseDir $archivedExeName)
    Copy-Item -Force $sigOut (Join-Path $releaseDir "$archivedExeName.sig")

    # ---- 4. Prepare website staging files ----
    Write-Step 'Preparing website files'
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    New-Item -ItemType Directory -Force "$stage\assets\apps", "$stage\app" | Out-Null

    $siteInstaller = "$stage\assets\apps\SolapuriStreams-Setup.exe"
    Copy-Item -Force $installerOut $siteInstaller

    $manifestNotes = if ($VersionName -eq '1.0.0' -and [string]::IsNullOrWhiteSpace($Notes)) {
        "Solapuri Streams v1.0.0 Windows release."
    } else {
        $Notes.Trim()
    }

    & "$PSScriptRoot\make-windows-update-manifest.ps1" `
        -InstallerExe $siteInstaller `
        -SignatureFile $sigOut `
        -Version $VersionName `
        -BaseUrl "$site/assets/apps" `
        -Notes $manifestNotes `
        -Out "$stage\app\windows-update.json"

    Copy-Item -Force "$stage\app\windows-update.json" (Join-Path $releaseDir 'windows-update.json')
    Copy-Item -Force (Join-Path $releaseDir $archivedExeName) (Join-Path $latestReleaseDir $archivedExeName)
    Copy-Item -Force (Join-Path $releaseDir "$archivedExeName.sig") (Join-Path $latestReleaseDir "$archivedExeName.sig")
    Copy-Item -Force "$stage\app\windows-update.json" (Join-Path $latestReleaseDir 'windows-update.json')

    $deploy = @"
#!/bin/bash
# Installs Solapuri Streams Windows $VersionName on the website: installer first, then windows-update.json.
set -e
S=/tmp/solapuri-windows-release-$VersionName
cd /var/www/html
mkdir -p assets/apps app
cp "`$S/assets/apps/SolapuriStreams-Setup.exe" "assets/apps/SolapuriStreams-Setup.exe.new" && mv -f "assets/apps/SolapuriStreams-Setup.exe.new" "assets/apps/SolapuriStreams-Setup.exe"
cp "`$S/app/windows-update.json" "app/windows-update.json.new" && mv -f "app/windows-update.json.new" "app/windows-update.json"
chown --reference=index.html assets/apps/SolapuriStreams-Setup.exe app/windows-update.json || true
chmod 644 assets/apps/SolapuriStreams-Setup.exe app/windows-update.json
rm -rf "`$S"
echo "Installed Windows $VersionName on the website."
"@
    Write-Utf8NoBom "$stage\deploy.sh" ($deploy -replace "`r`n", "`n")
    Write-Host "Release archived in $releaseDir"
    Write-Host "Website staging ready in $stage"
}

# ---- 5. Upload ----
if (-not $NoUpload) {
    if (-not (Test-Path "$stage\deploy.sh")) {
        throw "Nothing prepared for $VersionName in $stage. Run without -UploadOnly first."
    }
    Write-Step 'Uploading (enter the server password when asked, twice)'
    New-Item -ItemType Directory -Force 'E:\REA\projects\website\ssh' | Out-Null
    $opts = @('-o', 'UserKnownHostsFile=E:\REA\projects\website\ssh\known_hosts', '-o', 'StrictHostKeyChecking=ask')
    & scp @opts -r $stage "${Server}:/tmp/solapuri-windows-release-$VersionName"
    if ($LASTEXITCODE -ne 0) { throw 'Copy to the server failed.' }
    & ssh @opts $Server "bash /tmp/solapuri-windows-release-$VersionName/deploy.sh"
    if ($LASTEXITCODE -ne 0) { throw 'Install on the server failed.' }

    # ---- 6. Verify live website ----
    Write-Step 'Checking the website'
    $expected = Get-Content "$stage\app\windows-update.json" -Raw | ConvertFrom-Json
    $live = (curl.exe -s --max-time 20 -H 'Cache-Control: no-cache' "$site/app/windows-update.json") -join "`n" | ConvertFrom-Json
    if ($live.version -ne $expected.version) {
        throw "Website still serves version $($live.version) instead of $($expected.version)."
    }
    $downloadUrl = $live.platforms.'windows-x86_64'.url
    $tmp = "$stage\check-installer.exe"
    curl.exe -fsSL --max-time 600 -o $tmp $downloadUrl
    $liveHash = (Get-FileHash $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
    $localHash = (Get-FileHash "$stage\assets\apps\SolapuriStreams-Setup.exe" -Algorithm SHA256).Hash.ToLowerInvariant()
    Remove-Item $tmp -Force
    if ($liveHash -ne $localHash) {
        throw "Live installer SHA-256 ($liveHash) does not match local build ($localHash)."
    }
    Write-Host "Live: $site/app/windows-update.json lists $VersionName and installer SHA-256 matches." -ForegroundColor Green
}
