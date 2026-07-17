# HUSH — AGENT PROMPT (STEP BY STEP, NO FLUFF)

## WHAT THIS IS
Hush = on-device AI browser assistant. Press Ctrl+Shift+H on any webpage, AI fills forms, replies in chats, summarizes articles. All local, zero cloud.

## WHERE FILES ARE
All code in: /home/user/hush/

```
hush/
  setup.sh              <- ONE-COMMAND SETUP (try this first)
  README.md             <- Project overview
  DEMO.md               <- 3-minute demo video script
  LICENSE               <- MIT
  AGENT_PROMPT.md       <- THIS FILE

  extension/            <- Chrome Extension (Manifest V3)
    src/
      content-script.ts   <- Reads webpage DOM
      background.ts       <- WebSocket bridge to sidecar
      lib/types.ts        <- TypeScript interfaces
      popup/              <- React popup UI
        App.tsx           <- Main state machine
        components/       <- Header, SuggestionCard, ThinkingIndicator, Footer
    manifest.json         <- Permissions: activeTab + scripting
    package.json          <- React, Tailwind, Vite, @crxjs/vite-plugin
    vite.config.ts
    tsconfig.json
    tailwind.config.js
    postcss.config.js

  sidecar/              <- Python AI engine
    main_transformers.py  <- USE THIS. SmolLM2 360M via HuggingFace transformers.
    main.py               <- ONNX version (for after fine-tuning)
    build.py              <- PyInstaller -> single binary
    requirements.txt
    models/               <- Empty. Model auto-downloads to ~/.cache/huggingface/

  finetune/             <- Optional model training
    generate_data.py      <- Creates 500 synthetic feedback examples
    train.py              <- LoRA fine-tuning (needs GPU, skip in sandbox)
    requirements.txt
```

## WHAT YOU MUST DO — EXACT STEPS

### STEP 1: Install Python dependencies
```bash
pip install transformers torch accelerate websockets tokenizers
```

### STEP 2: Download SmolLM2 360M model (~700MB, one-time)
```bash
python3 -c "
from transformers import AutoTokenizer, AutoModelForCausalLM
import torch
tokenizer = AutoTokenizer.from_pretrained('HuggingFaceTB/SmolLM2-360M-Instruct')
if tokenizer.pad_token is None: tokenizer.pad_token = tokenizer.eos_token
model = AutoModelForCausalLM.from_pretrained('HuggingFaceTB/SmolLM2-360M-Instruct', torch_dtype=torch.float32, device_map='cpu', low_cpu_mem_usage=True)
print('Model downloaded successfully.')
"
```

### STEP 3: Build browser extension
```bash
cd /home/user/hush/extension
npm install
npm run build
ls dist/   # Should show: assets/ icons/ manifest.json service-worker-loader.js src/
```

### STEP 4: Start the sidecar engine
```bash
cd /home/user/hush/sidecar
python3 main_transformers.py &
sleep 5
ps aux | grep main_transformers | grep -v grep
```
Should show process running on 127.0.0.1:9137.

### STEP 5: Smoke test — send real request to sidecar
```bash
python3 -c "
import asyncio, json
async def test():
    import websockets
    async with websockets.connect('ws://127.0.0.1:9137') as ws:
        req = json.dumps({'id':'test','intent':'summarize','context':{'title':'Test','detectedType':'article','visibleText':'Python is a programming language used for web dev, AI, and data science.','forms':[],'chatMessages':[],'selectedText':None,'url':'test','timestamp':0}})
        await ws.send(req)
        resp = await ws.recv()
        print('SMOKE TEST RESPONSE:', resp[:300])
asyncio.run(test())
"
```

### STEP 6: Print final status report
```
=== HUSH STATUS ===
Extension built:  [CHECK]  ls /home/user/hush/extension/dist/manifest.json
Sidecar running:  [CHECK]  ps aux | grep main_transformers
Model cached:     [CHECK]  ls ~/.cache/huggingface/hub/
Smoke test:       [CHECK]  Did sidecar return valid JSON?

=== USER MUST DO ===
1. Open Chrome -> chrome://extensions
2. Enable Developer mode (toggle)
3. Load unpacked -> select /home/user/hush/extension/dist/
4. Open any webpage -> press Ctrl+Shift+H
5. Read DEMO.md for video script
```

## SANDBOX WARNING
If RAM is low, model inference gets killed. That's OK.
- Extension still builds fine
- Model still downloads to cache
- Sidecar has MOCK MODE when model unavailable
- Tell user: "Works on your machine. Sandbox too small for inference."

## RULES
- DO NOT modify source files unless broken
- DO NOT change WebSocket port (127.0.0.1:9137)
- DO NOT add extension permissions
- ALWAYS run smoke test
- ALWAYS print final status report
