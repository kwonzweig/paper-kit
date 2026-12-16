# Offline fixture: every Task Scheduler and WSL entry point is replaced before use.
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$helper = Join-Path $repository 'scripts/windows/startup.ps1'
$launcher = Join-Path $repository 'scripts/windows/wsl-keepalive.js'
if (-not (Test-Path -LiteralPath $helper)) { throw 'The optional Windows startup helper is missing.' }
. $helper

$script:tasks = @{}
$script:registers = 0
$script:starts = 0
$script:checks = 0
function Get-PaperKitDistributions { @('Ubuntu', 'Ubuntu-24.04') }
function Get-ScheduledTask { param($TaskPath) @($script:tasks.Values | ForEach-Object { [pscustomobject]@{ TaskName = $_.Name; TaskPath = '\'; State = $_.State } }) }
function Export-ScheduledTask { param($TaskName, $TaskPath) $script:tasks[$TaskName].Xml }
function Register-ScheduledTask { throw 'Use the explicit native create-only registration boundary.' }
function New-Object {
  [CmdletBinding(DefaultParameterSetName='Type')]
  param([Parameter(Position=0,ParameterSetName='Type')][string]$TypeName, [Parameter(Position=1,ParameterSetName='Type')][object[]]$ArgumentList, [Parameter(ParameterSetName='Com')][string]$ComObject)
  if ($PSCmdlet.ParameterSetName -eq 'Com') { throw 'Native COM is forbidden in this offline fixture.' }
  Microsoft.PowerShell.Utility\New-Object @PSBoundParameters
}
function Get-PaperKitSchedulerService {
  $folder = [pscustomobject]@{}
  $folder | Add-Member ScriptMethod RegisterTask {
    param($Name, $Xml, $Flags, $UserId, $Password, $LogonType, $Sddl)
    if ($Flags -ne 2 -or $LogonType -ne 3 -or $null -ne $Password -or $UserId -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'Registration must be create-only, own interactive identity, without a password.' }
    if ($script:registrationCollision) { $script:tasks[$Name] = @{Name=$Name;Xml='foreign racing task';State='Ready'}; throw 'Task already exists' }
    if ($script:tasks.ContainsKey($Name)) { throw 'Task already exists' }
    $script:registers++
    $script:tasks[$Name] = @{ Name=$Name; Xml=$Xml; State='Ready' }
  }
  $service = [pscustomobject]@{ Folder=$folder }
  $service | Add-Member ScriptMethod Connect {}
  $service | Add-Member ScriptMethod GetFolder { param($Path) if ($Path -ne '\') { throw 'Wrong task folder' }; $this.Folder }
  $service
}
function Start-ScheduledTask { param($TaskName, $TaskPath) $script:starts++; $script:tasks[$TaskName].State = 'Running' }
function Assert-True($Value, $Message) { if (-not $Value) { throw $Message } }
function Assert-Throws([scriptblock]$Work, $Message) {
  $thrown = $false
  try { & $Work | Out-Null } catch { $thrown = $true }
  Assert-True $thrown $Message
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('paper-kit-windows-test-' + [Guid]::NewGuid().ToString())
[IO.Directory]::CreateDirectory($scratch) | Out-Null
try {
  $directory = Join-Path $scratch 'Private setup'
  $arguments = @{ Distribution = 'Ubuntu'; LinuxUser = 'runner'; InstanceId = 'fixture-1'; InstallDirectory = $directory }
  $installed = Invoke-PaperKitWindowsStartup -Action Install @arguments
  Assert-True ($installed.Verified -and $script:registers -eq 1 -and $script:starts -eq 0) 'Install must register exactly one verified task without starting it.'
  Assert-True (@(Get-ChildItem -LiteralPath $directory).Count -eq 1) 'Install must copy only the fixed launcher.'
  $taskName = 'PaperKit-fixture-1-WSL'
  $xml = [xml]$script:tasks[$taskName].Xml
  Assert-True ($xml.Task.Triggers.ChildNodes.Count -eq 1 -and $xml.Task.Triggers.LogonTrigger.UserId -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) 'Only the current-user logon trigger is allowed.'
  Assert-True ($xml.Task.Principals.Principal.LogonType -eq 'InteractiveToken' -and $xml.Task.Principals.Principal.RunLevel -eq 'LeastPrivilege') 'Task must use Interactive/Limited.'
  Assert-True ($xml.Task.Settings.MultipleInstancesPolicy -eq 'IgnoreNew' -and $xml.Task.Settings.ExecutionTimeLimit -eq 'PT0S') 'Task must ignore duplicate starts and have no deadline.'
  Assert-True ($xml.Task.Settings.RestartOnFailure.Count -eq '3' -and $xml.Task.Settings.RestartOnFailure.Interval -eq 'PT1M') 'Only three one-minute failure retries are allowed.'
  Assert-True ($xml.Task.Settings.DisallowStartIfOnBatteries -eq 'false' -and $xml.Task.Settings.StopIfGoingOnBatteries -eq 'false') 'Battery operation must be allowed.'
  Assert-True ($xml.Task.Actions.Exec.Command -eq (Join-Path $env:SystemRoot 'System32\wscript.exe')) 'Logon must start a GUI host, never a console host.'
  $copied = Join-Path $directory 'windows-wsl-keepalive.js'
  Assert-True ($xml.Task.Actions.Exec.Arguments -ceq ('//B //NoLogo //E:JScript "' + $copied + '" Ubuntu runner')) 'The GUI host must run only the fixed script and selected WSL identity.'
  $script:checks++

  Invoke-PaperKitWindowsStartup -Action Install @arguments | Out-Null
  Assert-True ($script:registers -eq 1 -and $script:starts -eq 0) 'Exact repeat install must not replace/start the task.'
  $script:checks++
  $started = Invoke-PaperKitWindowsStartup -Action Start @arguments
  Assert-True ($script:starts -eq 1 -and $started.TaskState -eq 'Running') 'Start must begin only the verified task.'
  $script:checks++

  $originalXml = $script:tasks[$taskName].Xml
  # Windows omits these default values when exporting a registered task.
  $script:tasks[$taskName].Xml = $originalXml.Replace('<RunLevel>LeastPrivilege</RunLevel>', '').Replace('<Enabled>true</Enabled>', '')
  $normalized = Invoke-PaperKitWindowsStartup -Action Status @arguments
  Assert-True $normalized.Verified 'Native omitted defaults must round-trip to the exact intended task.'
  $script:tasks[$taskName].Xml = $originalXml
  $script:checks++
  foreach ($changedXml in @($originalXml.Replace('PT0S', 'PT72H'), $originalXml.Replace('<Command>', '<Command>C:\foreign.exe<!--').Replace('</Command>', '--></Command>'), $originalXml.Replace('</LogonTrigger>', '<Repetition><Interval>PT1M</Interval></Repetition></LogonTrigger>'), $originalXml.Replace('<ExecutionTimeLimit>', '<RunOnlyIfIdle>true</RunOnlyIfIdle><ExecutionTimeLimit>'), $originalXml.Replace('<ExecutionTimeLimit>', '<AllowHardTerminate>false</AllowHardTerminate><ExecutionTimeLimit>'), $originalXml.Replace('<ExecutionTimeLimit>', '<Volatile>true</Volatile><ExecutionTimeLimit>'), $originalXml.Replace('LeastPrivilege', 'HighestAvailable'), $originalXml.Replace('<Enabled>true</Enabled>', '<Enabled>false</Enabled>'))) {
    $script:tasks[$taskName].Xml = $changedXml
    Assert-Throws { Invoke-PaperKitWindowsStartup -Action Install @arguments } 'Foreign task must not be overwritten.'
    Assert-Throws { Invoke-PaperKitWindowsStartup -Action Start @arguments } 'Foreign task must not be started.'
    Assert-True ($script:registers -eq 1 -and $script:starts -eq 1) 'Foreign task refusal caused a Scheduler mutation.'
  }
  $script:tasks[$taskName].Xml = $originalXml
  $script:checks++

  [IO.File]::WriteAllText($copied, 'foreign launcher')
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Install @arguments } 'Foreign launcher must not be overwritten.'
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Start @arguments } 'Foreign launcher must not be started.'
  Assert-True ([IO.File]::ReadAllText($copied) -eq 'foreign launcher') 'Foreign launcher bytes were changed.'
  [IO.File]::WriteAllBytes($copied, [IO.File]::ReadAllBytes($launcher))
  $script:checks++

  $fileAcl = New-Object Security.AccessControl.FileSecurity
  $fileAcl.SetAccessRuleProtection($true, $false); $fileAcl.SetOwner((Get-PaperKitIdentity).User)
  $fileAcl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new((Get-PaperKitIdentity).User, 'FullControl', 'Allow')))
  $fileAcl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-545'), 'Modify', 'Allow')))
  [IO.File]::SetAccessControl($copied, $fileAcl)
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Start @arguments } 'Matching bytes with a foreign-writable launcher ACL must not be started.'
  $fileAcl.SetAccessRuleProtection($false, $false)
  $fileAcl.RemoveAccessRuleAll(([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-545'), 'Modify', 'Allow')))
  [IO.File]::SetAccessControl($copied, $fileAcl)
  $script:checks++

  foreach ($invalid in @(@{Distribution='Ubuntu; whoami'}, @{Distribution='Missing'}, @{LinuxUser='runner & whoami'}, @{InstanceId='../foreign'}, @{InstallDirectory='relative'}, @{InstallDirectory='\\server\share\private'})) {
    $bad = $arguments.Clone(); foreach ($name in $invalid.Keys) { $bad[$name] = $invalid[$name] }
    Assert-Throws { Invoke-PaperKitWindowsStartup -Action Install @bad } 'Invalid input must be refused.'
  }
  Assert-True ($script:registers -eq 1 -and $script:starts -eq 1) 'Invalid input caused a Scheduler mutation.'
  $script:checks++

  $script:registrationCollision = $true
  $race = $arguments.Clone(); $race.InstanceId='fixture-race'; $race.InstallDirectory=Join-Path $scratch 'Race'
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Install @race } 'A task created during registration must not be replaced.'
  Assert-True ($script:tasks['PaperKit-fixture-race-WSL'].Xml -eq 'foreign racing task') 'Registration overwrote a racing foreign task.'
  $script:registrationCollision = $false
  $script:checks++

  $publicDirectory = Join-Path $scratch 'Not private'
  New-PaperKitPrivateDirectory -Path $publicDirectory -Identity (Get-PaperKitIdentity)
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner((Get-PaperKitIdentity).User)
  $acl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new((Get-PaperKitIdentity).User, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  $acl.AddAccessRule(([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-545'), 'ReadAndExecute', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  [IO.Directory]::SetAccessControl($publicDirectory, $acl)
  $bad = $arguments.Clone(); $bad.InstanceId = 'fixture-public'; $bad.InstallDirectory = $publicDirectory
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Install @bad } 'A nonprivate installation directory must be refused.'
  Assert-True (@(Get-ChildItem -LiteralPath $publicDirectory).Count -eq 0) 'Privacy refusal copied a launcher.'
  $script:checks++

  $missing = $arguments.Clone(); $missing.InstanceId = 'fixture-missing'; $missing.InstallDirectory = Join-Path $scratch 'Missing'
  $status = Invoke-PaperKitWindowsStartup -Action Status @missing
  Assert-True (-not $status.Installed -and -not (Test-Path -LiteralPath $missing.InstallDirectory)) 'Status must not create files or tasks.'
  $script:checks++

  $script:tasks[$taskName].Xml = $originalXml.Replace('wscript.exe', 'cscript.exe')
  Assert-Throws { Invoke-PaperKitWindowsStartup -Action Start @arguments } 'A console script host must not be started.'
  $script:checks++
  [pscustomobject]@{passed=$script:checks;mockRegistrations=$script:registers;mockStarts=$script:starts;note='Offline assertions use replaced Scheduler and WSL entry points; this output is not a native activity audit.'} | ConvertTo-Json
} finally {
  $resolved = [IO.Path]::GetFullPath($scratch)
  if (-not $resolved.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()), [StringComparison]::OrdinalIgnoreCase) -or -not ([IO.Path]::GetFileName($resolved)).StartsWith('paper-kit-windows-test-')) { throw 'Unsafe test cleanup target.' }
  Remove-Item -LiteralPath $resolved -Recurse -Force
}
