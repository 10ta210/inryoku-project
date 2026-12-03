// hp-sound.js — inryokü HP サウンド (Tingle Engine を現行フロー P1/P2/P3 に載せる)
// ESM, no build. 音の実体は inryoku-tingle.js (このファイルは「いつ・何を鳴らすか」だけ)。
//
// 駆動するイベント / フック (既存コードは 1 行も書き換えない):
//   P1 開始     : #p1-lpct (Win95 ローディングの % 表示) が DOM に現れた瞬間
//   P1 進行     : #p1-lpct のテキスト "Loading reality... NN%" を 50ms ごとに読む
//   P1 101%     : 87% を読んだ時点で残り時間を計算し、frisson の頂点を 101% に合わせる
//                 (CONSUME 区間は自動進行: 75→99% = 2.5%/s, 99→100% = 0.8%/s, 100→101% = 80%/s)
//   P2 開始     : window 'inryoku:p1complete'
//   P3 開始     : window 'inryoku:p2complete' / P3 直行ページ (index.html, p3_test.html) は読み込み時
//   P3 hover    : document 'pointerover' の委譲で .carousel-item (商品カード) に入った時
//   phase-bus   : window.__inryokuPhase があれば 'phase:enter' / 'phase:leave' にも従う
//
// ルール:
//   - AudioContext は最初の pointerdown / keydown / click / touchend の中で作る (自動再生ポリシー)
//   - prefers-reduced-motion: reduce なら無音 (cosmos-audio.js と同じ)
//   - P3 では既存のミュートボタン (window._inryokuMuted) に従う。
//     P1/P2 では従わない: p1_code_for_claude.js が開発用に _inryokuMuted = true を
//     ハードコードしており (旧 P1 効果音を止めるため)、従うと P1/P2 が常に無音になるため。
//   - 既定の出力は 'speakers' (スマホ / ノート PC のスピーカー想定)
//
// 後から切り替える用: window.__inryokuSound = { setOutput(mode), mute(bool), engine }

import { createTingle } from './inryoku-tingle.js';

// const GAIN = { P0: 0.6, P1: 0.6, P2: 0.45, P3: 0.4 }; // 旧: 控えめすぎてスマホのスピーカーで聞こえなかった
const GAIN = { P0: 0.9, P1: 0.9, P2: 0.8, P3: 1.0 };
const P1_FRISSON_AT = 87; // この % から frisson の溜めに引き継ぐ (残り約 6 秒)
const P1_MIN_BUILD = 5; // frisson の倍音ランプが頂点までに終わる最短の溜め (秒)

const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let ctx = null;
let eng = null;
let output = 'speakers';
let userMute = false;
// renderPhase1 があるページ = P0 から始まる通しフロー。無ければ P3 直行ページ。
let phase = typeof window.renderPhase1 === 'function' ? 'P0' : 'P3';
let entered = null; // エンジン上で実際に鳴らし始めたフェーズ

const p1 = { prog: 0, stream: null, dens: 3, fris: false };
let p2Stream = null;
let p3On = false;

const now = () => ctx.currentTime + 0.03;

function isMuted() {
    return userMute || (phase === 'P3' && window._inryokuMuted === true);
}
function applyGain() {
    if (eng) eng.setGain(isMuted() ? 0 : GAIN[phase] ?? 0.5);
}

// ── P1: バーの進行に粒の密度と雲の接近を追従させる ──
function p1Radius(p) {
    return 1.6 - (1.6 - 0.13) * Math.pow(Math.min(p, 101) / 101, 1.5);
}
function p1Spin(p) {
    return 0.04 + 0.26 * Math.pow(Math.min(p, P1_FRISSON_AT) / P1_FRISSON_AT, 2);
}
function p1Follow(p) {
    const u = Math.min(p, P1_FRISSON_AT) / P1_FRISSON_AT;
    p1.dens = 3 + 9 * u * u;
    eng.cloudTo({ at: now(), dur: 0.4, radius: p1Radius(p), spin: p1Spin(p) });
}
function p1Enter() {
    const t = now();
    eng.bedOn({ at: t, fade: 3, level: 0.02 });
    eng.cloudTo({ at: t, dur: 0.01, radius: 1.6, spin: 0.04 });
    p1.fris = false;
    p1.stream = eng.grains({ at: t, dur: 3600, density: () => p1.dens, sparkle: 0.06, amp: 0.4 });
    p1Follow(p1.prog);
}
function p1Leave() {
    if (p1.stream) p1.stream.t1 = ctx.currentTime;
    p1.stream = null;
}
// 101% クライマックス: 頂点 (at + build) が 101% / 吸い込みの瞬間に来るよう予約する
function p1Frisson(p) {
    p1.fris = true;
    const ff = window._p1FastForward || 1; // 開発用 ?at= 早送り
    // 残り時間: 99% までは 2.5%/s、99→101% は実測 約 1.2 秒 (理論値 1.26 秒より少し短い)
    let build = (Math.max(0, 99 - p) / 2.5 + 1.2) / ff;
    // 50ms ポーリングの平均遅れ + 予約の先読み (now() の 30ms) + 出力レイテンシを引く
    build = Math.max(P1_MIN_BUILD, build - 0.025 - 0.03 - (ctx.outputLatency || 0));
    const t = now();
    if (p1.stream) p1.stream.t1 = t; // 以後の粒は frisson の溜めが受け持つ
    p1.stream = null;
    eng.frisson({ at: t, build });
    // frisson は雲を 1.6m に戻してから寄せる。バー追従で既に近づいているので、今の距離から続ける
    eng.cloudTo({ at: t, dur: build, radius: 0.13, spin: 0.7 });
}
function p1Tick() {
    const el = document.getElementById('p1-lpct');
    if (!el) return;
    if (phase === 'P0') setPhase('P1');
    if (phase !== 'P1') return;
    const m = /(\d+)\s*%/.exec(el.textContent || '');
    if (!m) return;
    const p = Math.max(p1.prog, Math.min(101, +m[1]));
    const changed = p !== p1.prog;
    p1.prog = p;
    if (!eng || entered !== 'P1' || p1.fris) return;
    if (p >= P1_FRISSON_AT) p1Frisson(p);
    else if (changed) p1Follow(p);
}

// ── P2: 0/1 の粒 = まばらな「ビット」音 + 静かな 110Hz の芯 ──
function p2Enter() {
    const t = now();
    eng.bedOn({ at: t, fade: 3, level: 0.02 });
    eng.cloudTo({ at: t, dur: 2, radius: 0.9, spin: 0.05 });
    p2Stream = eng.grains({
        at: t,
        dur: 3600,
        density: (x) => 6 + 2 * Math.sin(x * 0.3),
        sparkle: 0.1,
        amp: 0.35,
    });
}
function p2Leave() {
    if (p2Stream) p2Stream.t1 = ctx.currentTime;
    p2Stream = null;
}

// ── P3: 常時モード (灰色の芯 + まばらな粒 + たまに撫でる/叩く) ──
function p3Enter() {
    const t = now();
    eng.ambient({ at: t, level: 0.03 });
    // 入った合図: 左耳 → 右耳で「コッ」、そのまま後ろを撫でる (鳴っていると分かるように)
    eng.tap({ at: t + 0.05, az: -95, color: 'C' });
    eng.tap({ at: t + 0.35, az: 95, color: 'M' });
    eng.brush({ at: t + 0.8, dur: 2, from: -95, to: -265, amp: 0.9 });
    p3On = true;
}
function p3Leave() {
    if (p3On) eng.ambientOff({ at: now() });
    p3On = false;
}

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
function setPhase(next) {
    if (next === phase) return;
    phase = next;
    sync();
}

// ── 起動: ユーザー操作の中でだけ AudioContext を作る ──
const GESTURES = ['pointerdown', 'keydown', 'click', 'touchend'];
function build() {
    eng = createTingle(ctx, { output, gain: 0 });
    eng.clock();
    entered = null;
    sync();
}
function unlock() {
    if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        // iPhone: マナーモード (消音スイッチ) でも Web Audio を鳴らす (Safari 17+)
        try {
            if (navigator.audioSession) navigator.audioSession.type = 'playback';
        } catch (e) {
            /* 未対応ブラウザ */
        }
        try {
            ctx = new AC();
            build();
        } catch (e) {
            console.warn('[hp-sound] init failed', e);
            ctx = null;
            eng = null;
            return;
        }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (ctx.state === 'running') {
        for (const g of GESTURES) window.removeEventListener(g, unlock, true);
    }
}

function onHover(e) {
    if (!eng || phase !== 'P3' || isMuted() || !e.target || !e.target.closest) return;
    const card = e.target.closest('.carousel-item');
    if (!card) return;
    const from = e.relatedTarget;
    if (from && card.contains(from)) return; // カード内の移動は無視 (= pointerenter 相当)
    const r = card.getBoundingClientRect();
    eng.hover({ side: r.left + r.width / 2 < window.innerWidth / 2 ? -1 : 1 });
}

if (!reduced) {
    for (const g of GESTURES) window.addEventListener(g, unlock, true);

    window.addEventListener('inryoku:p1complete', () => setPhase('P2'));
    window.addEventListener('inryoku:p2complete', () => setPhase('P3'));
    if (phase === 'P0') setInterval(p1Tick, 50);

    document.addEventListener('pointerover', onHover, true);
    // P3 のミュートボタン (window._inryokuMuted を反転する) の結果を拾う
    document.addEventListener('click', () => setTimeout(applyGain, 0), true);

    // タブが隠れたら止める / 戻ったら再開。ページを離れる時は P3 の常時音を止める
    document.addEventListener('visibilitychange', () => {
        if (!ctx || ctx.state === 'closed') return;
        if (document.hidden) ctx.suspend().catch(() => {});
        else ctx.resume().catch(() => {});
    });
    window.addEventListener('pagehide', () => {
        if (eng && entered === 'P3') p3Leave();
    });

    // phase-bus があるページではそちらにも従う
    const bus = window.__inryokuPhase;
    if (bus && typeof bus.on === 'function') {
        try {
            bus.on('phase:enter', (d) => d && GAIN[d.phase] !== undefined && setPhase(d.phase));
            bus.on('phase:leave', (d) => d && d.phase === 'P3' && phase === 'P3' && setPhase('inRYOKU'));
        } catch (e) {
            /* bus 無し相当 */
        }
    }
}

window.__inryokuSound = {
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
    mute(on) {
        userMute = !!on;
        applyGain();
    },
    get engine() {
        return eng;
    },
    get output() {
        return output;
    },
    get phase() {
        return phase;
    },
};
