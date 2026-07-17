"""Hush — Sidecar Build Script. Packages Python sidecar into a single binary via PyInstaller."""
import subprocess, sys, shutil
from pathlib import Path

ROOT = Path(__file__).parent
MODEL_DIR = ROOT / "models"
DIST_DIR = ROOT / "dist"

def check_model():
    onnx_m = MODEL_DIR / "smollm2-360m-finetuned-q4.onnx"
    tok_f = MODEL_DIR / "tokenizer.json"
    if not onnx_m.exists() or not tok_f.exists():
        print("ERROR: Model files not found!"); print("Run: cd finetune && python generate_data.py && python train.py"); sys.exit(1)
    print(f"Model: {onnx_m.stat().st_size/1e6:.0f}MB")

def build():
    if DIST_DIR.exists(): shutil.rmtree(DIST_DIR)
    for d in [ROOT/"build", ROOT/"__pycache__"]:
        if d.exists(): shutil.rmtree(d)
    sep = ":" if sys.platform == "darwin" else ";"
    cmd = [sys.executable, "-m", "PyInstaller", "--onefile", "--name", "hush-engine", "--console", "--clean", "--noconfirm", "--add-data", f"{MODEL_DIR}{sep}{MODEL_DIR}", "--exclude-module", "matplotlib", "--exclude-module", "pandas", "--exclude-module", "tkinter", str(ROOT/"main.py")]
    result = subprocess.run(cmd, cwd=str(ROOT))
    if result.returncode != 0: sys.exit(1)
    binary = DIST_DIR / ("hush-engine.exe" if sys.platform=="win32" else "hush-engine")
    if binary.exists(): print(f"DONE: {binary} ({binary.stat().st_size/1e6:.1f}MB)")
    else: print("ERROR: Binary not found"); sys.exit(1)

if __name__ == "__main__":
    check_model(); build()
