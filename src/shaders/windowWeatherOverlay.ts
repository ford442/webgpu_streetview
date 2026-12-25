import * as THREE from 'three';
import { DROPLET_SHADE, FINE_DROPS, LARGE_DROPS, type DropletLayer } from './glassDroplets';

/** GLSL float literal: `1` is an int in GLSL ES. */
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const layerCall = (l: DropletLayer): string =>
  `droplets(g, ${f(l.scale)}, ${f(l.seed)}, clamp(rainIntensity * ${f(l.coverageGain)}, 0.0, 1.0) * ${f(l.coverageMax)}, ` +
  `${f(l.radiusMin)}, ${f(l.radiusMax)}, ${f(l.rate)})`;

const S = DROPLET_SHADE;

/** Rain drops + condensation mist on the windshield plane. */
const windowWeatherOverlayVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const windowWeatherOverlayFragment = /* glsl */ `
precision highp float;

uniform float time;
uniform float rainIntensity;
uniform float condensation;
uniform float wiperPhase;
uniform bool wiperActive;

varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

vec2 hash2(vec2 p) {
  return vec2(hash(p), hash(p + vec2(19.19, 7.77)));
}

// One layer of drops: x = coverage, y = distance from the drop's centre, zw = offset (both in radii).
vec4 droplets(vec2 g, float scale, float seed, float coverage, float radiusMin, float radiusMax, float rate) {
  vec2 p = g * scale;
  vec2 cell = floor(p) + vec2(seed, seed * 1.7);
  vec2 h = hash2(cell);
  float t = time * rate + hash2(cell + 31.31).x;
  float life = fract(t);
  vec2 centre = (hash2(cell + floor(t) * 13.37) - 0.5) * 0.4 + vec2(0.0, (life - 0.5) * -0.2);
  float grow = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.85, 1.0, life));
  float r = max(mix(radiusMin, radiusMax, h.y) * grow, 1e-4);
  vec2 d = (fract(p) - 0.5 - centre) / r;
  float inside = (1.0 - smoothstep(0.82, 1.0, length(d))) * step(h.x, coverage);
  return vec4(inside, length(d), d);
}

float wiperClear(vec2 uv) {
  if (!wiperActive) return 0.0;
  // Match CarInteriorAnimator: angle = sin(phase * PI) * PI/4.
  float sweep = sin(wiperPhase * 3.14159265);
  vec2 pivot = vec2(0.25, 0.02);
  vec2 dir = uv - pivot;
  float ang = atan(dir.x, dir.y) - sweep * 0.85;
  float arc = smoothstep(0.16, 0.0, abs(ang)) * smoothstep(0.06, 0.62, length(dir));
  vec2 pivot2 = vec2(0.75, 0.02);
  vec2 dir2 = uv - pivot2;
  float ang2 = atan(dir2.x, dir2.y) + sweep * 0.85;
  float arc2 = smoothstep(0.16, 0.0, abs(ang2)) * smoothstep(0.06, 0.62, length(dir2));
  return max(arc, arc2);
}

void main() {
  vec2 g = vec2(vUv.x * GLASS_ASPECT, vUv.y);
  vec4 fine = ${layerCall(FINE_DROPS)};
  vec4 large = ${layerCall(LARGE_DROPS)};
  vec4 drop = fine.x <= large.x ? large : fine;

  float mist = condensation * (
    0.35 +
    0.25 * sin(vUv.x * 40.0 + time * 0.15) * sin(vUv.y * 28.0 - time * 0.1)
  );
  mist *= smoothstep(0.15, 0.85, vUv.y) * smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);

  float clear = wiperClear(vUv);
  float inside = drop.x * (1.0 - clear * 0.92);
  mist *= 1.0 - clear * 0.75;

  // A drop shades what is behind it and carries one small glint. It has no
  // colour of its own: painted drops stay daylight-bright at night.
  float shade = inside * (smoothstep(${f(S.rimEdges[0])}, ${f(S.rimEdges[1])}, drop.y) * ${f(S.rim)}
    + smoothstep(${f(S.topEdges[0])}, ${f(S.topEdges[1])}, drop.w) * ${f(S.top)});
  float glint = inside * ${f(S.glint)}
    * (1.0 - smoothstep(0.0, ${f(S.glintRadius)}, length(drop.zw - vec2(${f(S.glintCentre[0])}, ${f(S.glintCentre[1])}))));
  float film = mist * 0.35;
  vec3 filmColor = mix(vec3(0.75, 0.88, 1.0), vec3(0.92, 0.95, 1.0), mist);

  // Film, then shade, then glint, as one "over" layer.
  vec3 premultiplied = filmColor * film * (1.0 - shade) * (1.0 - glint) + vec3(glint);
  float alpha = 1.0 - (1.0 - film) * (1.0 - shade) * (1.0 - glint);
  gl_FragColor = vec4(premultiplied / max(alpha, 1e-4), alpha);
}
`;

export interface WindowWeatherOverlayUniforms {
  time: { value: number };
  rainIntensity: { value: number };
  condensation: { value: number };
  wiperPhase: { value: number };
  wiperActive: { value: boolean };
}

export function createWindowWeatherOverlayUniforms(): WindowWeatherOverlayUniforms {
  return {
    time: { value: 0 },
    rainIntensity: { value: 0 },
    condensation: { value: 0 },
    wiperPhase: { value: 0 },
    wiperActive: { value: false },
  };
}

/** `glassAspect`: the windshield's width over its height, so the drops are round. */
export function createWindowWeatherOverlayMaterial(glassAspect: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: { GLASS_ASPECT: glassAspect.toFixed(4) },
    uniforms: createWindowWeatherOverlayUniforms() as unknown as { [uniform: string]: THREE.IUniform },
    vertexShader: windowWeatherOverlayVertex,
    fragmentShader: windowWeatherOverlayFragment,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}
