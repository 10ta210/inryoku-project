// astra/cosmos.js — 背景の宇宙 / 星屑 (o と i) / クロームのロゴ (O リング + i 円錐)
import * as THREE from 'three';
import { U } from './core.js';
import { ALL, NOISE, OKLAB, SPECTRUM6 } from './glsl.js';
import { createChrome } from './materials.js';

// ── 背景: 内側から見る巨大球。#000 は使わない (Void)。
// 画面空間の演出 (P1 の紙白パネル / 十字の光軸) もここで受ける。
export function createBackdrop() {
  const uniforms = {
    uTime: U.uTime, uRes: U.uRes,
    uStars: { value: 1 }, uNebula: { value: 1 },
    uPaper: { value: 0 }, uSplit: { value: 0.5 }, uSplitSoft: { value: 0.002 },
    uBeam: { value: 0 }, uBeamX: { value: 0.5 },
    uDim: { value: 1 },
    uDuo: { value: 0 }, uMerge: { value: 0 }, uCollide: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uStars, uNebula, uPaper, uSplit, uSplitSoft, uBeam, uBeamX, uDim, uDuo, uMerge, uCollide; uniform vec2 uRes;
      varying vec3 vDir;
      ${NOISE}
      ${OKLAB}
      ${SPECTRUM6}
      float star(vec3 d, float scale, float thr){
        vec3 p = d * scale; vec3 i = floor(p); vec3 f = fract(p) - 0.5;
        vec3 h = a_hash3(i);
        if (h.x < thr) return 0.0;
        vec3 o = (h - 0.5) * 0.6;
        float r = length(f - o);
        float tw = 0.65 + 0.35 * sin(uTime * (0.6 + h.y * 2.0) + h.z * 40.0);
        return smoothstep(0.06 * (0.4 + h.z), 0.0, r) * tw * (h.x - thr) / (1.0 - thr);
      }
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = mix(vec3(0.0015,0.0018,0.003), vec3(0.0050,0.0058,0.0100), smoothstep(-0.6, 0.9, d.y));
        float n = a_fbm(d * 1.7 + vec3(0.0, 0.0, uTime * 0.004));
        float n2 = a_fbm(d * 3.1 - 4.0);
        col = mix(col, vec3(0.013,0.011,0.033), smoothstep(0.42, 0.78, n) * 0.85 * uNebula);
        col = mix(col, vec3(0.006,0.022,0.027), smoothstep(0.55, 0.85, n2) * 0.7 * uNebula);
        // 星: 銀のみ。ごく一部だけ分光グリント
        float s = star(d, 90.0, 0.86) + star(d, 210.0, 0.9) * 0.6 + star(d, 420.0, 0.93) * 0.35;
        vec3 sc = vec3(0.55, 0.58, 0.64);
        float glintSel = step(0.96, a_hash3(floor(d * 90.0)).y);
        sc = mix(sc, a_spectrum(a_hash3(floor(d*90.0)).z) * 1.2, glintSel * (0.5 + 0.5 * sin(uTime * 1.7 + d.x * 30.0)));
        col = mix(col, sc * 2.4, clamp(s, 0.0, 1.0) * uStars);
        col *= uDim;
        // 画面空間: P1 の二元パネル (左 = 紙白 #ECEEF1, CMY の世界)
        vec2 sp = gl_FragCoord.xy / uRes;
        float paper = smoothstep(uSplit + uSplitSoft, uSplit - uSplitSoft, sp.x) * uPaper;
        col = mix(col, vec3(0.8388, 0.8550, 0.8796), paper);
        // P1 Stage 0: 二元の誕生
        //   左 (紙白): CMY の 3 球 — 吸収として混ぜる (透過率の乗算) → 重なると黒
        //   右 (Void): RGB の 3 球 — 光として混ぜる → 重なると白
        if (uDuo > 0.001) {
          float asp = uRes.x / uRes.y;
          vec2 q = (sp - 0.5) * vec2(asp, 1.0);
          float spread = (1.0 - uMerge) * 0.13;
          vec2 Lc = vec2(mix(-0.25 * asp, -0.07, uCollide), 0.02);
          vec2 Rc = vec2(mix( 0.25 * asp,  0.07, uCollide), 0.02);
          float rad = 0.105;
          vec3 T = vec3(1.0); vec3 L = vec3(0.0);
          for (int i = 0; i < 3; i++) {
            float a = 1.5708 + float(i) * 2.0944 + uTime * 0.12 * (1.0 - uMerge);
            vec2 o = vec2(cos(a), sin(a)) * spread;
            float mL = smoothstep(rad + 0.003, rad - 0.003, length(q - Lc - o));
            float mR = smoothstep(rad + 0.003, rad - 0.003, length(q - Rc - o));
            vec3 cmy = (i==0) ? vec3(0.02, 0.62, 0.86) : (i==1) ? vec3(0.86, 0.03, 0.55) : vec3(0.95, 0.82, 0.02);
            vec3 rgb = (i==0) ? vec3(1.0, 0.0, 0.0) : (i==1) ? vec3(0.0, 0.65, 0.0) : vec3(0.0, 0.0, 1.0); // 見かけの明るさを揃える
            T *= mix(vec3(1.0), cmy, mL);
            L += rgb * mR;
          }
          vec3 leftCol = vec3(0.8388, 0.8550, 0.8796) * T;
          float onLeft = smoothstep(uSplit + 0.002, uSplit - 0.002, sp.x);
          // 衝突が進むと左右の領域を越えて円が描かれる
          float useL = mix(onLeft, 1.0, uCollide);
          float anyR = clamp(L.r + L.g + L.b, 0.0, 1.0);
          vec3 duo = mix(col, leftCol, useL * step(0.0001, 1.0 - min(T.r, min(T.g, T.b))) );
          col = mix(col, duo, uDuo);
          col = mix(col, min(L * 1.6, vec3(1.0)) * 1.15, anyR * uDuo * mix(1.0 - onLeft, 1.0, uCollide));
        }
        // 十字の縦軸: 芯 2px + ガウス減衰 ~40px。球から離れるほど減光 (端で 30%)、縁にわずかな分光
        if (uBeam > 0.001) {
          float px = (sp.x - uBeamX) * uRes.x;
          float core = exp(-pow(px / 1.6, 2.0));
          float halo = exp(-pow(px / 40.0, 2.0)) * 0.28;
          float vfall = mix(1.0, 0.3, smoothstep(0.0, 0.5, abs(sp.y - 0.5)));
          vec3 fringe = vec3(exp(-pow((px - 2.5) / 3.0, 2.0)), exp(-pow(px / 3.0, 2.0)), exp(-pow((px + 2.5) / 3.0, 2.0)));
          vec3 beamC = vec3(2.6) * core + mix(vec3(0.9), fringe, 0.6) * halo * 2.0;
          col = mix(col, beamC, clamp((core + halo) * uBeam * vfall, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 32), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.userData.u = uniforms;
  return mesh;
}

// ── 星屑: Points。色は Ag-4〜Ag-6、3〜5% だけ視線と向きが合うとグリント。
// aKind: 0 = 点, 1 = o (リング), 2 = i (三角)。uShape で o/i 形状へ。
export function createDust(count = 6000, radius = 40, opts = {}) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4), kind = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // 球殻 + 円盤寄りの分布 (銀河面)
    const u = Math.random(), v = Math.random();
    const th = u * Math.PI * 2, ph = Math.acos(2 * v - 1);
    const r = radius * (0.15 + 0.85 * Math.cbrt(Math.random()));
    const flat = opts.flat ?? 0.45;
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.cos(ph) * (1 - flat);
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    kind[i] = Math.random() < 0.5 ? 1 : 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  const uniforms = {
    uTime: U.uTime, uSize: { value: opts.size ?? 1.0 }, uShape: { value: opts.shape ?? 0 },
    uAlpha: { value: 1 }, uSpin: { value: 0 }, uGlint: { value: 1 }, uPx: { value: Math.min(devicePixelRatio, 2) },
    uPull: { value: 0 }, uPullCenter: { value: new THREE.Vector3() }, uWarm: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uSize, uSpin, uPx, uPull; uniform vec3 uPullCenter;
      attribute vec4 aSeed; attribute float aKind;
      varying vec4 vSeed; varying float vKind; varying float vGlint; varying float vRot;
      void main(){
        vec3 p = position;
        float a = uSpin * (0.3 + 0.7 * aSeed.x) + uTime * 0.01 * (aSeed.y - 0.5);
        float c = cos(a), s = sin(a);
        p.xz = mat2(c,-s,s,c) * p.xz;
        p.y += sin(uTime * 0.3 + aSeed.z * 30.0) * 0.08;
        // 引力 (P1 吸い込み / P2 の二質点)
        vec3 toC = uPullCenter - p; float dl = length(toC);
        p += toC * clamp(uPull * (0.4 + 0.6 * aSeed.w), 0.0, 1.0) * smoothstep(60.0, 0.0, dl);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = (0.6 + 1.8 * aSeed.w * aSeed.w) * uSize;
        gl_PointSize = clamp(size * uPx * 22.0 / -mv.z, 1.0, 14.0);
        // 粒の固有の向きと視線が合った瞬間だけ分光グリント
        vec3 nrm = normalize(vec3(sin(aSeed.x*40.0 + uTime*0.2), cos(aSeed.y*40.0), sin(aSeed.z*40.0 - uTime*0.15)));
        vGlint = pow(max(dot(nrm, normalize(-mv.xyz)), 0.0), 40.0);
        vSeed = aSeed; vKind = aKind; vRot = aSeed.x * 6.28 + uTime * 0.2 * (aSeed.y - 0.5);
      }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha, uShape, uGlint, uWarm, uTime;
      varying vec4 vSeed; varying float vKind; varying float vGlint; varying float vRot;
      ${OKLAB}
      ${SPECTRUM6}
      void main(){
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float c = cos(vRot), s = sin(vRot); p = mat2(c,-s,s,c) * p;
        float dot0 = smoothstep(1.0, 0.2, length(p));
        // o: 楕円リング (ロゴの O)
        float o = smoothstep(0.22, 0.0, abs(length(p * vec2(1.25, 1.0)) - 0.62));
        // i: 円錐 = 三角
        vec2 q = p; q.y = -q.y;
        float tri = smoothstep(0.06, -0.02, max(abs(q.x) * 1.6 + q.y * 0.8 - 0.55, -q.y - 0.7));
        float shapeA = mix(o, tri, step(1.5, vKind));
        float a = mix(dot0, shapeA, uShape);
        if (a < 0.01) discard;
        vec3 ag = mix(vec3(0.48, 0.51, 0.56), vec3(0.93, 0.95, 0.97), vSeed.y);
        float gl = vGlint * uGlint * step(0.95, vSeed.z);
        vec3 col = mix(ag, a_spectrum(vSeed.x + uTime * 0.03) * 1.6, clamp(gl * 3.0, 0.0, 1.0));
        col = mix(col, vec3(0.30, 0.31, 0.34), uWarm);
        gl_FragColor = vec4(col, a * uAlpha * (0.35 + 0.65 * vSeed.w));
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.userData.u = uniforms;
  return pts;
}

// ── クロームのロゴ: 縦長楕円トーラス (o) + 円錐 (i)
export function createRing(opts = {}) {
  const mat = createChrome({ film: opts.film ?? 0.35, rough: 0.02 });
  const geo = new THREE.TorusGeometry(1, opts.tube ?? 0.13, 48, 180);
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(0.74, 1, 0.74);
  m.onBeforeRender = (r, s, cam) => mat.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
  m.userData.mat = mat;
  return m;
}
export function createCone(opts = {}) {
  const mat = createChrome({ film: opts.film ?? 0.3, rough: 0.04, expo: 0.55 });
  const g = new THREE.ConeGeometry(0.34, 0.9, 96, 1, true);
  const m = new THREE.Mesh(g, mat);
  m.onBeforeRender = (r, s, cam) => mat.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
  // 底面は暗いクローム (虹の円盤が映り込んで目立たないように)
  const capMat = createChrome({ dark: 1, rough: 0.5, film: 0, expo: 0.5 });
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.34, 96), capMat);
  cap.rotation.x = Math.PI / 2; cap.position.y = -0.45;
  cap.onBeforeRender = (r, s, cam) => capMat.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
  m.add(cap);
  m.userData.mat = mat;
  return m;
}
export function createLogo() {
  const g = new THREE.Group(); g.name = 'logo';
  const ring = createRing(); const cone = createCone();
  cone.position.y = -0.08;
  g.add(ring, cone);
  g.userData = { ring, cone };
  return g;
}
// 「101 = i o i」: 1 = 円錐、0 = 楕円トーラス
export function createIOI() {
  const g = new THREE.Group(); g.name = 'ioi';
  const i1 = createCone(), o = createRing({ tube: 0.12 }), i2 = createCone();
  i1.scale.setScalar(1.25); i2.scale.setScalar(1.25);
  i1.position.x = -1.55; i2.position.x = 1.55;
  g.add(i1, o, i2);
  g.userData = { i1, o, i2 };
  return g;
}
