// astra/pictogram.js — i (走る人)。P0 の誘導灯から P3 のアバターまで同じ骨格。
// 採寸は enter.png: 全高 2.0 / 頭は胴から離れた円 / 太く丸い四肢。
// 映さない・光らない (マット Ag-3)。横顔シルエットが非常口の人と一致することが合格基準。
import * as THREE from 'three';
import { createMatte } from './materials.js';
import { OKLAB, SPECTRUM6 } from './glsl.js';

const DIM = {
  head: 0.205, neckGap: 0.07,
  torsoR: 0.165, torsoL: 0.52,
  limbR: 0.088,
  upperArm: 0.34, foreArm: 0.33,
  thigh: 0.46, shin: 0.47,
  hipW: 0.10, shoulderW: 0.26,
};

function capsule(len, r, mat) {
  // 関節 (原点) から -y にぶら下がるカプセル
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - 0) , 6, 18);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  return m;
}

export function createPictogram(opts = {}) {
  const mat = createMatte({ color: opts.color ?? 0x808388, rim: opts.rim ?? 0.0 });
  const root = new THREE.Group(); root.name = 'i';
  const body = new THREE.Group(); root.add(body);              // 走行の上下動・傾き
  const pelvis = new THREE.Group(); body.add(pelvis);
  pelvis.position.y = DIM.thigh + DIM.shin + DIM.limbR;        // 足裏 = y 0

  const torso = new THREE.Group(); pelvis.add(torso);
  const torsoMesh = capsule(DIM.torsoL, DIM.torsoR, mat);
  torsoMesh.rotation.z = Math.PI; torsoMesh.position.y = 0;     // 上向きに伸ばす
  torso.add(torsoMesh);

  const head = new THREE.Mesh(new THREE.SphereGeometry(DIM.head, 32, 24), mat);
  head.position.y = DIM.torsoL + DIM.torsoR + DIM.neckGap + DIM.head;
  torso.add(head);

  function limb(parent, x, y, z, l1, l2, r) {
    const j1 = new THREE.Group(); j1.position.set(x, y, z); parent.add(j1);
    j1.add(capsule(l1, r, mat));
    const j2 = new THREE.Group(); j2.position.y = -l1; j1.add(j2);
    j2.add(capsule(l2, r * 0.97, mat));
    return { j1, j2 };
  }
  const shoulderY = DIM.torsoL - 0.02;
  const armL = limb(torso, 0, shoulderY, DIM.shoulderW, DIM.upperArm, DIM.foreArm, DIM.limbR * 0.92);
  const armR = limb(torso, 0, shoulderY, -DIM.shoulderW, DIM.upperArm, DIM.foreArm, DIM.limbR * 0.92);
  const legL = limb(pelvis, 0, 0, DIM.hipW, DIM.thigh, DIM.shin, DIM.limbR);
  const legR = limb(pelvis, 0, 0, -DIM.hipW, DIM.thigh, DIM.shin, DIM.limbR);

  // 全メッシュに同じカメラ位置を渡す
  root.traverse((o) => { if (o.isMesh) o.onBeforeRender = (r, s, cam) => mat.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld); });

  const state = { phase: 0, run: 1, fall: 0, wave: 0 };

  // 正: 前方 (+x) へ振る / 膝はマイナスで後ろへ曲がる / 肘はプラスで前へ曲がる
  function pose(dt, speed = 1) {
    state.phase += dt * (Math.PI * 2 / 0.84) * speed;          // 歩幅周期 0.42s ×2 = 1 サイクル 0.84s
    const p = state.phase, run = state.run, fall = state.fall;
    const s = Math.sin(p), c = Math.cos(p);
    // 走り (非常口のピクトの誇張したストライド)
    const thighA = 0.12 + 0.95 * s, thighB = 0.12 - 0.95 * s;
    const kneeA = -(0.25 + 1.35 * Math.max(0, Math.sin(p - 1.25)) ** 1.3);
    const kneeB = -(0.25 + 1.35 * Math.max(0, Math.sin(p + Math.PI - 1.25)) ** 1.3);
    const armA = -0.95 * s, armB = 0.95 * s;
    const elbA = 1.15 + 0.35 * Math.max(0, -s), elbB = 1.15 + 0.35 * Math.max(0, s);
    // 立ち (正面)
    const idle = 1 - run;
    const breathe = Math.sin(p * 0.18) * 0.02;
    const L = THREE.MathUtils.lerp;
    legL.j1.rotation.z = L(L(0.02, thighA, run), 0.35, fall);
    legR.j1.rotation.z = L(L(-0.02, thighB, run), -0.25, fall);
    legL.j2.rotation.z = L(L(0, kneeA, run), -0.6, fall);
    legR.j2.rotation.z = L(L(0, kneeB, run), -0.3, fall);
    armL.j1.rotation.z = L(L(0.04, armA, run), 2.6, fall);
    armR.j1.rotation.z = L(L(-0.04, armB, run), 2.2, fall);
    armL.j2.rotation.z = L(L(0.05, elbA, run), 0.2, fall);
    armR.j2.rotation.z = L(L(0.05, elbB, run), 0.3, fall);
    // 立ち姿は腕を少し開く (正面から見て A ポーズ)
    armL.j1.rotation.x = L(-0.27, 0, run); armR.j1.rotation.x = L(0.27, 0, run);
    torso.rotation.z = L(L(0, -0.2, run), 0.1, fall);                    // 前傾
    body.position.y = run * (Math.abs(c) * 0.07 - 0.02) + idle * breathe;
    return state;
  }
  pose(0);
  return { root, mat, state, pose, DIM, parts: { head, torso, pelvis, armL, armR, legL, legR } };
}

// 虹の航跡 = 彗星の尾。体側の高さは身長の 35%、後方へ 0 まで先細り、長さ約 1.2 体分。
// 色は全色同時ではなく、進捗に応じた 1 色相 ±30° だけ。alpha 最大 0.25 (NormalBlending)
export function createTrail(len = 48) {
  const pts = new Float32Array(len * 2 * 3);
  const uvs = new Float32Array(len * 2 * 2);
  const idx = [];
  for (let i = 0; i < len; i++) {
    uvs.set([i / (len - 1), 0, i / (len - 1), 1], i * 4);
    if (i < len - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uAlpha: { value: 0.25 }, uHue: { value: 0 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha, uHue; varying vec2 vUv;
      ${OKLAB}
      ${SPECTRUM6}
      void main(){
        // vUv.x: 0 = 尾の先, 1 = 体側
        float v = vUv.y * 2.0 - 1.0;
        vec3 col = a_spectrum(uHue + v * 0.083);           // ±30°
        float a = uAlpha * pow(vUv.x, 1.8) * smoothstep(1.0, 0.35, abs(v));
        gl_FragColor = vec4(col * 0.95, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  const hist = [];
  return {
    mesh, mat,
    // x,y,z: 体側の中心 / h: 体側の高さ / maxLen: 尾の長さ
    push(x, y, z, h, maxLen = 0.8) {
      // 瞬間移動 (吸い込み・位置リセット) で尾が四角い板にならないよう履歴を切る
      const last = hist[hist.length - 1];
      if (last && Math.hypot(x - last[0], y - last[1]) > 0.25) hist.length = 0;
      hist.push([x, y, z]); if (hist.length > 240) hist.shift();
      // 体側から後方へ、距離 maxLen までを len 点に再サンプル
      const out = []; let acc = 0; out.push(hist[hist.length - 1]);
      for (let i = hist.length - 1; i > 0 && acc < maxLen; i--) {
        const a = hist[i], b = hist[i - 1];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]); acc += d; out.push(b);
      }
      while (out.length < 2) out.push(out[0]);
      for (let i = 0; i < len; i++) {
        const f = 1 - i / (len - 1);                 // f: 1 = 体側
        const src = out[Math.min(out.length - 1, Math.round((1 - f) * (out.length - 1)))];
        const hh = h * 0.5 * Math.pow(f, 0.8);        // 先細り
        const k = len - 1 - i;
        pts.set([src[0], src[1] - hh, src[2], src[0], src[1] + hh, src[2]], k * 6);
      }
      g.attributes.position.needsUpdate = true;
    },
    reset() { hist.length = 0; },
  };
}
