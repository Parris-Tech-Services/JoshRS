# Windows-only disposable fixture; never starts or changes a game server.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows is required for the priority inheritance test.' }
$play = Join-Path $PSScriptRoot 'play.ps1'
$tokens = $null; $errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($play,[ref]$tokens,[ref]$errors)
if ($errors.Count) { throw 'Server launcher syntax error.' }
$source = [IO.File]::ReadAllText($play)
if ($source -notmatch '(?s)JRC-006:.*?\$launcherProcess\.PriorityClass = \[System\.Diagnostics\.ProcessPriorityClass\]::BelowNormal.*?& npm\.cmd run quickstart.*?finally\s*\{\s*\$launcherProcess\.PriorityClass = \$previousPriority') {
    throw 'Missing scoped Minecraft-first launch policy.'
}
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('joshrs-priority-'+[guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $fixture)
try {
    '{"private":true,"scripts":{"prioritycheck":"node check.cjs"}}' | Set-Content -LiteralPath (Join-Path $fixture 'package.json') -Encoding ASCII
    @'
const {execFileSync} = require('node:child_process');
const command = '(Get-Process -Id ' + process.pid + ').PriorityClass.ToString()';
const observed = execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8'}).trim();
console.log('Fixture Node priority: ' + observed);
if (observed !== 'BelowNormal') process.exit(1);
'@ | Set-Content -LiteralPath (Join-Path $fixture 'check.cjs') -Encoding ASCII
    Push-Location -LiteralPath $fixture
    $launcherProcess = [Diagnostics.Process]::GetCurrentProcess()
    $previousPriority = $launcherProcess.PriorityClass
    try {
        $launcherProcess.PriorityClass = [Diagnostics.ProcessPriorityClass]::BelowNormal
        & npm.cmd run --silent prioritycheck
        if ($LASTEXITCODE -ne 0) { throw 'Priority inheritance test failed.' }
    } finally {
        $launcherProcess.PriorityClass = $previousPriority
        $launcherProcess.Dispose()
        Pop-Location
    }
    $restored = [Diagnostics.Process]::GetCurrentProcess()
    try { if ($restored.PriorityClass -ne $previousPriority) { throw 'Launcher priority not restored.' } } finally { $restored.Dispose() }
    Write-Host 'PASS: Windows launcher policy, npm/Node BelowNormal inheritance and caller priority restoration.'
} finally { Remove-Item -LiteralPath $fixture -Recurse -Force }
