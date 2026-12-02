<#
.SYNOPSIS
    Starts the ThinkFirst Local Execution Stack (Judge0 Primary + Piston Fallback) and Outbound Worker safely.
    Companion commands: STATUS_THINKFIRST_CODE_RUNNER.ps1, RESTART_THINKFIRST_CODE_RUNNER.ps1, STOP_THINKFIRST_CODE_RUNNER.ps1
#>

[CmdletBinding()]
param(
    [switch]$SelfCheckOnly
)

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RepoRoot "backend\.venv\Scripts\python.exe"
$RunnerCtl = Join-Path $RepoRoot "backend\worker\runner_ctl.py"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Backend virtual environment not found at $VenvPython" -ForegroundColor Red
    exit 1
}

$Action = if ($SelfCheckOnly) { "self-check" } else { "start" }
& $VenvPython $RunnerCtl $Action
exit $LASTEXITCODE
