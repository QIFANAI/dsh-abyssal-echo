#requires -Version 5.1
<#
  dsh-abyssal-echo - publish this plugin to GitHub with zero local tooling.
  No git.exe and no gh CLI required: it talks to the GitHub REST API directly.

  Token source: Windows Credential Manager, target `git:https://github.com`.
  The token is never printed, logged or written to disk.

  Usage:
    powershell -NoProfile -ExecutionPolicy Bypass -File tools\publish-github.ps1
    powershell ... -Owner QIFANAI -Repo dsh-abyssal-echo -Tag v1.0.0
#>
[CmdletBinding()]
param(
  [string]$Owner     = 'QIFANAI',
  [string]$Repo      = 'dsh-abyssal-echo',
  [string]$Version   = '1.0.0',
  [string]$Tag       = 'v1.0.0',
  [string]$SourceDir = (Join-Path $PSScriptRoot '..'),
  [string]$AssetPath = '',
  [switch]$SkipRepo,
  [switch]$SkipRelease
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'
$ApiRoot  = 'https://api.github.com'
$UploadRoot = 'https://uploads.github.com'

# ---------------------------------------------------------------- credentials
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class AeCredReader {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags;
    public int Type;
    public IntPtr TargetName;
    public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize;
    public IntPtr CredentialBlob;
    public int Persist;
    public int AttributeCount;
    public IntPtr Attributes;
    public IntPtr TargetAlias;
    public IntPtr UserName;
  }

  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, int type, int reservedFlag, out IntPtr credPtr);

  [DllImport("advapi32.dll", SetLastError = true)]
  public static extern void CredFree(IntPtr cred);
}
'@

function Get-GitHubToken {
  $targets = @('git:https://github.com', 'git:https://github.com/', 'github:https://github.com')
  foreach ($t in $targets) {
    $ptr = [IntPtr]::Zero
    if ([AeCredReader]::CredRead($t, 1, 0, [ref]$ptr)) {
      try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][AeCredReader+CREDENTIAL])
        $charCount = [int]($cred.CredentialBlobSize / 2)
        if ($charCount -le 0) { continue }
        $bytes = [Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, $charCount)
        if ($bytes) { return $bytes.TrimEnd([char]0) }
      } finally {
        [AeCredReader]::CredFree($ptr)
      }
    }
  }
  throw 'GitHub token not found in Windows Credential Manager (target: git:https://github.com).'
}

$token = Get-GitHubToken
$headers = @{
  Authorization = 'Bearer ' + $token
  Accept       = 'application/vnd.github+json'
  'User-Agent' = 'dsh-abyssal-echo-publisher'
  'X-GitHub-Api-Version' = '2022-11-28'
}
function Write-Step($m) { Write-Host ('==> ' + $m) -ForegroundColor Cyan }
function Write-Ok($m)   { Write-Host ('    ' + $m) -ForegroundColor Green }

function Invoke-Api {
  param([string]$Method, [string]$Uri, $Body = $null, [string]$ContentType = 'application/json')
  $h = @{}
  foreach ($k in $headers.Keys) { $h[$k] = $headers[$k] }
  $p = @{ Method = $Method; Uri = $Uri; Headers = $h; ErrorAction = 'Stop' }
  if ($null -ne $Body) {
    if ($Body -is [string]) { $p['Body'] = [Text.Encoding]::UTF8.GetBytes($Body) }
    elseif ($Body -is [byte[]]) { $p['Body'] = $Body }
    else { $p['Body'] = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 12)) }
    $p['ContentType'] = $ContentType
  }
  try {
    return Invoke-RestMethod @p
  } catch {
    $msg = $_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $msg = $_.ErrorDetails.Message }
    throw ($Method + ' ' + $Uri + ' failed: ' + $msg)
  }
}

# ---------------------------------------------------------------- source tree
$SourceDir = (Resolve-Path $SourceDir).Path
if (-not $AssetPath) {
  $guess = Join-Path (Split-Path $SourceDir -Parent) ([IO.Path]::GetFileName($SourceDir) + '-' + $Version + '.tgz')
  $guess = Join-Path 'E:\agent作战大屏' '安装包' ('dsh-abyssal-echo-' + $Version + '.tgz')
  $AssetPath = $guess
}
if (-not (Test-Path $AssetPath)) { throw ('Release asset not found: ' + $AssetPath) }
$AssetPath = (Resolve-Path $AssetPath).Path

$excludeDirs = @('node_modules', '.git', 'releases', '_verify_pkg', '_verify', '.tmp')
$files = Get-ChildItem -LiteralPath $SourceDir -Recurse -File -Force | Where-Object {
  $rel = $_.FullName.Substring($SourceDir.Length).TrimStart('\')
  $parts = $rel -split '\\'
  -not ($parts | Where-Object { $excludeDirs -contains $_ })
} | Sort-Object FullName

Write-Step ('Source: ' + $SourceDir)
Write-Ok ($files.Count.ToString() + ' files queued for commit')

# ---------------------------------------------------------------- repository
if (-not $SkipRepo) {
  Write-Step ('Ensuring repository ' + $Owner + '/' + $Repo)
  $repoInfo = $null
  try {
    $repoInfo = Invoke-Api -Method GET -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo)
    Write-Ok ('repository exists (default branch: ' + $repoInfo.default_branch + ')')
  } catch {
    $repoInfo = Invoke-Api -Method POST -Uri ($ApiRoot + '/user/repos') -Body @{
      name        = $Repo
      description = 'Abyssal Echo - a DeepSeek Harness (DSH) plugin that turns Agent runs into a WebGL2 deep-sea sonar theatre. Live session telemetry (read-only, privacy-first) or a 150s offline replay.'
      private     = $false
      auto_init   = $false
      has_issues  = $true
      has_wiki    = $true
      license_template = 'mit'
    }
    Write-Ok ('repository created (public)')
  }

  Write-Step 'Uploading blobs'
  $entries = @()
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($SourceDir.Length).TrimStart('\').Replace('\', '/')
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    $b64   = [Convert]::ToBase64String($bytes)
    $blob  = Invoke-Api -Method POST -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/blobs') -Body @{ content = $b64; encoding = 'base64' }
    $mode  = '100644'
    if ($f.Extension -eq '.sh' -or $f.Extension -eq '.cmd') { $mode = '100755' }
    $entries += @{ path = $rel; mode = $mode; type = 'blob'; sha = $blob.sha }
  }
  Write-Ok ($entries.Count.ToString() + ' blobs staged')

  Write-Step 'Creating tree'
  $tree = Invoke-Api -Method POST -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/trees') -Body @{ tree = $entries }

  Write-Step 'Creating commit'
  $parents = @()
  try {
    $head = Invoke-Api -Method GET -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/ref/heads/main')
    $parents = @($head.object.sha)
  } catch {
    $parents = @()
  }
  $commit = Invoke-Api -Method POST -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/commits') -Body @{
    message = 'Publish dsh-abyssal-echo ' + $Version + ' (full source, docs, screenshots, CI)'
    tree    = $tree.sha
    parents = $parents
  }
  Write-Ok ('commit ' + $commit.sha)

  Write-Step 'Updating refs/heads/main'
  try {
    Invoke-Api -Method PATCH -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/refs/heads/main') -Body @{ sha = $commit.sha; force = $false } | Out-Null
  } catch {
    Invoke-Api -Method POST -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/refs') -Body @{ ref = 'refs/heads/main'; sha = $commit.sha } | Out-Null
  }
  Write-Ok 'main updated'

  Write-Step ('Syncing tag ' + $Tag)
  try {
    $tagRef = Invoke-Api -Method GET -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/ref/tags/' + $Tag)
    if ($tagRef.object.sha -ne $commit.sha) {
      Invoke-Api -Method PATCH -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/git/refs/tags/' + $Tag) -Body @{ sha = $commit.sha; force = $true } | Out-Null
      Write-Ok ('tag moved ' + $tagRef.object.sha.Substring(0,7) + ' -> ' + $commit.sha.Substring(0,7))
    } else {
      Write-Ok ('tag already at ' + $commit.sha.Substring(0,7))
    }
  } catch { Write-Warn ('tag sync skipped: ' + $_.Exception.Message) }

  Write-Step 'Repository settings'
  try {
    Invoke-Api -Method PATCH -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo) -Body @{
      has_issues      = $true
      has_wiki        = $false
      default_branch  = 'main'
      description     = 'Abyssal Echo - a DeepSeek Harness (DSH) plugin that turns Agent runs into a WebGL2 deep-sea sonar theatre. Live session telemetry (read-only, privacy-first) or a 150s offline replay.'
    } | Out-Null
    Write-Ok 'description + default branch set'
  } catch { Write-Warn ('settings skipped: ' + $_.Exception.Message) }

  Write-Step 'Repository topics'
  try {
    Invoke-Api -Method PUT -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/topics') -Body @{
      names = @('dsh','deepseek-harness','dsh-plugin','agent','telemetry','webgl2','dashboard','sonar','deepsea','visualization')
    } | Out-Null
    Write-Ok 'topics set'
  } catch { Write-Warn ('topics skipped: ' + $_.Exception.Message) }
}

# ---------------------------------------------------------------- release
$release = $null
if (-not $SkipRelease) {
  Write-Step ('Preparing release ' + $Tag)
  $release = $null
  try {
    $release = Invoke-Api -Method GET -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/tags/' + $Tag)
    Write-Ok ('release exists (id ' + $release.id + ')')
  } catch { $release = $null }

  $notes = @"
## dsh-abyssal-echo $Version

DeepSeek Harness (DSH) plugin that turns Agent runs into a WebGL2 deep-sea sonar theatre.

- **Live mode** (default): read-only subscription to DSH 0.4 session events - session / turn / step / tool call / tool result / usage / approval / compaction / team task / job / subagent. No conversation body is read, forwarded or stored; tool arguments are reduced to tool name + <=28 char summary.
- **Replay mode**: the complete 150 second offline sonar theatre demo, no session access at all.
- **Zero runtime dependencies**: Node built-ins + browser standards only. No npm deps, no install scripts, no native binaries, no network calls. Windows / macOS / Linux.
- Full source, docs and screenshots are in the repository.

### Install

Download the asset below, then drop it into a DSH conversation:

    Install this local plugin package.

`INSTALL_FOR_DSH.md` inside the package tells the DSH Agent exactly how to call `plugin_manager install_bundle`. Restart DSH once if asked.

### Verify

    node scripts/host-smoke.mjs     # 92 offline host assertions, zero dependencies

MIT licensed. All graphics, shaders, script and code are original to this project.
"@

  if ($null -eq $release) {
    Write-Step 'Creating release'
    $release = Invoke-Api -Method POST -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases') -Body @{
      tag_name     = $Tag
      name         = 'dsh-abyssal-echo ' + $Version
      body         = $notes
      draft        = $false
      prerelease   = $false
      target_commitish = 'main'
    }
    Write-Ok ('release created (id ' + $release.id + ')')
  } else {
    Write-Step 'Updating release body'
    $release = Invoke-Api -Method PATCH -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/' + $release.id) -Body @{ body = $notes; name = 'dsh-abyssal-echo ' + $Version }
  }

  $assetName = [IO.Path]::GetFileName($AssetPath)
  $existing = @($release.assets | Where-Object { $_.name -eq $assetName })
  foreach ($a in $existing) {
    Write-Step ('Replacing asset ' + $assetName)
    Invoke-Api -Method DELETE -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/assets/' + $a.id) | Out-Null
  }

  Write-Step ('Uploading ' + $assetName + ' (' + [math]::Round((Get-Item $AssetPath).Length / 1KB, 1) + ' KB)')
  # The asset upload is delegated to upload-asset.ps1, which uses the system curl.exe
  # (HTTP/1.1 + --ssl-no-revoke). PowerShell's Invoke-WebRequest -InFile is unreliable for
  # multi-MB bodies on this platform (the connection gets reset mid-transfer).
  $uploader = Join-Path $PSScriptRoot 'upload-asset.ps1'
  if (-not (Test-Path $uploader)) { throw 'tools/upload-asset.ps1 is missing' }
  & $uploader -Owner $Owner -Repo $Repo -Tag $Tag -AssetPath $AssetPath
  Write-Ok 'asset uploaded'
}

# ---------------------------------------------------------------- report
Write-Host ''
Write-Step 'Result'
Write-Host ('  repository : ' + $ApiRoot.Replace('https://api.github.com', 'https://github.com') + '/' + $Owner + '/' + $Repo)
if ($release) {
  Write-Host ('  release    : ' + $release.html_url)
  foreach ($a in $release.assets) { Write-Host ('  asset     : ' + $a.browser_download_url) }
}
Write-Host ''