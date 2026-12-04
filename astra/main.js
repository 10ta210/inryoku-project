// astra/main.js — 起動。同じ宇宙に 球 (The One) / 人 (i) / 星屑 (o) を一つずつ置き、フェーズが見せ方を変える。
import * as THREE from 'three';
import { createStage, Director, U, isMobile, reduceMotion } from './core.js';
import { createSphere } from './sphere.js';
import { createPictogram, createTrail } from './pictogram.js';
import { createBackdrop, createDust, createLogo, createIOI } from './cosmos.js';
import { createAudio } from './audio.js';
import { P0, P1, P2, P3 } from './phases.js';
import { createSound } from './sound.js';

const params = new URLSearchParams(location.search);
const stage = createStage(document.getElementById('gl'));
const { scene, camera, composer, grade } = stage;

const backdrop = createBackdrop(); scene.add(backdrop);
const dust = createDust(isMobile ? 2600 : 7000, 46); scene.add(dust);
const sphere = createSphere(); scene.add(sphere);
const pict = createPictogram(); scene.add(pict.root);
const trail = createTrail(56); scene.add(trail.mesh);
const logo = createLogo(); scene.add(logo);
const ioi = createIOI(); scene.add(ioi);
logo.visible = false; ioi.visible = false;
const audio = createAudio();

const ctx = { THREE, stage, scene, camera, grade, bloom: stage.bloom, U, sphere, su: sphere.userData.u, pict, trail, backdrop, bu: backdrop.userData.u, dust, du: dust.userData.u, logo, ioi, audio, params, isMobile, reduceMotion };
const director = new Director(ctx);
ctx.director = director;
ctx.go = (name) => director.go({ P0, P1, P2, P3 }[name]);
ctx.sound = createSound(ctx); // Tingle Engine (粒 / frisson / P3 常時音)。最初の操作で起動

// ── 起動フェーズの決定: 再訪は P3 直行 (localStorage)。?phase= で個別確認
let start = params.get('phase');
if (!start) {
  let seen = null; try { seen = localStorage.getItem('astra_seen'); } catch (e) {}
  // モバイルは P0〜P2 をスキップして P3 直行 (CLAUDE.md)。?full で全編
  start = (seen || isMobile) && !params.has('full') ? 'P3' : 'P0';
}
if (params.has('look')) start = 'LOOK';

// ── Lookdev (質感確認用): ?look=1&s=taichi|grey|leak|prism|white|eye|cross
const LOOK = {
  name: 'LOOK',
  enter(c) {
    [c.logo, c.ioi, c.pict.root, c.trail.mesh].forEach((o) => (o.visible = false));
    c.camera.position.set(0, 0, 6.2); c.camera.lookAt(0, 0, 0);
    const s = c.params.get('s') || 'silver';
    const su = c.su;
    const set = { taichi: { uTaichi: 1 }, grey: { uTaichi: 1, uGrey: 1 }, leak: { uTaichi: 1, uGrey: 1, uLeak: 1 },
      prism: { uPrism: 1, uSat: 1 }, prismrest: { uPrism: 1, uSat: 0 }, white: { uWhite: 1 }, eye: { uWhite: 1, uEye: 1, uEyeOpen: 0 },
      eyeopen: { uWhite: 1, uEye: 1, uEyeOpen: 1 }, cross: { uWhite: 1, uEye: 1, uEyeOpen: 1, uCross: 1 } }[s] || {};
    Object.entries(set).forEach(([k, v]) => (su[k].value = v));
    if (s === 'prism' || s === 'prismrest') c.U.uEnvRainbow.value = 1;
    if (s === 'logo') { c.sphere.visible = false; c.logo.visible = true; c.logo.scale.setScalar(1.6); }
    if (s === 'ioi') { c.sphere.visible = false; c.ioi.visible = true; c.ioi.scale.setScalar(0.9); }
    if (s === 'pict') { c.sphere.visible = false; c.pict.root.visible = true; c.pict.root.position.set(0, -1.1, 0); c.pict.state.run = 1; c.pict.mat.uniforms.uRim.value = 0.8; }
    if (s === 'pictfront') { c.sphere.visible = false; c.pict.root.visible = true; c.pict.root.position.set(0, -1.1, 0); c.pict.root.rotation.y = -Math.PI / 2; c.pict.state.run = 0; }
  },
  update(dt, t, c) {
    if (c.pict.root.visible) c.pict.pose(dt * (c.pict.state.run ? 1 : 0.4));
    c.sphere.rotation.y = t * 0.1;
    if (c.logo.visible) c.logo.rotation.y = Math.sin(t * 0.4) * 0.5;
    if (c.ioi.visible) c.ioi.rotation.y = Math.sin(t * 0.4) * 0.3;
  },
};

// ── 常設 UI ──
const btnSound = document.getElementById('btn-sound');
btnSound.addEventListener('click', () => {
  const on = audio.toggle();
  btnSound.setAttribute('aria-pressed', String(on));
  btnSound.querySelector('.sys-state').textContent = on ? 'ON' : 'OFF';
  btnSound.setAttribute('aria-label', on ? '音をオフにする' : '音をオンにする');
});
document.getElementById('btn-skip').addEventListener('click', () => ctx.go('P3'));

// ── ループ ──
const clock = new THREE.Clock();
let frozen = params.has('t') ? parseFloat(params.get('t')) : null;   // ?t=秒 で静止確認
function frame() {
  let dt = Math.min(clock.getDelta(), 1 / 20);
  if (frozen !== null) { dt = 1 / 60; }
  U.uTime.value += dt;
  director.update(dt);
  ctx.sound.tick(); // 音の時計合わせ: director.t が進んだ直後に読む (sound.js)
  composer.render();
  requestAnimationFrame(frame);
}

if (start === 'LOOK') director.go(LOOK); else ctx.go(start);
// 静止確認: 指定秒までシミュレーションを早送り
if (frozen !== null && director.phase && director.phase.name !== 'LOOK') {
  const steps = Math.round(frozen * 30);
  for (let i = 0; i < steps; i++) { U.uTime.value += 1 / 30; director.update(1 / 30); }
}
window.__astra = ctx;
requestAnimationFrame(frame);
