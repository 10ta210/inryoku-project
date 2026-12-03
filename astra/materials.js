// astra/materials.js — 共有マテリアル: 液体クローム (ピクトグラム / ロゴ / 記号)
import * as THREE from 'three';
import { U } from './core.js';
import { ALL } from './glsl.js';

const VERT = /* glsl */`
varying vec3 vWN; varying vec3 vWP; varying vec3 vON;
void main(){
  vON = normal;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
uniform float uTime, uAlpha, uFilm, uTintAmt, uGlow, uDark, uRough, uExpo;
uniform vec3 uTint; uniform vec3 uCamPos;
varying vec3 vWN; varying vec3 vWP; varying vec3 vON;
${ALL}
void main(){
  vec3 N = normalize(vWN);
  vec3 V = normalize(uCamPos - vWP);
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - NdV, 5.0);
  vec3 env = a_env(reflect(-V, N), uRough);
  vec3 F0 = mix(vec3(0.972, 0.960, 0.915), vec3(0.05), uDark);
  vec3 col = env * mix(F0, vec3(1.0), fres);
  // 薄膜: 銀の上の虹 (チタン陽極酸化のような)
  vec3 tf = a_thinFilm(NdV, 280.0 + 360.0 * a_noise(vWP * 2.7 + uTime * 0.1), 1.42);
  col = mix(col, col * tf * 1.6, uFilm * pow(1.0 - NdV, 2.0));
  // 色が灯る: 銀の反射を「染める」(混ぜる)
  col = mix(col, a_mixOk(max(col,0.0), env * uTint * 1.6 + uTint * 0.12, 0.85), uTintAmt);
  col += uTint * uGlow * (0.4 + 0.6 * fres);
  gl_FragColor = vec4(max(col * uExpo, 0.0), uAlpha);
}`;

export function createChrome(opts = {}) {
  const uniforms = {
    uTime: U.uTime, uEnvRainbow: U.uEnvRainbow, uEnvBright: U.uEnvBright, uStrip: U.uStrip, uHorizon: U.uHorizon, uKey: U.uKey, uRimL: U.uRimL, uSignDir: U.uSignDir, uSignCol: U.uSignCol,
    uRough: { value: opts.rough ?? 0.0 },
    uExpo: { value: opts.expo ?? 1.0 },
    uCamPos: { value: new THREE.Vector3() },
    uAlpha: { value: opts.alpha ?? 1 },
    uFilm: { value: opts.film ?? 0.25 },
    uTint: { value: new THREE.Color(opts.tint ?? 0xffffff) },
    uTintAmt: { value: opts.tintAmt ?? 0 },
    uGlow: { value: opts.glow ?? 0 },
    uDark: { value: opts.dark ?? 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: FRAG,
    transparent: (opts.alpha ?? 1) < 1 || !!opts.transparent,
    side: opts.side ?? THREE.FrontSide,
  });
  mat.userData.u = uniforms;
  return mat;
}

// メッシュに付けると描画直前にカメラ位置を渡す
export function bindCam(mesh, mat) {
  mesh.onBeforeRender = (r, s, cam) => { mat.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld); };
}

// ── ピクトグラム専用: 映さない・光らない (アストラ規定)
// Ag-3 マット / half-Lambert 1 段 / スペキュラ 0 / 反射 0。輪郭はその時点の 1 色相の極細リムのみ。
const MATTE_FRAG = /* glsl */`
uniform float uAlpha, uRim, uHue, uLit; uniform vec3 uCamPos; uniform vec3 uBase;
varying vec3 vWN; varying vec3 vWP; varying vec3 vON;
${ALL}
const vec3 KEY = vec3(-0.4300, 0.5736, 0.6970);
void main(){
  vec3 N = normalize(vWN);
  vec3 V = normalize(uCamPos - vWP);
  float hl = 0.5 + 0.5 * dot(N, KEY); hl *= hl;
  vec3 col = uBase * mix(0.55, 1.15, hl * uLit + (1.0 - uLit) * 0.6);
  // 逆光リム: 1 色相だけ (進捗で色相が移る)
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 6.0);
  col = mix(col, a_spectrum(uHue) * 1.4, rim * uRim);
  gl_FragColor = vec4(col, uAlpha);
}`;
export function createMatte(opts = {}) {
  const uniforms = {
    uTime: U.uTime, uEnvRainbow: U.uEnvRainbow, uEnvBright: U.uEnvBright, uStrip: U.uStrip, uHorizon: U.uHorizon, uKey: U.uKey, uRimL: U.uRimL, uSignDir: U.uSignDir, uSignCol: U.uSignCol,
    uCamPos: { value: new THREE.Vector3() },
    uAlpha: { value: 1 }, uRim: { value: opts.rim ?? 0.0 }, uHue: { value: 0.5 }, uLit: { value: 1 },
    uBase: { value: new THREE.Color(opts.color ?? 0x808388) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: MATTE_FRAG, transparent: true });
  mat.userData.u = uniforms;
  return mat;
}
