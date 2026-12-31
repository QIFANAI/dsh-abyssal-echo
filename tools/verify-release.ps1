#requires -Version 5.1
<#
  End-to-end verification of the published GitHub release:
  repo metadata -> tag -> release assets -> download -> sha256 -> extract -> host smoke.
  Token is read from Windows Credential Manager and never printed.
#>
[CmdletBinding()]
param(
  [string]$OwnerName = 'QIFANAI',
  [string]$RepoName  = 'dsh-abyssal-echo',
  [string]$TagName   = 'v1.0.0',
  [string]$ExpectedSha256 = '01b05b7ea98e04528f88e527610ab05553971c53bc0a1c275990e7117bf347f5',
  [string]$ApiRoot = 'https://api.github.com'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class AeCredReader3 {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public IntPtr TargetName; public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public IntPtr TargetAlias; public IntPtr UserName;
  }
  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, int type, int reservedFlag, out IntPtr credPtr);
  [DllImport("advapi32.dll", SetLastError = true)]
  public static extern void CredFree(IntPtr cred);
}
'@

function Get-GitHubToken {
  foreach ($t in @('git:https://github.com', 'git:https://github.com/', 'github:https://github.com')) {
    $ptr = [IntPtr]::Zero
    if ([AeCredReader3]::CredRead($t, 1, 0, [ref]$ptr)) {
      try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][AeCredReader3+CREDENTIAL])
        $n = [int]($cred.CredentialBlobSize / 2)
        if ($n -gt 0) { return ([Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, $n)).TrimEnd([char]0) }
      } finally { [AeCredReader3]::CredFree($ptr) }
    }
  }
  throw 'GitHub token not found.'
}

$token = Get-GitHubToken
$hdrs = @{ Authorization = 'Bearer ' + $token; Accept = 'application/vnd.github+json'; 'User-Agent' = 'dsh-abyssal-echo-verify'; 'X-GitHub-Api-Version' = '2022-11-28' }
$repoApi = $ApiRoot + '/repos/' + $OwnerName + '/' + $RepoName
$script:failCount = 0
function Check($ok, $msg) {
  if ($ok) { Write-Host ('  [PASS] ' + $msg) -ForegroundColor Green }
  else { Write-Host ('  [FAIL] ' + $msg) -ForegroundColor Red; $script:failCount++ }
}

Write-Host '==> repository'
$raw = Invoke-WebRequest -Uri $repoApi -Headers $hdrs -UseBasicParsing
Write-Host ('    http ' + $raw.StatusCode + ' · ' + $raw.Content.Length + ' bytes')
$repoInfo = $raw.Content | ConvertFrom-Json
Check ($repoInfo.visibility -eq 'public') ('visibility = ' + $repoInfo.visibility)
Check ($repoInfo.default_branch -eq 'main') ('default branch = ' + $repoInfo.default_branch)
Check ($null -ne $repoInfo.license -and $repoInfo.license.spdx_id -eq 'MIT') ('license = ' + $(if ($repoInfo.license) { $repoInfo.license.spdx_id } else { 'none' }))
Check (-not $repoInfo.private) 'repository is public'
Check ([bool]$repoInfo.description) ('description: ' + $repoInfo.description)
Check (@($repoInfo.topics).Count -ge 5) ('topics (' + @($repoInfo.topics).Count + '): ' + (@($repoInfo.topics) -join ', '))

Write-Host '==> branch head'
$branch = Invoke-RestMethod -Method GET -Uri ($repoApi + '/branches/main') -Headers $hdrs
Write-Host ('    main = ' + $branch.commit.sha)

Write-Host '==> tag'
$ref = Invoke-RestMethod -Method GET -Uri ($repoApi + '/git/ref/tags/' + $TagName) -Headers $hdrs
$tagSha = $ref.object.sha
if ($ref.object.type -eq 'tag') {
  $tagObj = Invoke-RestMethod -Method GET -Uri ($repoApi + '/git/tags/' + $tagSha) -Headers $hdrs
  $tagSha = $tagObj.object.sha
}
Check ($tagSha -eq $branch.commit.sha) ('tag ' + $TagName + ' -> ' + $tagSha + ' | matches main: ' + ($tagSha -eq $branch.commit.sha))

Write-Host '==> tree'
$tree = Invoke-RestMethod -Method GET -Uri ($repoApi + '/git/trees/' + $branch.commit.sha + '?recursive=1') -Headers $hdrs
$paths = @($tree.tree | Where-Object { $_.type -eq 'blob' } | ForEach-Object { $_.path })
Check ($paths.Count -ge 40) ('tracked files = ' + $paths.Count)
foreach ($must in @('index.js','lib/telemetry.mjs','lib/settings.mjs','lib/screen.mjs','lib/client.js','assets/screen.html','src/screen/live.js','src/screen/live.css','src/screen/v4/data.js','src/screen/v4/engine.js','src/screen/v4/ui.js','src/screen/v4/style.css','src/screen/v4/template.html','cordis.patch.yml','package.json','icon.svg','locale/zh.json','locale/en.json','scripts/host-smoke.mjs','scripts/build.mjs','scripts/pack.mjs','README.md','INSTALL.md','INSTALL_FOR_DSH.md','CHANGELOG.md','LICENSE','docs/DETAIL.md','docs/DETAIL.zh.md','.github/workflows/ci.yml','.gitignore','tools/publish-github.ps1','tools/upload-asset.ps1')) {
  Check ($paths -contains $must) ('contains ' + $must)
}
$shots = @($paths | Where-Object { $_ -like 'docs/screenshots/*.png' })
Check ($shots.Count -eq 8) ('screenshots = ' + $shots.Count + '/8')
Check (-not ($paths | Where-Object { $_ -like 'node_modules/*' })) 'no node_modules committed'
Check (-not ($paths | Where-Object { $_ -like 'releases/*' })) 'no releases dir committed'

Write-Host '==> release'
$rel = Invoke-RestMethod -Method GET -Uri ($repoApi + '/releases/tags/' + $TagName) -Headers $hdrs
Check (-not $rel.draft) 'release is published (not a draft)'
Check (-not $rel.prerelease) 'release is not a prerelease'
Check (@($rel.assets).Count -ge 1) ('assets = ' + @($rel.assets).Count)
$asset = @($rel.assets | Where-Object { $_.name -eq 'dsh-abyssal-echo-1.0.0.tgz' })[0]
Check ($null -ne $asset) 'installer asset present'
Check ($asset.size -gt 1000000) ('asset size = ' + $asset.size + ' bytes')
Write-Host ('    download: ' + $asset.browser_download_url)

Write-Host '==> downloading asset (unauthenticated, as a user would)'
$dl = Join-Path $env:TEMP 'ae-verify-dsh-abyssal-echo-1.0.0.tgz'
& curl.exe --http1.1 --silent --show-error --ssl-no-revoke -L -o $dl $asset.browser_download_url
if (-not (Test-Path $dl)) { throw 'download failed' }
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $dl).Hash.ToLowerInvariant()
Check ($sha -eq $ExpectedSha256) ('sha256 = ' + $sha)
Check ((Get-Item $dl).Length -eq $asset.size) ('downloaded size = ' + (Get-Item $dl).Length + ' (matches GitHub-reported size)')

Write-Host '==> extracting and running the published package'
$ex = Join-Path $env:TEMP 'ae-verify-extract'
New-Item -ItemType Directory -Force -Path $ex | Out-Null
& tar.exe -xzf $dl -C $ex
if ($LASTEXITCODE -ne 0) { throw 'extract failed' }
$node = 'E:/dsh/resources/runtime/primary-runtime/dependencies/node/bin/node.exe'
if (-not (Test-Path $node)) { $node = 'node' }
& $node (Join-Path $ex 'package/scripts/host-smoke.mjs')
Check ($LASTEXITCODE -eq 0) 'published package passes host smoke'
Check (Test-Path (Join-Path $ex 'package/docs/screenshots/01-dsh-launcher.png')) 'published package ships screenshots'
Check (Test-Path (Join-Path $ex 'package/assets/screen.html')) 'published package ships assets/screen.html'

Write-Host ''
if ($script:failCount -eq 0) { Write-Host 'RELEASE VERIFY OK - all checks passed' -ForegroundColor Green }
else { Write-Host ('RELEASE VERIFY FAILED - ' + $script:failCount + ' check(s) failed') -ForegroundColor Red; exit 1 }