/** GPU sand shaders: morph, swirl, shimmer, firefly breath, silk-koi, palm brush. */

export const sandVert = /* glsl */ `
attribute vec3 aPosFrom;
attribute vec3 aPosTo;
attribute vec3 aColFrom;
attribute vec3 aColTo;
attribute vec3 aKoiPos;
attribute vec3 aKoiCol;
attribute vec2 aLookFrom;
attribute vec2 aLookTo;
attribute vec2 aKoiLook;
attribute float aSeed;

uniform float uTime;
uniform float uMorph;
uniform float uDir;
uniform float uPixelRatio;
uniform float uStill;
uniform float uGather;
uniform float uArtwork;
uniform float uKoiArt;
uniform vec2 uBrush;
uniform float uBrushOn;
uniform float uPointScale;

varying vec3 vColor;
varying float vAlpha;
varying float vLum;

float hash(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}

void main() {
  float t = uMorph;
  float ease = t * t * (3.0 - 2.0 * t);
  vec3 garden = mix(aPosFrom, aPosTo, ease);
  float gust = sin(t * 3.14159265);
  float swirl = gust * (1.0 - uStill * 0.72);
  float phase = aSeed * 6.2831853;
  garden.x += uDir * swirl * (0.55 + hash(aSeed * 17.0) * 1.35);
  garden.x += sin(garden.y * 2.4 + uTime * 2.2 + phase) * swirl * 0.85;
  garden.y += cos(garden.x * 1.8 - uTime * 1.6 + phase) * swirl * 0.42;
  garden.z += sin(phase + t * 4.0) * swirl * 0.35;

  vec2 look = mix(aLookFrom, aLookTo, ease);
  float lum = look.x;
  float motion = look.y;
  float live = (1.0 - uGather) * (1.0 - uStill * 0.88) * (1.0 - gust);
  float reflect = step(0.5, motion) * step(motion, 1.5);

  if (uArtwork > 0.5) {
    if (motion > 2.2 && motion < 2.8) {
      garden.x += sin(uTime * 1.2 + phase) * 0.0012 * live;
    } else if (motion > 1.5) {
      float curl = uTime * 0.17 + phase;
      garden.x += sin(curl + garden.y * 1.6) * 0.026 * live;
      garden.y += cos(curl * 0.82 + garden.x * 1.2) * 0.015 * live;
    } else if (motion > 0.5 || reflect > 0.5) {
      garden.x += sin(garden.y * 15.0 + uTime * 1.08 + phase) * 0.013 * live;
      garden.y += sin(garden.x * 7.4 + uTime * 0.72) * 0.0035 * live;
    } else {
      garden.x += sin(uTime * 1.35 + phase) * 0.0016 * live;
      garden.y += cos(uTime * 1.05 + phase * 1.3) * 0.0011 * live;
    }
  }

  if (uBrushOn > 0.5 && uGather < 0.85) {
    vec2 delta = garden.xy - uBrush;
    float dist = length(delta);
    float field = exp(-dist * dist * 1.55) * (1.0 - uGather);
    vec2 dir = dist > 0.0001 ? delta / dist : vec2(1.0, 0.0);
    vec2 swirlDir = vec2(-dir.y, dir.x);
    garden.xy += (dir * 0.36 + swirlDir * 0.24) * field;
  }

  vec3 paintedKoi = aKoiPos;
  float silk = aKoiLook.y > 2.5 ? 1.0 : 0.18;
  float swimLive = (1.0 - uStill * 0.82);
  float wave = sin(uTime * 1.45 + paintedKoi.x * 1.55 + paintedKoi.y * 0.7 + phase * 0.08);
  paintedKoi.y += wave * 0.015 * silk * swimLive;
  paintedKoi.x += cos(uTime * 1.08 + paintedKoi.y * 1.35 + phase * 0.05) * 0.006 * silk * swimLive;

  float gather = uGather * uGather * (3.0 - 2.0 * uGather);
  vec3 pos = mix(garden, paintedKoi, gather);
  pos.y += sin(gather * 3.14159265) * (aSeed - 0.5) * 0.55;
  pos.x += sin(gather * 3.14159265) * (hash(aSeed * 3.0) - 0.5) * 0.8;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float gardenGrain = lum < 0.08 ? 1.7 : mix(2.15, 4.05, clamp(lum, 0.0, 1.0));
  float koiLum = uKoiArt > 0.5 ? aKoiLook.x : lum;
  float koiGrain = koiLum < 0.08 ? 1.7 : mix(2.15, 4.05, clamp(koiLum, 0.0, 1.0));
  gl_PointSize = mix(gardenGrain, koiGrain, gather) * uPixelRatio * uPointScale;

  vec3 gardenColor = mix(aColFrom, aColTo, ease);
  vColor = mix(gardenColor, aKoiCol, gather);
  vLum = mix(lum, koiLum, gather);

  float artAlpha = mix(0.98, 0.7, smoothstep(0.28, 0.96, lum));
  if (lum < 0.08) artAlpha = 0.22;
  float sparkle = 1.0;
  if (uArtwork > 0.5 && motion > 2.2 && motion < 2.8) sparkle = 0.68 + 0.32 * sin(uTime * 2.4 + phase * 2.8);
  else if (uArtwork > 0.5 && motion > 1.5) sparkle = 0.72 + 0.28 * sin(uTime * 2.1 + phase * 2.4);
  else if (uArtwork > 0.5 && (motion > 0.5 || reflect > 0.5)) sparkle = 0.86 + 0.14 * sin(uTime * 2.8 + garden.x * 8.0 + phase);
  float gardenAlpha = artAlpha * sparkle;
  float paintedAlpha = mix(0.98, 0.7, smoothstep(0.28, 0.96, koiLum));
  if (koiLum < 0.08) paintedAlpha = 0.22;
  paintedAlpha *= 0.9 + 0.1 * sin(uTime * 2.05 + phase * 1.7);
  vAlpha = mix(gardenAlpha, paintedAlpha, gather);
}
`;

export const sandFrag = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vLum;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = dot(p, p);
  float core = exp(-d * 38.0);
  float halo = exp(-d * 11.0) * 0.34;
  float glow = core + halo;
  if (glow < 0.028) discard;
  float lift = 1.16 + core * (0.34 + 0.16 * vLum);
  gl_FragColor = vec4(vColor * lift, glow * vAlpha);
}
`;
