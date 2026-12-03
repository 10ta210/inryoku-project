// astra/sphere.js — 同一球体 (The One)
// [陰陽] → [グレー] → [RGBCMY] → [白光球] → [閉じた瞳] → [開眼] → [十字]
// すべて同じ Mesh の uniform 駆動 morph。別 mesh 切替なし。
// 新世界観: 全状態の「地」は液体シルバー。虹は銀の反射と薄膜の中にだけ現れる。
import * as THREE from 'three';
import { U } from './core.js';
import { ALL } from './glsl.js';

const VERT = /* glsl */`
uniform float uTime, uLiquid, uBang, uSpin;
varying vec3 vObjN; varying vec3 vWorldN; varying vec3 vViewN; varying vec3 vWorldPos; varying vec3 vObjP;
${'' /* noise は FS と共有したいので最小限を再定義 */}
float vh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(vh(i),vh(i+vec3(1,0,0)),f.x),mix(vh(i+vec3(0,1,0)),vh(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(vh(i+vec3(0,0,1)),vh(i+vec3(1,0,1)),f.x),mix(vh(i+vec3(0,1,1)),vh(i+vec3(1,1,1)),f.x),f.y),f.z); }
float disp(vec3 n){
  float t = uTime * 0.35;
  float w = vn(n*1.3 + vec3(t, t*0.7, -t)) * 0.8 + vn(n*2.2 - vec3(t*1.1)) * 0.2;
  float bang = uBang * (0.5 + 0.5*sin(n.y*9.0 + uTime*14.0)) * 0.03;
  return (w - 0.5) * uLiquid * 0.08 + bang;
}
vec3 displaced(vec3 n){ return n * (1.0 + disp(n)); }
void main(){
  vec3 n = normalize(position);
  // 有限差分で法線を再計算 (鏡面なので法線の滑らかさが命)
  vec3 tA = normalize(cross(n, abs(n.y) < 0.99 ? vec3(0,1,0) : vec3(1,0,0)));
  vec3 tB = cross(n, tA);
  float e = 0.012;
  vec3 p0 = displaced(n);
  vec3 p1 = displaced(normalize(n + tA*e));
  vec3 p2 = displaced(normalize(n + tB*e));
  vec3 nn = normalize(cross(p1 - p0, p2 - p0));
  if (dot(nn, n) < 0.0) nn = -nn;
  vObjN = n; vObjP = p0;
  vec4 wp = modelMatrix * vec4(p0, 1.0);
  vWorldPos = wp.xyz;
  vWorldN = normalize(mat3(modelMatrix) * nn);
  vViewN = normalize(normalMatrix * nn);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
uniform float uTime;
uniform float uTaiRot, uObsidian, uAlpha, uTaichi, uGrey, uLeak, uPrism, uSat, uBang, uWhite, uEye, uEyeOpen, uCross, uSpin;
uniform vec3 uCamPos;
varying vec3 vObjN; varying vec3 vWorldN; varying vec3 vViewN; varying vec3 vWorldPos; varying vec3 vObjP;
${ALL}

vec2 rot(vec2 p, float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c)*p; }

// 陰陽 (単位円盤): 1 = 陽, 0 = 陰
float taichi(vec2 p, float soft){
  float side = smoothstep(-soft, soft, p.x);
  float top = length(p - vec2(0.0, 0.5));
  float bot = length(p + vec2(0.0, 0.5));
  side = mix(side, 1.0, smoothstep(0.5 + soft, 0.5 - soft, top));
  side = mix(side, 0.0, smoothstep(0.5 + soft, 0.5 - soft, bot));
  side = mix(side, 0.0, smoothstep(0.13 + soft, 0.13 - soft, top));
  side = mix(side, 1.0, smoothstep(0.13 + soft, 0.13 - soft, bot));
  return side;
}
float taichiEdge(vec2 p){
  // S 字 = 上の小円の左半弧 + 下の小円の右半弧 (端点 (0,1),(0,0),(0,-1))。連続な距離
  vec2 a = p - vec2(0.0, 0.5);
  float dA = (a.x <= 0.0) ? abs(length(a) - 0.5) : min(length(p - vec2(0.0, 1.0)), length(p));
  vec2 b = p + vec2(0.0, 0.5);
  float dB = (b.x >= 0.0) ? abs(length(b) - 0.5) : min(length(p + vec2(0.0, 1.0)), length(p));
  return min(dA, dB);
}

const vec3 F0_AG = vec3(0.972, 0.960, 0.915);
const vec3 AG3 = vec3(0.2159, 0.227, 0.2462);

void main(){
  vec3 N = normalize(vWorldN);
  vec3 V = normalize(uCamPos - vWorldPos);
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - NdV, 5.0);
  vec3 R = reflect(-V, N);
  float hl = 0.5 + 0.5 * dot(N, KEY_DIR);   // half-Lambert (主光源は 1 灯)
  hl *= hl;

  // 表面座標 (自転)
  vec3 on = vObjN;
  on.xz = rot(on.xz, uSpin);
  vec2 tp = rot(on.xy, uTaiRot) * (on.z >= 0.0 ? 1.0 : -1.0);

  // ── 素材 ──
  vec3 mirror   = a_env(R, 0.0) * mix(F0_AG, vec3(1.0), fres);                 // rough 0.05: 鏡
  vec3 satinW   = a_env(R, 0.45) * mix(F0_AG, vec3(1.0), fres) * 0.42 + vec3(0.40, 0.415, 0.44) * (0.35 + 0.65 * hl); // 陽: サテン白銀 (rough 0.75)
  vec3 blackCr  = a_env(R, 0.0) * mix(vec3(0.045), vec3(1.0), fres);          // 陰: ブラッククローム
  // マットな 50% グレー (現実): env をほぼ使わず定数 Ag-3 + half-Lambert。鏡っぽく見えたら負け
  vec3 matte    = AG3 * (0.30 + 0.75 * hl) + a_env(R, 0.9) * 0.025 * (0.3 + fres);

  // 0) 球の初期 = 鏡
  vec3 col = mirror;

  // 1) 陰陽
  float soft = 0.010 + uGrey * 0.5;
  float yang = taichi(tp, soft);
  col = mix(col, mix(blackCr, satinW, yang), uTaichi);

  // 2) グレー化 = 曇る (境界から滲み、全体がマットへ)
  float edgeD = taichiEdge(tp);
  float greyFront = smoothstep(edgeD * 2.2, edgeD * 2.2 + 0.3, uGrey * 3.2);
  col = a_mixOk(col, matte, clamp(greyFront, 0.0, 1.0) * uGrey);

  // 3) 境界だけが磨かれ、薄膜の虹が細く漏れる
  float leakBand = smoothstep(0.015 + uLeak * 0.045, 0.0, edgeD) * uLeak;
  float filmD = 450.0 + 170.0 * (a_noise(vObjP * 3.0 + uTime * 0.15) * 2.0 - 1.0);
  vec3 tfLeak = a_thinFilm(NdV, filmD, 1.4);
  vec3 litL = a_env(R, 0.12) * mix(F0_AG, vec3(1.0), fres) + vec3(0.05);
  vec3 polished = mix(litL, litL * tfLeak * 2.2, 0.6);
  col = mix(col, polished, leakBand);

  // 4) 鏡面化 + 膜厚 6 セルの構造色 (RGBCMY)
  //    球面上の 6 点 (正八面体の頂点、補色が対向) への最近傍でセル分け。各セルは固定の色相。
  if (uPrism > 0.001) {
    float ta = uTime * 0.18;
    float best = -2.0, second = -2.0; int bi = 0;
    for (int i = 0; i < 6; i++) {
      vec3 d = (i==0) ? vec3(1,0,0) : (i==1) ? vec3(0,1,0) : (i==2) ? vec3(0,0,1)
             : (i==3) ? vec3(-1,0,0) : (i==4) ? vec3(0,-1,0) : vec3(0,0,-1);
      d.xz = rot(d.xz, ta); d.xy = rot(d.xy, ta * 0.7 + 0.6); d.yz = rot(d.yz, 0.5);
      float k = dot(vObjN, d) + 0.05 * (a_noise(vObjP * 4.0 + float(i)) - 0.5);
      if (k > best) { second = best; best = k; bi = i; } else if (k > second) { second = k; }
    }
    // R, G, B, C(=R の対向), M(=G の対向), Y(=B の対向)
    float hue = (bi==0)?0.0:(bi==1)?0.333:(bi==2)?0.667:(bi==3)?0.5:(bi==4)?0.833:0.167;
    vec3 pure = (bi==0)?vec3(1.0,0.06,0.06):(bi==1)?vec3(0.06,1.0,0.12):(bi==2)?vec3(0.08,0.16,1.0)
              :(bi==3)?vec3(0.04,0.95,1.0):(bi==4)?vec3(1.0,0.06,0.9):vec3(1.0,0.9,0.05);
    float shift = (1.0 - NdV) * 0.16 + (a_noise(vObjP * 3.0 + uTime * 0.2) - 0.5) * 0.08;
    vec3 cellC = mix(a_spectrum(hue + shift), pure, uSat * 0.45);
    float border = smoothstep(0.0, 0.025, best - second);      // セル境界は細い銀の継ぎ目
    vec3 lit = a_env(R, 0.06) * mix(F0_AG, vec3(1.0), fres);
    float envL = clamp(dot(lit, vec3(0.2126, 0.7152, 0.0722)), 0.0, 3.0);
    vec3 film = cellC * (0.35 + 0.9 * envL) * (0.8 + 0.4 * a_thinFilm(NdV, 420.0, 1.33));
    // 継ぎ目は暗い線ではなく明るい銀 (膜の端で光が回り込む)
    vec3 seam = lit + vec3(0.35, 0.36, 0.38) * (1.0 - border);
    vec3 struct3 = mix(seam, mix(lit * 0.9 + film * 0.25, film, 0.6), border);
    // 開放中は全面、その後は縁だけ (虹の面積 8% ルール)
    float area = mix(pow(1.0 - NdV, 3.5), 1.0, uSat);
    col = mix(col, struct3, uPrism * area);
  }

  // 5) 白光球
  vec3 rimTf = a_thinFilm(NdV, 420.0 + 120.0 * sin(uTime * 0.5), 1.4);
  float breath = 0.5 + 0.5 * sin(uTime * 1.6);
  vec3 whiteC = vec3(0.50 + 0.36 * pow(NdV, 1.5) + 0.07 * breath) * mix(0.85, 1.0, hl) * vec3(1.0, 1.0, 1.015);
  whiteC = mix(whiteC, whiteC * rimTf * 1.8, pow(1.0 - NdV, 3.0) * 0.4);
  col = mix(col, whiteC, uWhite);

  // 6) 瞳 (ビュー空間)
  if (uEye > 0.001) {
    vec2 e = vViewN.xy * 0.98;
    float open = mix(0.0, 0.52, uEyeOpen);
    float curve = 1.0 - (e.x * e.x) / 0.6;
    float lidY = open * curve;
    float inside = step(abs(e.x), 0.77);
    // 閉じた瞳 = 液体金属の継ぎ目 (暗い溝 + 上縁の細いハイライト)
    float seamY = -0.035 * curve;
    float groove = smoothstep(0.03, 0.004, abs(e.y - seamY)) * inside * smoothstep(0.77, 0.55, abs(e.x));
    float lip = smoothstep(0.01, 0.0, abs(e.y - seamY - 0.022)) * inside * smoothstep(0.77, 0.5, abs(e.x));
    vec3 eyeCol = col;
    eyeCol = mix(eyeCol, vec3(0.035, 0.038, 0.05), groove * (1.0 - uEyeOpen));
    eyeCol = mix(eyeCol, vec3(3.0), lip * 0.6 * (1.0 - uEyeOpen));
    // 開眼
    float lidMask = smoothstep(0.01, -0.01, abs(e.y - seamY * (1.0 - uEyeOpen)) - lidY) * inside;
    float r = length(e);
    vec3 sclera = vec3(0.86, 0.87, 0.9) * (0.85 + 0.15 * hl);
    float iris = smoothstep(0.44, 0.425, r);
    // 虹彩 = Newton リング (膜厚 d = k r²)
    vec3 newton = a_thinFilm(1.0, 7000.0 * r * r + 240.0 + 40.0 * sin(uTime * 0.7), 1.33);
    // 基調はシアン ↔ ブルーの間をゆっくり漂う
    vec3 irisBase = mix(mix(a_spectrum(0.5), a_spectrum(0.66), 0.5 + 0.5 * sin(uTime * 0.4)), vec3(0.45, 0.5, 0.58), 0.35);
    vec3 irisCol = irisBase * 0.22 + irisBase * newton * 0.75;
    irisCol *= 1.0 - 0.65 * smoothstep(0.33, 0.43, r);   // limbal ring
    float pupR = 0.16 * (1.0 + 0.05 * sin(uTime * 0.9));
    float pupil = smoothstep(pupR + 0.008, pupR - 0.004, r);
    vec3 blackPupil = vec3(0.0042, 0.0048, 0.006) + a_env(R, 0.0) * 0.01;  // 瞳孔 = Ag-0
    vec3 open3 = mix(sclera, irisCol, iris);
    open3 = mix(open3, blackPupil, pupil);
    // キャッチライトはドア形の矩形
    vec2 cl = e - vec2(-0.075, 0.075);   // 瞳孔の左上、縦長 1:2 のドア
    float door = smoothstep(0.005, 0.0, max(abs(cl.x) - 0.024, abs(cl.y) - 0.048));
    open3 = mix(open3, vec3(2.0), door);
    eyeCol = mix(eyeCol, open3, lidMask * smoothstep(0.0, 0.2, uEyeOpen));
    col = mix(col, eyeCol, uEye);
  }

  // 7) 十字: 映り込みの強調 (縦 = 純白 / 横 = 純黒)
  if (uCross > 0.001) {
    // 十字は描かない。白光が退き、鏡面に映る黒い地平線 (横) と縦の白 (env) が見えてくる
    vec2 c = vViewN.xy;
    col = mix(col, mirror, uCross * 0.85);
    col = mix(col, vec3(2.4), smoothstep(0.06, 0.0, length(c)) * uCross);
  }

  // P2: 50% ライン = 小さく高密度のブラッククローム
  col = mix(col, blackCr, uObsidian);

  // 輪郭の薄膜 (縁にだけ色が出る)
  vec3 rimFilm = a_thinFilm(NdV, 450.0 + 170.0 * sin(uTime * 0.3 + vObjN.y * 3.0), 1.4);
  col = mix(col, col * rimFilm * 1.6, pow(1.0 - NdV, 2.0) * 0.35 * (1.0 - uWhite) * (1.0 - uGrey * 0.8));

  gl_FragColor = vec4(max(col, 0.0), uAlpha);
}`;

export function createSphere() {
  const uniforms = {
    uTime: U.uTime, uEnvRainbow: U.uEnvRainbow, uEnvBright: U.uEnvBright, uStrip: U.uStrip, uHorizon: U.uHorizon, uKey: U.uKey, uRimL: U.uRimL, uSignDir: U.uSignDir, uSignCol: U.uSignCol,
    uCamPos: { value: new THREE.Vector3() },
    uAlpha: { value: 1 },
    uLiquid: { value: 0.35 }, uBang: { value: 0 }, uSpin: { value: 0 }, uSat: { value: 0 },
    uTaichi: { value: 0 }, uGrey: { value: 0 }, uLeak: { value: 0 }, uPrism: { value: 0 },
    uTaiRot: { value: 0 }, uObsidian: { value: 0 }, uWhite: { value: 0 }, uEye: { value: 0 }, uEyeOpen: { value: 0 }, uCross: { value: 0 },
  };
  const geo = new THREE.IcosahedronGeometry(1, 72);
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'TheOne';
  mesh.onBeforeRender = (r, s, cam) => { uniforms.uCamPos.value.setFromMatrixPosition(cam.matrixWorld); };
  mesh.userData.u = uniforms;
  return mesh;
}
