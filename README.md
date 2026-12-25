# Moonlit Sand Gardens · 荷塘月色沙画园林

A standalone, full-viewport theatrical web application: museum-grade champagne-gold and moonlit-ivory sand art, reconstructed as a 65,000-grain GPU field that morphs between four Jiangnan gardens. Brush the sand with a pointer or an open palm; close a fist (or hold / press Space) and the grains gather into a pair of silk-sand koi.

This is **100% independent personal work** by Amber Hu. It is linked from the personal website’s [Playground · 游园](https://amber-hu-site.vercel.app/#playground) so the experience can run at a locked 60fps in full screen without weighing down the main site.

**Back to Amber Hu:** [amber-hu-site.vercel.app/#playground](https://amber-hu-site.vercel.app/#playground)

---

## The five 月白金沙 masters

All five approved high-contrast masters ship in `public/sand-gardens/` and load same-origin (no CORS):

| Pill | Master | File |
| --- | --- | --- |
| 01 荷塘月色 | Moonlit Lotus Pond | `01-lotus-moonlight.jpg` |
| 02 曲桥水榭 | Pavilion & Starry Bridge | `02-pavilion-stars.jpg` |
| 03 月洞修竹 | Moon Gate & Bamboo | `03-moongate-bamboo.jpg` |
| 04 轻舟远山 | Skiff & Distant Peaks | `04-skiff-peaks.jpg` |
| Fist veil | Fist to Koi | `05-fist-koi.jpg` |

Garden `01` is importance-sampled on mount for a fast first paint. Gardens `02`–`04` and the koi veil warm asynchronously across idle callbacks.

## Highlights

- **Full-viewport obsidian stage** (`#04070A`, `100vw × 100vh`) with contain framing so no composition is clipped or stretched.
- **65,000 GPU grains** (36,000 on mobile / low-DPR), importance-sampled from luminance and Sobel edges.
- **Vertex-shader motion**: morph + swirl dispersion, water shimmer, firefly breath, silk-koi undulation, and palm repulsion — no 65k per-frame CPU loops.
- **Smooth garden morphs** via `aPosFrom` / `aColFrom` → `aPosTo` / `aColTo` and a `uMorph` uniform (`0 → 1`).
- **Local-only hand tracking**: MediaPipe Hand Landmarker is lazy-loaded only after opt-in. Camera is **OFF by default**.
- **Hand X-ray PIP**: when gesture mode is on, a compact obsidian card draws only the mirrored 21-point skeleton — never the raw webcam frame.
- **One-Euro filter** + hysteresis gesture state machine, plus a cooldown swipe detector for left/right garden changes.
- **Still Water · 静水**, `prefers-reduced-motion`, keyboard / pointer parity, and a Canvas 2D framed-master fallback.
- `requestAnimationFrame` pauses while `document.hidden`; device pixel ratio is capped at `Math.min(window.devicePixelRatio, 1.75)`.

## Quick start

```bash
git clone https://github.com/Amber-Rabbit/living-pond-hci.git
cd living-pond-hci
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Run unit tests (One-Euro filter, gesture FSM, swipe, sampling, X-ray projection) |

Requires Node.js 22.6+ (tests run TypeScript directly with Node's type stripping).

## Interaction · 交互

| Intent | Hand | Pointer / keyboard |
| --- | --- | --- |
| Change garden · 左右挥手换景 | Open-palm swipe left / right | Garden pills · ← → · keys `1`–`4` |
| Brush sand · 掌心拂沙 | Open palm | Move pointer |
| Fist to koi · 握拳聚鲤 | Closed fist | Hold pointer · hold `Space` |
| Depth · 景深微调 | Pinch | Scroll · `+` / `−` |
| Still Water · 静水 | — | Button · `S` |

## Privacy-by-Design · 隐私设计

- **Camera is OFF by default.** It is requested only after **Enable Hand Gesture · 开启手势交互**.
- **100% local inference.** Hand landmarks are computed in the browser. No video frame, landmark, or derived signal is uploaded or stored. **本地推理，绝不上传画面.**
- **No raw camera preview.** Gesture mode shows a Hand X-ray skeleton PIP only. The hidden tracking `<video>` stays off-screen.
- Turning gesture mode off, hiding the tab, or leaving the page stops every `MediaStreamTrack` and releases the landmarker.
- If permission is declined, the gardens keep working with mouse, touch and keyboard.

## Project structure

```
living-pond-hci/
├── index.html
├── public/sand-gardens/         # five same-origin 月白金沙 masters
├── src/
│   ├── main.ts                  # HUD wiring, swipe, koi hold, lifecycle
│   ├── style.css
│   ├── filters/oneEuroFilter.ts
│   ├── hci/gestureController.ts
│   ├── hci/swipeDetector.ts
│   ├── hci/handXray.ts
│   ├── hci/handXrayPreview.ts
│   └── sand/
│       ├── importanceSample.ts  # luminance + edge sampling
│       ├── sandShaders.ts       # GPU morph / brush / koi
│       └── sandGardenScene.ts
├── tests/
└── vite.config.ts
```

## Data & references

- Rendering: [Three.js](https://threejs.org/) (MIT).
- Hand tracking: [MediaPipe Tasks Vision — Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (Apache-2.0).
- Filter: G. Casiez, N. Roussel, D. Vogel. *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems.* CHI 2012.
- Sand-art masters: original 月白金沙 compositions by Amber Hu, bundled locally for same-origin loading.

This is an independent personal creative-coding and HCI study. It uses no personal or private data and transmits no camera frames.

## License

[MIT](./LICENSE) © 2026 Amber Hu
