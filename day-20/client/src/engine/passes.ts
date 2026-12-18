import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Renders the current world (and, recursively, the worlds in its globes). */
export class WorldPass extends Pass {
  private readonly draw: (target: THREE.WebGLRenderTarget) => void;

  constructor(draw: (target: THREE.WebGLRenderTarget) => void) {
    super();
    this.draw = draw;
    this.needsSwap = false;
  }

  override render(
    _renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.draw(readBuffer);
  }
}

/**
 * Final film pass: glass-crossing ripple, chromatic aberration, soft edge
 * blur, vignette and animated grain. Runs after tone mapping.
 */
const noTexture: THREE.Texture | null = null;

export class FilmFinishPass extends Pass {
  readonly uniforms = {
    tDiffuse: { value: noTexture },
    uTime: { value: 0 },
    uRipple: { value: 0 },
    uPhase: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uAspect: { value: 1 },
    uVignette: { value: 0.55 },
    uGrain: { value: 0.035 },
    uCA: { value: 1 },
    uBlur: { value: 1 },
    uFlash: { value: 0 },
  };
  private readonly quad: FullScreenQuad;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime, uRipple, uPhase, uAspect, uVignette, uGrain, uCA, uBlur, uFlash;
        uniform vec2 uCenter;
        varying vec2 vUv;
        void main() {
          vec2 uv = vUv;
          vec2 d = uv - uCenter; d.x *= uAspect;
          float r = length(d) + 1e-5;
          float wave = sin(r * 48.0 - uPhase) * exp(-r * 2.2);
          vec2 dir = d / r; dir.x /= uAspect;
          uv += dir * wave * 0.014 * uRipple;
          vec2 c = uv - 0.5;
          float e = dot(c, c);
          float ca = uCA * (0.0015 + e * 0.012) + uRipple * 0.006;
          vec3 col;
          col.r = texture2D(tDiffuse, uv - c * ca).r;
          col.g = texture2D(tDiffuse, uv).g;
          col.b = texture2D(tDiffuse, uv + c * ca).b;
          if (uBlur > 0.0) {
            vec3 acc = col;
            for (int i = 1; i <= 4; i++) acc += texture2D(tDiffuse, uv - c * float(i) * 0.006 * uBlur).rgb;
            col = mix(col, acc / 5.0, smoothstep(0.08, 0.4, e) * 0.85);
          }
          col += uFlash * vec3(0.9, 0.95, 1.0) * (1.0 - r * 0.6) * 0.25;
          col *= 1.0 - uVignette * smoothstep(0.25, 1.05, length(c * vec2(1.0, 0.85)) * 1.45);
          float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 7.13) * vec2(113.1, 71.7), vec2(12.9898, 78.233))) * 43758.5453);
          col += (n - 0.5) * uGrain;
          gl_FragColor = vec4(max(col, 0.0), 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.uniforms.uAspect.value = width / Math.max(1, height);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
