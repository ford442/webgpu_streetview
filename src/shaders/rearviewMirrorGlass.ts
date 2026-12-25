import * as THREE from 'three';

export interface RearviewMirrorUniforms {
  /** Linear colour of the empty glass (`mirrorGlassLook`). */
  glassColor: { value: THREE.Vector3 };
  /** Linear colour of the "no feed" centre band. */
  labelColor: { value: THREE.Vector3 };
  /** Night gain on the bound rear photograph. */
  photoGain: { value: number };
  rearAvailable: { value: number };
  rearTex: { value: THREE.Texture | null };
  rearPan: { value: number };
  rearFade: { value: number };
}

/**
 * WebGL twin of `createRearviewMirrorTslMaterial`. Colours are linear on both;
 * the `colorspace_fragment` chunk is what encodes them here (a ShaderMaterial
 * writes raw otherwise, and the two backends drift apart).
 */
export function createRearviewMirrorGlslMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      glassColor: { value: new THREE.Vector3() },
      labelColor: { value: new THREE.Vector3() },
      photoGain: { value: 1.0 },
      rearAvailable: { value: 0.0 },
      rearTex: { value: null },
      rearPan: { value: 0.0 },
      rearFade: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 glassColor;
      uniform vec3 labelColor;
      uniform float photoGain;
      uniform float rearAvailable;
      uniform sampler2D rearTex;
      uniform float rearPan;
      uniform float rearFade;
      varying vec2 vUv;

      void main() {
        float dist = distance(vUv, vec2(0.5));
        float vignette = 1.0 - smoothstep(0.25, 0.72, dist);
        vec3 glass = glassColor * mix(0.55, 1.0, vignette);

        float band = smoothstep(0.42, 0.48, vUv.y) * (1.0 - smoothstep(0.52, 0.58, vUv.y));
        float bandX = smoothstep(0.18, 0.28, vUv.x) * (1.0 - smoothstep(0.72, 0.82, vUv.x));
        glass = mix(glass, labelColor, band * bandX * 0.85);

        if (rearAvailable > 0.5) {
          vec2 rearUv = vec2(1.0 - vUv.x + rearPan, vUv.y);
          vec2 inside = step(vec2(0.0), rearUv) * step(rearUv, vec2(1.0));
          float coverage = inside.x * inside.y;
          vec3 rear = texture2D(rearTex, clamp(rearUv, 0.0, 1.0)).rgb;
          rear *= photoGain * mix(0.6, 1.0, vignette);
          glass = mix(glass, rear, clamp(rearFade, 0.0, 1.0) * coverage);
        }

        gl_FragColor = vec4(glass, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}
