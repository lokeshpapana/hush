#!/usr/bin/env bash
# ╔══════════════════════════════════════════════════════════════════╗
# ║  🥷 HUSH — One-Command Setup (OSDHack 2026)                    ║
# ║                                                                  ║
# ║  Usage:  chmod +x setup.sh && ./setup.sh                        ║
# ║                                                                  ║
# ║  What it does:                                                   ║
# ║    1. Installs Python dependencies (sidecar)                     ║
# ║    2. Downloads SmolLM2 360M model (~700MB, one-time)            ║
# ║    3. Installs npm dependencies + builds extension               ║
# ║    4. Starts the sidecar engine                                  ║
# ║                                                                  ║
# ║  Then you manually:                                              ║
# ║    → Load extension/dist/ in chrome://extensions                 ║
# ║    → Press Ctrl+Shift+H on any webpage                           ║
# ╚══════════════════════════════════════════════════════════════════╝

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

echo ""
echo -e "${GREEN}╔══════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║          🥷  HUSH — Setup (OSDHack 2026)                ║${NC}"
echo -e "${GREEN}╚══════════════════════════════════════════════════════════╝${NC}"
echo ""

# ── Check prerequisites ──────────────────────────────────
echo -e "${CYAN}[1/5] Checking prerequisites...${NC}"

if ! command -v python3 &>/dev/null; then
    echo -e "${RED}ERROR: python3 not found. Install Python 3.10+ first.${NC}"
    exit 1
fi
echo "  ✓ python3: $(python3 --version)"

if ! command -v node &>/dev/null; then
    echo -e "${RED}ERROR: node not found. Install Node.js 18+ first.${NC}"
    exit 1
fi
echo "  ✓ node:    $(node --version)"
echo "  ✓ npm:     $(npm --version)"

HUSH_DIR="$(cd "$(dirname "$0")" && pwd)"
echo "  ✓ hush dir: $HUSH_DIR"

# ── Python dependencies ───────────────────────────────────
echo ""
echo -e "${CYAN}[2/5] Installing Python dependencies...${NC}"
cd "$HUSH_DIR/sidecar"
pip install --quiet transformers torch accelerate websockets tokenizers
echo "  ✓ Python deps installed"

# ── Download model ────────────────────────────────────────
echo ""
echo -e "${CYAN}[3/5] Downloading SmolLM2 360M model (~700MB, one-time)...${NC}"
echo "  This may take 2-5 minutes depending on your internet."
echo ""

python3 -c "
from transformers import AutoTokenizer, AutoModelForCausalLM
import torch, os
os.environ['HF_HUB_ENABLE_HF_TRANSFER'] = '1'

print('  Downloading tokenizer...')
tokenizer = AutoTokenizer.from_pretrained('HuggingFaceTB/SmolLM2-360M-Instruct')
if tokenizer.pad_token is None:
    tokenizer.pad_token = tokenizer.eos_token
print('  ✓ Tokenizer downloaded')

print('  Downloading model weights (~700MB)...')
model = AutoModelForCausalLM.from_pretrained(
    'HuggingFaceTB/SmolLM2-360M-Instruct',
    torch_dtype=torch.float32,
    device_map='cpu',
    low_cpu_mem_usage=True,
)
print('  ✓ Model downloaded and ready')
"

echo ""
echo -e "${GREEN}  ✓ Model downloaded to ~/.cache/huggingface/${NC}"

# ── Build extension ───────────────────────────────────────
echo ""
echo -e "${CYAN}[4/5] Building browser extension...${NC}"
cd "$HUSH_DIR/extension"
npm install --silent 2>/dev/null
npm run build 2>&1 | tail -3
echo ""
echo -e "${GREEN}  ✓ Extension built → extension/dist/${NC}"

# ── Start sidecar ─────────────────────────────────────────
echo ""
echo -e "${CYAN}[5/5] Starting Hush sidecar engine...${NC}"
echo ""

cd "$HUSH_DIR/sidecar"

# Start sidecar in background
python3 main_transformers.py &
SIDECAR_PID=$!
sleep 5  # Give it time to start

echo ""
echo -e "${GREEN}╔══════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║                                                          ║${NC}"
echo -e "${GREEN}║   ✅  HUSH IS RUNNING!                                   ║${NC}"
echo -e "${GREEN}║                                                          ║${NC}"
echo -e "${GREEN}║   Engine:  http://127.0.0.1:9137 (PID: $SIDECAR_PID)${NC}"
echo -e "${GREEN}║   Extension: extension/dist/                             ║${NC}"
echo -e "${GREEN}║                                                          ║${NC}"
echo -e "${GREEN}║   NEXT STEP (manual):                                    ║${NC}"
echo -e "${GREEN}║   1. Open chrome://extensions                            ║${NC}"
echo -e "${GREEN}║   2. Enable 'Developer mode' (top right)                 ║${NC}"
echo -e "${GREEN}║   3. Click 'Load unpacked'                               ║${NC}"
echo -e "${GREEN}║   4. Select: ${HUSH_DIR}/extension/dist/                 ${NC}"
echo -e "${GREEN}║   5. Open any webpage                                    ║${NC}"
echo -e "${GREEN}║   6. Press Ctrl+Shift+H                                  ║${NC}"
echo -e "${GREEN}║                                                          ║${NC}"
echo -e "${GREEN}║   To stop: kill $SIDECAR_PID                             ${NC}"
echo -e "${GREEN}║                                                          ║${NC}"
echo -e "${GREEN}╚══════════════════════════════════════════════════════════╝${NC}"
echo ""

# Keep the script alive so the sidecar stays running
wait $SIDECAR_PID
