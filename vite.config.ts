import { defineConfig } from "vite";
import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Copy the MediaPipe WASM runtime into public/ so gesture inference is served
// from the same origin (no third-party CDN needed at runtime).
function copyMediaPipeWasm() {
  return {
    name: "copy-mediapipe-wasm",
    buildStart() {
      const from = resolve("node_modules/@mediapipe/tasks-vision/wasm");
      const to = resolve("public/mediapipe/wasm");
      if (existsSync(from)) cpSync(from, to, { recursive: true });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [copyMediaPipeWasm()],
  build: { target: "es2022", sourcemap: false },
});
