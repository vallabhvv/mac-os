<#
.SYNOPSIS
  Downloads mpv, yt-dlp, and Vulkan runtime loader (vulkan-1.dll) for Tauri Windows builds.
#>
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$binDir = Join-Path $repoRoot 'packages\app\src-tauri\bin'
$target = 'x86_64-pc-windows-msvc'

if (-not (Test-Path $binDir)) {
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
}

$sevenZip = if (Get-Command 7z -ErrorAction SilentlyContinue) {
    '7z'
} elseif (Test-Path 'E:\WindowsBuildTools\7zip\7z.exe') {
    'E:\WindowsBuildTools\7zip\7z.exe'
} else {
    throw '7z.exe not found on PATH or at E:\WindowsBuildTools\7zip\7z.exe.'
}

$tempDir = Join-Path ([IO.Path]::GetTempPath()) ("mpv-tauri-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

try {
    $mpvExe = Join-Path $binDir "mpv-$target.exe"
    if (-not (Test-Path $mpvExe)) {
        Write-Host '[download-mpv] Fetching latest shinchiro mpv build URL...'
        $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest' -Headers @{ 'User-Agent' = 'SolapuriStreams-Build' }
        $asset = $release.assets | Where-Object { $_.name -match '^mpv-x86_64-.*\.7z$' -and $_.name -notmatch 'v3' } | Select-Object -First 1
        if (-not $asset) {
            $asset = $release.assets | Where-Object { $_.name -match '^mpv-x86_64.*\.7z$' } | Select-Object -First 1
        }
        if (-not $asset) { throw 'Failed to locate mpv-x86_64 .7z asset on GitHub.' }

        $mpvArchive = Join-Path $tempDir 'mpv.7z'
        $mpvExtract = Join-Path $tempDir 'mpv-extract'
        Write-Host "[download-mpv] Downloading $($asset.browser_download_url)..."
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $mpvArchive
        & $sevenZip x $mpvArchive "-o$mpvExtract" -y | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Failed extracting mpv archive ($LASTEXITCODE)" }

        Copy-Item -Force (Join-Path $mpvExtract 'mpv.exe') $mpvExe
        Get-ChildItem -Path $mpvExtract -Filter '*.dll' -ErrorAction SilentlyContinue | ForEach-Object {
            Copy-Item -Force $_.FullName (Join-Path $binDir $_.Name)
        }
        Write-Host "[download-mpv] Saved $mpvExe"
    }

    $vulkanDll = Join-Path $binDir 'vulkan-1.dll'
    if (-not (Test-Path $vulkanDll)) {
        Write-Host '[download-mpv] Downloading LunarG Vulkan runtime loader (vulkan-1.dll)...'
        $vkZip = Join-Path $tempDir 'vulkan-runtime.zip'
        $vkExtract = Join-Path $tempDir 'vulkan-extract'
        $urls = @('https://sdk.lunarg.com/sdk/download/latest/windows/vulkan-runtime-components.zip')
        try {
            $versions = Invoke-RestMethod -Uri 'https://vulkan.lunarg.com/sdk/versions/windows.json'
            foreach ($ver in ($versions | Select-Object -First 8)) {
                $urls += "https://sdk.lunarg.com/sdk/download/$ver/windows/vulkan-runtime-components.zip"
            }
        } catch {}

        $vkDownloaded = $false
        foreach ($vkUrl in $urls) {
            try {
                Invoke-WebRequest -Uri $vkUrl -OutFile $vkZip
                if (Test-Path $vkZip) {
                    $vkDownloaded = $true
                    break
                }
            } catch {
                Write-Host "[download-mpv] Vulkan URL unavailable ($vkUrl), trying fallback..."
            }
        }
        if (-not $vkDownloaded) { throw 'Failed to download LunarG vulkan-runtime-components.zip from all candidate versions.' }

        & $sevenZip e -r $vkZip "-o$vkExtract" '*\x64\vulkan-1.dll' 'VulkanRT-License.txt' -y | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Failed extracting Vulkan runtime ($LASTEXITCODE)" }
        Copy-Item -Force (Join-Path $vkExtract 'vulkan-1.dll') $vulkanDll
        $licenseSrc = Join-Path $vkExtract 'VulkanRT-License.txt'
        if (Test-Path $licenseSrc) {
            Copy-Item -Force $licenseSrc (Join-Path $binDir 'VulkanRT-License.txt')
        }
        Write-Host "[download-mpv] Saved $vulkanDll"
    }

    $ytdlpExe = Join-Path $binDir "yt-dlp-$target.exe"
    if (-not (Test-Path $ytdlpExe)) {
        Write-Host '[download-mpv] Downloading yt-dlp...'
        Invoke-WebRequest -Uri 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile $ytdlpExe
        Write-Host "[download-mpv] Saved $ytdlpExe"
    }
} finally {
    Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue
}
