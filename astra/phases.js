// astra/phases.js — P0〜P3 の絵コンテ (ASTRA_CONCEPT.md 準拠)
import * as THREE from 'three';
import { seg, smooth, lerp, clamp01, easeOutExpo, easeInOutCubic, easeInExpo } from './core.js';
import { createChrome, createMatte } from './materials.js';
import { createDust, createRing } from './cosmos.js';
import { createAvatar } from './avatar.js';
import { initShop } from './shop.js';

const $ = (id) => document.getElementById(id);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const GREEN = new THREE.Color(0x35e05a).multiplyScalar(1.9);
const AG3 = new THREE.Color(0x808388);

// 画面の可視範囲 (z=0 平面)
function view(c) {
  const h = Math.tan(THREE.MathUtils.degToRad(c.camera.fov / 2)) * c.camera.position.z;
  return { halfH: h, halfW: h * c.camera.aspect };
}
// 3D → 画面 px
const _v = new THREE.Vector3();
function toScreen(c, obj, offset) {
  if (obj.isVector3) _v.copy(obj); else obj.getWorldPosition(_v);
  if (offset) _v.add(offset);
  _v.project(c.camera);
  return { x: (_v.x * 0.5 + 0.5) * innerWidth, y: (-_v.y * 0.5 + 0.5) * innerHeight };
}
function resetSphere(su) {
  ['uTaichi', 'uGrey', 'uLeak', 'uPrism', 'uSat', 'uBang', 'uWhite', 'uEye', 'uEyeOpen', 'uCross', 'uObsidian'].forEach((k) => (su[k].value = 0));
  su.uAlpha.value = 1; su.uLiquid.value = 0.35;
}
function setTransparent(o, a) {
  o.traverse((m) => { if (m.material && m.material.uniforms && m.material.uniforms.uAlpha) { m.material.transparent = true; m.material.uniforms.uAlpha.value = a; } });
}
function hideAllUI() { ['exit-cta', 'p1-ui', 'door-label', 'p2-ui', 'p3-ui'].forEach((id) => ($(id).hidden = true)); }

// ═══════════════════════════════════════════════════════════════
// P0 「暗室の非常口」
// 闇に緑の EXIT 誘導灯だけ。その光がロゴの O リング (クローム) に映る。
// 誘導灯が唯一の CTA。押すと緑が抜けて Ag-3 になり、ピクトが看板から降りて走り出す。
// ═══════════════════════════════════════════════════════════════
export const P0 = {
  name: 'P0',
  enter(c) {
    hideAllUI();
    const { U, su } = c;
    c.camera.position.set(0, 0, 9); c.camera.lookAt(0, 0, 0);
    U.uKey.value = 0; U.uEnvRainbow.value = 0; U.uStrip.value = 0.0; U.uRimL.value = 1; U.uHorizon.value = 0.9;
    c.bu.uDim.value = 0.25; c.bu.uStars.value = 0.6; c.bu.uPaper.value = 0; c.bu.uBeam.value = 0; c.bu.uDuo.value = 0;
    c.du.uAlpha.value = 0.0; c.du.uShape.value = 0;
    c.sphere.visible = false; c.ioi.visible = false; c.trail.mesh.visible = false;
    c.grade.uniforms.uFade.value = 1;

    const { halfW, halfH } = view(c);
    // ── 誘導灯 ──
    const sign = new THREE.Group(); sign.name = 'exitSign';
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 0.06), createChrome({ dark: 1, rough: 0.3, film: 0, expo: 0.6 }));
    plate.position.z = -0.05;
    plate.onBeforeRender = (r, s, cam) => plate.material.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    sign.add(plate);
    const frameMat = createMatte({ color: 0x35e05a }); frameMat.uniforms.uBase.value.copy(GREEN); frameMat.uniforms.uLit.value = 0;
    const bar = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMat); m.position.set(x, y, 0.02); sign.add(m); return m; };
    bar(0.14, 1.02, -0.6, -0.02); bar(1.2, 0.14, 0.0, 0.44); bar(0.14, 0.66, 0.6, 0.16);
    sign.userData = { plate, frameMat };
    // 看板の位置: 右上
    sign.position.set(halfW * 0.6, halfH * 0.55, 0);
    sign.scale.setScalar(0.62);
    c.scene.add(sign);
    this.sign = sign;

    // ピクト = 誘導灯の中の人 (最初から i)
    const P = c.pict;
    P.root.visible = true; P.root.rotation.set(0, 0, 0);
    P.mat.uniforms.uBase.value.copy(GREEN); P.mat.uniforms.uLit.value = 0; P.mat.uniforms.uRim.value = 0; P.mat.uniforms.uAlpha.value = 1;
    P.state.run = 1; P.state.fall = 0; P.state.phase = 1.35; P.pose(0);
    sign.add(P.root);
    P.root.position.set(-0.08, -0.5, 0.06); P.root.scale.setScalar(0.4);

    // ── ロゴ (O リング + i 円錐) ──
    c.logo.visible = true; c.logo.position.set(-halfW * 0.12, -0.1, 0); c.logo.scale.setScalar(1.25); c.logo.rotation.set(0, 0, 0);
    setTransparent(c.logo, 1);
    // 誘導灯の方向を環境に入れる (リングに緑が映る)
    U.uSignDir.value.copy(sign.position).sub(c.logo.position).normalize();
    U.uSignCol.value.set(0, 0, 0);

    // ── 6 ビーズ (CMY / RGB) — リングの軌道 ──
    const cols = [[0x00a0dc, 'cmy'], [0xdc0a8c, 'cmy'], [0xf0d200, 'cmy'], [0xff2020, 'rgb'], [0x20e040, 'rgb'], [0x2050ff, 'rgb']];
    this.beads = cols.map(([hex, kind], i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.075, 32, 20), createChrome({ tint: hex, tintAmt: 0.85, film: 0.2, rough: 0.02 }));
      m.onBeforeRender = (r, s, cam) => m.material.uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
      m.userData = { kind, idx: i % 3, a0: (i / 6) * Math.PI * 2, hover: 0 };
      c.logo.add(m);
      return m;
    });
    setTransparent(c.logo, 1);

    // ── CTA (誘導灯の上に重ねる透明ボタン) ──
    const cta = $('exit-cta');
    cta.hidden = false; cta.classList.remove('is-gone'); $('exit-word').textContent = 'EXIT';
    // this.onGo = () => { if (this.leaving === undefined && this.t > 1.2) { this.leaving = 0; c.audio.bell(440, 0.2, 3.2); c.audio.humOff(); } }; // 旧
    // 誘導灯を押した瞬間に、乾いた「カチッ」を 1 つ (sound.js / Tingle)
    this.onGo = () => { if (this.leaving === undefined && this.t > 1.2) { this.leaving = 0; c.audio.bell(440, 0.2, 3.2); c.audio.humOff(); if (c.sound) c.sound.cue('exit'); } };
    cta.onclick = this.onGo;
    this.onKey = (e) => { if ((e.key === 'Enter' || e.key === ' ') && document.activeElement !== $('btn-sound') && document.activeElement !== $('btn-skip')) { e.preventDefault(); this.onGo(); } };
    addEventListener('keydown', this.onKey);
    // ビーズの hover
    this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2(9, 9);
    this.onMove = (e) => { this.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); };
    addEventListener('pointermove', this.onMove);
    this.leaving = undefined; this.t = 0;
    c.audio.humOn(0.018);
  },
  update(dt, t, c) {
    this.t = t;
    const { U } = c; const s = this.sign; const P = c.pict;
    c.grade.uniforms.uFade.value = 1 - smooth(0.0, 1.4, t);
    // 0〜2s: 誘導灯だけ / 2〜5s: その光がリングに映る / 5〜6s: ビーズが軌道に乗る
    const breathe = t > 3 ? 1 + 0.12 * Math.sin(((t - 3) / 2.4) * Math.PI * 2) : 1;
    const signOn = smooth(0.3, 1.2, t) * (this.leaving !== undefined ? 1 - smooth(0, 0.9, this.leaving) : 1);
    s.userData.frameMat.uniforms.uBase.value.copy(GREEN).multiplyScalar(signOn * breathe);
    U.uSignCol.value.set(0.25, 4.2, 0.6).multiplyScalar(smooth(1.6, 4.0, t) * signOn * breathe);
    U.uKey.value = lerp(0, 0.32, smooth(3.0, 6.0, t));
    c.du.uAlpha.value = 0.35 * smooth(2, 6, t);
    c.bu.uDim.value = lerp(0.25, 0.6, smooth(3, 7, t));
    // リング: 35mm 相当でゆっくり 4° 回り込む
    c.logo.rotation.y = -0.07 + Math.sin(t * 0.25) * 0.07;
    c.logo.rotation.x = Math.sin(t * 0.18) * 0.03;
    // ビーズ
    this.ray.setFromCamera(this.mouse, c.camera);
    const hits = this.ray.intersectObjects(this.beads, false);
    const hovered = hits.length ? hits[0].object : null;
    this.beads.forEach((b) => {
      const ud = b.userData;
      const appear = smooth(5.0 + ud.idx * 0.15, 6.0 + ud.idx * 0.15, t);
      const a = ud.a0 + t * 0.22;
      b.position.set(Math.cos(a) * 0.74, Math.sin(a), 0.0);
      const target = b === hovered ? 1 : 0;
      if (target && !ud.hover) c.audio.chord(ud.kind, ud.idx);
      ud.hover = target;
      b.scale.setScalar(appear * (1 + 0.5 * (b === hovered ? 1 : 0)));
    });
    document.body.style.cursor = hovered ? 'pointer' : '';
    // CTA を看板に重ねる
    const cta = $('exit-cta');
    const tl = toScreen(c, s, new THREE.Vector3(-0.5, 0.5, 0)), br = toScreen(c, s, new THREE.Vector3(0.5, -0.4, 0));
    cta.style.left = tl.x + 'px'; cta.style.top = tl.y + 'px'; cta.style.width = br.x - tl.x + 'px'; cta.style.height = br.y - tl.y + 'px';
    cta.style.opacity = String(signOn);
    // 走行前の足踏みはしない (看板の中の記号)
    if (this.leaving !== undefined) {
      this.leaving += dt;
      const L = this.leaving;
      // 緑が抜けて Ag-3 になる
      const drain = smooth(0.0, 0.8, L);
      P.mat.uniforms.uBase.value.copy(GREEN).lerp(AG3, drain);
      P.mat.uniforms.uLit.value = drain;
      cta.classList.add('is-gone');
      // 看板から降りる: 世界座標へ付け替えて地平線の始点へ
      if (P.root.parent === s) {
        const wp = new THREE.Vector3(); P.root.getWorldPosition(wp);
        const ws = new THREE.Vector3(); P.root.getWorldScale(ws);
        c.scene.add(P.root); P.root.position.copy(wp); P.root.scale.copy(ws);
        this.from = { p: wp.clone(), s: ws.x };
      }
      if (this.from) {
        const k = easeInOutCubic(seg(L, 0.5, 1.6));
        const { halfW, halfH } = view(c);
        const to = new THREE.Vector3(-halfW * 0.82, -halfH * 0.36, 0);
        const PS = 0.3;
        P.root.position.lerpVectors(this.from.p, to, k);
        P.root.position.y += Math.sin(k * Math.PI) * 0.5;
        P.root.scale.setScalar(lerp(this.from.s, PS, k));
        P.state.run = 1;
        P.pose(dt * smooth(0.6, 1.4, L));
      }
      setTransparent(s, 1 - smooth(0.2, 1.0, L));
      setTransparent(c.logo, 1 - smooth(0.4, 1.5, L));
      if (L >= 1.6) c.go('P1');
    }
  },
  exit(c) {
    removeEventListener('keydown', this.onKey);
    removeEventListener('pointermove', this.onMove);
    document.body.style.cursor = '';
    if (this.sign) { this.sign.removeFromParent(); }
    this.beads.forEach((b) => b.removeFromParent());
    c.logo.visible = false; setTransparent(c.logo, 1);
    c.U.uSignCol.value.set(0, 0, 0);
    $('exit-cta').hidden = true;
    c.audio.humOff();
    if (c.pict.root.parent !== c.scene) c.scene.add(c.pict.root);
  },
};

// ═══════════════════════════════════════════════════════════════
// P1 「地平線を走る」(約 36 秒)
// バー = 画面下 1/3 の 1px の銀の水平線。ピクトの位置が進捗。100% の先にドア枠。
// ═══════════════════════════════════════════════════════════════
// sound.js が 101% の瞬間 (KF.bang) と進行を読むため export (旧: const KF / function progressAt)
export const KF = { duoEnd: 8, collide: 11, born: 13, readEnd: 18, greyEnd: 20.5, leakEnd: 22.5, bang: 22.85, release: 24.05, ingest: 24.2, ingestEnd: 27.2, white: 29.5, eyeOpen: 31, cross: 32.8, end: 36.5 };
export function progressAt(t) {
  if (t < KF.duoEnd) return lerp(1, 50, easeInOutCubic(t / KF.duoEnd) * 0.4 + (t / KF.duoEnd) * 0.6);
  if (t < KF.born) return lerp(50, 75, seg(t, KF.duoEnd, KF.born));
  if (t < KF.readEnd) return lerp(75, 100, 1 - Math.pow(1 - seg(t, KF.born, KF.readEnd), 1.6));
  if (t < KF.bang) return 100;
  return 101;
}
export const P1 = {
  name: 'P1',
  enter(c) {
    this.lastPX = undefined; this.vS = 0;
    hideAllUI();
    const { U, su } = c;
    const { halfW, halfH } = view(c);
    this.hy = -halfH * 0.36; this.halfW = halfW; this.halfH = halfH;
    U.uKey.value = 0.32; U.uEnvRainbow.value = 0; U.uStrip.value = 0.0; U.uRimL.value = 1; U.uHorizon.value = 0.9; U.uSignCol.value.set(0, 0, 0);
    c.bu.uDim.value = 0.6; c.bu.uStars.value = 0.7; c.bu.uBeam.value = 0; c.bu.uBeamX.value = 0.5;
    c.bu.uPaper.value = 0; c.bu.uSplit.value = 0.5; c.bu.uDuo.value = 0; c.bu.uMerge.value = 0; c.bu.uCollide.value = 0;
    c.du.uAlpha.value = 0.35; c.du.uShape.value = 0; c.du.uPull.value = 0;
    c.grade.uniforms.uFade.value = 0; c.grade.uniforms.uFlash.value = 0; c.grade.uniforms.uWarp.value = 0;

    c.logo.visible = false;
    // 球: 最初は見えない (Stage 0 は二元のパネル)
    resetSphere(su);
    c.sphere.visible = false; c.sphere.position.set(0, halfH * 2 * 0.02, 0); c.sphere.scale.setScalar(1); c.sphere.rotation.set(0, 0, 0);
    su.uAlpha.value = 0;

    // 地平線
    const lineW = halfW * 2 * 0.9;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(lineW, 0.0075, 1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: c.U.uTime, uRainbow: { value: 0 }, uProg: { value: 0 }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uT, uRainbow, uProg, uAlpha; varying vec2 vUv;
        vec3 sp(float t){ vec3 P[6]; P[0]=vec3(0.855,0.1441,0.1221); P[1]=vec3(0.8714,0.7605,0.1946); P[2]=vec3(0.159,0.7231,0.2918);
          P[3]=vec3(0.1441,0.7157,0.7605); P[4]=vec3(0.1022,0.2159,0.855); P[5]=vec3(0.7605,0.1714,0.6308);
          t = fract(t)*6.0; int i = int(floor(t)); float f = fract(t); vec3 a=P[0], b=P[1];
          for(int k=0;k<6;k++){ if(k==i){ a=P[k]; b=P[k==5?0:k+1]; } } return mix(a,b,f*f*(3.0-2.0*f)); }
        void main(){
          // 走った区間は Ag-5、まだの区間は Ag-2 (進捗)
          vec3 ag = mix(vec3(0.10,0.11,0.13), vec3(0.78,0.80,0.84), step(vUv.x, uProg));
          vec3 col = mix(ag, sp(vUv.x * 1.4 - uT * 0.25) * 1.4, uRainbow);
          float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
          gl_FragColor = vec4(col, uAlpha * edge);
        }`,
    }));
    line.position.set(0, this.hy, 0);
    c.scene.add(line);
    this.line = line; this.lineW = lineW;
    this.x0 = -lineW / 2 + lineW * 0.02; this.xDoor = lineW / 2 - lineW * 0.08;

    // ドア枠 (100% の先に立っている): 細いクローム
    const door = new THREE.Group();
    // 地平線と同じ「線」で描かれた扉 (Ag-4 の細線)
    const dm = createMatte({ color: 0xb9bec6 }); dm.uniforms.uLit.value = 0;
    const post = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.01), dm); m.position.set(x, y, 0); door.add(m); };
    post(0.012, 0.78, -0.21, 0.39); post(0.012, 0.78, 0.21, 0.39); post(0.432, 0.012, 0, 0.78);
    door.position.set(this.xDoor + 0.18, this.hy, 0);
    c.scene.add(door); this.door = door; setTransparent(door, 0);

    // ピクト: P0 から引き継ぎ (直行時はここで置く)
    const P = c.pict;
    P.root.visible = true; P.root.rotation.set(0, 0, 0);
    P.mat.uniforms.uBase.value.copy(AG3); P.mat.uniforms.uLit.value = 1; P.mat.uniforms.uAlpha.value = 1;
    P.mat.uniforms.uRim.value = 0.0;
    P.state.run = 1; P.state.fall = 0;
    this.pStart = P.root.position.clone();
    if (Math.abs(this.pStart.y - this.hy) > 0.05) this.pStart.set(this.x0, this.hy, 0);
    P.root.scale.setScalar(0.3);
    c.trail.reset(); c.trail.mesh.visible = true; c.trail.mat.uniforms.uAlpha.value = 0.25;

    // i o i (101)
    // 画面上部中央に、画面高の約 19% の i o i が立ち上がる
    c.ioi.visible = false; c.ioi.position.set(0, 1.6, 0.3); c.ioi.scale.setScalar(0.4); c.ioi.rotation.set(0, 0, 0);
    setTransparent(c.ioi, 1);

    // DOM
    $('p1-ui').hidden = false; $('p1-ui').style.transform = ''; $('p1-ui').style.opacity = '1';
    $('door-label').hidden = false; $('door-label').classList.remove('is-enter'); $('door-label').style.transform = ''; $('door-label').style.opacity = '0';
    $('door-label').querySelector('span').textContent = 'EXIT';
    $('p1-caption').textContent = '';
    this.flags = {};
    c.audio.droneLevel(0);
    if (c.audio.hush) c.audio.hush(false);
  },
  update(dt, t, c) {
    const { U, su, bu, grade } = c; const P = c.pict; const F = this.flags;
    const prog = progressAt(t);
    const sphere = c.sphere;
    const sScreen = toScreen(c, sphere);
    grade.uniforms.uWarpCenter.value.set(sScreen.x / innerWidth, 1 - sScreen.y / innerHeight);

    // ── 地平線とピクト ──
    const lineIn = smooth(0.0, 1.2, t);
    this.line.material.uniforms.uAlpha.value = lineIn;
    this.line.material.uniforms.uProg.value = (P.root.position.x - this.line.position.x + this.lineW / 2) / this.lineW;
    const xTarget = lerp(this.x0, this.xDoor - 0.12, Math.min(prog, 100) / 100);
    if (t < KF.ingest) {
      let x = xTarget;
      if (t < 1.2) x = lerp(this.pStart.x, xTarget, smooth(0, 1.2, t));
      if (t >= KF.bang) x = lerp(this.xDoor - 0.12, this.xDoor + 0.5, easeInOutCubic(seg(t, KF.bang, KF.bang + 1.0)));
      P.root.position.set(x, this.hy, 0);
      // 100% のタメでは足を止める
      const running = t < KF.readEnd || t > KF.bang - 0.2;
      P.state.run = lerp(P.state.run, running ? 1 : 0, 1 - Math.exp(-dt * 5));
      P.pose(dt * (running ? 1 : 0.6));
      // 逆光リム: その時点の 1 色相だけ (進捗で移る)
      P.mat.uniforms.uRim.value = 0.55 * smooth(1, 3, t);
      P.mat.uniforms.uHue.value = prog / 100;
      c.trail.mat.uniforms.uHue.value = prog / 100;
      c.trail.push(P.root.position.x - 0.06, this.hy + 0.36, -0.01, 0.23, 0.8);
      // 尾は「動いている時だけ」。止まる・扉の向こうへ消えると尾も引く
      const vx = Math.abs(P.root.position.x - (this.lastPX ?? P.root.position.x)) / Math.max(dt, 1e-3);
      this.lastPX = P.root.position.x;
      this.vS = lerp(this.vS ?? 0, vx, 1 - Math.exp(-dt * 6));
      c.trail.mat.uniforms.uAlpha.value = 0.25 * smooth(0.03, 0.12, this.vS) * (1 - smooth(this.xDoor - 0.05, this.xDoor + 0.3, P.root.position.x));
    }

    // ── Stage 0: 二元の誕生 (0〜8s) / 衝突 (8〜11s) / 球の誕生 (11〜13s) ──
    bu.uDuo.value = smooth(0.2, 1.4, t) * (1 - smooth(KF.collide - 0.2, KF.collide + 0.6, t));
    bu.uPaper.value = smooth(0.2, 1.4, t) * (1 - smooth(KF.duoEnd + 0.5, KF.collide + 0.4, t));
    bu.uMerge.value = easeInOutCubic(seg(t, 1.5, KF.duoEnd - 0.5));
    bu.uCollide.value = easeInExpo(seg(t, KF.duoEnd, KF.collide));
    if (t > KF.collide - 0.15 && !F.collide) { F.collide = 1; grade.uniforms.uFlash.value = 0.55; c.audio.bell(110 * 4, 0.12, 3); c.audio.droneLevel(1); }
    grade.uniforms.uFlash.value *= Math.exp(-dt * 3.5);

    // ── 球 ──
    const born = smooth(KF.collide - 0.1, KF.born, t);
    sphere.visible = born > 0.001 && t < KF.end + 1;
    su.uAlpha.value = born;
    su.uTaichi.value = 1 - smooth(KF.bang - 0.05, KF.bang + 0.3, t);
    su.uTaiRot.value = Math.max(0, t - KF.collide) * 0.035;   // 点は上下 (古典的な向き) から、ごくゆっくり
    U.uRimL.value = lerp(1, 0.2, smooth(KF.collide, KF.born, t)) + 0.8 * smooth(KF.bang, KF.bang + 0.5, t);
    sphere.scale.setScalar(lerp(0.55, 1.0, easeOutExpo(born)) * (1 + 0.12 * Math.sin(Math.PI * seg(t, KF.leakEnd, KF.bang + 0.35))));
    // 陰陽は正面で読ませる (自転は開花の後から)
    su.uSpin.value += dt * (0.9 * smooth(KF.bang, KF.bang + 0.3, t) * (1 - smooth(KF.ingestEnd, KF.white, t)));
    // カメラ: 13〜18s で 15% 寄る
    c.camera.position.z = lerp(9, 7.7, easeInOutCubic(seg(t, KF.born, KF.readEnd))) + lerp(0, 0.9, easeInOutCubic(seg(t, KF.ingestEnd, KF.white)));
    // i o i が出ている間は視線を少し上げて、頭上の o が画面端で切れないように
    const ioiLift = 0.35 * easeInOutCubic(seg(t, KF.bang - 0.3, KF.bang + 0.6)) * (1 - easeInOutCubic(seg(t, KF.ingestEnd - 1.2, KF.ingestEnd)));
    c.camera.lookAt(0, lerp(0, sphere.position.y, easeInOutCubic(seg(t, KF.born, KF.readEnd))) + ioiLift, 0);

    // 18〜20.5: タメ = マットな 50% グレーに曇る (現実)
    su.uGrey.value = easeInOutCubic(seg(t, KF.readEnd, KF.greyEnd)) * (1 - smooth(KF.bang - 0.05, KF.bang + 0.25, t));
    if (t > KF.readEnd && !F.grey) { F.grey = 1; c.audio.droneLevel(3); }
    // 20.5〜22.5: S 字だけが磨かれ、薄膜の虹が細く漏れる
    su.uLeak.value = easeInOutCubic(seg(t, KF.greyEnd, KF.leakEnd)) * (1 - smooth(KF.bang - 0.05, KF.bang + 0.2, t));
    if (t > KF.greyEnd && !F.leak) { F.leak = 1; c.audio.droneLevel(5); }
    // 22.5〜22.85: 暴力的ジャンプ → 鏡面化 + 膜厚 6 領域
    const bangK = seg(t, KF.leakEnd, KF.bang);
    su.uPrism.value = easeOutExpo(bangK) * (1 - smooth(KF.ingestEnd, KF.white, t));
    su.uBang.value = t > KF.leakEnd ? Math.exp(-(t - KF.bang) * 3) * smooth(KF.leakEnd, KF.bang, t) : 0;
    // 彩度開放 0.35s + 減衰 1.2s (easeOutCubic) → 8% ルールへ
    su.uSat.value = t < KF.bang ? bangK : 1 - easeOutCubic(seg(t, KF.bang, KF.release));
    U.uEnvRainbow.value = smooth(KF.leakEnd, KF.bang, t) * (1 - smooth(KF.ingestEnd, KF.white, t) * 0.7);
    // 世界の照明: 球が生まれると少し明るく、開花で満ちる
    U.uKey.value = (lerp(0.32, 0.6, smooth(KF.collide, KF.born, t)) + 0.4 * smooth(KF.leakEnd, KF.bang, t) * (1 - smooth(KF.release, KF.ingestEnd, t) * 0.5))
      * (1 - 0.15 * smooth(KF.cross, KF.cross + 1.5, t));   // 十字の主役はストリップと地平線。キーの矩形は退く
    // if (t > KF.leakEnd && !F.bang) { F.bang = 1; c.audio.droneLevel(6); c.audio.bassHit(); } // 旧: 低い一打が leakEnd (開花の 0.35s 前) に鳴っていた
    // 「間」は爆ぜる前: [leakEnd, bang) の 0.35s はドローンも無音。低い一打は bang で breach と一緒に 1 つだけ
    if (t > KF.leakEnd && !F.gap) { F.gap = 1; c.audio.hush(true); }

    // ── 101% ──
    const num = Math.floor(prog);
    if (num !== this.lastNum) { $('p1-num').textContent = String(num); this.lastNum = num; }
    this.line.material.uniforms.uRainbow.value = smooth(KF.bang, KF.bang + 0.6, t);
    if (t > KF.bang && !F.breach) {
      // F.breach = 1; c.audio.breach(); // 旧
      F.breach = 1; c.audio.hush(false); c.audio.droneLevel(6); c.audio.breach(); // breach が bassHit を含む = 低い一打はここだけ
      $('p1-ui').classList.add('is-breach');
    }
    // i o i: o が先に現れ、o の中から i が立ち上がる
    const ioiIn = seg(t, KF.bang, KF.bang + 0.9);
    c.ioi.visible = t > KF.bang && t < KF.ingestEnd;
    if (c.ioi.visible) {
      const { i1, o, i2 } = c.ioi.userData;
      o.scale.set(0.74 * easeOutExpo(ioiIn), easeOutExpo(ioiIn), 0.74 * easeOutExpo(ioiIn));
      const rise = easeOutExpo(seg(t, KF.bang + 0.25, KF.bang + 1.0));
      [i1, i2].forEach((cn, k) => {
        cn.scale.setScalar(1.25 * rise);
        cn.position.x = lerp(0, k === 0 ? -1.55 : 1.55, easeInOutCubic(seg(t, KF.bang + 0.35, KF.bang + 1.0)));
      });
      c.ioi.rotation.y = Math.sin(t * 0.8) * 0.25;
    }
    // ドア: EXIT → ENTER (同じ記号が視点で意味を変える)
    setTransparent(this.door, smooth(KF.born, KF.readEnd, t) * (1 - smooth(KF.ingest + 0.6, KF.ingest + 1.4, t)));
    const dl = $('door-label');
    const dpos = toScreen(c, this.door, new THREE.Vector3(0, 0.95, 0));
    if (t < KF.ingest) { dl.style.left = dpos.x + 'px'; dl.style.top = dpos.y + 'px'; dl.style.opacity = String(smooth(KF.born, KF.readEnd, t)); }
    if (t > KF.bang + 0.55 && !F.enter) { F.enter = 1; dl.classList.add('is-enter'); setTimeout(() => (dl.querySelector('span').textContent = 'ENTER'), 260); }

    // ── 24.2〜27.2: 概念崩壊 — すべてが球へ螺旋落下 (2.5 回転) ──
    const ing = seg(t, KF.ingest, KF.ingestEnd);
    if (t >= KF.ingest) {
      if (!F.ingest) {
        F.ingest = 1;
        this.capt = [P.root, this.line, this.door, c.ioi, c.trail.mesh].map((o) => ({ o, p: o.position.clone(), s: o.scale.clone(), rz: o.rotation.z }));
        P.state.fall = 0;
      }
      const C = sphere.position;
      this.capt.forEach(({ o, p, s, rz }, k) => {
        const u = easeInExpo(seg(t, KF.ingest + k * 0.12, KF.ingestEnd - 0.2 + k * 0.05));
        const rel = p.clone().sub(C);
        const r0 = rel.length(), a0 = Math.atan2(rel.y, rel.x);
        const r = r0 * Math.pow(1 - u, 1.4);
        const a = a0 + u * Math.PI * 5;   // 2.5 回転
        o.position.set(C.x + Math.cos(a) * r, C.y + Math.sin(a) * r, p.z);
        // スパゲッティ化: 横に伸び縦に潰れ、特異点へ
        const sh = 1 - u;
        o.scale.set(s.x * sh * (1 + 2.2 * u), s.y * sh * (1 - 0.6 * u), s.z * sh);
        o.rotation.z = rz + a - a0;
        o.visible = u < 0.995;
      });
      P.state.fall = smooth(KF.ingest, KF.ingest + 0.8, t); P.pose(dt * 0.5);
      // 重力レンズ + 星屑の引き込み
      grade.uniforms.uWarp.value = Math.sin(Math.PI * seg(t, KF.ingest, KF.ingestEnd + 0.4)) * 1.0;
      c.du.uPull.value = smooth(KF.ingest, KF.ingestEnd, t) * 0.55 * (1 - smooth(KF.ingestEnd, KF.white, t));
      c.du.uPullCenter.value.copy(C);
      // DOM も吸い込まれる (赤方偏移 + 回転 + 特異点)
      const ui = $('p1-ui');
      const r = ui.getBoundingClientRect();
      const dx = sScreen.x - (r.left + r.width / 2), dy = sScreen.y - (r.top + r.height / 2);
      const uu = easeInExpo(ing);
      ui.style.transform = `translate(${dx * uu}px, ${dy * uu}px) rotate(${-900 * uu}deg) scale(${Math.max(0.0005, 1 - uu)}, ${Math.max(0.0005, (1 - uu) * (1 - 0.5 * uu))})`;
      ui.style.filter = `hue-rotate(${uu * 180}deg) blur(${uu * 2}px)`;
      ui.style.opacity = String(1 - smooth(0.85, 1, ing));
      dl.style.transform = `translate(-50%, -100%) translate(${(sScreen.x - dpos.x) * uu}px, ${(sScreen.y - dpos.y) * uu}px) rotate(${-1440 * uu}deg) scale(${Math.max(0.0005, 1 - uu)})`;
      dl.style.opacity = String(1 - smooth(0.6, 1, ing));
      if (!F.ingestSnd) { F.ingestSnd = 1; c.audio.dopplerRise(1.06, 4); }
    }

    // ── 27.2〜: 白光球 → 継ぎ目 (瞼) → 開眼 → 十字 ──
    su.uWhite.value = smooth(KF.ingestEnd - 0.4, KF.white, t) * lerp(1, 0.25, smooth(KF.cross, KF.cross + 2.2, t));
    // 開いた瞳は十字に溶ける (瞳の輪郭を残さない)
    su.uEye.value = smooth(KF.white, KF.white + 1.2, t) * (1 - smooth(KF.cross + 0.2, KF.cross + 1.6, t));
    su.uEyeOpen.value = easeInOutCubic(seg(t, KF.eyeOpen, KF.cross));
    // if (t > KF.eyeOpen + 0.9 && !F.open) { F.open = 1; grade.uniforms.uFlash.value = 0.35; c.audio.bell(1318.5, 0.1, 3.5); c.audio.bell(1975.5, 0.07, 3.5); } // 旧
    // 開眼の鐘は sound.js の Newton リング (中心 → 外へ同心円) が受け持つ。二重に鳴らさない
    if (t > KF.eyeOpen + 0.9 && !F.open) { F.open = 1; grade.uniforms.uFlash.value = 0.35; }
    // 十字は「描く」のではなく、ずっと映っていた地平線 (横・黒) と縦の白に気づく
    const cross = easeInOutCubic(seg(t, KF.cross, KF.cross + 2.4));
    su.uCross.value = cross;
    U.uStrip.value = lerp(0.0, 3.0, cross); U.uHorizon.value = lerp(0.9, 2.0, cross);
    bu.uBeam.value = easeInExpo(seg(t, KF.cross + 1.2, KF.end - 0.4));
    bu.uBeamX.value = sScreen.x / innerWidth;
    if (t > KF.cross && !F.crossSnd) { F.crossSnd = 1; c.audio.droneOff(3); c.audio.bassHit(); }
    $('p1-caption').textContent = t > KF.cross + 1.2 ? '101% の先は、あなた次第。' : '';
    $('p1-caption').classList.toggle('is-on', t > KF.cross + 1.2 && t < KF.end - 0.3);

    if (t >= KF.end) c.go('P2');
  },
  exit(c) {
    this.line.removeFromParent(); this.door.removeFromParent();
    c.trail.mesh.visible = false; c.ioi.visible = false;
    $('p1-ui').hidden = true; $('door-label').hidden = true; $('p1-ui').classList.remove('is-breach');
    $('p1-ui').style.transform = ''; $('p1-ui').style.filter = '';
    c.grade.uniforms.uWarp.value = 0; c.du.uPull.value = 0;
    if (c.audio.hush) c.audio.hush(false); // 「間」の途中で抜けても音を戻す
    // 吸い込まれたものを戻す (P2 で i として再登場)
    [c.pict.root, c.ioi, c.trail.mesh].forEach((o) => { o.visible = true; o.rotation.set(0, 0, 0); });
    c.ioi.visible = false; c.trail.mesh.visible = false;
  },
};

// ═══════════════════════════════════════════════════════════════
// P2 「二つの引力の間」— 選ばせない。コピーは置かない。
// 左 inRYOKU (50%: 小さく高密度のブラッククローム) / 右 inryoku (101%: 大きく希薄な銀の霧)
// ═══════════════════════════════════════════════════════════════
export const P2 = {
  name: 'P2',
  enter(c) {
    hideAllUI();
    const { U, su, bu } = c;
    this.cam0 = c.camera.position.clone();
    this.s0 = c.sphere.position.clone(); this.sc0 = c.sphere.scale.x;
    this.white0 = su.uWhite.value; this.eye0 = su.uEye.value;
    U.uEnvRainbow.value = 0.25;
    c.du.uShape.value = 0;
    // 右: 銀の霧 (o と i の粒)
    this.mist = createDust(c.isMobile ? 900 : 1800, 1.5, { flat: 0, shape: 1, size: 0.9 });
    this.mist.userData.u.uAlpha.value = 0; this.mist.userData.u.uGlint.value = 1;
    c.scene.add(this.mist);
    // ピクト: ラグランジュ点に浮かぶ i (正面)
    const P = c.pict;
    P.root.visible = true; P.root.rotation.set(0, 0, 0); P.root.scale.setScalar(0.001);
    P.state.run = 0; P.state.fall = 0; P.mat.uniforms.uRim.value = 0.5; P.mat.uniforms.uAlpha.value = 1;
    $('p2-ui').hidden = false; $('p2-ui').classList.remove('is-on');
    this.px = 0; this.ptr = 0; this.leaving = undefined;
    this.onMove = (e) => { this.ptr = (e.clientX / innerWidth) * 2 - 1; };
    this.onOrient = (e) => { if (e.gamma != null) this.ptr = THREE.MathUtils.clamp(e.gamma / 30, -1, 1); };
    this.onTap = (e) => { if (e.target.closest && e.target.closest('#sysbar')) return; if (this.t > 2.5 && this.leaving === undefined) this.leaving = 0; };
    addEventListener('pointermove', this.onMove); addEventListener('deviceorientation', this.onOrient); addEventListener('pointerdown', this.onTap);
    c.audio.duoOn();
    this.t = 0;
  },
  update(dt, t, c) {
    this.t = t;
    const { U, su, bu, grade } = c; const P = c.pict;
    const k = easeInOutCubic(seg(t, 0, 2.2));
    // カメラが引く
    c.camera.position.set(0, 0, lerp(this.cam0.z, 10.5, k)); c.camera.lookAt(0, 0, 0);
    const { halfW, halfH } = view(c);
    const spread = Math.min(halfW * 0.5, 3.2);
    // 縦の光軸は中央に残る (弱まる)
    bu.uBeam.value = lerp(1, 0.25, k); bu.uBeamX.value = 0.5;
    U.uStrip.value = lerp(3.0, 0.0, k); U.uHorizon.value = lerp(2.0, 0.9, k); su.uCross.value = 1 - k;
    // The One が左へ: 白光 → ブラッククローム、小さく高密度に
    c.sphere.position.lerpVectors(this.s0, new THREE.Vector3(-spread, 0.15, 0), k);
    c.sphere.scale.setScalar(lerp(this.sc0, 0.62, k));
    su.uWhite.value = this.white0 * (1 - k); su.uEye.value = this.eye0 * (1 - k);
    su.uObsidian.value = k; su.uSpin.value += dt * 0.12;
    // 右の霧
    this.mist.position.set(spread, 0.15, 0); this.mist.scale.setScalar(lerp(0.4, 1.0, k));
    this.mist.userData.u.uAlpha.value = k; this.mist.userData.u.uSpin.value += dt * 0.25;
    c.du.uShape.value = k; c.du.uAlpha.value = 0.45; c.du.uSpin.value += dt * 0.01;
    // i はポインタ / 傾きで左右に漂う
    this.px = lerp(this.px, this.ptr, 1 - Math.exp(-dt * 1.5));
    const appear = easeOutExpo(seg(t, 1.0, 2.6));
    P.root.position.set(0.75 + this.px * spread * 0.4, -0.75 + Math.sin(t * 0.9) * 0.06, 0.5);
    P.root.scale.setScalar(0.3 * appear);
    P.root.rotation.y = Math.PI / 2 * 0 + Math.sin(t * 0.3) * 0.25 - Math.PI / 2;
    P.pose(dt * 0.5);
    P.mat.uniforms.uHue.value = 0.5 + this.px * 0.3;
    // 音: 位置でクロスフェード / 寄った側を P3 の露出へ (±0.15EV)
    c.audio.duoMix(this.px);
    c.p2Lean = this.px;
    // 文字
    const ui = $('p2-ui');
    if (t > 1.6) ui.classList.add('is-on');
    const lp = toScreen(c, c.sphere.position.clone().add(new THREE.Vector3(0, -1.15, 0)));
    const rp = toScreen(c, this.mist.position.clone().add(new THREE.Vector3(0, -1.85, 0)));
    $('p2-left').style.left = lp.x + 'px'; $('p2-left').style.top = lp.y + 'px';
    $('p2-right').style.left = rp.x + 'px'; $('p2-right').style.top = rp.y + 'px';
    if (t > 12 && this.leaving === undefined) this.leaving = 0;
    // 遷移 (1.8s): 二つが画面外へ離れ、i が粒子に解ける
    if (this.leaving !== undefined) {
      this.leaving += dt; const L = seg(this.leaving, 0, 1.8); const e = easeInExpo(L);
      c.sphere.position.x = lerp(-spread, -spread - halfW * 1.6, e);
      this.mist.position.x = lerp(spread, spread + halfW * 1.6, e);
      bu.uBeam.value *= 1 - L;
      ui.style.opacity = String(1 - L);
      c.du.uShape.value = 1 - L;
      if (this.leaving >= 1.8) c.go('P3');
    }
  },
  exit(c) {
    removeEventListener('pointermove', this.onMove); removeEventListener('deviceorientation', this.onOrient); removeEventListener('pointerdown', this.onTap);
    this.mist.removeFromParent();
    $('p2-ui').hidden = true; $('p2-ui').style.opacity = '';
    c.audio.duoOff();
    c.bu.uBeam.value = 0;
    this.lastPict = { p: c.pict.root.position.clone(), s: c.pict.root.scale.x };
    c.p2Handoff = this.lastPict;
  },
};

// ═══════════════════════════════════════════════════════════════
// P3 「宇宙 + EC」— 吸い込まれた i がパーティクル宇宙に現れる。
// ヒーロー: クロームの O リング (o) の中に粒子の i が立つ = ロゴの構図そのもの。
// ═══════════════════════════════════════════════════════════════
export const P3 = {
  name: 'P3',
  enter(c) {
    hideAllUI();
    const { U, su, bu, grade } = c;
    try { localStorage.setItem('astra_seen', '1'); } catch (e) {}
    U.uKey.value = 0.55; U.uEnvRainbow.value = 0.35; U.uStrip.value = 0.0; U.uRimL.value = 1; U.uHorizon.value = 0.9; U.uSignCol.value.set(0, 0, 0);
    bu.uDim.value = 1; bu.uStars.value = 1; bu.uPaper.value = 0; bu.uDuo.value = 0; bu.uBeam.value = 0;
    c.du.uShape.value = 0; c.du.uAlpha.value = 0.75; c.du.uPull.value = 0; c.du.uGlint.value = 1.4;
    grade.uniforms.uWarp.value = 0; grade.uniforms.uFlash.value = 0;
    grade.uniforms.uExposure.value = 1 + (c.p2Lean || 0) * 0.11;  // ±0.15EV
    c.sphere.visible = false; c.ioi.visible = false; c.trail.mesh.visible = false;
    c.camera.position.set(0, 0, 9); c.camera.lookAt(0, 0, 0);
    // リング (o)
    if (!this.ring) {
      this.ring = createRing({ tube: 0.085, film: 0.45 });
      c.scene.add(this.ring);
    }
    this.ring.visible = true;
    // 粒子の i
    if (!this.avatar) { this.avatar = createAvatar(c.pict, c.isMobile ? 16000 : 40000); c.scene.add(this.avatar.points); }
    this.avatar.points.visible = true;
    this.avatar.u.uForm.value = 0;
    const from = c.p2Handoff;
    c.pict.root.visible = !!from;
    this.form = 0;
    $('p3-ui').hidden = false;
    $('p3-ui').scrollTop = 0;
    document.body.classList.add('is-p3');
    if (!this.shop) this.shop = initShop(c);
    this.scrollY = 0;
    this.onScroll = () => { this.scrollY = $('p3-ui').scrollTop; };
    $('p3-ui').addEventListener('scroll', this.onScroll, { passive: true });
    this.ptr = new THREE.Vector2(); this.ptrS = new THREE.Vector2();
    this.onMove = (e) => { this.ptr.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); };
    this.onOrient = (e) => { if (e.gamma != null) this.ptr.set(THREE.MathUtils.clamp(e.gamma / 35, -1, 1), THREE.MathUtils.clamp((e.beta - 45) / 35, -1, 1)); };
    addEventListener('pointermove', this.onMove); addEventListener('deviceorientation', this.onOrient);
    $('p3-logo').onclick = () => { try { localStorage.removeItem('astra_seen'); } catch (e) {} location.href = location.pathname + '?full'; };
  },
  update(dt, t, c) {
    const { halfW, halfH } = view(c);
    const P = c.pict; const av = this.avatar;
    const narrow = c.camera.aspect < 0.9;
    // ヒーローの配置: デスクトップは右寄り、縦長は上寄り中央
    const hx = narrow ? 0 : halfW * 0.5, hy = narrow ? halfH * 0.24 : -0.05;
    const sc = narrow ? Math.min(1.0, halfW * 0.62) : 1.45;
    // スクロール: 視点が傾き、リングに映る虹が動く (視点の転換)
    const sy = Math.min(this.scrollY / innerHeight, 3);
    this.ptrS.lerp(this.ptr, 1 - Math.exp(-dt * 2.5));
    const fade = 1 - smooth(0.3, 0.9, sy) * 0.85;
    this.ring.position.set(hx, hy + sy * 1.1, -0.3);
    this.ring.scale.set(0.74 * sc, sc, 0.74 * sc);
    this.ring.rotation.set(this.ptrS.y * 0.25 + sy * 0.35, this.ptrS.x * 0.45 + Math.sin(t * 0.2) * 0.12 + sy * 0.6, Math.sin(t * 0.13) * 0.03);
    this.ring.userData.mat.uniforms.uAlpha.value = fade; this.ring.userData.mat.transparent = true;
    // i: P2 の位置から粒子として解けて、リングの中に集まる
    this.form = Math.min(1, this.form + dt / 2.2);
    const k = easeInOutCubic(this.form);
    const target = new THREE.Vector3(hx, hy - sc * 0.82 + sy * 1.1, 0);
    const tScale = sc * 0.74;
    const from = c.p2Handoff;
    if (from && this.form < 1) {
      P.root.position.lerpVectors(from.p, target, k); P.root.scale.setScalar(lerp(from.s, tScale, k));
      P.mat.uniforms.uAlpha.value = 1 - smooth(0.0, 0.5, this.form);
      P.root.visible = P.mat.uniforms.uAlpha.value > 0.01;
    } else { P.root.visible = false; }
    av.points.position.copy(target); av.points.scale.setScalar(tScale);
    av.points.rotation.y = -Math.PI / 2 + this.ptrS.x * 0.5 + Math.sin(t * 0.25) * 0.2;
    av.u.uForm.value = from ? smooth(0.25, 1.0, this.form) : easeOutExpo(this.form);
    av.u.uAlpha.value = fade;
    c.du.uSpin.value += dt * 0.012;
    c.camera.position.x = this.ptrS.x * 0.25; c.camera.position.y = -this.ptrS.y * 0.15;
    c.camera.lookAt(0, 0, 0);
  },
  exit(c) {
    $('p3-ui').removeEventListener('scroll', this.onScroll);
    removeEventListener('pointermove', this.onMove); removeEventListener('deviceorientation', this.onOrient);
    document.body.classList.remove('is-p3');
  },
};
