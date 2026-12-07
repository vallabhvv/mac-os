<#
.SYNOPSIS
  Writes windows-update.json for Tauri v2 in-app updates from the signed Windows NSIS installer.

.DESCRIPTION
  Reads the NSIS installer (.exe) and its Tauri minisign signature (.exe.sig), and writes the
  Tauri updater manifest served at https://solapuristreams.iptv18.top/app/windows-update.json.
#>
param(
    [Parameter(Mandatory)][string]$InstallerExe,
    [string]$SignatureFile = "",
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$BaseUrl,
    [string]$Notes = "Solapuri Streams Windows update.",
    [Parameter(Mandatory)][string]$Out = ".\windows-update.json"
)

$ErrorActionPreference = 'Stop'

$exeItem = Get-Item -LiteralPath $InstallerExe
if (-not $SignatureFile) {
    $SignatureFile = "$($exeItem.FullName).sig"
}
if (-not (Test-Path -LiteralPath $SignatureFile)) {
    throw "Signature file not found: $SignatureFile. Build with TAURI_SIGNING_PRIVATE_KEY set so Tauri produces .exe.sig."
}

$sig = (Get-Content -LiteralPath $SignatureFile -Raw).Trim()
$BaseUrl = $BaseUrl.TrimEnd('/')
$downloadUrl = "$BaseUrl/$([uri]::EscapeDataString($exeItem.Name))?v=$Version"
$pubDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")

$manifest = [ordered]@{
    version   = $Version
    notes     = $Notes
    pub_date  = $pubDate
    platforms = [ordered]@{
        "windows-x86_64"      = [ordered]@{
            signature = $sig
            url       = $downloadUrl
        }
        "windows-x86_64-nsis" = [ordered]@{
            signature = $sig
            url       = $downloadUrl
        }
    }
}

$json = $manifest | ConvertTo-Json -Depth 4
$outPath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine((Get-Location).Path, $Out))
[System.IO.File]::WriteAllText($outPath, $json, (New-Object System.Text.UTF8Encoding $false))
Write-Host "Wrote $outPath"
