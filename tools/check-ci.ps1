$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AeCredCi {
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
$null = [AeCredCi]::CredRead('git:https://github.com', 1, 0, [ref]$ptr)
$cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][AeCredCi+CREDENTIAL])
$token = ([Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, [int]($cred.CredentialBlobSize / 2))).TrimEnd([char]0)
[AeCredCi]::CredFree($ptr)
$h = @{ Authorization = 'Bearer ' + $token; Accept = 'application/vnd.github+json'; 'User-Agent' = 'ae-ci'; 'X-GitHub-Api-Version' = '2022-11-28' }
$api = 'https://api.github.com/repos/QIFANAI/dsh-abyssal-echo'
$runs = Invoke-RestMethod -Method GET -Uri ($api + '/actions/runs?per_page=10') -Headers $h
Write-Host ('total runs = ' + $runs.total_count)
foreach ($run in @($runs.workflow_runs)) {
  Write-Host ('  run ' + $run.id + ' · ' + $run.status + ' / ' + $run.conclusion + ' · ' + $run.name + ' · ' + $run.head_branch + ' · ' + $run.html_url)
  $jobs = Invoke-RestMethod -Method GET -Uri ($run.jobs_url + '?per_page=30') -Headers $h
  foreach ($j in @($jobs.jobs)) {
    Write-Host ('     job: ' + $j.name + ' -> ' + $j.status + ' / ' + $j.conclusion)
    foreach ($s in @($j.steps)) { Write-Host ('        - ' + $s.name + ' : ' + $s.conclusion) }
  }
}
Write-Host '--- workflows ---'
$wf = Invoke-RestMethod -Method GET -Uri ($api + '/actions/workflows') -Headers $h
foreach ($w in @($wf.workflows)) { Write-Host ('  ' + $w.name + ' · ' + $w.state + ' · ' + $w.path + ' · ' + $w.html_url) }