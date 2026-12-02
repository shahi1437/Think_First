<#
.SYNOPSIS
    Safely restarts the ThinkFirst External Outbound Execution Worker and verifies production reconnection.
    Leaves all Docker containers and volumes completely untouched.
#>

[CmdletBinding()]
param()

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$RunnerCtl = Join-Path $RepoRoot "backend\worker\runner_ctl.py"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Backend virtual environment not found at $VenvPython" -ForegroundColor Red
    exit 1
}

& $VenvPython $RunnerCtl restart
exit $LASTEXITCODE
