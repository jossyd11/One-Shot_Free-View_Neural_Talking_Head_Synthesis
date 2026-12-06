# Third-party components loaded at runtime

These are **not** part of PIXELLOOM's build. The browser downloads them from their public hosts
the first time a feature needs them, then keeps them in its cache.

## PAKOENGINE free in-browser voice (Kokoro)

| Component | Licence | Loaded from | Source |
|---|---|---|---|
| kokoro-js 1.2.1 (`dist/kokoro.web.js`) | Apache-2.0 | cdn.jsdelivr.net | https://github.com/hexgrad/kokoro (kokoro.js) |
| Kokoro-82M v1.0 ONNX model and voices | Apache-2.0 | huggingface.co (`onnx-community/Kokoro-82M-v1.0-ONNX`) | https://huggingface.co/hexgrad/Kokoro-82M |
| Transformers.js (inside kokoro-js) | Apache-2.0 | cdn.jsdelivr.net | https://github.com/huggingface/transformers.js |
| ONNX Runtime Web (inside Transformers.js) | MIT | cdn.jsdelivr.net | https://github.com/microsoft/onnxruntime |
| phonemizer.js (inside kokoro-js) | Apache-2.0 | cdn.jsdelivr.net | https://github.com/xenova/phonemizer.js |
| **eSpeak NG**, compiled to WebAssembly inside phonemizer.js | **GPL-3.0-or-later** | cdn.jsdelivr.net | https://github.com/espeak-ng/espeak-ng |

eSpeak NG is free software under the GNU General Public License v3 or later
(https://www.gnu.org/licenses/gpl-3.0.html). Its complete source code is available at the link
above. PIXELLOOM loads it unmodified in a separate worker (`src/pakoengine/kokoro.worker.ts`) and
talks to it only by sending text and receiving audio.

The owner of this site chose to use this component. Whether GPL-3.0 creates obligations for a
particular deployment is a legal question; this file records the facts, not legal advice.
