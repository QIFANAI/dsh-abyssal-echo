#requires -Version 5.1
<#
  Upload a release asset to GitHub without git.exe / gh CLI, using the system curl.exe.
  Token comes from Windows Credential Manager (git:https://github.com) and is never printed.
  curl reads the Authorization header from a temp file so the token never lands in a command line.
#>
[CmdletBinding()]
param(
  [string]$Owner     = 'QIFANAI',
  [string]$Repo      = 'dsh-abyssal-echo',
  [string]$Tag       = 'v1.0.0',
  [string]$AssetPath = 'E:\agent作战大屏\安装包\dsh-abyssal-echo-1.0.0.tgz',
  [string]$ApiRoot   = 'https://api.github.com',
  [string]$UploadRoot = 'https://uploads.github.com'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class AeCredReader2 {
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
  foreach ($t in @('git:https://github.com', 'git:https://github.com/', 'github:https://github.com')) {
    $ptr = [IntPtr]::Zero
    if ([AeCredReader2]::CredRead($t, 1, 0, [ref]$ptr)) {
      try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][AeCredReader2+CREDENTIAL])
        $charCount = [int]($cred.CredentialBlobSize / 2)
        if ($charCount -gt 0) {
          return ([Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, $charCount)).TrimEnd([char]0)
        }
      } finally { [AeCredReader2]::CredFree($ptr) }
    }
  }
  throw 'GitHub token not found in Windows Credential Manager.'
}

$token    = Get-GitHubToken
$assetName = [IO.Path]::GetFileName($AssetPath)
if (-not (Test-Path $AssetPath)) { throw ('asset not found: ' + $AssetPath) }

$apiHeaders = @{
  Authorization = 'Bearer ' + $token
  Accept       = 'application/vnd.github+json'
  'User-Agent' = 'dsh-abyssal-echo-publisher'
  'X-GitHub-Api-Version' = '2022-11-28'
}

Write-Host '==> looking up release ' $Tag
$release = Invoke-RestMethod -Method GET -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/tags/' + $Tag) -Headers $apiHeaders
Write-Host ('    release id ' + $release.id + ' · assets: ' + @($release.assets).Count)

foreach ($a in @($release.assets)) {
  if ($a.name -eq $assetName) {
    Write-Host '    removing stale asset id' $a.id
    Invoke-RestMethod -Method DELETE -Uri ($ApiRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/assets/' + $a.id) -Headers $apiHeaders | Out-Null
  }
}

# stage on an ASCII path so curl and the OS handle the file name cleanly
$stage = Join-Path $env:TEMP ('ae-upload-' + $assetName)
Copy-Item -LiteralPath $AssetPath -Destination $stage -Force
$stageSize = (Get-Item $stage).Length
Write-Host ('    staged ' + $stage + ' (' + [math]::Round($stageSize / 1KB, 1) + ' KB)')

$hdrFile = Join-Path $env:TEMP ('ae-curl-headers-' + [guid]::NewGuid().ToString('N') + '.txt')
Set-Content -LiteralPath $hdrFile -Value ('Authorization: Bearer ' + $token) -Encoding utf8NoBOM

$uploadUri = $UploadRoot + '/repos/' + $Owner + '/' + $Repo + '/releases/' + $release.id + '/assets?name=' + [uri]::EscapeDataString($assetName)
Write-Host '==> uploading via curl.exe (HTTP/1.1, retry x3)'

$outFile = Join-Path $env:TEMP ('ae-curl-out-' + [guid]::NewGuid().ToString('N') + '.json')
$curlArgs = @(
  '--http1.1', '--silent', '--show-error', '--ssl-no-revoke',
  '--retry', '3', '--retry-delay', '2', '--retry-all-errors',
  '--connect-timeout', '20', '--max-time', '600',
  '-X', 'POST',
  '-H', ('Content-Type: application/octet-stream'),
  '-H', 'User-Agent: dsh-abyssal-echo-publisher',
  '-H', ('@' + $hdrFile),
  '--data-binary', ('@' + $stage),
  '-o', $outFile,
  '-w', '%{http_code}',
  $uploadUri
)

$code = (& curl.exe @curlArgs) -join ''
$body = if (Test-Path $outFile) { Get-Content -LiteralPath $outFile -Raw } else { '' }

# scrub the temp credential file no matter what happened
try { Set-Content -LiteralPath $hdrFile -Value '' -Encoding utf8NoBOM } catch {}
try { Remove-Item -LiteralPath $hdrFile -Force } catch {}
try { Remove-Item -LiteralPath $outFile -Force } catch {}

Write-Host ('    http status: ' + $code)
if ($code -ne '201' -and $code -ne '200') {
  Write-Host ('    response: ' + $body)
  throw ('upload failed with HTTP ' + $code)
}
$up = $body | ConvertFrom-Json
Write-Host ''
Write-Host '  asset id          : ' $up.id
Write-Host '  asset size        : ' $up.size + ' bytes'
Write-Host '  browser_download  : ' $up.browser_download_url
Write-Host ''
try { Remove-Item -LiteralPath $stage -Force } catch {}