// astra/sound.js — Tingle Engine (../inryoku-tingle.js) を astra の絵コンテに載せる「質感・空間」の層。
// 音の実体はエンジン側。このファイルは「いつ・どこで・何を鳴らすか」(キューシート) だけ。
//
// 役割分担 (二重に鳴らさない):
//   audio.js = 音程のある層 (110Hz ドローン / 倍音 / ベル / 低い一打 / P0 ハム / P2 の 2 音)
//   sound.js = 粒・紙・ガラス・銀の霞・タップ・間 = 質感と空間 (エンジンの 110Hz の芯は使わない)
//
// キューシート (P1 は director.t 秒。KF は phases.js):
//   P0  誘導灯クリック ……… 乾いた「カチッ」1 つ
//   P1  0–8    二元 ………… 左 = 紙 / CMY (乾いた紙のパチパチ) ・ 右 = Void / RGB (ガラスの粒)
//       8–11   衝突へ ……… 左右が中央へ寄り、密になる
//       11–13  誕生 ………… 散った粒が中心へ吸い寄せられて静まる
//       18–20.5 曇る ……… 粒がマットになる (こもる・残響なし) = 現実 50%
//       20.5–22.5 S 字の漏れ … 細い 1 本の音が S 字に左右を渡りながら RGBCMY を上っていく。粒は明るく密に
//       22.5–22.85 間 ……… 完全な無音。右耳のすぐ横で 1 回だけ叩く (22.68)
//       22.85  開花 ………… RGBCMY が色相環の位置で爆ぜる (0.35s) → 減衰 (1.2s) → 柔らかい尾
//       24.2–27.2 螺旋落下 … 色の粒が頭の周りを速く回りながら内へ落ち、音高も落ちていく
//       29.5   白 …………… すべてが 1 つの白いささやきに溶けて、細くなって消える
//       31     開眼 ………… Newton リング: 小さなガラスの鐘が中心 → 外へ同心円に灯る
//       32.8   十字 ………… 低い純音 (地平線 = 横) と高い澄んだ音 (縦の白) が出会い、高い方は上へ抜けて聞こえなくなる
//   P2  左 inRYOKU = 暗く密で締まった粒 / 右 inryoku = 細く広い銀の霞 / 中央 (ピクト) は静か
//   P3  (旧) 銀の星屑 (静かな常時音) + 入った合図 (左タップ → 右タップ → 銀のきらめき)
//       ↓ 2026-12: P3 を音の本拠地に。スマホのスピーカーではっきり聞こえる高さ (1.5〜6kHz) に置く
//   P3  色が灯る ………… 散った銀の粒が i のいる所へ集まり (1.5s)、RGBCMY の和音がやわらかく灯る → 輪の床へ落ち着く
//                        (スマホは最初のタップで音が出せるようになるので、その瞬間に鳴らす)
//       輪の床 (o) ……… RGBCMY の静かな和音が鳴り続ける。傾き / ポインタ = 輪の回転 → 左右の位置と明るさ
//                        スクロール (視点の転換) → 和音の色が RGB → CMY へ移り、ヒーローと一緒に遠のく (消えはしない)
//       スクロール ……… 速さ = 銀の粒の密度。止まれば無音
//       商品カード ……… タップ / hover = 虹のヘアライン (RGBCMY を 0.4s で左 → 右へ)
//       モーダル ………… 開く = 銀の輪の音 / 閉じる = 短く下がる / サイズ = RGBCMY の色のついた 1 打 (サイズごとに違う色)
//       カートに入れる … 銀の鐘 2 つ / カートの引き出し = 短いひと撫で
//
// 時計合わせ (遅い端末でもずれない):
//   フレームレートを仮定しない。毎フレーム (director.update の直後に tick()) で
//     audioTime ≈ ctx.currentTime + (keyframe − director.t) / rate − 出力レイテンシ
//     rate = d(director.t) / d(ctx.currentTime) を直近 約 3 フレーム (0.15〜0.3s) でならした値
//   を作り直す。点のキューは約 0.15s 前 (遅い端末では「次のフレームでは間に合わない」直前) にこの式で予約する。
//   連続する層 (密度・音色・雲の半径など) はすべて director.t の関数で、エンジンが 50ms ごとに読み直す。
//   director が止まる / 飛ぶ (タブ非表示・SKIP・フェーズ切替) と、鳴っている物と予約を消して組み直す
//   (過ぎたキューは鳴らさない = 遅れて鳴らない・二度鳴らない)。
//
// ルール:
//   - AudioContext は最初の pointerdown / keydown / click / touchend の中で作る (自動再生ポリシー)
//   - prefers-reduced-motion: reduce なら無音
//   - 既定の出力は 'speakers' (スマホのスピーカー想定)。'headphones' は HRTF で頭の周りに定位
//
// 後から切り替える用: window.__inryokuSound = { setOutput(mode), mute(bool), engine, output, phase, sync }

import { createTingle, RGBCMY } from '../inryoku-tingle.js';
import { KF } from './phases.js';
import { seg, smooth, lerp, easeOutExpo, easeInOutCubic, easeInExpo } from './core.js';

const GAIN = { P0: 0.9, P1: 0.9, P2: 0.85, P3: 0.9 };
const LEAD = 0.15; // 点のキューを何秒前に予約するか (遅い端末では「次のフレームでは間に合わない」ぎりぎりまで待つ)
const XFADE = 0.8; // フェーズ切替のクロスフェード (秒)
const WHEEL_UP = ['R', 'G', 'B', 'C', 'M', 'Y']; // 音高の低い順 (C4 E4 G4 A4 B4 D5)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);

export const TAP_T = KF.leakEnd + 0.18; // 無音の中の右耳タップ (22.68)
const LEAK_N = 12; // S 字の漏れの段数 (RGBCMY × 2 オクターブ)
const LEAK_STEP = (KF.leakEnd - KF.greyEnd) / LEAK_N;
// 開花の包絡: 爆ぜる 0.35s + 減衰 1.2s (phases.js の uSat と同じ) → 柔らかい尾 1.9s (螺旋落下が引き継ぐ)
const BLOOM = { burst: 0.35, decay: KF.release - KF.bang, tail: 1.9, peak: 1.6, floor: 0.08, grainEnd: 0.35, densEnd: 12 };
// スピーカー版は出力段のコンプレッサーが音量差を約 1/3 に縮めるので、減衰を深く取って「爆ぜる → 減衰」を残す
const BLOOM_SPK = { floor: 0.03, grainEnd: 0.15, densEnd: 6 };

// ═══════════════════════════════════════════════════════════════
// 譜面。m = { dir(t): ctx 秒 → director 秒 (止まっていれば NaN), rate(): 進行の速さ }
// 返り値 { cues: [{ name, k, fire(at, rate) }] }。ライブと OfflineAudioContext の書き出しで同じものを使う。
// ═══════════════════════════════════════════════════════════════
export function scoreP1(eng, m, t0) {
  const fin = (t) => clamp((t - t0) / 0.6, 0, 1); // 途中から鳴らし始めても 0.6s で入る
  // 進行が止まっていたら: 量 (密度・音量) は 0、位置や音色は最後の値のまま
  const Q = (f) => (t) => { const d = m.dir(t); return d === d ? f(d) * fin(t) : 0; };
  const H = (f) => { let last = f(0); return (t) => { const d = m.dir(t); if (d === d) last = f(d); return last; }; };
  const hp = eng.output === 'headphones' ? 1.6 : 1; // ヘッドホンは粒が小さく出るぶん (glue + makeup が無い) 持ち上げる
  const cues = [];
  const cue = (name, k, fire) => cues.push({ name, k, fire });

  // 「間」: [leakEnd, bang) は粒を 1 つも置かない。直前の粒は間に食い込まない長さに詰める
  eng.quiet((t) => {
    const d = m.dir(t);
    if (!(d === d) || d >= KF.bang) return Infinity;
    return d < KF.leakEnd ? (KF.leakEnd - d) / m.rate() : 0;
  });

  // ── 0–11: 二元。左 = 紙 (乾いた・低め・残響なし) / 右 = ガラス (高め・短く鳴る)。衝突へ向けて中央に寄る ──
  const duoEnv = (d) => smooth(0.05, 0.9, d) * (1 - smooth(KF.collide - 0.3, KF.collide - 0.1, d));
  const pull = (d) => easeInExpo(seg(d, KF.duoEnd, KF.collide)); // phases.js の uCollide と同じ
  const duoDur = Math.max(0.1, (KF.collide - m.dir(t0)) / m.rate() + 0.5);
  if (m.dir(t0) < KF.collide) {
    eng.stream({
      at: t0, dur: duoDur, timbre: 'paper',
      density: Q((d) => (8 + 2.5 * Math.sin(d * 1.3) + 14 * pull(d)) * duoEnv(d)),
      amp: 0.44 * hp, az: H((d) => -78 * (1 - pull(d))), spread: 10, voices: 2, dist: 0.3, wet: 0, even: 0.4,
    });
    eng.stream({
      at: t0, dur: duoDur, timbre: 'glass',
      density: Q((d) => (5.5 + 2 * Math.sin(d * 0.9 + 1) + 10 * pull(d)) * duoEnv(d)),
      amp: 0.3 * hp, az: H((d) => 78 * (1 - pull(d))), spread: 12, voices: 2, dist: 0.45, wet: 0.2, even: 0.4,
    });
  }

  // ── 11–: 粒子雲 (頭の周りを回る 8 点)。半径・回転・音色・密度がすべて進行の関数 ──
  const uIn = (d) => seg(d, KF.ingest, KF.ingestEnd); // 螺旋落下の進み
  const density = (d) => {
    if (d < KF.collide) return 0;
    if (d < KF.born) return 60 * Math.exp(-(d - KF.collide) * 2.6) + 0.7; // 散って → ほぼ無音へ
    if (d < KF.readEnd) return lerp(1.2, 7, seg(d, KF.born, KF.readEnd));
    if (d < KF.greyEnd) return lerp(7, 9, seg(d, KF.readEnd, KF.greyEnd));
    if (d < KF.leakEnd) return 9 + 34 * Math.pow(seg(d, KF.greyEnd, KF.leakEnd), 2);
    if (d < KF.ingest) return 0; // 間 → 開花 (開花の粒は frisson が出す)
    if (d < KF.ingestEnd) { const u = uIn(d); return lerp(10, 38, smooth(0, 0.6, u)) * (1 - smooth(0.8, 1, u)) + 1.5; }
    return 1.5 * (1 - seg(d, KF.ingestEnd, KF.white - 0.6));
  };
  const timbre = (d) => {
    if (d < KF.born) return { a: 'paper', b: 'glass', mix: 0.5 };
    if (d < KF.readEnd) return 'grey';
    if (d < KF.greyEnd) return { a: 'grey', b: 'matte', mix: smooth(KF.readEnd, KF.readEnd + 0.8, d) }; // 曇る
    if (d < KF.leakEnd) return { a: 'matte', b: 'glass', mix: 0.1 + 0.75 * seg(d, KF.greyEnd, KF.leakEnd) }; // 磨かれる
    if (d < KF.ingestEnd) return 'color';
    return 'silver';
  };
  const amp = (d) => {
    if (d < KF.born) return hp * lerp(0.5, 0.36, seg(d, KF.collide, KF.born));
    if (d < KF.readEnd) return hp * 0.3;
    if (d < KF.greyEnd) return hp * lerp(0.3, 0.34, seg(d, KF.readEnd, KF.greyEnd)); // マットな粒は丸いぶん少し持ち上げる
    if (d < KF.leakEnd) return lerp(0.34 * hp, 0.54, seg(d, KF.greyEnd, KF.leakEnd));
    if (d < KF.ingestEnd) return hp * lerp(0.22, 0.34, smooth(0, 0.6, uIn(d))) * (1 - 0.5 * smooth(0.75, 1, uIn(d))); // 落ちるほど強く、最後は消える
    return 0.3;
  };
  const pitch = (d) => {
    if (d < KF.greyEnd) return 1;
    if (d < KF.leakEnd) return 1 + 0.35 * seg(d, KF.greyEnd, KF.leakEnd); // 明るくなる
    if (d < KF.ingest) return 1;
    return Math.pow(2, -2 * Math.pow(uIn(d), 1.15)); // 落ちていく (2 オクターブ)
  };
  const sparkle = (d) => (d < KF.greyEnd ? 0.05 * (d < KF.readEnd ? 1 : 1 - seg(d, KF.readEnd, KF.readEnd + 0.8)) : d < KF.leakEnd ? lerp(0.03, 0.3, seg(d, KF.greyEnd, KF.leakEnd)) : 0);
  eng.cloudFn({
    radius: H((d) => {
      if (d < KF.collide) return 1.7;
      if (d < KF.born) return lerp(1.7, 0.14, easeOutExpo(seg(d, KF.collide, KF.collide + 1.1))); // 速く縮む
      if (d < KF.readEnd) return lerp(0.14, 0.45, seg(d, KF.born, KF.readEnd));
      if (d < KF.greyEnd) return lerp(0.45, 0.35, seg(d, KF.readEnd, KF.greyEnd));
      if (d < KF.leakEnd) return lerp(0.35, 0.13, Math.pow(seg(d, KF.greyEnd, KF.leakEnd), 1.5));
      if (d < KF.bang) return 0.1;
      if (d < KF.ingest) return lerp(0.1, 2.6, easeOutCubic(seg(d, KF.bang, KF.bang + 1.0))); // 内 → 外へ弾ける
      if (d < KF.ingestEnd) return 0.1 + 2.5 * Math.pow(1 - uIn(d), 1.4); // 外 → 中心へ落ちる (phases.js の螺旋と同じ指数)
      return lerp(0.1, 0.5, seg(d, KF.ingestEnd, KF.white));
    }),
    spin: H((d) => {
      if (d < KF.collide) return 0.9;
      if (d < KF.born) return lerp(0.9, 0.05, seg(d, KF.collide, KF.born));
      if (d < KF.greyEnd) return 0.05;
      if (d < KF.leakEnd) return lerp(0.05, 0.6, Math.pow(seg(d, KF.greyEnd, KF.leakEnd), 2));
      if (d < KF.ingest) return lerp(0.6, 0.3, seg(d, KF.bang, KF.ingest));
      if (d < KF.ingestEnd) return 0.3 + 2.3 * Math.pow(uIn(d), 2); // 速く、もっと速く
      return 0.08;
    }),
    wet: H((d) => {
      if (d < KF.born) return lerp(0.3, 0.08, seg(d, KF.collide, KF.born));
      if (d < KF.readEnd) return 0.1;
      if (d < KF.greyEnd) return 0.1 * (1 - smooth(KF.readEnd, KF.readEnd + 0.8, d)); // 曇る = 残響なし
      if (d < KF.leakEnd) return 0.28 * seg(d, KF.greyEnd, KF.leakEnd);
      if (d < KF.ingest) return 0.3;
      if (d < KF.ingestEnd) return lerp(0.35, 0.05, uIn(d));
      return 0.2;
    }),
  });
  eng.stream({ at: t0, dur: 3600, density: Q(density), amp: H(amp), timbre: (t) => timbre(m.dir(t) || 0), pitch: H(pitch), sparkle: H(sparkle), even: 0.5 });

  // ── 点のキュー ──
  // 衝突: 散る瞬間の粒の束
  cue('collide', KF.collide, (at, rate) => {
    const s = 1 / rate;
    eng.stream({ at, dur: 0.3 * s, density: [[0, 190], [0.3 * s, 40]], amp: [[0, 0.52 * hp], [0.3 * s, 0.4 * hp]], timbre: { a: 'paper', b: 'glass', mix: 0.5 } });
  });
  // S 字の漏れ: 1 本の細い音が S 字を描いて左右を渡り、RGBCMY を 2 オクターブ上っていく
  const sAz = (u) => -85 * Math.sin(2 * Math.PI * u) + 45 * Math.cos(Math.PI * u); // 右上 → 左 → 中央 → 右 → 左下
  for (let i = 0; i < LEAK_N; i++) {
    cue('leak' + i, KF.greyEnd + i * LEAK_STEP, (at, rate) => {
      const s = 1 / rate;
      const last = i === LEAK_N - 1;
      const dur = (last ? LEAK_STEP - 0.014 : LEAK_STEP + 0.05) * s; // 最後の段は「間」の手前で切る
      const u0 = i / LEAK_N;
      const u1 = (i + 1) / LEAK_N;
      eng.tone({
        at, dur,
        freq: RGBCMY[WHEEL_UP[i % 6]] * (i < 6 ? 2 : 4),
        amp: lerp(0.026, 0.06, u0), attack: 0.018 * s, release: (last ? 0.03 : 0.07) * s,
        az: [[0, sAz(u0)], [dur, sAz(u1)]], el: lerp(22, -18, u0), dist: lerp(0.3, 0.14, u0),
        wet: 0.26, partials: [[1, 1], [2, 0.22], [3, 0.07]], shimmer: 4,
      });
    });
  }
  // 間: 粒も持続音も残響も切る → 無音の中、右耳のすぐ横で 1 回だけ叩く = 「ずっといた自分に気づく」
  // 開花 (101%) は「間」に入る時に先に組んでおく (発振器とボイスを無音で回す)。101% の時は包絡を予約するだけなので軽く、
  // 鳴り始める直前まで毎フレーム時刻を直せる (retime) = 重い場面でフレームが伸びても、開花が映像の 101% からずれない。
  // 低い一打は audio.js の breach が 1 つだけ鳴らす (body:false)。エンジンの 110Hz の芯は使わない (bed:false。ドローンは audio.js のもの)
  let bloom = null;
  const bloomShape = (rate) => {
    const s = 1 / rate;
    return { ...BLOOM, ...(eng.output === 'speakers' ? BLOOM_SPK : {}), burst: BLOOM.burst * s, decay: BLOOM.decay * s, tail: BLOOM.tail * s };
  };
  const bloomPrep = (at, rate) => eng.frisson({
    at, build: 0, silence: 0, approach: false, prepare: true, body: false, bed: false, life: 14 / rate,
    amp: eng.output === 'headphones' ? 1.4 : 1, // ヘッドホンは持ち上げ (glue + makeup が無い)
  });
  cue('hush', KF.leakEnd, (at, rate) => { eng.hush({ at }); if (!bloom) bloom = bloomPrep(at, rate); });
  cue('tap', TAP_T, (at) => eng.tap({ at, az: 95, el: 5, dist: 0.1, color: 'C', amp: 0.9 }));
  // final = false の間は音程の包絡だけ予約し直す (軽い)。色の粒 (数が多い) は時刻が決まった最後の 1 回で置く。
  // 実測: 粒を早くから置くと、その処理で直前のフレームが伸び、開花が 50〜90ms 早くなる (遅い端末)
  // late = もう鳴り始めている (包絡には触らず、色の粒だけ置く)
  const bang = (at, rate, final = true, late = false) => { if (!bloom) bloom = bloomPrep(at - 0.03, rate); bloom.fire(at, bloomShape(rate), { grains: final, tones: !late }); };
  cue('bang', KF.bang, bang);
  cues[cues.length - 1].retime = bang;
  // 螺旋落下の入り: 色の粒がひとかたまり落ち始める (以後は粒子雲の流れが回りながら落ちる)
  cue('ingest', KF.ingest, (at, rate) => {
    const s = 1 / rate;
    eng.stream({ at, dur: 0.35 * s, density: [[0, 45], [0.35 * s, 12]], amp: [[0, 0.3 * hp], [0.35 * s, 0.24 * hp]], timbre: 'color' });
  });
  // 白: RGB を混ぜると白。広い帯域の静かなささやきが中央に立ち、細くなって消える
  cue('white', KF.white, (at, rate) => eng.whisper({ at, dur: 2.3 / rate, attack: 0.8 / rate, amp: 1 }));
  // 開眼: Newton リングの虹彩。中心が先、外の輪ほど遅く・遠く・高く・間隔は詰まる
  [0, 0.2, 0.38, 0.54, 0.68, 0.8].forEach((off, i) => {
    cue('eye' + i, KF.eyeOpen + off, (at) => {
      const o = { at, color: WHEEL_UP[i], octave: 4, el: 4 + i * 3, dist: 0.25 + 0.2 * i, decay: 1.5 - 0.1 * i, wet: 0.22 + 0.05 * i };
      if (i === 0) eng.bell({ ...o, az: 0, amp: 0.5 });
      else for (const side of [-1, 1]) eng.bell({ ...o, az: side * 18 * i, amp: 0.32 - 0.03 * i });
    });
  });
  // 十字に気づく: 低い純音 (地平線 = 左右に横たわる) と高い澄んだ音 (縦の白 = 中央) が出会う。
  // 高い音は上へ滑って聞こえなくなり (縦の白が画面外へ)、低い音は消える
  cue('cross', KF.cross, (at, rate) => {
    const s = 1 / rate;
    const dur = 3.3 * s;
    for (const side of [-1, 1]) {
      eng.tone({ at, dur, freq: 220, amp: [[0.5 * s, 0.03], [1.5 * s, 0.03], [dur, 0]], az: side * 75, dist: 1.1, wet: 0.22, partials: [[1, 1], [2, 0.4], [3, 0.14]] });
    }
    eng.tone({
      at, dur,
      freq: [[0, 1760], [1.2 * s, 1760], [dur, 15000]],
      amp: [[0.45 * s, 0.024], [1.2 * s, 0.024], [1.9 * s, 0.012], [2.7 * s, 0.006], [dur, 0]],
      az: 0, el: [[0, 10], [1.2 * s, 18], [dur, 80]], dist: [[0, 0.6], [1.2 * s, 0.6], [dur, 2.4]], wet: 0.28, shimmer: 2,
    });
  });
  return { cues };
}

// P2: 左 inRYOKU = 暗く密で締まった粒 / 右 inryoku = 細く広い銀の霞。中央 (ラグランジュ点のピクト) は静か。
// get() = { lean: -1..1 (ピクトの寄り。audio.js の duoMix と同じ考え), leaving: 0..1 (遷移の進み) }
export function scoreP2(eng, m, t0, get = () => ({ lean: 0, leaving: 0 })) {
  const fin = (t) => clamp((t - t0) / 0.9, 0, 1);
  const k = (t) => { const d = m.dir(t); return d === d ? easeInOutCubic(seg(d, 0, 2.2)) * fin(t) : 0; };
  const out = () => (eng.output === 'headphones' ? 1.6 : 1) * (1 - 0.8 * clamp(get().leaving, 0, 1));
  eng.cloudFn(null);
  eng.stream({
    at: t0, timbre: 'dark', density: (t) => 26 * k(t), even: 0.3,
    amp: (t) => (0.24 + 0.2 * (1 - get().lean) / 2) * k(t) * out(),
    az: -72, spread: 8, voices: 2, dist: 0.28, wet: 0,
  });
  eng.stream({
    at: t0, timbre: 'silver', density: (t) => 13 * k(t), even: 0.5, pitch: (t) => 1 + 0.08 * Math.sin(t * 0.4),
    amp: (t) => (0.24 + 0.2 * (1 + get().lean) / 2) * k(t) * out(),
    az: 62, spread: 38, voices: 3, dist: 1.3, wet: 0.5,
  });
  return { cues: [] };
}

// P3: 色が灯る (入った合図) → 輪の床 (o) + 銀の星屑 + スクロールの粒。
// get(t) = { px, py: 輪の傾き (-1..1。ポインタ / 端末の傾き), sway: 輪のゆっくりした首振り (rad),
//            sy: スクロール量 (画面の高さ = 1), vel: スクロールの速さ (画面の高さ / 秒), hx: i の左右位置 (-1..1) }
// 返り値 { cues: [], update(t) }。update は 15Hz ほどで呼ぶ (ライブは tick、書き出しは先に全部呼ぶ)。
export const P3_REST = { px: 0, py: 0, sway: 0, sy: 0, vel: 0, hx: 0 };
const P3_ARRIVE = { gather: 1.5, bedIn: 1.2, bedFade: 2.6 }; // 粒が集まる時間 = 灯る時刻 / 床が入り始める時刻 / 床の立ち上がり
// export function scoreP3(eng, t0) { // 旧 (絵の状態を読まない・常時音は星屑だけ)
export function scoreP3(eng, t0, get = () => P3_REST, { arrive = true } = {}) {
  const HP = eng.output === 'headphones';
  const heroAz = (s) => clamp(s.hx * 34, -60, 60);
  const recede = (s) => 1 - 0.35 * smooth(0.3, 0.9, s.sy); // ヒーローが薄れる (phases.js の fade と同じ区間)。0 にはしない
  eng.cloudFn({ radius: () => 1.1, spin: () => 0.03, wet: () => 0.42 });
  // 銀の星屑 (遠く・まばら・残響多め)
  eng.stream({
    at: t0, timbre: { a: 'silver', b: 'glass', mix: 0.12 }, even: 0.5,
    density: (t) => 3.2 + 1.6 * Math.sin(t * 0.07) + 1.0 * Math.sin(t * 0.23),
    // amp: (t) => (eng.output === 'headphones' ? 0.6 : 0.27) * clamp((t - t0) / 1.2, 0, 1), // 旧 (スマホではほぼ聞こえなかった)
    amp: (t) => (HP ? 0.6 : 0.3) * clamp((t - t0) / 1.2, 0, 1), // ヘッドホンは持ち上げ
  });
  // 旧: 入った合図 (左耳 → 右耳 → 銀のきらめき)。「色が灯る」に置き換え
  // eng.tap({ at: t0 + 0.08, az: -95, color: 'C', amp: 0.8 });
  // eng.tap({ at: t0 + 0.38, az: 95, color: 'M', amp: 0.8 });
  // eng.shimmer({ at: t0 + 0.8, dur: 0.9, az: 0, spread: 85, amp: 1 });

  // ── 色が灯る: 散った銀の粒が i のいる所へ集まり、RGBCMY がやわらかく灯る (誕生ではなく「気づく」= 重い低音も長い溜めも無し) ──
  const s0 = get(t0);
  if (arrive) {
    const G = P3_ARRIVE.gather, az0 = heroAz(s0);
    eng.stream({
      at: t0 + 0.05, dur: G + 0.15, timbre: { a: 'silver', b: 'glass', mix: 0.35 }, even: 0.4,
      density: [[0, 14], [G * 0.6, 46], [G, 58], [G + 0.15, 6]],
      amp: [[0, (HP ? 0.44 : 0.26)], [G, (HP ? 0.6 : 0.46)], [G + 0.15, 0.2]],
      pitch: [[0, 0.82], [G, 1.15]],
      az: az0, spread: [[0, 85], [G, 5]], voices: 3, dist: [[0, 1.3], [G, 0.4]], wet: [[0, 0.5], [G, 0.15]],
    });
    const tb = t0 + G;
    WHEEL_UP.forEach((k, i) => {
      const dur = 2.3 - i * 0.07, a = (HP ? 0.018 : 0.03) * (1 - 0.06 * i);
      eng.tone({
        at: tb + i * 0.07, dur, freq: RGBCMY[k] * 4,
        amp: [[0.26, a], [0.8, a * 0.7], [dur, 0]],
        az: az0 + (i - 2.5) * 14, el: 6, dist: 0.5, wet: 0.3, partials: [[1, 1], [2, 0.3], [0.5, 0.22]], shimmer: 2,
      });
    });
    eng.bell({ at: tb + 0.42, freq: 2093, az: az0, el: 12, dist: 0.5, amp: HP ? 0.4 : 0.6, decay: 1.6, wet: 0.35 }); // 灯った 1 点 (C7 = R の 3 オクターブ上)
  }

  // ── 輪の床 (o) ──
  const bed = eng.pad({ at: t0, amp: 1 });
  const bedIn = arrive ? t0 + P3_ARRIVE.bedIn : t0;
  const update = (t) => {
    const s = get(t);
    bed.set(t, {
      az: clamp(heroAz(s) * recede(s) + (s.px * 0.45 + s.sway) * 80, -75, 75), // 輪の回転 (rad) をそのまま左右へ
      el: -s.py * 20,
      bright: clamp(0.45 - s.py * 0.4 + 0.25 * Math.min(1, s.vel / 2), 0, 1), // 上へ傾けると明るく
      color: 1 + s.sy * 1.6 + 0.35 * Math.sin(t * 0.045), // 止まっている時は RGB (C E G) の辺り → スクロールで CMY へ
      level: smooth(0, 1, (t - bedIn) / P3_ARRIVE.bedFade) * recede(s),
    });
  };
  update(t0);

  // ── スクロール: 速さ = 銀の粒の密度。止まれば 0。速いフリックでも密度と音量は頭打ち ──
  const sv = (t) => Math.min(1, get(t).vel / 2.5);
  const scroll = eng.stream({
    at: t0, timbre: 'silver', even: 0.6,
    density: (t) => { const v = sv(t); return v > 0.02 ? 44 * Math.pow(v, 0.8) : 0; },
    amp: (t) => (HP ? 0.4 : 0.26) + (HP ? 0.2 : 0.12) * sv(t),
    pitch: (t) => 0.92 + 0.26 * sv(t),
    az: 0, spread: 55, voices: 3, dist: 0.6, wet: 0.22,
  });
  scroll.la = 0.1; // スクロールへの反応を速く (先読みを短く)
  return { cues: [], update };
}

// P3 の単発の音 (ライブと書き出しで同じものを使う)。arg: size = 'S'|'M'|'L'|'XL'|'2XL'
const SIZE_COLOR = { S: 'R', M: 'G', L: 'B', XL: 'C', '2XL': 'M' };
export function p3Cue(eng, name, t, arg) {
  const k = eng.output === 'headphones' ? 0.6 : 1; // ヘッドホンは下げる (持続音が 3 倍に持ち上がる。P1 より大きくしない)
  if (name === 'modal') { // 銀の輪の音 (G6 + 完全五度上)
    eng.bell({ at: t, freq: 1568, az: -8, el: 8, dist: 0.5, amp: 1.5 * k, decay: 1.3, wet: 0.35 });
    eng.bell({ at: t + 0.05, freq: 2349.3, az: 12, el: 12, dist: 0.6, amp: 0.8 * k, decay: 1.1, wet: 0.4 });
  } else if (name === 'modalClose') { // 同じ 2 音を短く下がる
    eng.tone({ at: t, dur: 0.3, freq: [[0, 2349.3], [0.2, 1568]], amp: [[0.02, 0.11 * k], [0.14, 0.08 * k], [0.3, 0]], az: [[0, 12], [0.3, -8]], el: 6, dist: 0.5, wet: 0.25, partials: [[1, 1], [2, 0.25]], shimmer: 2 });
  } else if (name === 'size') { // 色のついた 1 打。S M L XL 2XL = R G B C M (左 → 右)
    const i = Math.max(0, Object.keys(SIZE_COLOR).indexOf(arg));
    const color = SIZE_COLOR[arg] || 'R';
    eng.tap({ at: t, az: -40 + 20 * i, el: 4, dist: 0.16, color, amp: 3 * k });
    eng.bell({ at: t + 0.002, color, octave: 4, az: -40 + 20 * i, el: 6, dist: 0.4, amp: 3 * k, decay: 0.8, wet: 0.2 });
  } else if (name === 'cart') { // 銀の鐘 2 つ
    // eng.bell({ at: t, freq: 2637, az: 45, el: 10, dist: 0.5, amp: 0.7, decay: 0.9, wet: 0.3 }); // 旧 (スマホでは小さい)
    // eng.bell({ at: t + 0.07, freq: 3951, az: 55, el: 14, dist: 0.6, amp: 0.4, decay: 0.8, wet: 0.35 }); // 旧
    eng.bell({ at: t, freq: 2637, az: 45, el: 10, dist: 0.5, amp: 2.2 * k, decay: 0.9, wet: 0.3 });
    eng.bell({ at: t + 0.07, freq: 3951, az: 55, el: 14, dist: 0.6, amp: 1.5 * k, decay: 0.8, wet: 0.35 });
  } else if (name === 'drawer') { // 引き出しが右から入る
    eng.brush({ at: t, dur: 0.42, from: 85, to: 15, el: 2, arc: 4, dist: 0.2, amp: 6 * k });
  } else if (name === 'drawerClose') {
    eng.brush({ at: t, dur: 0.34, from: 15, to: 85, el: 2, arc: 4, dist: 0.2, amp: 5 * k });
  }
}
// 商品カード: 虹のヘアライン。カードの左端 → 右端へ、RGBCMY を 0.4s で通り抜ける
export function p3Card(eng, t, from, to) {
  // eng.gliss({ at: t, dur: 0.4, from, to, el: 6, dist: 0.3, amp: 0.06, wet: 0.16 }); // 旧 (スマホでは聞こえなかった)
  eng.gliss({ at: t, dur: 0.4, from, to, el: 6, dist: 0.3, amp: eng.output === 'headphones' ? 0.06 : 0.085, wet: 0.16 });
}

// ═══════════════════════════════════════════════════════════════
// ライブ: astra のフェーズ進行に譜面を載せる
// ═══════════════════════════════════════════════════════════════
export function createSound(c) {
  const reduced = c.reduceMotion;
  const director = c.director;
  const btn = document.getElementById('btn-sound');

  let ctx = null, eng = null;
  let output = 'speakers';
  let userMute = false;
  let phase = null; // astra の現在フェーズ名
  let entered = null; // 譜面を組んだフェーズ
  let score = null; // { cues }
  let pending = false; // 譜面を組み直す必要がある
  let lastHover = 0;
  let fresh = true; // P3 に入った (または P3 で初めて音が出せるようになった) = 「色が灯る」を鳴らす
  let touch = false; // 直近の操作がタッチか
  const cueLog = []; // 単発の音の時刻 (連打で重ねすぎない)
  // P3 の絵の状態 (毎フレーム読む): 輪の傾き / スクロール量 / スクロールの速さ
  const p3 = { ...P3_REST, y: 0, stamp: 0, upd: 0 };
  const p3Get = () => (performance.now() - p3.stamp > 300 ? { ...p3, vel: 0 } : p3); // フレームが止まったらスクロールの粒は止める
  function p3Sample() {
    const ph = director.phase;
    if (!ph || ph.name !== 'P3') return;
    const nowMs = performance.now(), dt = (nowMs - p3.stamp) / 1000;
    const y = ph.scrollY || 0;
    if (dt > 0.25) { p3.vel = 0; p3.y = y; p3.stamp = nowMs; }
    else if (dt > 0.004) {
      const v = Math.abs(y - p3.y) / dt / Math.max(1, window.innerHeight);
      p3.vel += (v - p3.vel) * (1 - Math.exp(-dt / (v > p3.vel ? 0.07 : 0.16))); // 立ち上がりは速く、止まる時はなだらかに
      p3.y = y; p3.stamp = nowMs;
    }
    p3.sy = Math.min(y / Math.max(1, window.innerHeight), 3);
    if (ph.ptrS) { p3.px = ph.ptrS.x; p3.py = ph.ptrS.y; }
    p3.sway = Math.sin(director.t * 0.2) * 0.12; // phases.js の ring.rotation.y と同じ首振り
    p3.hx = c.camera && c.camera.aspect < 0.9 ? 0 : 0.5; // 縦長は中央、横長は右寄り (phases.js の hx)
  }

  // ── 時計: director.t ⇄ ctx.currentTime ──
  const clk = { a: 0, d: 0, rate: 1, fi: 1 / 60, fis: [], hist: [], ok: false, paused: false, cost: 0 };
  const sync = { bang: null, cross: null, err: null, rearm: 0, rearmAt: [] }; // 検証用の記録
  const timed = () => phase === 'P1' || phase === 'P2'; // director.t に同期するフェーズ
  // 鳴らしてから聞こえるまで: 端末の出力レイテンシ + エンジン出力段の遅れ (約 15ms)
  const lat = () => clamp((ctx && (ctx.outputLatency || ctx.baseLatency)) || 0, 0, 0.1) + (eng ? eng.latency : 0);
  const now = () => ctx.currentTime + 0.03;
  const hitchAfter = () => Math.max(0.4, clk.fi * 4); // 一瞬の引っかかり: 時計の履歴だけ取り直す (鳴っている物は触らない)
  const stallAfter = () => Math.max(1.2, clk.fi * 8); // これ以上フレームが来なければ「止まった」: 消して組み直す
  const m = {
    // ctx 秒 t に鳴らした音が聞こえる時、director は何秒にいるか
    dir(t) {
      if (!clk.ok || clk.paused || t - clk.a > hitchAfter() + 0.5) return NaN;
      return clk.d + (t + lat() - clk.a) * clk.rate;
    },
    // director が k 秒になる瞬間に聞こえるよう鳴らすには、ctx 秒でいつか
    aud: (k) => clk.a + (k - clk.d) / clk.rate - lat(),
    rate: () => clk.rate,
  };
  function clkReset() { clk.hist.length = 0; clk.ok = false; clk.paused = false; clk.rate = 1; }

  function applyGain() { if (eng) eng.setGain(userMute ? 0 : GAIN[phase] ?? 0); }
  function leave(fade) {
    if (eng && (score || entered)) { eng.fadeAll({ at: now(), fade }); eng.quiet(null); }
    score = null;
  }
  // 止まった / 飛んだ: 鳴っている物と予約を消し、今の位置から組み直す (過ぎたキューは鳴らさない)
  function rearm() { sync.rearm++; sync.rearmAt.push(+director.t.toFixed(2)); leave(0.15); pending = true; }
  function tryBuild() {
    if (!pending || !eng) return;
    if (timed() && !clk.ok) return; // 最初の時計合わせを待つ
    pending = false;
    const t0 = now();
    if (phase === 'P1') score = scoreP1(eng, m, t0);
    else if (phase === 'P2') score = scoreP2(eng, m, t0, () => ({ lean: c.p2Lean || 0, leaving: director.phase && director.phase.leaving !== undefined ? director.phase.leaving / 1.8 : 0 }));
    // else if (phase === 'P3') score = scoreP3(eng, t0); // 旧
    else if (phase === 'P3') { p3Sample(); score = scoreP3(eng, t0, p3Get, { arrive: fresh }); fresh = false; }
    else score = { cues: [] };
  }
  function sample() {
    const a = ctx.currentTime, d = director.t;
    const h = clk.hist, last = h[h.length - 1];
    if (last) {
      const da = a - last.a, dd = d - last.d;
      if (da <= 0) return false; // ctx の時計がまだ進んでいない
      // 進行が戻った / 大きく飛んだ / しばらくフレームが来なかった (ctx だけ進んだ)
      if (dd < -1e-3 || dd > Math.max(0.3, da * 3) || da > stallAfter()) { h.length = 0; if (score || clk.paused) rearm(); }
      else if (da > hitchAfter()) h.length = 0; // 引っかかり: 速さは前の値のまま、履歴だけ取り直す
      else { clk.fi = lerp(clk.fi, da, 0.15); clk.fis.push(da); if (clk.fis.length > 5) clk.fis.shift(); }
    }
    h.push({ a, d });
    // 速さをならす窓: 直近 約 3 フレーム (0.15〜0.3s)。フレームが重い端末 (>120ms) は直近 1 フレーム。
    // 実測: 0.5s の窓だと、重い場面 (漏れ → 開花) に入ってフレームが伸びていく時に古い速さを引きずり、
    // 開花が 50〜90ms 早く鳴った。短い窓で「いまの速さ」に追従させる (60fps でも誤差は数 ms)
    const W = clk.fi < 0.12 ? clamp(clk.fi * 3, 0.15, 0.3) : clk.fi * 0.8;
    while (h.length > 2 && a - h[1].a >= W) h.shift();
    const span = a - h[0].a;
    if (span >= Math.min(0.1, W) && h.length >= 2) clk.rate = clamp((d - h[0].d) / span, 0.1, 1.5);
    // 検証用: 101% (KF.bang) を跨いだ瞬間の ctx 秒
    if (phase === 'P1' && clk.ok && clk.d < KF.bang && d >= KF.bang) {
      sync.cross = { d, a, aCross: a - (d - KF.bang) / clk.rate, rate: clk.rate, fi: clk.fi };
      if (sync.bang) sync.err = sync.bang.at + sync.bang.lat - sync.cross.aCross; // 聞こえる時刻 − 跨いだ時刻
    }
    clk.a = a; clk.d = d; clk.ok = true; clk.paused = false;
    return true;
  }
  function runCues() {
    const lastFrame = clk.fis[clk.fis.length - 1] || clk.fi;
    const lead = Math.max(LEAD, lastFrame + 0.02); // 予測の距離は短いほど正確。次のフレームで間に合うなら待つ
    const lastChance = () => 0.035 + lastFrame * 1.15;
    for (const q of score.cues) {
      if (q.done) {
        // 予約済みでも、鳴り始める直前まで毎フレーム時刻を直す (直せるキューだけ = 開花)
        if (q.retime && !q.locked) {
          if (q.at - clk.a < 0.03) { q.locked = true; q.retime(q.at, clk.rate, true, true); eng.plan(ctx.currentTime + 0.3); } // 直す余裕がない: 今の時刻で確定 (色の粒だけ足す)
          else {
            let at = Math.max(clk.a + 0.02, m.aud(q.k));
            const final = at - clk.a < lastChance(); // 次のフレームでは間に合わない = これが最後の直し
            if (final) at += clk.cost; // 色の粒を置く処理がこのフレームを伸ばすぶん、101% は後ろへずれる
            if (final || Math.abs(at - q.at) > 0.006) {
              q.retime(at, clk.rate, final); q.at = at;
              if (q.name === 'bang') { sync.bang.at = at; sync.bang.rate = clk.rate; sync.bang.retimed = (sync.bang.retimed || 0) + 1; }
            }
            if (final) { q.locked = true; eng.plan(ctx.currentTime + 0.3); } // 色の粒をこの場で置く (次の 50ms の計画を待たない)
          }
        }
        continue;
      }
      const at = m.aud(q.k);
      const eta = at - clk.a;
      if (eta > lead) continue;
      q.done = true;
      if (eta < -0.06) continue; // もう過ぎている (途中から鳴らし始めた等)。遅れては鳴らさない
      const t = Math.max(clk.a + 0.005, at);
      q.at = t;
      if (q.name === 'bang') sync.bang = { at: t, lat: lat(), armedA: clk.a, armedD: clk.d, rate: clk.rate, firstAt: t };
      const p0 = performance.now();
      const final = !q.retime || t - clk.a < lastChance();
      if (q.retime && final) { q.at = t + clk.cost; if (q.name === 'bang') sync.bang.at = q.at; }
      q.fire(q.at, clk.rate, final);
      // 「間」に入った時に、色の粒を置く処理の重さを測っておく (開花の直前に同じ処理が走り、そのぶん映像が遅れる)
      if (q.name === 'hush') { clk.cost = Math.min(0.06, (eng.warm(30) / 1000) * 1.3); sync.costMs = +(clk.cost * 1000).toFixed(1); }
      if (q.retime && final) { q.locked = true; eng.plan(ctx.currentTime + 0.3); }
      if (q.name === 'bang') sync.bang.costMs = +(performance.now() - p0).toFixed(1); // 予約そのものにかかった時間
    }
  }
  // 毎フレーム、director.update() の直後に main.js から呼ばれる
  function tick() {
    if (!eng || ctx.state !== 'running') return;
    if (timed()) { if (!sample()) return; }
    tryBuild();
    if (score && timed()) runCues();
    // P3: 絵の状態を読み、輪の床を 15Hz ほどで動かす
    if (phase === 'P3') {
      p3Sample();
      if (score && score.update && ctx.currentTime - p3.upd > 0.06) { p3.upd = ctx.currentTime; score.update(ctx.currentTime + 0.08); }
    }
  }
  // フレームが止まったまま ctx だけ進んでいないか (rAF が止まる環境の保険)
  function watchdog() {
    if (!eng || ctx.state !== 'running' || !timed() || !score || clk.paused) return;
    if (ctx.currentTime - clk.a > stallAfter() + 0.2) { clk.paused = true; rearm(); }
  }

  function onPhase() {
    if (!eng) return;
    applyGain();
    if (entered === phase && (score || pending)) return;
    leave(XFADE);
    entered = phase;
    clkReset();
    pending = true;
    if (!timed()) tryBuild();
  }

  // ── 起動: ユーザー操作の中でだけ AudioContext を作る ──
  const GESTURES = ['pointerdown', 'keydown', 'click', 'touchend'];
  function build() {
    eng = createTingle(ctx, { output, gain: 0, ceiling: 0.78 }); // 天井 0.78 (2x オーバーサンプルの行き過ぎ込みでピーク < -1 dBFS)
    eng.clock();
    entered = null; score = null;
    onPhase();
  }
  function unlock(e) {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      // iPhone: マナーモード (消音スイッチ) でも Web Audio を鳴らす (Safari 17+)
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (err) { /* 未対応 */ }
      try { ctx = new AC(); build(); }
      catch (err) { console.warn('[astra/sound] init failed', err); ctx = null; eng = null; return; }
      // 既存の audio.js (ドローン / ベル) も同じ操作で ON にして、SOUND ボタンの表示を揃える。
      // 最初の操作が SOUND ボタン自体なら、ボタン側の click が ON にするので何もしない
      const onBtn = e && e.target && e.target.closest && e.target.closest('#btn-sound');
      if (btn && !onBtn && !c.audio.on) btn.click();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (ctx.state === 'running') for (const g of GESTURES) window.removeEventListener(g, unlock, true);
  }

  // P3 商品カード: 虹のヘアライン。カードの左端 → 右端へ、RGBCMY を 0.4s で通り抜ける
  function onCard(e) {
    if (!eng || phase !== 'P3' || userMute || !e.target || !e.target.closest) return;
    const card = e.target.closest('#grid .card');
    if (!card) return;
    if (e.type === 'pointerover') {
      // if (e.pointerType !== 'mouse') return; // タッチは pointerdown 側で鳴らす (旧)
      if (e.pointerType !== 'mouse') return; // タッチは click 側で鳴らす (pointerdown だとスクロールの指を置くたびに鳴ってしまう)
      if (e.relatedTarget && card.contains(e.relatedTarget)) return; // カード内の移動は無視
    } else if (e.type === 'click' && !touch) return; // マウスは hover で鳴らし済み
    if (ctx.state !== 'running') return;
    if (ctx.currentTime - lastHover < 0.12) return; // 連続 hover で重ねすぎない
    lastHover = ctx.currentTime;
    const r = card.getBoundingClientRect();
    const az = (x) => clamp((x / window.innerWidth) * 2 - 1, -1, 1) * 80;
    let from = az(r.left), to = az(r.right);
    if (to - from < 60) { const mid = (from + to) / 2; from = mid - 30; to = mid + 30; }
    // eng.gliss({ at: ctx.currentTime + 0.01, dur: 0.4, from, to, el: 6, dist: 0.3, amp: 0.06, wet: 0.16 }); // 旧
    p3Card(eng, ctx.currentTime + 0.01, from, to);
  }

  // phases.js / shop.js から呼ぶ単発の音
  // function cue(name) { // 旧
  function cue(name, arg) {
    if (!eng || userMute || ctx.state !== 'running') return;
    // const t = ctx.currentTime + 0.01; // 旧
    let t = ctx.currentTime + 0.01;
    if (name === 'exit') { eng.click({ at: t, az: 25, dist: 0.3, amp: 1 }); return; } // 誘導灯 (右上) のスイッチ
    // 旧: 'cart' はここで鐘 2 つを直接鳴らしていた (amp 0.7 / 0.4)。p3Cue に移して大きくした
    if (phase !== 'P3') return;
    // 連打で重ねすぎない: 同じ音は 0.09s 空ける / 全体で直近 1 秒に 8 個まで
    while (cueLog.length && t - cueLog[0].t > 1) cueLog.shift();
    if (cueLog.length >= 8 || cueLog.some((q) => q.name === name && t - q.t < 0.09)) return;
    cueLog.push({ name, t });
    if (name === 'modal' && t - lastHover < 0.1) t += 0.2; // タップ: 虹のヘアラインが通ってから輪の音
    p3Cue(eng, name, t, arg);
  }

  if (!reduced) {
    // director.onChange((name) => { phase = name; onPhase(); }); // 旧
    director.onChange((name) => { if (name !== phase) fresh = true; phase = name; onPhase(); });
    if (director.phase) phase = director.phase.name;
    for (const g of GESTURES) window.addEventListener(g, unlock, true);
    setInterval(watchdog, 100);
    document.addEventListener('pointerover', onCard, true);
    // document.addEventListener('pointerdown', onCard, true); // 旧: タッチは指を置いた瞬間に鳴らしていた
    document.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, true);
    document.addEventListener('click', onCard, true); // タッチのタップ (スクロールの指では鳴らない)
    // SOUND ボタン: audio.js の ON/OFF に合わせて Tingle もミュート
    // (main.js 側のハンドラが aria-pressed を書き換えた後に読むため setTimeout)
    if (btn) btn.addEventListener('click', () => setTimeout(() => { userMute = btn.getAttribute('aria-pressed') !== 'true'; applyGain(); }, 0));
    // タブが隠れたら止める / 戻ったら再開
    document.addEventListener('visibilitychange', () => {
      if (!ctx || ctx.state === 'closed') return;
      if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
    });
    window.addEventListener('pagehide', () => leave(0.1));
    // 戻るボタンで復帰 (bfcache): P3 の常時音を組み直す (「色が灯る」は鳴らし直さない)
    window.addEventListener('pageshow', (e) => { if (e.persisted && eng && phase === 'P3' && !score) { pending = true; tryBuild(); } });
  }

  const api = {
    tick: reduced ? () => {} : tick,
    cue,
    // 'speakers' | 'headphones' — エンジンを作り直して今のフェーズを鳴らし直す
    setOutput(mode) {
      const next = mode === 'headphones' ? 'headphones' : 'speakers';
      if (next === output) return;
      output = next;
      if (!eng) return;
      leave(0.05);
      eng.dispose();
      build();
    },
    mute(on) { userMute = !!on; applyGain(); },
    get engine() { return eng; },
    get ctx() { return ctx; },
    get output() { return output; },
    get phase() { return phase; },
    get sync() { return { ...sync, rate: clk.rate, fi: clk.fi }; },
    get p3() { return { ...p3Get() }; }, // 検証用: P3 の絵の状態 (スクロールの速さなど)
  };
  window.__inryokuSound = api;
  return api;
}

/* ── 旧実装 (a52b245) の要点。進行 % を 50ms ごとに読んで粒の密度だけ追従し、101% は
   frisson の既定 (頂点 = KF.bang → 無音 0.75s → タップ → 開花) に任せていたため、
   開花が映像より 0.75s 遅れていた。上の譜面に置き換え。
   const P1_BUILD = 6;
   function p1Follow(p) { p1.dens = 3 + 9 * u * u; eng.cloudTo({ at: now(), dur: 0.4, radius: ..., spin: ... }); }
   function p1Enter() { eng.bedOn({ at: t, fade: 3, level: 0.02 }); p1.stream = eng.grains({ at: t, dur: 3600, density: () => p1.dens, sparkle: 0.06, amp: 0.4 }); }
   function p1Frisson(pt) { const build = Math.max(P1_MIN_BUILD, KF.bang - pt - 0.03 - (ctx.outputLatency || 0)); eng.frisson({ at: t, build }); }
   function p2Enter() { eng.bedOn({ at: t, fade: 3, level: 0.02 }); p2Stream = eng.grains({ at: t, dur: 3600, density: (x) => 6 + 2 * Math.sin(x * 0.3), sparkle: 0.1, amp: 0.35 }); }
   function p3Enter() { eng.ambient({ at: t, level: 0.03 }); eng.tap(左); eng.tap(右); eng.brush({ at: t + 0.8, dur: 2, from: -95, to: -265, amp: 0.9 }); }
   function onCard(e) { eng.hover({ side }); }
── */
