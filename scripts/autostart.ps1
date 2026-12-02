param(
  [switch]$Install,
  [switch]$Remove,
  [string]$TaskName = 'HoloHQ',
  [string]$Node,
  [string]$Entry
)
$ErrorActionPreference = 'Stop'
$taskName = $TaskName
$root = Split-Path -Parent $PSScriptRoot
if ($Install -eq $Remove) { Write-Error 'Usage: autostart.ps1 -Install | -Remove [-TaskName name] [-Node path] [-Entry path]'; exit 2 }
if ($Remove) {
  if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "Task '$taskName' removed."
  } else { Write-Host "Task '$taskName' not found." }
  exit 0
}
if (-not $Node) { $Node = (Get-Command node -ErrorAction Stop).Source }
if (-not $Entry) { $Entry = Join-Path $root 'dist\server\server\index.js' }
$vbs = Join-Path $root 'scripts\start-hidden.vbs'
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"{0}" "{1}" "{2}"' -f $vbs, $Node, $Entry) -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host "Task '$taskName' installed (runs at logon of $user)."
