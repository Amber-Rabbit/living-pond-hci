# Digital Jiangnan · The Living Pond
### 数字江南 · 活水池塘 — 3D HCI Gesture Interaction

A standalone browser study in embodied interaction: two luminous GPU-particle koi — a **Kohaku** (red-white) and an **Amber-Gold** — swim through a deep ink-jade Jiangnan canal. Guide them with a mouse, a finger, the keyboard, or (optionally) your hand in the air.

> *“Not every koi needs to become a dragon.”*
> *「不是每一条锦鲤，都要跃过龙门。」*

**Live on the personal website:** [amber-hu-site.vercel.app](https://amber-hu-site.vercel.app) → *Playground · 游园*

---

## Highlights

- **9,600+ GPU particles** (4,800 per koi) rendered with `THREE.BufferGeometry` + custom GLSL `ShaderMaterial`, with organic sinusoidal body/tail undulation and soft additive glow.
- **Curious-following physics**: gentle boids (separation + wander on a slow figure-eight) that approach a pointer politely, keep a distance, and circle it rather than rush.
- **Interactive water**: expanding ripple rings computed in the water fragment shader, drifting amber starlight motes, and soft lotus petals.
- **Local-only hand tracking**: MediaPipe Hand Landmarker (`@mediapipe/tasks-vision`) is **lazy-loaded only after opt-in**; inference runs entirely in the browser.
- **One-Euro filter** (Casiez, Roussel & Vogel, CHI 2012) in 1-D and 3-D to remove landmark jitter without adding lag during fast motion.
- **Hysteresis + debounce state machine** for three semantic gestures, so gestures don't flicker at the boundaries.
- **Accessibility**: mouse, touch and keyboard are always first-class; `prefers-reduced-motion` and a **Still Water** toggle calm the animation; Canvas 2D fallback when WebGL is unavailable.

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
| `npm test` | Run unit tests (One-Euro filter, gesture features, state machine) |

Requires Node.js 22.6+ (tests run TypeScript directly with Node's type stripping).

## HCI architecture

```mermaid
flowchart LR
  subgraph Inputs["Input sources (mouse / touch / keyboard always on)"]
    M["Mouse / Touch<br/>pointer events"]
    K["Keyboard<br/>arrows · Space · G · W · S · +/−"]
    C["Camera<br/>OFF by default"]
  end

  C -- "opt-in click" --> MP["MediaPipe Hand Landmarker<br/>(lazy-loaded, WASM, local)"]
  MP --> F["Feature extraction<br/>palm centroid · pinch distance · openness"]
  F --> OE["One-Euro filters<br/>1-D scalars + 3-D palm"]
  OE --> SM["Hysteresis + debounce<br/>state machine"]
  SM --> G["PALM_GLIDE · FIST_GATHER · PINCH_ZOOM"]

  M --> P["Unified pond input<br/>x, y, mode, zoom"]
  K --> P
  G --> P
  P --> S["Living Pond scene<br/>koi boids · ripples · camera zoom"]
  S --> R["WebGL (Three.js)<br/>or Canvas 2D fallback"]
```

```
 camera frame ─► 21 landmarks ─► features ─► One-Euro ─► hysteresis FSM ─► gesture
      (local)                    palm / pinch / open                      │
 mouse / touch / keyboard ───────────────────────────────────────────────┴─► pond
```

## Gesture mapping · 手势映射

| Gesture | Hand pose | Pond response | Mouse / touch equivalent | Keyboard |
| --- | --- | --- | --- | --- |
| `PALM_GLIDE` · 掌游 | Open palm moving | Koi curiously follow the palm; soft ripples trail it | Move pointer | Arrow keys |
| `FIST_GATHER` · 握聚 | Closed fist | Both koi gather toward the palm and draw in slightly | — | `G` |
| `PINCH_ZOOM` · 捏合缩放 | Thumb + index pinch, open/close | Camera zooms with pinch distance | — | `+` / `−` |
| Ripple · 涟漪 | (gesture change) | Expanding ripple at the palm | Click / tap / drag | `Space` |
| Wander · 漫游 | No hand | Koi return to slow figure-eight wandering | Pointer leaves | `W` / `Esc` |
| Still Water · 静水 | — | Calms undulation, motes and ripples | Button | `S` |

Only three gestures are used on purpose: continuous, low-effort poses that avoid fatigue ("gorilla arm") and map directly to pond behaviour.

## Privacy-by-Design · 隐私设计

- **Camera is OFF by default.** It is requested only when the visitor clicks **Gesture Mode (local, opt-in)**.
- **100% local inference.** Hand landmarks are computed in the browser with WebAssembly/GPU. No video frame, landmark, or derived signal is uploaded or stored.
- When gesture mode starts, the browser downloads the public MediaPipe hand model file and the WASM runtime; this is a download only, nothing is sent back.
- **Full cleanup.** Turning gesture mode off, hiding the tab, or leaving the page stops every `MediaStreamTrack`, detaches the video element and releases the landmarker, so the camera indicator turns off.
- If permission is declined or no camera exists, the pond keeps working with mouse, touch and keyboard.

## Accessibility & fallbacks

- Every interaction is possible without a camera; gestures are an optional layer.
- Keyboard controls are listed in the in-page *How to interact* panel.
- `prefers-reduced-motion: reduce` enables Still Water automatically; the toggle can change it at any time.
- Buttons expose `aria-pressed`; status changes are announced via an `aria-live` region.
- If WebGL cannot be created, a lightweight **Canvas 2D** pond renders the two koi and ripples instead.

## Project structure

```
living-pond-hci/
├── index.html
├── src/
│   ├── main.ts                  # UI wiring, input routing, lifecycle cleanup
│   ├── style.css
│   ├── filters/oneEuroFilter.ts # One-Euro filter (1-D and 3-D)
│   ├── hci/gestureController.ts # Lazy MediaPipe controller, features, hysteresis FSM
│   └── pond/livingPondScene.ts  # Three.js scene, GLSL shaders, Canvas 2D fallback
├── tests/
│   ├── oneEuroFilter.test.ts
│   └── gestureStateMachine.test.ts
├── vite.config.ts               # copies MediaPipe WASM to public/mediapipe (same-origin)
└── LICENSE
```

## Data & references

- Rendering: [Three.js](https://threejs.org/) (MIT).
- Hand tracking: [MediaPipe Tasks Vision — Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (Apache-2.0).
- Filter: G. Casiez, N. Roussel, D. Vogel. *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems.* CHI 2012.

This is an independent personal creative-coding and HCI study. It uses no personal or private data.

## License

[MIT](./LICENSE) © 2026 Amber Hu
