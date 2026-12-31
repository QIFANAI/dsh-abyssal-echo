$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AeCredLog {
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
$ptr = [IntPtr]::Zero
$null = [AeCredLog]::CredRead('git:https://github.com', 1, 0, [ref]$ptr)
$cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][AeCredLog+CREDENTIAL])
$token = ([Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, [int]($cred.CredentialBlobSize / 2))).TrimEnd([char]0)
[AeCredLog]::CredFree($ptr)
$h = @{ Authorization = 'Bearer ' + $token; Accept = 'application/vnd.github+json'; 'User-Agent' = 'ae-log'; 'X-GitHub-Api-Version' = '2022-11-28' }
$api = 'https://api.github.com/repos/QIFANAI/dsh-abyssal-echo'
$runs = Invoke-RestMethod -Method GET -Uri ($api + '/actions/runs?per_page=5') -Headers $h
$target = $null
foreach ($run in @($runs.workflow_runs)) {
  $jobs = Invoke-RestMethod -Method GET -Uri ($run.jobs_url + '?per_page=30') -Headers $h
  foreach ($j in @($jobs.jobs)) {
    if ($j.conclusion -eq 'failure' -and $j.name -like '*windows*') { $target = $j; break }
  }
  if ($target) { break }
}
if (-not $target) { Write-Host 'no failed windows job found'; exit 0 }
Write-Host ('job ' + $target.id + ' · ' + $target.name + ' · ' + $target.html_url)
$logFile = Join-Path $env:TEMP ('ae-job-' + $target.id + '.log')
& curl.exe --http1.1 --silent --show-error --ssl-no-revoke -L -H ('Authorization: Bearer ' + $token) -H 'User-Agent: ae-log' -o $logFile ('https://api.github.com/repos/QIFANAI/dsh-abyssal-echo/actions/jobs/' + $target.id + '/logs')
if (Test-Path $logFile) {
  $txt = Get-Content -LiteralPath $logFile -Raw
  Write-Host ('log bytes = ' + $txt.Length)
  Write-Host '--- tail 3000 chars ---'
  Write-Host $txt.Substring([Math]::Max(0, $txt.Length - 3000))
}