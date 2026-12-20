<#
.SYNOPSIS
    Hush - On-Device AI Assistant Launcher
.DESCRIPTION
    Starts the Hush sidecar engine and Chrome extension for local AI assistance.
.NOTES
    Requires: Python 3.12+, Node.js 20+, Chrome/Edge browser
#>

param(
    [switch]$BuildOnly,
    [switch]$SidecarOnly,
    [switch]$ExtensionOnly,
    [switch]$InstallDeps
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path $PSScriptRoot).Path
$ExtensionDir = "$ProjectRoot\extension"
$SidecarDir = "$ProjectRoot\sidecar"
$FinetuneDir = "$ProjectRoot\finetune"

function Write-Header { param($msg) Write-Host "`n====== $msg ======`n" -ForegroundColor Cyan }
function Write-Step { param($msg) Write-Host "[STEP] $msg" -ForegroundColor Green }
function Write-Warn { param($msg) Write-Host "[WARN] $msg" -ForegroundColor Yellow }
function Write-Err { param($msg) Write-Host "[ERR]  $msg" -ForegroundColor Red }

# Check prerequisites
function Check-Prereqs {
    Write-Step "Checking prerequisites..."
    
    $node = Get-Command node -ErrorAction SilentlyContinue
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    $python = Get-Command python -ErrorAction SilentlyContinue
    $pip = Get-Command pip -ErrorAction SilentlyContinue
    
    if (-not $node) { Write-Err "Node.js not found. Install from nodejs.org"; exit 1 }
    if (-not $npm) { Write-Err "npm not found"; exit 1 }
    if (-not $python) { Write-Err "Python not found. Install from python.org"; exit 1 }
    if (-not $pip) { Write-Err "pip not found"; exit 1 }
    
    Write-Host "  Node: $($node.Version)" -ForegroundColor Gray
    Write-Host "  Python: $($python.Version)" -ForegroundColor Gray
}

# Install dependencies
function Install-Dependencies {
    Write-Header "Installing Dependencies"
    
    Write-Step "Extension dependencies..."
    Push-Location $ExtensionDir
    npm ci
    Pop-Location
    
    Write-Step "Sidecar dependencies..."
    Push-Location $SidecarDir
    pip install -r requirements.txt
    Pop-Location
    
    Write-Step "Finetune dependencies (optional)..."
    Push-Location $FinetuneDir
    pip install -r requirements.txt 2>$null || Write-Warn "Finetune deps skipped (requires GPU)"
    Pop-Location
}

# Build extension
function Build-Extension {
    Write-Header "Building Extension"
    Push-Location $ExtensionDir
    Write-Step "Running: npm run build"
    npm run build
    $dist = "$ExtensionDir\dist"
    if (Test-Path $dist) {
        $size = (Get-ChildItem $dist -Recurse | Measure-Object Length -Sum).Sum / 1MB
        Write-Host "  Extension built: $dist ($([math]::Round($size,1)) MB)" -ForegroundColor Green
    } else {
        Write-Err "Build failed - dist folder not found"; exit 1
    }
    Pop-Location
}

# Build sidecar (requires model files)
function Build-Sidecar {
    Write-Header "Building Sidecar Engine"
    
    $modelOnnx = "$SidecarDir\models\smollm2-360m-finetuned-q4.onnx"
    $modelTok = "$SidecarDir\models\tokenizer.json"
    
    if (-not (Test-Path $modelOnnx) -or -not (Test-Path $modelTok)) {
        Write-Warn "Model files not found. Sidecar will run in MOCK mode."
        Write-Host "  Expected: $modelOnnx" -ForegroundColor Gray
        Write-Host "  Expected: $modelTok" -ForegroundColor Gray
        Write-Host "  To train model: cd $FinetuneDir && python generate_data.py && python train.py" -ForegroundColor Gray
    }
    
    Push-Location $SidecarDir
    Write-Step "Running PyInstaller..."
    python build.py
    $binary = if ($IsWindows) { "$SidecarDir\dist\hush-engine.exe" } else { "$SidecarDir\dist\hush-engine" }
    if (Test-Path $binary) {
        $size = (Get-Item $binary).Length / 1MB
        Write-Host "  Sidecar built: $binary ($([math]::Round($size,1)) MB)" -ForegroundColor Green
    } else {
        Write-Err "Sidecar build failed"; exit 1
    }
    Pop-Location
}

# Run sidecar
function Run-Sidecar {
    Write-Header "Starting Sidecar Engine"
    
    $binary = if ($IsWindows) { "$SidecarDir\dist\hush-engine.exe" } else { "$SidecarDir\dist\hush-engine" }
    $modelOnnx = "$SidecarDir\models\smollm2-360m-finetuned-q4.onnx"
    $modelTok = "$SidecarDir\models\tokenizer.json"
    
    if (Test-Path $binary) {
        Write-Step "Running pre-built binary..."
        & $binary
    } elseif (Test-Path $modelOnnx -and Test-Path $modelTok) {
        Write-Step "Running from source (model found)..."
        Push-Location $SidecarDir
        python main.py
        Pop-Location
    } else {
        Write-Warn "ONNX model not found - starting the Transformers engine instead"
        Write-Host "  The Transformers engine downloads SmolLM2 on its first run." -ForegroundColor Gray
        Push-Location $ProjectRoot
        python "$SidecarDir\main_transformers.py"
        Pop-Location
    }
}

# Run extension dev server
function Run-ExtensionDev {
    Write-Header "Starting Extension Dev Server"
    Write-Host "  Load unpacked: $ExtensionDir\dist" -ForegroundColor Cyan
    Write-Host "  Hotkey: Ctrl+Shift+H (Cmd+Shift+H on Mac)" -ForegroundColor Cyan
    Push-Location $ExtensionDir
    npm run dev
    Pop-Location
}

# Main
try {
    Check-Prereqs
    
    if ($InstallDeps) { Install-Dependencies }
    
    if ($BuildOnly) {
        Build-Sidecar
        Build-Extension
    } elseif ($ExtensionOnly) {
        Build-Extension
    }
    
    if (-not $BuildOnly) {
        if ($SidecarOnly) { Run-Sidecar }
        elseif ($ExtensionOnly) { Run-ExtensionDev }
        else {
            # Run both: sidecar in background, extension in foreground
            Write-Header "Starting Hush (Sidecar + Extension)"
            Write-Host "  Sidecar will run in background. Press Ctrl+C to stop both." -ForegroundColor Yellow
            $sidecarProcess = Start-Process -FilePath "powershell.exe" -ArgumentList @(
                "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                "& '$PSCommandPath' -SidecarOnly"
            ) -PassThru
            try {
                Start-Sleep 3
                Run-ExtensionDev
            }
            finally {
                if ($sidecarProcess -and -not $sidecarProcess.HasExited) {
                    Stop-Process -Id $sidecarProcess.Id -Force
                }
            }
        }
    }
}
catch {
    Write-Err "Error: $_"
    exit 1
}
