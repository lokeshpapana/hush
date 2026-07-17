#!/usr/bin/env bash
set -euo pipefail
echo "====== HUSH Installer ======"
echo "[1/2] Engine: Download the sidecar binary from GitHub Releases"
echo "      Or build: cd sidecar && pip install -r requirements.txt && python build.py"
echo "[2/2] Extension: Open chrome://extensions → Developer mode → Load unpacked → select extension/dist/"
echo "DONE. Press Ctrl+Shift+H on any page."
