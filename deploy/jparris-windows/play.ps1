[CmdletBinding()]
param([ValidateSet('Both','Server','Client')][string]$Role='Both')

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'jdk.ps1')
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$stateFile = Join-Path $repo 'runtime\jparris-377\active.json'
if (-not (Test-Path -LiteralPath $stateFile)) {
    throw 'JoshRS is not configured on this computer. First run jparris-setup.cmd.'
}
$s = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
foreach ($path in @($s.engine,$s.content,$s.client)) {
    if (-not (Test-Path -LiteralPath $path -PathType Container)) {
        throw "A required game directory is missing: $path. Restore your USB backup or rerun setup."
    }
}
if ($Role -ne 'Both') {
    try {
        . (Join-Path $PSScriptRoot 'support.ps1')
        $logFile=New-JoshRSLaunchLog -RepoRoot $repo -Role $Role.ToLowerInvariant()
        Start-Transcript -LiteralPath $logFile -ErrorAction Stop | Out-Null
        Write-Host "JoshRS $Role startup log: $logFile"
    } catch {
        # A log failure must not prevent the game from starting.
        Write-Warning "Unable to open a private startup log: $($_.Exception.Message)"
    }
}
function Port-Open([int]$number) {
    $socket = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $socket.BeginConnect('127.0.0.1',$number,$null,$null)
        if (-not $async.AsyncWaitHandle.WaitOne(600)) { return $false }
        $socket.EndConnect($async)
        return $true
    } catch { return $false } finally { $socket.Dispose() }
}
function Start-RoleWindow([string]$role) {
    $command = "-NoProfile -NoExit -ExecutionPolicy Bypass -File " +
        ('"' + $PSCommandPath + '"') + " -Role $role"
    Start-Process -FilePath 'powershell.exe' -ArgumentList $command -WorkingDirectory $repo
}
# The logged-in Windows user may still have JDK 17 as their default Java.
# Select JDK 21 before opening the Java client, including on future play sessions.
if ($Role -in @('Both','Client')) {
    $null=Set-JoshRSJdk21
}
if ($Role -eq 'Server') {
    $mutex = [System.Threading.Mutex]::new($false, 'Local\JoshRS377GameServer')
    $acquired = $false
    try {
        $acquired = $mutex.WaitOne(0)
        if (-not $acquired) {
            Write-Warning 'A JoshRS server launch is already active; duplicate launch prevented.'
            return
        }
        if ((Port-Open ([int]$s.gamePort)) -or (Port-Open ([int]$s.webPort))) {
            Write-Warning "Game port $($s.gamePort) or web port $($s.webPort) already has a listener. Not starting a duplicate server."
            return
        }
        $elrothiroSave = Join-Path $s.engine 'data\players\main\elrothiro.sav'
        $validator = Join-Path $repo 'tools\rs377-saves\inspect-save.mjs'
        if ((Test-Path -LiteralPath $elrothiroSave -PathType Leaf) -and (Test-Path -LiteralPath $validator -PathType Leaf)) {
            $nodeCmd = Get-Command 'node.exe' -ErrorAction SilentlyContinue
            if ($nodeCmd) {
                $null = & $nodeCmd.Source $validator $elrothiroSave
                if ($LASTEXITCODE -ne 0) {
                    throw "Elrothiro save failed revision-377 CRC verification ($elrothiroSave). Refusing to start server to protect your character; restore a verified backup from runtime\jparris-377\save-backups first."
                }
            }
        }
        Push-Location -LiteralPath $s.engine
        try {
            Write-Host "Starting JoshRS revision 377 on TCP $($s.gamePort); press Ctrl+C to stop gracefully."
            # JRC-006: Minecraft-first CPU scheduling. Windows child processes
            # inherit BelowNormal when no explicit priority class is requested.
            # Scope this to the server launcher; never change system-wide Node/Java.
            $launcherProcess = [System.Diagnostics.Process]::GetCurrentProcess()
            $previousPriority = $launcherProcess.PriorityClass
            try {
                $launcherProcess.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal
                $launcherProcess.Refresh()
                if ($launcherProcess.PriorityClass -ne 'BelowNormal') {
                    throw 'Could not establish JoshRS BelowNormal CPU priority.'
                }
                Write-Host 'Minecraft-first CPU priority: BelowNormal (server launcher and default-inheriting children).'
                & npm.cmd run quickstart
                if ($LASTEXITCODE -ne 0) { throw "Server exited with code $LASTEXITCODE" }
            } finally {
                $launcherProcess.PriorityClass = $previousPriority
                $launcherProcess.Dispose()
            }
        } finally { Pop-Location }
    } finally {
        if ($acquired) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
    return
}
if ($Role -eq 'Client') {
    $mutex = [System.Threading.Mutex]::new($false, 'Local\JoshRS377JavaClient')
    $acquired = $false
    try {
        $acquired = $mutex.WaitOne(0)
        if (-not $acquired) {
            Write-Warning 'The JoshRS Java client launcher is already running; duplicate launch prevented.'
            return
        }
        Push-Location -LiteralPath $s.client
        try {
            $clientArguments = "10 $($s.portOffset) highmem members 32"
            Write-Host "Starting Java client (args: $clientArguments)"
            & (Join-Path $s.client 'gradlew.bat') run "--args=$clientArguments"
            if ($LASTEXITCODE -ne 0) { throw "Java client exited with code $LASTEXITCODE" }
        } finally { Pop-Location }
    } finally {
        if ($acquired) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
    return
}

$port = [int]$s.gamePort
$web = [int]$s.webPort
if (Port-Open $port) {
    Write-Warning "TCP port $port is already listening. I will NOT start a duplicate server."
    Write-Host 'Confirm the existing process belongs to your JoshRS game if the client cannot connect.'
} else {
    if (Port-Open $web) {
        throw "Port $web is already occupied but game port $port is not listening. Resolve the conflicting local web service without stopping unrelated programs."
    }
    Start-RoleWindow 'Server'
    Write-Host 'Server window opened. Waiting for the game and web services to become ready...'
}
$ready = $false
for ($i=0; $i -lt 120; $i++) {
    if ((Port-Open $port) -and (Port-Open $web)) { $ready=$true; break }
    Start-Sleep -Seconds 5
}
if (-not $ready) {
    throw "The game has not become reachable on $port and $web. Check the separate server window for errors before trying again."
}
Write-Host 'Game and web ports respond on this computer. Starting the Java client.'
Start-RoleWindow 'Client'
