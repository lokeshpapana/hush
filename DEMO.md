# 🎬 HUSH — Demo Video Script (OSDHack 2026)

**Target length:** 2:45 — 3:00 minutes
**Style:** Screen recording with voiceover. Show the screen, show DevTools, show the privacy angle.

---

## SCENE-BY-SCENE

### [0:00-0:20] THE PROBLEM — HOOK

> **VISUAL:** Open a college student feedback portal — CS301 Data Structures, Dr. Sharma.
> Long scrolling form with 12 fields: star ratings, text boxes, dropdowns.
> **VOICEOVER:** "Every semester, every student fills 6 to 8 feedback forms. Each one takes 15 minutes of clicking through rating scales and typing thoughtful comments. That's 2 hours of your life clicking radio buttons."
> **VISUAL:** Start scrolling through the form slowly. Show how many fields there are.

---

### [0:20-0:40] THE SOLUTION — INTRODUCE HUSH

> **VISUAL:** Cut to the Hush logo/ninja icon. Then back to the form.
> **VOICEOVER:** "What if your browser could fill this for you — thoughtfully, privately — in 5 seconds? That's Hush. An on-device AI that understands what's on your screen and helps you complete it. No cloud. No API keys. Nothing leaves your machine."
> **VISUAL:** Show the extension icon in the browser toolbar. Highlight it.

---

### [0:40-1:15] THE MAGIC — FIRST USE

> **VISUAL:** Press Ctrl+Shift+H. The Hush popup opens.
> "Thinking..." animation plays (3 bouncing dots, progress bar).
> **VOICEOVER:** "One hotkey. Hush reads the page — not by taking screenshots, but by understanding the structure. It sees the labels, the field types, the course name. It knows this is a feedback form for Data Structures taught by Dr. Sharma."

> **VISUAL:** After ~1 second, suggestions populate.
> - Star ratings fill in: Teaching clarity ★★★★☆, Course content ★★★★★, Pace ★★★☆☆
> - Text comments appear: "The course was well-structured. Including more hands-on coding labs would help reinforce concepts discussed in lectures."
> **VOICEOVER:** "In under a second, it generates honest, diplomatic feedback. Ratings are sensible — mostly 4s and 5s with an occasional 3. Comments are specific to the course, not generic filler."

---

### [1:15-1:40] AUTO-FILL

> **VISUAL:** Click the green "⚡ Auto-fill all (12 fields)" button.
> Watch the form populate — each field fills instantly.
> **VOICEOVER:** "One click. 12 fields filled. A 15-minute task done in 5 seconds. And here's the best part..."

---

### [1:40-2:10] THE PRIVACY PROOF — OFFLINE TEST

> **VISUAL:** Open Chrome DevTools → Network tab. Show it's recording.
> Then: disconnect WiFi. Big red "No internet" indicator.
> **VOICEOVER:** "Let me prove this is truly on-device."
> **VISUAL:** Press Ctrl+Shift+H again on a different form while offline.
> Hush works exactly the same. Suggestions appear.
> **VOICEOVER:** "Zero network requests. The model runs right here on this laptop — a SmolLM2 360M model, 180MB, running on CPU, in under a second. The WebSocket in the extension connects to localhost only. Your form data never touches the internet."

> **VISUAL:** Point at:
> - Network tab: 0 requests
> - Popup footer: "🔒 0 network calls"
> - Extension permissions in chrome://extensions: only "activeTab" and "scripting"
> **VOICEOVER:** "The extension only needs two permissions: activeTab, to read the page you're on, and scripting, to fill the form. No storage. No cookies. No 'read all websites'. Hush forgets everything when you close the tab."

---

### [2:10-2:35] BEYOND FORMS — WHATSAPP + CODE

> **VISUAL:** Switch to WhatsApp Web. Select a group chat.
> **VOICEOVER:** "Hush isn't just for forms."
> **VISUAL:** Press Ctrl+Shift+H on a chat message. Popup shows a suggested reply.
> **VOICEOVER:** "It reads chat context and suggests replies. It summarizes articles in 3 bullet points. It explains code on GitHub or StackOverflow. All locally."

> **VISUAL:** Quick cut to:
> - Article page → 3 bullet summary
> - GitHub PR → "This function validates JWT tokens and extracts user claims"
> **VOICEOVER:** "Same hotkey. Same privacy. Different context. Hush adapts."

---

### [2:35-2:50] OPEN SOURCE + CLOSE

> **VISUAL:** Show the GitHub repository. Scroll through README.
> Highlight: MIT License, 29 files, clear code structure.
> **VOICEOVER:** "Hush is fully open source under MIT license. Every privacy claim is verifiable in the code. 29 files. TypeScript extension, Python sidecar, SmolLM2 model — all documented, all buildable from source."

> **VISUAL:** Show the terminal: `./hush-engine` starts up.
> **VOICEOVER:** "Users download one binary. Install one extension. Press one hotkey. That's it."

---

### [2:50-3:00] CLOSING

> **VISUAL:** Hush ninja logo with "Built for OSDHack 2026" text.
> GitHub URL on screen: `github.com/lokeshpapana/hush`
> **VOICEOVER:** "Hush. On-device AI. Your screen's best-kept secret. Built for OSDHack 2026. Try it — it's open source."
> **FADE TO BLACK**

---

## PRODUCTION NOTES

| Element | Tip |
|---------|-----|
| **Screen recording** | Use OBS. Record at 1080p. Capture the full browser window. |
| **Voiceover** | Record separately, sync in editing. Speak clearly, ~150 words/min pace. |
| **Cursor** | Highlight cursor clicks with a yellow ring (OBS plugin or post-edit). |
| **Transitions** | Simple cuts only. No fancy transitions — they waste time. |
| **Text overlays** | Use for key points: "0 network calls", "12 fields in 5 seconds", "MIT License" |
| **Music** | Subtle lo-fi beat under 20% volume. No lyrics. |
| **DevTools** | Clean them up — close unnecessary tabs, use dark theme. |
| **Form data** | Use a real-looking college portal. If none available, use Google Forms with realistic labels. |

---

## WHAT TO SHOW IF SOMETHING BREAKS

| If this fails... | Do this instead... |
|------------------|-------------------|
| Model inference takes >3s | Show a time-lapse (2x speed) with "Inference in progress..." overlay |
| Mock mode (no model) | Be honest: "Running in dev mode with mock responses. Same pipeline, same privacy." |
| Extension doesn't load | Show the code + architecture diagram as a backup |
| Network tab doesn't prove it | Use `lsof -i :9137` to show the WebSocket is bound to 127.0.0.1 only |
