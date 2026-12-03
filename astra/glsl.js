// astra/glsl.js — 全フェーズ共通の GLSL ライブラリ
// 方針: テクスチャ画像ゼロ。シルバーが映す「宇宙」も虹も、すべて手続き生成。
// 「混ぜる」原理: 色の合成は mix() / OKLab 補間。加算で重ねない。

export const NOISE = /* glsl */`
vec3 a_hash3(vec3 p){
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.xxy + p.yzz) * p.zyx);
}
float a_hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float a_noise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x);
  f = f*f*(3.0-2.0*f);
  float n000 = a_hash3(i).x, n100 = a_hash3(i+vec3(1,0,0)).x;
  float n010 = a_hash3(i+vec3(0,1,0)).x, n110 = a_hash3(i+vec3(1,1,0)).x;
  float n001 = a_hash3(i+vec3(0,0,1)).x, n101 = a_hash3(i+vec3(1,0,1)).x;
  float n011 = a_hash3(i+vec3(0,1,1)).x, n111 = a_hash3(i+vec3(1,1,1)).x;
  return mix(mix(mix(n000,n100,f.x), mix(n010,n110,f.x), f.y),
             mix(mix(n001,n101,f.x), mix(n011,n111,f.x), f.y), f.z);
}
float a_fbm(vec3 p){
  float s = 0.0, a = 0.5;
  for(int i=0;i<5;i++){ s += a * a_noise(p); p = p*2.03 + 1.7; a *= 0.5; }
  return s;
}
`;

// ── 分光: 波長 (nm) → 線形 RGB。CIE 近似 (Wyman 2013 の多ローブ近似を簡略化)
export const SPECTRUM = /* glsl */`
vec3 a_wavelengthToRGB(float wl){
  float t1 = (wl-442.0)*((wl<442.0)?0.0624:0.0374);
  float t2 = (wl-599.8)*((wl<599.8)?0.0264:0.0323);
  float t3 = (wl-501.1)*((wl<501.1)?0.0490:0.0382);
  float x = 0.362*exp(-0.5*t1*t1) + 1.056*exp(-0.5*t2*t2) - 0.065*exp(-0.5*t3*t3);
  float u1 = (wl-568.8)*((wl<568.8)?0.0213:0.0247);
  float u2 = (wl-530.9)*((wl<530.9)?0.0613:0.0322);
  float y = 0.821*exp(-0.5*u1*u1) + 0.286*exp(-0.5*u2*u2);
  float v1 = (wl-437.0)*((wl<437.0)?0.0845:0.0278);
  float v2 = (wl-459.0)*((wl<459.0)?0.0385:0.0725);
  float z = 1.217*exp(-0.5*v1*v1) + 0.681*exp(-0.5*v2*v2);
  vec3 rgb = mat3(3.2406,-0.9689,0.0557, -1.5372,1.8758,-0.2040, -0.4986,0.0415,1.0570) * vec3(x,y,z);
  return max(rgb, 0.0);
}
// 0..1 の位相 → 柔らかい虹 (RGBCMY を含む連続スペクトル、彩度は抑えめ)
vec3 a_rainbow(float t){
  vec3 c = 0.5 + 0.5*cos(6.28318*(t + vec3(0.0, 0.333, 0.667)));
  return c*c*(3.0-2.0*c);
}
`;

// ── 薄膜干渉 (シャボン/オイル/チタン陽極酸化の虹)
// d: 膜厚 nm, n: 屈折率, cosT: 視線と法線の cos
export const THINFILM = /* glsl */`
vec3 a_thinFilm(float cosT, float d, float n){
  float sinT2 = (1.0 - cosT*cosT) / (n*n);
  float cosTf = sqrt(max(1.0 - sinT2, 0.0));
  float opd = 2.0 * n * d * cosTf;           // 光路差
  vec3 col = vec3(0.0);
  // 6 波長で積分 (R,Y,G,C,B,V)
  for(int i=0;i<6;i++){
    float wl = 410.0 + float(i) * 55.0;
    float phase = 6.28318 * opd / wl;
    float I = 0.5 + 0.5*cos(phase);
    col += a_wavelengthToRGB(wl) * I;
  }
  return col / 2.2;
}
`;

// ── OKLab 混色 (知覚均等の「混ぜる」)
export const OKLAB = /* glsl */`
vec3 a_toOklab(vec3 c){
  vec3 lms = mat3(0.4122214708,0.2119034982,0.0883024619, 0.5363325363,0.6806995451,0.2817188376, 0.0514459929,0.1073969566,0.6299787005) * c;
  lms = pow(max(lms,0.0), vec3(1.0/3.0));
  return mat3(0.2104542553,1.9779984951,0.0259040371, 0.7936177850,-2.4285922050,0.7827717662, -0.0040720468,0.4505937099,-0.8086757660) * lms;
}
vec3 a_fromOklab(vec3 c){
  vec3 lms = mat3(1.0,1.0,1.0, 0.3963377774,-0.1055613458,-0.0894841775, 0.2158037573,-0.0638541728,-1.2914855480) * c;
  lms = lms*lms*lms;
  return mat3(4.0767416621,-1.2684380046,-0.0041960863, -3.3077115913,2.6097574011,-0.7034186147, 0.2309699292,-0.3413193965,1.7076147010) * lms;
}
vec3 a_mixOk(vec3 a, vec3 b, float t){ return max(a_fromOklab(mix(a_toOklab(a), a_toOklab(b), t)), 0.0); }
`;

// ── 6 点スペクトル (アストラ案: 等明度寄り・彩度 65%、OKLab で補間)
// 表示層の虹はすべてこれ。t は 0..1 で R→Y→G→C→B→M→R を一周。
export const SPECTRUM6 = /* glsl */`
vec3 a_spectrum(float t){
  vec3 P[6];
  P[0]=vec3(0.855,0.1441,0.1221); P[1]=vec3(0.8714,0.7605,0.1946); P[2]=vec3(0.159,0.7231,0.2918);
  P[3]=vec3(0.1441,0.7157,0.7605); P[4]=vec3(0.1022,0.2159,0.855); P[5]=vec3(0.7605,0.1714,0.6308);
  t = fract(t) * 6.0;
  int i = int(floor(t)); float f = fract(t);
  f = f*f*(3.0-2.0*f);
  vec3 a = P[0], b = P[1];
  for (int k=0;k<6;k++){ if(k==i){ a = P[k]; b = P[k==5?0:k+1]; } }
  return a_mixOk(a, b, f);
}
`;

// ── 手続き環境: シルバーが映す宇宙 (品質の 8 割はここ)
// 主光源は 1 灯 (キー・ソフトボックス)。黒い地平線 + 縦の白ストリップ = クロームに最初から映っている十字。
// 虹は 42° の虹弧として、光軸の反対側にだけ現れる。blur (rad) は smoothstep の幅で roughness を擬似表現。
export const ENV = /* glsl */`
uniform float uEnvRainbow;   // = uSpectrum: 虹弧の強さ (P1 の進行で 0→1)
uniform float uEnvBright;
uniform float uStrip;        // 縦の白ストリップ (十字の縦軸) の強さ
uniform float uHorizon;      // 黒い地平線の深さ
uniform float uKey;          // キーライトの点灯 (P0 の暗室では 0 から)
uniform float uRimL;         // リム帯の強さ (陰陽の間は弱める: 顔に見える問題)
uniform vec3 uSignDir;       // P0: 緑の誘導灯の方向
uniform vec3 uSignCol;       // P0: 誘導灯の色×強度 (0 で無効)
const vec3 KEY_DIR = vec3(-0.4300, 0.5736, 0.6970); // 仰角 35°、左上手前
vec3 a_env(vec3 d, float blur){
  d = normalize(d);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float az = atan(d.x, d.z);              // 0 = カメラ側 (+z)
  // 地: Void → Deep
  vec3 col = mix(vec3(0.0015,0.0018,0.003), vec3(0.0050,0.0058,0.0100), smoothstep(-0.4, 0.8, d.y));
  // 星雲 (藍紫 + 深い青緑、面積は控えめ)
  float n1 = a_noise(d*2.6 + 3.1) * 0.6 + a_noise(d*5.3) * 0.4;
  col = mix(col, vec3(0.026,0.022,0.066), smoothstep(0.48, 0.82, n1) * 0.9);
  col = mix(col, vec3(0.012,0.044,0.055), smoothstep(0.62, 0.9, a_noise(d*3.3 - 7.0)) * 0.6);
  // スタジオドーム (反射にだけ映る。背景には出ない): 銀を「銀」に見せる中間調
  col = mix(col, vec3(0.16, 0.165, 0.18), smoothstep(-0.05, 0.85, d.y) * 0.9 * uKey);
  col = mix(col, vec3(0.035, 0.036, 0.04), smoothstep(-0.05, -0.5, d.y) * uKey);
  // 撮影者側のバウンス板 (カメラ背後・ごく弱い): 鏡の中心が黒い穴に見えないように
  float front = smoothstep(0.75, 0.0, acos(clamp(d.z, -1.0, 1.0)));
  col = mix(col, vec3(0.075, 0.077, 0.083), front * 0.8 * uKey);
  float b = blur + 0.035;
  // キー・ソフトボックス: 仰角 35° 中心 / 高さ 18° / 方位幅 120°
  float keyAz = atan(KEY_DIR.x, KEY_DIR.z);
  float dAz = abs(mod(az - keyAz + 3.14159, 6.28318) - 3.14159);
  float key = smoothstep(0.125 + b, 0.125 - b*0.5, abs(el - 0.611)) * smoothstep(0.62 + b, 0.62 - b, dAz);
  // 十字 (縦ストリップ) が立つほどキーの矩形は消える: 映るのは縦の白と横の黒だけ
  col = mix(col, vec3(4.0, 4.0, 4.1), key * uKey * (1.0 - clamp(uStrip / 3.0, 0.0, 1.0)));
  // リム帯: 反対側・仰角 -20° / 高さ 4°、わずかにラベンダー
  float rimAz = abs(mod(az - keyAz, 6.28318) - 3.14159);
  float rim = smoothstep(0.035 + b, 0.035 - b*0.5, abs(el + 0.349)) * smoothstep(1.2 + b, 0.9, rimAz);
  col = mix(col, vec3(0.6939,0.5776,0.7454) * 3.0 * uRimL, rim * uKey * min(uRimL * 2.0, 1.0));
  // 誘導灯 (横長の矩形光)
  if (dot(uSignCol, uSignCol) > 0.0) {
    vec3 sd = normalize(uSignDir);
    vec3 sx = normalize(cross(vec3(0.0,1.0,0.0), sd)); vec3 sy = cross(sd, sx);
    float sz = dot(d, sd);
    vec2 sp = vec2(dot(d, sx), dot(d, sy)) / max(sz, 1e-3);
    float rect = step(0.0, sz) * smoothstep(0.02 + b, 0.0, max(abs(sp.x) - 0.16, abs(sp.y) - 0.12));
    col = mix(col, uSignCol, rect);
  }
  // 縦の白ストリップ (カメラ背後): 球の中心に縦のハイライトを落とす
  float strip = smoothstep(0.05 + b, 0.02 - b*0.3, abs(az)) * smoothstep(-1.2, -0.3, el) * smoothstep(1.4, 0.9, el);
  col = mix(col, vec3(3.2), strip * uStrip);
  // 黒い地平線 (仰角 0±6°): クロームらしさの正体 = 十字の横軸
  float hw = 0.105 / max(uHorizon, 1.0);
  float hz = smoothstep(hw + b, hw * 0.65 - b*0.3, abs(el));
  col = mix(col, vec3(0.0), hz * min(uHorizon, 1.0) * (1.0 - strip * min(uStrip, 1.0) * 0.9));
  // 42° 虹弧: 光軸の反対方向 (反太陽点) を中心とする円錐
  float ang = acos(clamp(dot(d, -KEY_DIR), -1.0, 1.0));
  float arc = smoothstep(0.035 + b, 0.0, abs(ang - 0.7069));
  vec3 bow = a_spectrum((ang - 0.6807) / 0.0524 * 0.75 + 0.02);
  col = mix(col, bow * 1.2, arc * uEnvRainbow);
  return col * uEnvBright;
}
`;

export const ALL = NOISE + SPECTRUM + THINFILM + OKLAB + SPECTRUM6 + ENV;
