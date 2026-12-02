<#
.SYNOPSIS
    Displays accurate live status for Docker, Judge0, Piston, External Worker, and Production Queue.
    Never prints secret tokens or private credentials.
#>

[CmdletBinding()]
param(
    [switch]$NoProdProbe
)

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$RunnerCtl = Join-Path $RepoRoot "backend\worker\runner_ctl.py"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Backend virtual environment not found at $VenvPython" -ForegroundColor Red
    exit 1
}

if ($NoProdProbe) {
    & $VenvPython $RunnerCtl status --no-prod-probe
} else {
    & $VenvPython $RunnerCtl status
}
exit $LASTEXITCODE
