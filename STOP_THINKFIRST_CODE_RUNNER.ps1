<#
.SYNOPSIS
    Safely stops the ThinkFirst External Outbound Execution Worker.
    Leaves all Docker containers and volumes completely untouched.
    Companion commands: START_THINKFIRST_CODE_RUNNER.ps1, STATUS_THINKFIRST_CODE_RUNNER.ps1, RESTART_THINKFIRST_CODE_RUNNER.ps1
#>

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$RunnerCtl = Join-Path $RepoRoot "backend\worker\runner_ctl.py"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Backend virtual environment not found at $VenvPython" -ForegroundColor Red
    exit 1
}

& $VenvPython $RunnerCtl stop
exit $LASTEXITCODE
