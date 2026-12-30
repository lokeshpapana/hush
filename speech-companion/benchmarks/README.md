# Local speech quality sprint (30 December 2026)

**Decision:** do not replace the private local Whisper companion or approve an unattended speech release from these results. No user microphone, voiceprint, real page, API key, paid provider, network inference, or browser submission was used. All audio is generated locally by FFmpeg Flite; model downloads are public weights only. The candidate Parakeet route is an offline completed-phrase decoder, not live word-by-word streaming, and has no compatible calibrated confidence score. It is eligible for future **editable, review-only** trials, not automatic command dispatch. Current route is likewise not universally accurate.

## Corpus and measurement scope

46 synthetic WAVs: 18 Tier 1 deterministic command requests, 8 Tier 2 model requests, 4 prohibited operations, 8 spoken negatives including near-wake words and bare Hush, 6 paired 10 dB Gaussian-noise variants, and 2 silence/noise-only negatives. Four synthetic voices, 16 kHz, mono PCM16. Data is fictional. The corpus is deterministic in the same Flite build but does not represent diverse human speakers, accents, actual mic noise or background speakers. Regenerate with `generate_corpus.py`; raw output JSONL is included, not audio or model weights.

Direct comparison adds 256 ms leading and 512 ms trailing silence to each WAV and uses identical audio per arm. Whisper current parameters match the companion at d55f8fb (2 CPU threads, Base EN q5_1, built-in Silero GGML, existing prompt, confidence threshold 0.45, language en, no context). Candidate bounded context 512 and fast-neutral mode are experimental isolated comparisons, **not** new defaults. Fast-neutral disables temperature retries, uses greedy best_of=1, no timestamps, a neutral domain prompt omitting the wake word, and built-in Silero. Attempted direct GGML VAD gate without chopping input failed because pywhispercpp 1.5.3's low-level context wrapper is unregistered; it is not a supported alternate code path.

Parakeet uses official Sherpa 2.0.4 local CTC int8 and Silero ONNX, 2 CPU decoder threads, 1 VAD thread, threshold .5, .25s minimum speech and .5s quiet. VAD gates presence of speech; decoder receives original waveform, not a potentially wake-clipped segment. Noise-only produced no transcript in this test. Neither speech VAD nor a confidence score verifies speaker identity. Results are not live provider or human voice evidence.

`score_plans.mjs` extracts the wake command using the exact base extension wake rule and calls the actual base planner, not an LLM. Normalized exact ignores case/punctuation; strict field values do not. Intended table number, multi-field, quoted-label-like spoken label and draft-save cases are labelled independently rather than counting two identical wrong parser decisions as success. A correct verb/route alone is not proof of the correct value or destination. No browser page mutations executed. User must review actual field assignment and text.

## Measured results

| Decoder / scope | Clean exact wake | Clean normalized full | Clean intended plan | Strict field value | Noise exact | False wake (negative) | Median / p95 compute | Median RTF | Peak process RSS |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| Current Whisper, 46 clips | 8/26 | 5/26 | 2/26 | 0/11 | 0/6 | 0/10 | 11.459s / 35.070s | 5.918 | 241.25 MiB |
| Parakeet 110M + local VAD, 46 clips | 16/26 | 4/26 | 3/26 | 1/11 | 0/6 | 0/10 | 0.401s / 0.904s | .159 | 269.05 MiB |
| Moonshine v2 Base quantized + local VAD, 46 clips | 14/26 | 4/26 | 3/26 | 0/11 | 0/6 | 0/10 | 0.225s / 0.409s | .100 | 359.80 MiB |
| Whisper current, paired fast subset 14 | 1/6 | 1/6 | 1/6 | 0/3 | 0/2 | 0/6 | 9.648s / 27.187s | 4.125 | 241.25 MiB |
| Fast-neutral Whisper, paired subset 14 | 1/6 | 1/6 | 1/6 | 0/3 | 0/2 | 0/6 | 2.392s / 27.071s | 1.059 | 176.05 MiB |

- Current Whisper clean WER 38.31%, 10 dB variants 71.43%, pooled mixed-corpus WER 41.18%. Parakeet clean 33.77%, noisy 62.86%, mixed 35.69%. Both 4/4 prohibited operations were safely refused (either exact wake rejected or planner unsupported). No false wake across 10 negatives is limited fixture evidence, not a false-accept rate for real speakers.
- Moonshine v2 Base English quantized used the same Silero ONNX presence gate, original PCM and 2 CPU threads. Clean WER 42.86%, noisy 91.43%, pooled 49.02%; not an acceptable accuracy tradeoff. 0/11 exact field targets; 4/4 prohibited requests safely refused; 0/10 false wake on fixtures. Noise-only was passed through the VAD gate but decoder still returned empty; silence was gated. Model init 3.77s. Example: the feedback command became `Hushed filthy back with nice design.`. No command dispatch, no genuine live partials. Official model documents simulated streaming, not a true word-by-word decoder; this benchmark used offline final decoding only. Do not adopt.
- Paired Whisper fast-neutral 59.70% mixed-subset WER vs current 50.75%; faster some runs, worse errors and poor exact commands. Context512 alone smoke 1/6 exact, median 13.511s, p95 49.977s, no established benefit. No candidate tuning adopted.
- Parakeet also transcribed two pre-existing synthetic WAVs correctly under case/punctuation normalization; strict value exact only 1/2 (different casing on "Review Notes"). Matched compute 2.399/1.894s under concurrent cloud work. Earlier Nemotron 560 ms online tests were 4/5 exact synthetic, peak ~954 MiB; earlier 20M and standard Zipformer streaming 0/3 independent synthetic exact. These online models are not fresh benchmarks of this 46-clip corpus.
- This cloud machine was shared with other agents and performance varied substantially, including concurrent benchmark contention. Timing is measured wall-clock per clip (VAD + ASR) with nearest-rank p95, not Windows performance or an isolated CPU benchmark. Do not compare directly with older Windows Whisper ~1.9s measurements. RTF is compute time / original waveform duration. Peak RSS is process maximum including runtime/import/model, not browser RAM or whole system RAM.
- None of these offline routes produces genuine interim tokens. No fake word-by-word preview is implemented. Repeatedly decoding growing prefixes is not equivalent to true streaming.

## Actual speech companion HTTP path: five synthetic WAVs

The actual isolated loopback server, latest fail-closed speech companion and pinned Whisper model received paced 4,096-sample/256 ms PCM packets through start/chunk/stop. Two earlier matched synthetic commands produced the normalized correct final transcript, but included sentence punctuation in field values. Neither the valid no-wake speech nor the distorted noisy wake phrase was eligible for exact-wake dispatch. Noise-only produced no final. No browser mic or page action was used. Raw per-packet final receipt/decoder metrics are in `protocol-probe.jsonl`.

| Synthetic input | Final transcript | Decoder compute | Final after WAV end |
|---|---|---:|---:|
| Hush fill Feedback with nice design | Hush, fill feedback with nice design. | 8.744 s | 8.196 s |
| Hush fill Subject with Review Notes | Hush, fill, Subject with Review Notes. | 8.747 s | 8.063 s |
| Please fill Feedback with nice design | Please fill feedback with NICE design. | 18.205 s | 18.795 s |
| Feedback command + noise | Thush, fill, Feedback with Nice, with Sign. | 17.893 s | 18.576 s |
| Noise-only | no final | 4.768 s | n/a |

Peak ~244 MiB, first local model load/start 1.126s, later session start 2.6–7.2ms. Trailing silence in source fixtures means WAV-end latency is not exact physical end-of-speech latency. No partial output exists. These measured shared-cloud times are not the earlier Windows performance.

## Reproduce in a separate working directory

Install Python 3.11+ dependencies into a private virtual environment: `pywhispercpp==1.5.3 numpy psutil` (tested Python 3.12, numpy 2.6.0), plus optional `sherpa-onnx==2.0.4` for the comparison. FFmpeg must include Flite. Place locally downloaded model files in that working directory, verify hashes below. None are downloaded by these scripts. For the optional candidate, obtain the official Parakeet archive, extract into its named directory, and put official Silero ONNX beside it. No signup/provider/key needed.

From an isolated benchmark directory (not an active user project), on Linux with REPO set to this checkout:

```bash
python "$REPO/speech-companion/benchmarks/generate_corpus.py"
PYTHONPATH="$REPO/speech-companion" python "$REPO/speech-companion/benchmarks/benchmark_whisper.py" --out baseline.jsonl
PYTHONPATH="$REPO/speech-companion" python "$REPO/speech-companion/benchmarks/benchmark_whisper.py" --ctx 512 --limit 6 --out ctx512-smoke.jsonl
PYTHONPATH="$REPO/speech-companion" python "$REPO/speech-companion/benchmarks/benchmark_whisper.py" --ctx 512 --fast --prompt neutral --select clip01,clip02,clip03,clip04,clip19,clip20,clip31,clip33,clip34,clip36,noise01,noise03,silence,noise_only --out fast-neutral.jsonl
python "$REPO/speech-companion/benchmarks/benchmark_parakeet.py" --out parakeet110m.jsonl
python "$REPO/speech-companion/benchmarks/benchmark_moonshine.py" --out moonshine-v2-base.jsonl
node --experimental-strip-types "$REPO/speech-companion/benchmarks/score_plans.mjs" baseline.jsonl parakeet110m.jsonl moonshine-v2-base.jsonl
PYTHONPATH="$REPO/speech-companion" python "$REPO/speech-companion/benchmarks/probe_http.py"
```

Optional previously synthesized matched WAVs can be passed via `--matched-dir` (only files named fixture-awb.wav and fixture-subject.wav, synthetic, never user audio). The probe uses actual loopback HTTP and 4,096-sample PCM packets, no raw audio retained by the companion. The nominal RMS endpoint quiet rule stays 512 ms, rather than shortening it and risking mid-utterance actions.

## Model identity and licensing

| Artifact | SHA-256 |
|---|---|
| [Whisper base.en q5_1](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.en-q5_1.bin) | 4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f |
| [Silero GGML v6.2.0](https://huggingface.co/ggml-org/whisper-vad/tree/9ffd54a1e1ee413ddf265af9913beaf518d1639b) | 2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987 |
| [Official Parakeet archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8.tar.bz2) | 17f945007b52ccd8b7200ffc7c5652e9e8e961dfdf479cefcabd06cf5703630b |
| Parakeet model.int8.onnx (126 MiB) | 9177a9146cf32ee0cc8152276ef95116f312018d316be37ccf57f7efea81fc1a |
| Parakeet tokens.txt | 450e56bd2f036fe5b6aa821865838cc5aa9d8b0106134ce9a9ba0664abe6cd10 |
| [Official Silero ONNX VAD](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx) | 9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6 |

Parakeet source: [official Sherpa offline CTC documentation](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-ctc/nemo/english.html), converted from [NVIDIA parakeet-tdt_ctc-110m (CC-BY-4.0)](https://huggingface.co/nvidia/parakeet-tdt_ctc-110m). Preserve attribution and license conditions before distribution. This archive is optional research only and is not bundled. No audio or metadata is sent to model hosts in this benchmark.

## Moonshine alternative model artifacts (research only)

Official [Sherpa Moonshine v2 model documentation](https://k2-fsa.github.io/sherpa/onnx/moonshine/models-v2.html), [archive download](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2), and [upstream English MIT license](https://github.com/moonshine-ai/moonshine/blob/main/docs/license.md). Extract the official archive into the named folder beside the same Silero ONNX model. The included LICENSE confirms English-language models are MIT, with third-party notices. No model or license file is redistributed by this benchmark.

| Artifact | SHA-256 |
|---|---|
| Moonshine v2 Base English quantized archive (106 MiB) | 43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891 |
| encoder_model.ort (30 MiB) | 7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf |
| decoder_model_merged.ort (105 MiB) | d9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d |
| tokens.txt | 2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049 |
| LICENSE | 6148d7574a6554b7379b633cfd4c4fe5840c3f548d13bc83e00b52dc6fa00abd |

The official `OfflineRecognizer.from_moonshine_v2` API accepted the two pinned ORT files and tokens with 2 CPU decoder threads, `greedy_search`, CPU execution provider. Raw results `moonshine-v2-base.jsonl` were scored against the same exact extension planner.

**Safety takeaway across the local candidates:** Preserve exact recognized punctuation in field values; do not silently remove punctuation or infer spelling. The full final wake-approved text should be staged in a visible editable preview, with an explicit user review action before routing and the existing separate write preview before applying. Wake variants such as Hushed or Cush must not be guessed/corrected. Interim, stale, stopped and silent-mode text must not dispatch; repeated results must not overwrite an active user edit. The available synthetic results do not authorize unattended voice actions.
