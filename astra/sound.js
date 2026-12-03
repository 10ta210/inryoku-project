// astra/sound.js — Tingle Engine (../inryoku-tingle.js) を astra のフェーズ進行に載せる。
// 音の実体はエンジン側。このファイルは「いつ・何を鳴らすか」だけ (旧サイト用 hp-sound.js と同じ考え方)。
//
// フック (すべて astra 既存の仕組み。新しいイベントは足していない):
//   フェーズ切替 : director.onChange(name)  (core.js Director)
//   P1 進行      : director.t → progressAt(t) (phases.js)。50ms ごとに読む
//   P1 101%      : KF.bang (phases.js) = 数字が 101 になり UI が吸い込まれ始める瞬間。
//                  frisson の頂点 (at + build) をそこに合わせる → 無音 0.75s → 右耳タップ → RGBCMY 開花
//   P3 商品カード: #grid 内 .card (shop.js)。pointerover (マウス) / pointerdown (タップ) を委譲
//   SOUND ボタン : #btn-sound。最初の操作で audio.js と一緒に ON、以後は両方まとめて ON/OFF
//
// ルール:
//   - AudioContext は最初の pointerdown / keydown / click / touchend の中で作る (自動再生ポリシー)
//   - prefers-reduced-motion: reduce なら無音
//   - 既定の出力は 'speakers' (スマホのスピーカー想定)
//
// 後から切り替える用: window.__inryokuSound = { setOutput(mode), mute(bool), engine, output, phase }

import { createTingle } from '../inryoku-tingle.js';
import { KF, progressAt } from './phases.js';

const GAIN = { P1: 0.9, P2: 0.8, P3: 1.0 };
const P1_BUILD = 6; // frisson の溜め (秒)。101% の 6 秒前から引き継ぐ
const P1_MIN_BUILD = 1.5; // 途中から音が ON になった時の最短の溜め

export function createSound(c) {
  const reduced = c.reduceMotion;
  const director = c.director;
  const btn = document.getElementById('btn-sound');

  let ctx = null, eng = null;
  let output = 'speakers';
  let userMute = false;
  let phase = null; // astra の現在フェーズ名
  let entered = null; // エンジン上で実際に鳴らし始めたフェーズ

  const p1 = { stream: null, dens: 3, fris: false, lastP: -1 };
  let p2Stream = null;
  let p3On = false;

  const now = () => ctx.currentTime + 0.03;
  function applyGain() { if (eng) eng.setGain(userMute ? 0 : GAIN[phase] ?? 0); }

  // ── P1: 進行に粒の密度と雲の接近を追従 → 101% で frisson ──
  const tFris = KF.bang - P1_BUILD;
  const pFris = progressAt(tFris);
  function p1Follow(p) {
    const u = Math.min(p, pFris) / pFris;
    p1.dens = 3 + 9 * u * u;
    eng.cloudTo({ at: now(), dur: 0.4, radius: 1.6 - (1.6 - 0.13) * Math.pow(Math.min(p, 101) / 101, 1.5), spin: 0.04 + 0.26 * u * u });
  }
  function p1Enter() {
    const t = now();
    eng.bedOn({ at: t, fade: 3, level: 0.02 });
    eng.cloudTo({ at: t, dur: 0.01, radius: 1.6, spin: 0.04 });
    p1.fris = false; p1.lastP = -1;
    p1.stream = eng.grains({ at: t, dur: 3600, density: () => p1.dens, sparkle: 0.06, amp: 0.4 });
    p1Tick();
  }
  function p1Leave() { if (p1.stream) p1.stream.t1 = ctx.currentTime; p1.stream = null; }
  function p1Frisson(pt) {
    p1.fris = true;
    // 頂点を KF.bang (101%) に。予約の先読み 30ms と出力レイテンシを引く
    const build = Math.max(P1_MIN_BUILD, KF.bang - pt - 0.03 - (ctx.outputLatency || 0));
    const t = now();
    if (p1.stream) p1.stream.t1 = t; // 以後の粒は frisson の溜めが受け持つ
    p1.stream = null;
    eng.frisson({ at: t, build }); // 既定 silence 0.75s → 右耳タップ → RGBCMY 開花
    // frisson は雲を 1.6m に戻してから寄せる。進行追従で既に近いので、今の距離から続ける
    eng.cloudTo({ at: t, dur: build, radius: 0.13, spin: 0.7 });
  }
  function p1Tick() {
    if (!eng || entered !== 'P1' || p1.fris) return;
    const pt = director.t;
    if (pt >= KF.bang) { p1.fris = true; p1Leave(); return; } // 101% を過ぎてから音が ON: 芯だけ残す
    if (pt >= tFris) { p1Frisson(pt); return; }
    const p = Math.floor(progressAt(pt));
    if (p !== p1.lastP) { p1.lastP = p; p1Follow(p); }
  }

  // ── P2: まばらなビット粒 + 静かな芯 ──
  function p2Enter() {
    const t = now();
    eng.bedOn({ at: t, fade: 3, level: 0.02 });
    eng.cloudTo({ at: t, dur: 2, radius: 0.9, spin: 0.05 });
    p2Stream = eng.grains({ at: t, dur: 3600, density: (x) => 6 + 2 * Math.sin(x * 0.3), sparkle: 0.1, amp: 0.35 });
  }
  function p2Leave() { if (p2Stream) p2Stream.t1 = ctx.currentTime; p2Stream = null; }

  // ── P3: 常時モード + 入った合図 (左耳 → 右耳 → 短く撫でる) ──
  function p3Enter() {
    const t = now();
    eng.ambient({ at: t, level: 0.03 });
    eng.tap({ at: t + 0.05, az: -95, color: 'C' });
    eng.tap({ at: t + 0.35, az: 95, color: 'M' });
    eng.brush({ at: t + 0.8, dur: 2, from: -95, to: -265, amp: 0.9 });
    p3On = true;
  }
  function p3Leave() { if (p3On) eng.ambientOff({ at: now() }); p3On = false; }

  const ENTER = { P1: p1Enter, P2: p2Enter, P3: p3Enter };
  const LEAVE = { P1: p1Leave, P2: p2Leave, P3: p3Leave };
  function sync() {
    if (!eng) return;
    if (entered !== phase) {
      if (entered && LEAVE[entered]) LEAVE[entered]();
      entered = phase;
      if (ENTER[phase]) ENTER[phase]();
    }
    applyGain();
  }

  // ── 起動: ユーザー操作の中でだけ AudioContext を作る ──
  const GESTURES = ['pointerdown', 'keydown', 'click', 'touchend'];
  function build() {
    eng = createTingle(ctx, { output, gain: 0 });
    eng.clock();
    entered = null;
    sync();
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

  function onCard(e) {
    if (!eng || phase !== 'P3' || userMute || !e.target || !e.target.closest) return;
    const card = e.target.closest('#grid .card');
    if (!card) return;
    if (e.type === 'pointerover') {
      if (e.pointerType !== 'mouse') return; // タッチは pointerdown 側で鳴らす
      if (e.relatedTarget && card.contains(e.relatedTarget)) return; // カード内の移動は無視
    }
    const r = card.getBoundingClientRect();
    eng.hover({ side: r.left + r.width / 2 < window.innerWidth / 2 ? -1 : 1 });
  }

  if (!reduced) {
    director.onChange((name) => { phase = name; sync(); });
    if (director.phase) phase = director.phase.name;
    for (const g of GESTURES) window.addEventListener(g, unlock, true);
    setInterval(p1Tick, 50);
    document.addEventListener('pointerover', onCard, true);
    document.addEventListener('pointerdown', onCard, true);
    // SOUND ボタン: audio.js の ON/OFF に合わせて Tingle もミュート
    // (main.js 側のハンドラが aria-pressed を書き換えた後に読むため setTimeout)
    if (btn) btn.addEventListener('click', () => setTimeout(() => { userMute = btn.getAttribute('aria-pressed') !== 'true'; applyGain(); }, 0));
    // タブが隠れたら止める / 戻ったら再開
    document.addEventListener('visibilitychange', () => {
      if (!ctx || ctx.state === 'closed') return;
      if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
    });
    window.addEventListener('pagehide', () => { if (eng && entered === 'P3') p3Leave(); });
  }

  const api = {
    // 'speakers' | 'headphones' — エンジンを作り直して今のフェーズを鳴らし直す
    setOutput(mode) {
      const next = mode === 'headphones' ? 'headphones' : 'speakers';
      if (next === output) return;
      output = next;
      if (!eng) return;
      if (entered && LEAVE[entered]) LEAVE[entered]();
      eng.dispose();
      build();
    },
    mute(on) { userMute = !!on; applyGain(); },
    get engine() { return eng; },
    get output() { return output; },
    get phase() { return phase; },
  };
  window.__inryokuSound = api;
  return api;
}
