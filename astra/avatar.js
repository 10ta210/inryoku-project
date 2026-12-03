// astra/avatar.js — 粒子の i。走ってきたピクトと同じ骨格の表面からサンプル (同一の存在)。
// 色は最初グレー (Ag-3)。uTint/uTintAmt は将来の「染まり」(Good Vibes) 用の口。
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { U } from './core.js';
import { OKLAB, SPECTRUM6 } from './glsl.js';

export function createAvatar(pict, count = 20000) {
  // 正面の立ち姿で採寸
  const st = pict.state; const saved = { run: st.run, fall: st.fall, phase: st.phase };
  const root = pict.root; const savedT = { p: root.position.clone(), r: root.rotation.clone(), s: root.scale.clone(), parent: root.parent };
  st.run = 0; st.fall = 0; pict.pose(0);
  const tmp = new THREE.Group(); tmp.add(root);
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1);
  tmp.updateMatrixWorld(true);
  const meshes = []; root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  // 面積比で配分
  const areas = meshes.map((m) => { const p = m.geometry.parameters || {}; return m.geometry.type === 'SphereGeometry' ? 4 * Math.PI * p.radius * p.radius : 2 * Math.PI * (p.radius || 0.1) * ((p.length || 0.3) + 2 * (p.radius || 0.1)); });
  const total = areas.reduce((a, b) => a + b, 0);
  const pos = new Float32Array(count * 3), scat = new Float32Array(count * 3), seed = new Float32Array(count * 4), nrm = new Float32Array(count * 3);
  let w = 0; const p = new THREE.Vector3(), nn = new THREE.Vector3(); const nm = new THREE.Matrix3();
  meshes.forEach((m, mi) => {
    const n = mi === meshes.length - 1 ? count - w : Math.round((areas[mi] / total) * count);
    const sampler = new MeshSurfaceSampler(m).build();
    for (let i = 0; i < n && w < count; i++, w++) {
      sampler.sample(p, nn); p.applyMatrix4(m.matrixWorld); nn.applyMatrix3(nm.getNormalMatrix(m.matrixWorld)).normalize();
      pos.set([p.x, p.y, p.z], w * 3); nrm.set([nn.x, nn.y, nn.z], w * 3);
      const r = 2.5 + Math.random() * 6, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      scat.set([r * Math.sin(ph) * Math.cos(th), 1 + r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], w * 3);
      seed.set([Math.random(), Math.random(), Math.random(), p.y / 2.2], w * 4);
    }
  });
  // 戻す
  (savedT.parent || tmp).add(root);
  root.position.copy(savedT.p); root.rotation.copy(savedT.r); root.scale.copy(savedT.s);
  st.run = saved.run; st.fall = saved.fall; st.phase = saved.phase; pict.pose(0);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aScatter', new THREE.BufferAttribute(scat, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aNormal', new THREE.BufferAttribute(nrm, 3));
  const u = {
    uTime: U.uTime, uForm: { value: 0 }, uAlpha: { value: 1 }, uPx: { value: Math.min(devicePixelRatio, 2) },
    uTint: { value: new THREE.Color(0x808388) }, uTintAmt: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uForm, uPx; attribute vec3 aScatter; attribute vec4 aSeed; attribute vec3 aNormal;
      varying vec4 vSeed; varying float vGlint; varying float vLit;
      void main(){
        // 足元から頭へ「波紋」のように集まる (aSeed.w = 高さ)
        float f = smoothstep(aSeed.w * 0.35, aSeed.w * 0.35 + 0.65, uForm);
        vec3 p = mix(aScatter, position, f);
        p += vec3(sin(uTime*0.7 + aSeed.x*40.0), cos(uTime*0.6 + aSeed.y*40.0), sin(uTime*0.5 + aSeed.z*40.0)) * 0.012 * (1.0 + 4.0*(1.0-f));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.6 + 0.7*aSeed.z) * uPx * 10.0 / -mv.z, 1.0, 3.6);
        // マットな i と同じ half-Lambert (主光源 1 灯)
        vec3 wn = normalize(mat3(modelMatrix) * aNormal);
        float hl = 0.5 + 0.5 * dot(wn, normalize(vec3(-0.43, 0.57, 0.70))); vLit = mix(0.6, hl*hl*1.25 + 0.25, f);
        vSeed = aSeed;
        vGlint = pow(0.5 + 0.5*sin(uTime*1.3 + aSeed.x*60.0), 8.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha, uTintAmt, uTime; uniform vec3 uTint; varying vec4 vSeed; varying float vGlint; varying float vLit;
      ${OKLAB}
      ${SPECTRUM6}
      void main(){
        vec2 q = gl_PointCoord*2.0-1.0; float d = dot(q,q); if (d > 1.0) discard;
        vec3 col = mix(vec3(0.2159,0.227,0.2462), vec3(0.48,0.50,0.54), vSeed.y * 0.6) * vLit;   // Ag-3 基調
        col = mix(col, uTint, uTintAmt);
        col = mix(col, a_spectrum(vSeed.x + uTime*0.05) * 1.3, vGlint * step(0.96, vSeed.z));
        gl_FragColor = vec4(col, uAlpha * smoothstep(1.0, 0.0, d) * 0.85);
      }`,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return { points, u };
}
