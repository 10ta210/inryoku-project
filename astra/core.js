// astra/core.js — レンダラ / ポスト / 共有 uniform / フェーズ・ディレクター
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export const isMobile = /Android|iPhone|iPod|iPad/.test(navigator.userAgent) || Math.min(innerWidth, innerHeight) < 560;
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 全マテリアルが共有する uniform (同じ宇宙に属している)
export const U = {
  uTime: { value: 0 },
  uEnvRainbow: { value: 0.0 },
  uEnvBright: { value: 1.0 },
  uStrip: { value: 0.0 },
  uHorizon: { value: 0.9 },
  uKey: { value: 1.0 },
  uRimL: { value: 1.0 },
  uSignDir: { value: new THREE.Vector3(0.6, 0.35, 0.7) },
  uSignCol: { value: new THREE.Vector3(0, 0, 0) },
  uRes: { value: new THREE.Vector2(1, 1) },
};

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  const dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.75 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  // トーンマップと sRGB 変換は最終パスで自前で行う (二重変換を避ける)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 400);
  camera.position.set(0, 0, 9);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // ブルームは「白飛びさせない」: しきい値高め・強度控えめ。光は素材が作る。
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.6, 0.9);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    U.uRes.value.set(w * dpr, h * dpr);
    grade.uniforms.uRes.value.set(w * dpr, h * dpr);
  }
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, composer, bloom, grade, resize };
}

// 最終グレード: ACES 系フィルミック + 微細な色収差 + フィルム粒子 + ヴィネット + sRGB
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: U.uTime,
    uRes: { value: new THREE.Vector2(1, 1) },
    uExposure: { value: 1.0 },
    uAberration: { value: 0.0015 },
    uVignette: { value: 0.5 },
    uFlash: { value: 0.0 },     // 白光フラッシュ (加算ではなく白へ mix)
    uFade: { value: 0.0 },      // 黒へのフェード
    uWarp: { value: 0.0 },      // 重力レンズ (P1 吸い込み)
    uWarpCenter: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes;
    uniform float uExposure, uAberration, uVignette, uFlash, uFade, uWarp; uniform vec2 uWarpCenter;
    varying vec2 vUv;
    vec3 aces(vec3 x){ const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0); }
    vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
    float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec2 uv = vUv;
      // 重力レンズ: 中心へ光線が曲がる (Schwarzschild 薄レンズ近似)
      vec2 asp = vec2(uRes.x/uRes.y, 1.0);
      vec2 dc = (uv - uWarpCenter) * asp;
      float r = length(dc) + 1e-4;
      float bend = uWarp * 0.045 / r;
      uv -= normalize(dc) / asp * min(bend, r * 0.92);
      // 色収差: 画面端ほど RGB が分光 (虹はレンズの縁に宿る)
      vec2 off = (uv - 0.5) * (uAberration * smoothstep(0.32, 0.75, length((vUv - 0.5) * asp)) + uWarp * 0.006 / max(r, 0.05));
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      col = aces(col * uExposure);
      // ヴィネット
      vec2 q = (vUv - 0.5) * asp;
      col *= mix(1.0, smoothstep(1.25, 0.25, length(q)), uVignette * 0.55);
      col = toSRGB(col);
      col = mix(col, vec3(1.0), uFlash);
      col = mix(col, vec3(0.0), uFade);
      // フィルム粒子 (時間で揺らぐ)
      col += (h(gl_FragCoord.xy + fract(uTime * 7.3) * 97.0) - 0.5) * 0.03;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// ── 小さなタイムライン道具 ──
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeInExpo = (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10));
// 区間 [a,b] の正規化進捗
export const seg = (t, a, b) => clamp01((t - a) / (b - a));

// フェーズ・ディレクター: 各フェーズは { name, enter(ctx), update(dt, t, ctx), exit(ctx) }
export class Director {
  constructor(ctx) { this.ctx = ctx; this.phase = null; this.t = 0; this.listeners = []; }
  go(phase) {
    if (this.phase && this.phase.exit) this.phase.exit(this.ctx);
    this.phase = phase; this.t = 0;
    document.documentElement.dataset.phase = phase.name;
    if (phase.enter) phase.enter(this.ctx);
    this.listeners.forEach((f) => f(phase.name));
  }
  onChange(f) { this.listeners.push(f); }
  update(dt) {
    if (!this.phase) return;
    this.t += dt;
    if (this.phase.update) this.phase.update(dt, this.t, this.ctx);
  }
}
