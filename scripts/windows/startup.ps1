#requires -Version 5.1
[CmdletBinding()]
param(
  [ValidateSet('Install', 'Status', 'Start')][string]$Action = 'Status',
  [string]$Distribution,
  [string]$LinuxUser,
  [string]$InstanceId,
  [string]$InstallDirectory
)

function Get-PaperKitIdentity { [Security.Principal.WindowsIdentity]::GetCurrent() }
function Get-PaperKitSchedulerService { New-Object -ComObject 'Schedule.Service' }

function Register-PaperKitScheduledTask {
  param([string]$Name, [string]$Xml, [string]$UserId)
  $service = Get-PaperKitSchedulerService
  $service.Connect()
  # TASK_CREATE=2 refuses replacement; TASK_LOGON_INTERACTIVE_TOKEN=3 stores no password.
  $service.GetFolder('\').RegisterTask($Name, $Xml, 2, $UserId, $null, 3, $null) | Out-Null
}

function Get-PaperKitDistributions {
  $result = & (Join-Path $env:SystemRoot 'System32\wsl.exe') --list --quiet
  if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect existing WSL distributions.' }
  @($result | ForEach-Object { $_.Replace([string][char]0, '').Trim() } | Where-Object { $_ })
}

function Assert-PaperKitPath {
  param([string]$Path)
  if ($Path -notmatch '^[A-Za-z]:\\' -or $Path -match '[\x00-\x1f"*?]' -or [IO.Path]::GetFullPath($Path) -cne $Path -or $Path.TrimEnd('\') -eq [IO.Path]::GetPathRoot($Path).TrimEnd('\')) { throw 'Use an explicit normalized absolute Windows installation directory.' }
  for ($cursor = $Path; $cursor; $cursor = [IO.Path]::GetDirectoryName($cursor)) {
    if (Test-Path -LiteralPath $cursor) {
      $item = Get-Item -LiteralPath $cursor -Force -ErrorAction Stop
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Installation paths cannot traverse links or junctions.' }
    }
  }
}

function Assert-PaperKitPrivateDirectory {
  param([string]$Path, $Identity)
  Assert-PaperKitPath $Path
  if (-not [IO.Directory]::Exists($Path)) { throw 'The installation directory is missing.' }
  Assert-PaperKitPrivateAccess $Path $Identity
}

function Assert-PaperKitPrivateAccess {
  param([string]$Path, $Identity)
  $acl = Get-Acl -LiteralPath $Path -ErrorAction Stop
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $Identity.User.Value) { throw 'The installation path must be owned by the current user.' }
  $allowed = @($Identity.User.Value, 'S-1-5-18', 'S-1-5-32-544')
  foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $allowed) { throw 'The installation path grants access to another principal.' }
  }
}

function New-PaperKitPrivateDirectory {
  param([string]$Path, $Identity)
  Assert-PaperKitPath $Path
  if (Test-Path -LiteralPath $Path) { Assert-PaperKitPrivateDirectory $Path $Identity; return }
  if (-not [IO.Directory]::Exists([IO.Path]::GetDirectoryName($Path))) { throw 'Create the selected installation parent directory first.' }
  [IO.Directory]::CreateDirectory($Path) | Out-Null
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner($Identity.User)
  $rule = [Security.AccessControl.FileSystemAccessRule]::new($Identity.User, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
  $acl.AddAccessRule($rule)
  Set-Acl -LiteralPath $Path -AclObject $acl -ErrorAction Stop
  Assert-PaperKitPrivateDirectory $Path $Identity
}

function Get-PaperKitScheduledTask {
  param([string]$Name)
  $found = @(Get-ScheduledTask -TaskPath '\' -ErrorAction Stop | Where-Object { $_.TaskName -ceq $Name })
  if ($found.Count -gt 1) { throw 'Multiple scheduled tasks match the fixed name.' }
  if ($found.Count) { $found[0] }
}

function Get-PaperKitTaskProjection {
  param([string]$Xml)
  $document = [xml]$Xml
  $namespace = New-Object Xml.XmlNamespaceManager($document.NameTable)
  $namespace.AddNamespace('t', 'http://schemas.microsoft.com/windows/2004/02/mit/task')
  function Value([string]$Query, [string]$Default) {
    $node = $document.SelectSingleNode('/t:Task/' + $Query, $namespace)
    if (-not $node) {
      if ($PSBoundParameters.ContainsKey('Default')) { return $Default }
      throw "Scheduled task is missing $Query."
    }
    $node.InnerText
  }
  foreach ($group in @('Triggers', 'Principals', 'Actions')) {
    if ($document.SelectNodes('/t:Task/t:' + $group + '/*', $namespace).Count -ne 1) { throw "Unexpected scheduled task $group." }
  }
  $trigger = $document.SelectSingleNode('/t:Task/t:Triggers/t:LogonTrigger', $namespace)
  if (-not $trigger -or @($trigger.ChildNodes | Where-Object { $_.NodeType -eq 'Element' -and $_.LocalName -notin @('Enabled', 'UserId') }).Count) { throw 'Only the exact user-logon trigger is allowed.' }
  $principal = $document.SelectSingleNode('/t:Task/t:Principals/t:Principal', $namespace)
  if (@($principal.ChildNodes | Where-Object { $_.NodeType -eq 'Element' -and $_.LocalName -notin @('UserId', 'LogonType', 'RunLevel') }).Count) { throw 'Unexpected scheduled task principal options.' }
  $sid = Value 't:Principals/t:Principal/t:UserId'
  if ($sid -notmatch '^S-1-') { $sid = ([Security.Principal.NTAccount]::new($sid)).Translate([Security.Principal.SecurityIdentifier]).Value }
  $triggerSid = Value 't:Triggers/t:LogonTrigger/t:UserId'
  if ($triggerSid -notmatch '^S-1-') { $triggerSid = ([Security.Principal.NTAccount]::new($triggerSid)).Translate([Security.Principal.SecurityIdentifier]).Value }
  [ordered]@{
    Principal = [ordered]@{ UserId=$sid; LogonType=(Value 't:Principals/t:Principal/t:LogonType'); RunLevel=(Value 't:Principals/t:Principal/t:RunLevel' 'LeastPrivilege') }
    Trigger = [ordered]@{ Kind='LogonTrigger'; UserId=$triggerSid; Enabled=(Value 't:Triggers/t:LogonTrigger/t:Enabled' 'true') }
    Action = [ordered]@{ Command=(Value 't:Actions/t:Exec/t:Command'); Arguments=(Value 't:Actions/t:Exec/t:Arguments'); WorkingDirectory=(Value 't:Actions/t:Exec/t:WorkingDirectory') }
    Settings = [ordered]@{
      Enabled=(Value 't:Settings/t:Enabled' 'true'); MultipleInstances=(Value 't:Settings/t:MultipleInstancesPolicy')
      ExecutionTimeLimit=[Xml.XmlConvert]::ToTimeSpan((Value 't:Settings/t:ExecutionTimeLimit')).TotalSeconds
      DisallowStartIfOnBatteries=(Value 't:Settings/t:DisallowStartIfOnBatteries'); StopIfGoingOnBatteries=(Value 't:Settings/t:StopIfGoingOnBatteries')
      RestartInterval=[Xml.XmlConvert]::ToTimeSpan((Value 't:Settings/t:RestartOnFailure/t:Interval')).TotalSeconds; RestartCount=(Value 't:Settings/t:RestartOnFailure/t:Count')
      RunOnlyIfIdle=(Value 't:Settings/t:RunOnlyIfIdle' 'false'); RunOnlyIfNetworkAvailable=(Value 't:Settings/t:RunOnlyIfNetworkAvailable' 'false')
      AllowStartOnDemand=(Value 't:Settings/t:AllowStartOnDemand' 'true'); StartWhenAvailable=(Value 't:Settings/t:StartWhenAvailable' 'false')
      AllowHardTerminate=(Value 't:Settings/t:AllowHardTerminate' 'true'); DisallowStartOnRemoteAppSession=(Value 't:Settings/t:DisallowStartOnRemoteAppSession' 'false')
      Volatile=(Value 't:Settings/t:Volatile' 'false')
      WakeToRun=(Value 't:Settings/t:WakeToRun' 'false'); Hidden=(Value 't:Settings/t:Hidden' 'false'); Priority=(Value 't:Settings/t:Priority' '7')
    }
  }
}

function Invoke-PaperKitWindowsStartup {
  [CmdletBinding()]
  param([ValidateSet('Install', 'Status', 'Start')][string]$Action, [string]$Distribution, [string]$LinuxUser, [string]$InstanceId, [string]$InstallDirectory)
  $ErrorActionPreference = 'Stop'
  if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'This optional helper requires Windows.' }
  if ($Distribution -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' -or $LinuxUser -notmatch '^[A-Za-z_][A-Za-z0-9_-]{0,31}$' -or $InstanceId -notmatch '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$') { throw 'Invalid distribution, Linux user or instance identifier.' }
  Assert-PaperKitPath $InstallDirectory
  if ($Distribution -cnotin @(Get-PaperKitDistributions)) { throw 'Select an existing distribution by its exact registered name.' }
  $identity = Get-PaperKitIdentity
  $sid = $identity.User.Value
  $name = "PaperKit-$InstanceId-WSL"
  $destination = Join-Path $InstallDirectory 'windows-wsl-keepalive.js'
  $source = Join-Path $PSScriptRoot 'wsl-keepalive.js'
  $sourceItem = Get-Item -LiteralPath $source -Force
  if ($sourceItem.PSIsContainer -or ($sourceItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'The fixed launcher source must be a regular file.' }
  $expectedBytes = [IO.File]::ReadAllBytes($source)
  # A console host can open a terminal before it parses its own window options.
  $scriptHost = Join-Path $env:SystemRoot 'System32\wscript.exe'
  if (-not [IO.File]::Exists($scriptHost)) { throw 'The Windows Script Host executable is missing.' }
  $arguments = '//B //NoLogo //E:JScript "' + $destination + '" ' + $Distribution + ' ' + $LinuxUser
  $escape = { param($Text) [Security.SecurityElement]::Escape($Text) }
  $taskXml = @"
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Paper Kit WSL lifetime for $InstanceId.</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>$sid</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><Enabled>true</Enabled><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>3</Count></RestartOnFailure></Settings>
  <Actions Context="Author"><Exec><Command>$(& $escape $scriptHost)</Command><Arguments>$(& $escape $arguments)</Arguments><WorkingDirectory>$(& $escape $InstallDirectory)</WorkingDirectory></Exec></Actions>
</Task>
"@
  $expected = Get-PaperKitTaskProjection $taskXml | ConvertTo-Json -Depth 8 -Compress
  $task = Get-PaperKitScheduledTask $name
  if (Test-Path -LiteralPath $InstallDirectory) { Assert-PaperKitPrivateDirectory $InstallDirectory $identity }
  if (Test-Path -LiteralPath $destination) {
    Assert-PaperKitPrivateAccess $destination $identity
    $item = Get-Item -LiteralPath $destination -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or [Convert]::ToBase64String([IO.File]::ReadAllBytes($destination)) -cne [Convert]::ToBase64String($expectedBytes)) { throw 'Existing launcher differs; it will not be overwritten or started.' }
  } elseif ($task) { throw 'Existing scheduled task has no verified owned launcher.' }
  if ($task) {
    $actual = Get-PaperKitTaskProjection (Export-ScheduledTask -TaskName $name -TaskPath '\')
    if (($actual | ConvertTo-Json -Depth 8 -Compress) -cne $expected) { throw 'Existing scheduled task differs; it will not be overwritten or started.' }
  }
  if ($Action -eq 'Install' -and -not $task) {
    New-PaperKitPrivateDirectory $InstallDirectory $identity
    if (-not (Test-Path -LiteralPath $destination)) {
      $file = [IO.File]::Open($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
      try { $file.Write($expectedBytes, 0, $expectedBytes.Length); $file.Flush($true) } finally { $file.Dispose() }
    }
    Register-PaperKitScheduledTask -Name $name -Xml $taskXml -UserId $sid
    return Invoke-PaperKitWindowsStartup -Action Status -Distribution $Distribution -LinuxUser $LinuxUser -InstanceId $InstanceId -InstallDirectory $InstallDirectory
  }
  if ($Action -eq 'Start') {
    if (-not $task) { throw 'Install and verify this task before starting it.' }
    Start-ScheduledTask -TaskName $name -TaskPath '\'
    $task = Get-PaperKitScheduledTask $name
  }
  [pscustomobject]@{ TaskName=$name; Installed=[bool]$task; Verified=[bool]$task; TaskState=$(if ($task) { [string]$task.State } else { $null }); Configuration=$(if ($task) { $actual } else { $null }); LauncherPath=$destination; LauncherPresent=[IO.File]::Exists($destination); LauncherSha256=$(if ([IO.File]::Exists($destination)) { ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($destination)))).Replace('-', '').ToLowerInvariant() } else { $null }); ActualReloginOrRebootTested=$false }
}

if ($MyInvocation.InvocationName -ne '.') {
  try { Invoke-PaperKitWindowsStartup @PSBoundParameters | ConvertTo-Json -Depth 10 }
  catch { Write-Error $_; exit 1 }
}
