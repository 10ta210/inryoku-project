// inryoku-tingle.js — inryokü Tingle Engine (近接バイノーラル粒子音)
// ESM, no build, no external libs. Raw Web Audio API.
//
// 「脳イキ」(ASMR tingle) と frisson (音楽の鳥肌) が起きる条件を、
// 声・息・口の音を一切使わずに組み直したエンジン:
//   1. 近接     — 耳元 10〜30cm に HRTF 定位 + 近接 ILD 補強 + 低域の近接効果 + ドライ
//   2. 粒子     — 2〜9kHz の微小トランジェント (帯域ノイズ = グレーの粒)
//   3. 半予測   — 密度は一定、タイミングと位置はランダム (Poisson) + たまに強い粒
//   4. 接近→間→開花 — looming で期待を溜め、無音で裏切り、RGBCMY が頭の周りに灯る
//
// 任意の BaseAudioContext で動く (AudioContext / OfflineAudioContext)。
// 全 API は絶対時刻 at (ctx 秒) を取る。ライブでは clock() が先読みで計画し、
// オフラインでは plan(end) を一度呼んでから startRendering() する
// (tools/render-tingle.mjs が同じ譜面を WAV に書き出す)。
//
// iOS contract: AudioContext はユーザー操作ハンドラの中で作ってから渡すこと。
//
// 座標: azimuth は度・連続値 (wrap しない)。0 = 正面, 90 = 右耳, -90 = 左耳,
//       ±180 = 後ろ。elevation は度 (+ が上)。dist はメートル。
//
// output: 'headphones' (既定) = HRTF で頭の周りに定位。耳元のゾワゾワはこちらだけ。
//         'speakers' = スピーカー向け。両耳に同じ音が届く環境では HRTF が効かないので、
//           ・定位は左右の振り + 後ろはこもらせる
//           ・110Hz の芯は倍音で鳴らす (ミッシング・ファンダメンタル: スマホでも芯の高さが聞こえる)
//           ・静かな部分を持ち上げる (glue compressor + makeup)
//
// astra 拡張 (2026-12、astra/sound.js が使う。呼ばなければ従来の音は変わらない):
//   stream()  … 音色つき ('paper'|'glass'|'matte'|'dark'|'silver'|'color') ・定位つき (az) の粒の流れ
//   cloudFn() … 粒子雲の半径 / 回転 / 残響を関数(t) で持つ (映像の進行に同期させる)
//   tone() / gliss() / bell() / whisper() / click() / shimmer() … 持続音と小さな単発音
//   pad() … 輪の床 (P3)。RGBCMY の静かな和音が鳴り続け、set() で位置・明るさ・色を動かす
//   quiet() / hush() / release() … 「間」(完全な無音の窓) / fadeAll() … まとめて消す
//   frisson({ body:false, bed:false, approach:false, shape, prepare }) … 開花だけを、包絡を指定して、先に準備して鳴らす
//   createTingle(ctx, { ceiling }) … 出力の天井 / eng.latency … 出力段の遅れ / warm() … 粒を置く処理の重さを測る
//
// events: true にすると、鳴らす予定の粒・タップ・撫で・frisson をイベントとして溜める。
//   映像側は drain() で受け取り、stateAt(t) / emitterPos(i, t) と合わせて音と同じ時刻に描く。

const DEG = Math.PI / 180;

// RGBCMY → 音高 (cosmos-audio.js の 17 canon と同じ割当: RGB 低 / CMY 高)
export const RGBCMY = {
    R: 261.63, // C4
    G: 329.63, // E4
    B: 392.0, // G4
    C: 440.0, // A4
    M: 493.88, // B4
    Y: 587.33, // D5
};
const KEYS = 'RGBCMY';
// 色相環の並びで頭の周りに配置 (R 正面から時計回り)
const WHEEL = [['R', 0], ['Y', 60], ['G', 120], ['C', 180], ['B', 240], ['M', 300]];

const ROOT = 110; // A2 — cosmos-audio-harmonic.js と同じ基音
const CLOUD_HZ = 15; // 粒子雲の位置更新レート
const LOOKAHEAD = 0.3; // ライブ時の先読み (秒)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// 折れ線タイムライン。to() は後勝ち (at 以降のキーを捨てて書き直す)。
function timeline(v0) {
    const keys = [{ t: -Infinity, v: v0 }];
    function at(t) {
        for (let i = keys.length - 1; i >= 0; i--) {
            const k = keys[i];
            if (t < k.t) continue;
            const n = keys[i + 1];
            if (!n || !Number.isFinite(k.t)) return k.v;
            return k.v + (n.v - k.v) * ((t - k.t) / (n.t - k.t));
        }
        return keys[0].v;
    }
    function to(t0, dur, v) {
        const start = at(t0);
        while (keys.length > 1 && keys[keys.length - 1].t >= t0) keys.pop();
        keys.push({ t: t0, v: start }, { t: t0 + Math.max(dur, 1e-3), v });
    }
    return { at, to };
}

// 数値 | 関数(t) | timeline | [[相対秒, 値], ...] を時刻 t の値に
function valueAt(x, t) {
    if (typeof x === 'number') return x;
    if (typeof x === 'function') return x(t);
    return x.at(t);
}
function keyframes(t0, spec) {
    if (!Array.isArray(spec)) return spec;
    const tl = timeline(spec[0][1]);
    let prev = spec[0];
    for (let i = 1; i < spec.length; i++) {
        tl.to(t0 + prev[0], spec[i][0] - prev[0], spec[i][1]);
        prev = spec[i];
    }
    return tl;
}

// 宇宙の残響: 手続き生成の指数減衰ノイズ (時間とともに高域が先に消える)
function makeImpulse(ctx, seconds, rnd) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    const pre = Math.floor(sr * 0.025);
    for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp = 0;
        for (let i = pre; i < len; i++) {
            const t = (i - pre) / sr;
            const k = 0.12 + 0.85 * Math.exp(-t * 1.4);
            lp += k * (rnd() * 2 - 1 - lp);
            d[i] = lp * Math.exp((-6.9 * t) / seconds);
        }
    }
    // 左右のエネルギーを揃える (片側に寄った残響にしない)
    const energy = [0, 1].map((ch) => buf.getChannelData(ch).reduce((a, v) => a + v * v, 0));
    const ref = Math.sqrt((energy[0] + energy[1]) / 2);
    for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        const k = ref / Math.sqrt(energy[ch]);
        for (let i = 0; i < len; i++) d[i] *= k;
    }
    return buf;
}

/**
 * @param {BaseAudioContext} ctx
 * @param {object} [opts]
 * @param {number} [opts.gain]  master gain (0..1)
 * @param {number} [opts.seed]  乱数 seed (同じ譜面 = 同じ音)
 * @param {AudioNode} [opts.destination]
 */
export function createTingle(ctx, opts = {}) {
    const cfg = {
        gain: 0.8,
        seed: 101,
        emitters: 8,
        output: 'headphones',
        events: false,
        destination: ctx.destination,
        ceiling: 0.99, // 出力の天井 (0..1)。既定 0.99 = 従来どおり。astra は 0.78 (ピーク < -1 dBFS)
        ...opts,
    };
    const live = typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext);
    const SPK = cfg.output === 'speakers';
    const BED_LP = SPK ? 2500 : 700;
    // 映像用イベント (cfg.events のときだけ溜める)
    const feed = [];
    const emit = (ev) => {
        if (cfg.events) feed.push(ev);
    };
    const rnd = mulberry32(cfg.seed);
    const r = (a, b) => a + (b - a) * rnd();
    const rlog = (a, b) => a * Math.pow(b / a, rnd());
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    // ── master: dry(近接) + wet(宇宙) → limiter → master ──
    const master = ctx.createGain();
    master.gain.value = cfg.gain;
    const limiter = ctx.createDynamicsCompressor();
    // スピーカー版は makeup で持ち上げる分、天井を低くして 0 dBFS を超えないようにする
    limiter.threshold.value = SPK ? -12 : -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    const dry = ctx.createGain();
    const send = ctx.createGain();
    const verb = ctx.createConvolver();
    verb.buffer = makeImpulse(ctx, 4.2, rnd);
    const wet = ctx.createGain();
    wet.gain.value = 0.7;
    send.connect(verb);
    verb.connect(wet);
    const bus = ctx.createGain();
    // dry.connect(bus); // 旧: 直結。astra 拡張で「間」用のゲートを挟んだ (gain 1 = 従来と同じ音)
    const gate = ctx.createGain();
    dry.connect(gate);
    gate.connect(bus);
    wet.connect(bus);
    if (SPK) {
        // スピーカー: 静かな部分を持ち上げる (小さいスピーカーでは小音量が消えるため)
        const glue = ctx.createDynamicsCompressor();
        glue.threshold.value = -30;
        glue.knee.value = 12;
        glue.ratio.value = 2.5;
        glue.attack.value = 0.01;
        glue.release.value = 0.3;
        const makeup = ctx.createGain();
        makeup.gain.value = 1.6; // +4dB
        bus.connect(glue);
        glue.connect(makeup);
        makeup.connect(limiter);
    } else {
        bus.connect(limiter);
    }
    // 最後の保険: 速い粒の頭がリミッターをすり抜けても 0 dBFS で割れないよう、0.7 から上だけ丸める
    const clip = ctx.createWaveShaper();
    {
        const n = 2048;
        const curve = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const x = (i / (n - 1)) * 2 - 1;
            const ax = Math.abs(x);
            // curve[i] = Math.sign(x) * (ax < 0.7 ? ax : 0.7 + 0.29 * Math.tanh((ax - 0.7) / 0.29)); // 旧 (ceiling 0.99 の時と同じ式)
            const knee = cfg.ceiling - 0.29;
            curve[i] = Math.sign(x) * (ax < knee ? ax : knee + 0.29 * Math.tanh((ax - knee) / 0.29));
        }
        clip.curve = curve;
        clip.oversample = '2x';
    }
    limiter.connect(master);
    master.connect(clip);
    clip.connect(cfg.destination);
    const fadeTl = timeline(1); // 譜面末フェード (0..1)。映像も同じ値で暗転する

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    {
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    }

    // 10cm で 1、2m 以上で 0 (対数)
    const nearness = (dist) => clamp(1 - Math.log(dist / 0.1) / Math.log(20), 0, 1);
    const distGain = (dist) => Math.min(2.2, 0.3 / Math.max(dist, 0.05));
    const setP = (param, t, v, ramp) =>
        ramp ? param.linearRampToValueAtTime(v, t) : param.setValueAtTime(v, t);

    // ── スピーカー用ボイス: 左右の振り + 後ろはこもる + 距離は音量と残響 ──
    function makeStereoVoice(wetBase) {
        const input = ctx.createGain();
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = 18000;
        const pan = ctx.createStereoPanner();
        const level = ctx.createGain();
        const sendGain = ctx.createGain();
        input.connect(tone);
        tone.connect(pan);
        pan.connect(level);
        level.connect(dry);
        input.connect(sendGain);
        sendGain.connect(send);
        const nodes = [input, tone, pan, level, sendGain];
        const voice = {
            input,
            pos: { az: 0, el: 0, dist: 1 },
            // place(t, az, el, dist, ramp) { // 旧シグネチャ。wetOv (残響量の上書き、省略可) を足しただけ
            place(t, az, el, dist, ramp, wetOv) {
                const a = az * DEG;
                const e = el * DEG;
                const n = nearness(dist);
                setP(pan.pan, t, clamp(Math.sin(a) * Math.cos(e) * (0.75 + 0.25 * n), -1, 1), ramp);
                setP(tone.frequency, t, 7000 + 11000 * (0.5 + 0.5 * Math.cos(a)), ramp);
                setP(level.gain, t, clamp(0.3 / Math.max(dist, 0.05), 0.3, 1.5), ramp);
                // setP(sendGain.gain, t, wetBase + 0.45 * (1 - n), ramp); // 旧
                setP(sendGain.gain, t, wetOv >= 0 ? wetOv : wetBase + 0.45 * (1 - n), ramp);
                voice.pos = { az, el, dist };
            },
            dispose() {
                for (const n of nodes) n.disconnect();
            },
        };
        return voice;
    }

    // ── 空間ボイス: HRTF + 近接 ILD 補強 + 近接効果 + 距離に応じた残響 ──
    function makeVoice(wetBase = 0.04) {
        if (SPK) return makeStereoVoice(wetBase);
        const input = ctx.createGain();
        const shelf = ctx.createBiquadFilter();
        shelf.type = 'lowshelf';
        shelf.frequency.value = 220;
        const pan = ctx.createPanner();
        pan.panningModel = 'HRTF';
        pan.distanceModel = 'linear';
        pan.rolloffFactor = 0; // 距離減衰は level で自前管理
        const split = ctx.createChannelSplitter(2);
        const gL = ctx.createGain();
        const gR = ctx.createGain();
        const merge = ctx.createChannelMerger(2);
        const level = ctx.createGain();
        const sendGain = ctx.createGain();
        input.connect(shelf);
        shelf.connect(pan);
        pan.connect(split);
        split.connect(gL, 0);
        split.connect(gR, 1);
        gL.connect(merge, 0, 0);
        gR.connect(merge, 0, 1);
        merge.connect(level);
        level.connect(dry);
        input.connect(sendGain);
        sendGain.connect(send);
        const nodes = [input, shelf, pan, split, gL, gR, merge, level, sendGain];
        const voice = {
            input,
            pos: { az: 0, el: 0, dist: 1 },
            // place(t, az, el, dist, ramp) { // 旧シグネチャ。wetOv (残響量の上書き、省略可) を足しただけ
            place(t, az, el, dist, ramp, wetOv) {
                const a = az * DEG;
                const e = el * DEG;
                const x = dist * Math.sin(a) * Math.cos(e);
                const y = dist * Math.sin(e);
                const z = -dist * Math.cos(a) * Math.cos(e);
                if (pan.positionX) {
                    setP(pan.positionX, t, x, ramp);
                    setP(pan.positionY, t, y, ramp);
                    setP(pan.positionZ, t, z, ramp);
                } else if (!ramp) {
                    pan.setPosition(x, y, z);
                }
                const n = nearness(dist);
                // 近い音源ほど耳間レベル差が開く (far-field HRTF では足りない分を補う)
                const s = Math.sin(a) * Math.cos(e);
                const att = Math.pow(10, (-12 * n * Math.abs(s)) / 20);
                setP(gL.gain, t, s > 0 ? att : 1, ramp);
                setP(gR.gain, t, s < 0 ? att : 1, ramp);
                setP(shelf.gain, t, 7 * n, ramp);
                setP(level.gain, t, distGain(dist), ramp);
                // setP(sendGain.gain, t, wetBase + 0.6 * (1 - n), ramp); // 旧
                setP(sendGain.gain, t, wetOv >= 0 ? wetOv : wetBase + 0.6 * (1 - n), ramp);
                voice.pos = { az, el, dist };
            },
            dispose() {
                for (const n of nodes) n.disconnect();
            },
        };
        return voice;
    }

    // 鳴り始める少し前に初期位置へ置く (HRTF の位置クロスフェードを無音中に済ませる)
    const preroll = (t) => Math.max(live ? ctx.currentTime : 0, t - 0.05);

    function later(t, fn) {
        if (!live) return;
        setTimeout(fn, Math.max(0, (t - ctx.currentTime) * 1000));
    }

    // ── 粒 1 個 ──
    // グレーの粒 = 帯域ノイズの微小クリック。sparkle の確率で RGBCMY の色の粒になる。
    function grain(t, target, amp, sparkle, maxLen = 1) {
        if (rnd() < sparkle && maxLen > 0.1) {
            const key = pick(KEYS);
            const f = RGBCMY[key] * (rnd() < 0.5 ? 4 : 8);
            const o = ctx.createOscillator();
            o.frequency.value = f * r(0.997, 1.003);
            const g = ctx.createGain();
            const d = r(0.03, 0.09);
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(amp * (SPK ? 0.5 : 0.35), t + 0.002);
            g.gain.exponentialRampToValueAtTime(1e-4, t + d);
            o.connect(g);
            g.connect(target);
            o.start(t);
            o.stop(t + d + 0.01);
            o.onended = () => g.disconnect();
            note(o, t);
            return key;
        }
        const s = ctx.createBufferSource();
        s.buffer = noise;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = rlog(1800, 9000);
        f.Q.value = r(0.6, 2.8);
        const g = ctx.createGain();
        const d = rlog(0.0015, 0.007);
        const pop = rnd() < 0.08 ? r(2, 3.2) : 1; // たまに強い粒 = 予測の中の不意打ち
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime((SPK ? 3 : 2.2) * amp * pop * Math.exp(r(-0.7, 0.3)), t + 0.0004);
        g.gain.exponentialRampToValueAtTime(1e-4, t + d);
        s.connect(f);
        f.connect(g);
        g.connect(target);
        s.start(t, rnd() * 1.9, d + 0.005);
        s.onended = () => g.disconnect();
        note(s, t);
        return pop > 1 ? 'pop' : null;
    }

    // ── 粒子雲: 頭の周りを回る emitter 群。半径と回転速度は timeline ──
    const cloud = {
        radius: timeline(0.8),
        spin: timeline(0.05), // 回転/秒
        angle: 0,
        wet: null, // astra 拡張: 残響量の上書き (null = 距離から自動)
        t: null,
        hist: [], // [{t, angle}] — 映像が任意時刻の回転角を引くため
        emitters: [],
    };
    for (let i = 0; i < cfg.emitters; i++) {
        cloud.emitters.push({
            v: makeVoice(0.04),
            phase: (i / cfg.emitters) * 360 + r(-20, 20),
            dir: i % 4 === 3 ? -1 : 1,
            speed: r(0.6, 1.4),
            elBase: r(-25, 35),
            elAmp: r(5, 20),
            elRate: r(0.05, 0.2),
            rMul: r(0.75, 1.3),
        });
    }
    function emitterAt(e, t, angle) {
        return {
            az: e.phase + angle * e.speed * e.dir,
            el: e.elBase + e.elAmp * Math.sin(t * e.elRate * 2 * Math.PI + e.phase),
            dist: valueAt(cloud.radius, t) * e.rMul,
        };
    }
    function placeCloud(t, ramp) {
        for (const e of cloud.emitters) {
            const p = emitterAt(e, t, cloud.angle);
            // e.v.place(t, p.az, p.el, p.dist, ramp); // 旧
            e.v.place(t, p.az, p.el, p.dist, ramp, cloud.wet ? valueAt(cloud.wet, t) : undefined);
        }
    }
    function angleAt(t) {
        const h = cloud.hist;
        if (!h.length) return 0;
        let lo = 0;
        let hi = h.length - 1;
        if (t >= h[hi].t) return h[hi].angle + 360 * valueAt(cloud.spin, t) * (t - h[hi].t);
        if (t <= h[0].t) return h[0].angle;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (h[mid].t <= t) lo = mid;
            else hi = mid;
        }
        const u = (t - h[lo].t) / (h[hi].t - h[lo].t);
        return h[lo].angle + (h[hi].angle - h[lo].angle) * u;
    }
    function planCloud(from, until) {
        const dt = 1 / CLOUD_HZ;
        if (cloud.t === null) {
            cloud.t = from;
            placeCloud(from, false);
            cloud.hist.push({ t: from, angle: cloud.angle });
        }
        while (cloud.t + dt <= until) {
            cloud.t += dt;
            cloud.angle += 360 * valueAt(cloud.spin, cloud.t) * dt;
            placeCloud(cloud.t, true);
            cloud.hist.push({ t: cloud.t, angle: cloud.angle });
        }
        // ライブでは直近だけ残す (オフライン書き出しは全部残して映像に使う)
        if (live && cloud.hist.length > CLOUD_HZ * 4) cloud.hist.splice(0, cloud.hist.length - CLOUD_HZ * 4);
    }

    // ── 粒の流れ (Poisson)。target 省略時は粒子雲のどれか ──
    const streams = [];
    function addStream(s) {
        s.next = s.t0;
        streams.push(s);
        return s;
    }
    function planStreams(until) {
        const floor = live ? ctx.currentTime + 0.01 : 0;
        for (let i = streams.length - 1; i >= 0; i--) {
            const s = streams[i];
            curStream = s;
            // s.la: この流れだけ先読みを短くする (ライブのみ)。密な流れを一度に大量に置くとメインスレッドを塞ぐため
            const lim = live && s.la ? Math.min(until, ctx.currentTime + s.la) : until;
            // while (s.next < until && s.next < s.t1) { // 旧 (lim === until の時と同じ)
            while (s.next < lim && s.next < s.t1) {
                const t = s.next;
                const dens = valueAt(s.density, t);
                s.next += dens > 0.01 ? -Math.log(1 - rnd()) / dens : 0.05;
                // astra 拡張ストリーム: 次の粒までの「量」(密度の積分で 1 が平均) を引き、0.25s ごとに密度を読み直しながら消化する。
                // 密度が 0 付近から立ち上がっても流れを飛び越さない。even (0..1) で間隔を均す (0 = Poisson のまま, 1 = 等間隔)
                const probe = s.probe;
                s.probe = false;
                if (s.x) {
                    if (s.need === undefined) s.need = -Math.log(1 - rnd()) * (1 - s.even) + s.even;
                    const step = dens > 0.01 ? s.need / dens : Infinity;
                    if (step > 0.25) {
                        s.next = t + 0.25;
                        s.need -= (dens > 0 ? dens : 0) * 0.25;
                        s.probe = true;
                    } else {
                        s.next = t + step;
                        s.need = undefined;
                    }
                }
                if (probe) continue;
                if (dens <= 0.01 || t < floor) continue;
                // astra 拡張: 「間」の中は鳴らさない / 音色つき・定位つきの流れは planX へ
                const q = quietFn ? quietFn(t) : Infinity;
                if (q <= 0 && !s.through) continue;
                if (s.x) {
                    planX(s, t, Math.min(s.t1 - t, q));
                    continue;
                }
                const amp = valueAt(s.amp, t);
                if (s.target) {
                    grain(t, s.target.input, amp, valueAt(s.sparkle, t), s.t1 - t);
                    continue;
                }
                const idx = Math.floor(rnd() * cloud.emitters.length);
                const kind = grain(t, cloud.emitters[idx].v.input, amp, valueAt(s.sparkle, t), s.t1 - t);
                if (cfg.events) {
                    const p = emitterAt(cloud.emitters[idx], t, angleAt(t));
                    emit({ type: 'grain', t, az: p.az, el: p.el, dist: p.dist, color: kind === 'pop' ? null : kind, pop: kind === 'pop', amp });
                }
            }
            if (s.next >= s.t1 && s.vs) {
                const vs = s.vs;
                later(s.t1 + 1.5, () => vs.forEach((v) => v.dispose()));
            }
            if (s.next >= s.t1) streams.splice(i, 1);
        }
        curStream = null;
    }

    // ── 常時モードの演出家: たまに撫でる / 叩く ──
    const director = { on: false, next: 0, quietUntil: 0 };
    function runDirector(from, until) {
        if (!director.on) return;
        if (director.next < from) director.next = from + r(3, 6);
        while (director.next < until) {
            const t = director.next;
            director.next += r(7, 15);
            if (t < director.quietUntil) continue;
            if (rnd() < 0.5) {
                const side = rnd() < 0.5 ? -1 : 1;
                brush({ at: t, dur: r(1.6, 2.6), from: side * 95, to: side * 265, amp: 0.8 });
            } else {
                taps({ at: t, dur: r(1.5, 3), amp: 0.8 });
            }
        }
    }

    let plannedTo = 0;
    function plan(until) {
        const from = Math.max(plannedTo, live ? ctx.currentTime : 0);
        if (until <= from) return;
        planCloud(from, until);
        planPlaced(from, until);
        planStreams(until);
        if (live && recent.length > 400) recent.splice(0, recent.length - 200);
        runDirector(from, until);
        plannedTo = until;
    }
    let timer = null;
    function clock() {
        if (timer || !live) return;
        plan(ctx.currentTime + LOOKAHEAD);
        timer = setInterval(() => plan(ctx.currentTime + LOOKAHEAD), 50);
    }

    // ── 公開 API ─────────────────────────────

    function cloudTo({ at, dur = 2, radius, spin }) {
        if (radius !== undefined) cloud.radius.to(at, dur, radius);
        if (spin !== undefined) cloud.spin.to(at, dur, spin);
    }

    function grains({ at, dur, density = 10, sparkle = 0.08, amp = 0.5 }) {
        return addStream({
            t0: at,
            t1: at + dur,
            density: keyframes(at, density),
            sparkle: keyframes(at, sparkle),
            amp: keyframes(at, amp),
        });
    }

    // 撫でる: 帯域ノイズのストローク + 毛先の細かい粒が、耳から耳へ移動する。
    // 低域 (息の帯域) は削ってあるので、息ではなく「刷毛 / 紙」に聞こえる。
    function brush({ at, dur = 2, from = -95, to = -265, el = 5, arc = 10, dist = 0.18, amp = 1 }) {
        emit({ type: 'brush', t: at, dur, from, to, el, arc, dist, amp });
        const v = makeVoice(0.03);
        const steps = Math.ceil(dur * 40);
        const ease = (u) => u * u * (3 - 2 * u);
        v.place(preroll(at), from, el, dist, false);
        for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const az = from + (to - from) * ease(u);
            v.place(at + u * dur, az, el + arc * Math.sin(Math.PI * u), dist * (1 + 0.3 * Math.sin(Math.PI * u)), true);
        }
        const shape = (t) => Math.pow(Math.sin(Math.PI * clamp((t - at) / dur, 0, 1)), 1.4);
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 0.9;
        bp.frequency.setValueAtTime(1700, at);
        bp.frequency.linearRampToValueAtTime(3800, at + dur * 0.5);
        bp.frequency.linearRampToValueAtTime(2300, at + dur);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1000;
        const env = ctx.createGain();
        const curve = new Float32Array(64);
        for (let i = 0; i < curve.length; i++) curve[i] = 0.09 * amp * shape(at + (i / (curve.length - 1)) * dur);
        env.gain.setValueAtTime(0, at);
        env.gain.setValueCurveAtTime(curve, at, dur);
        src.connect(bp);
        bp.connect(hp);
        hp.connect(env);
        env.connect(v.input);
        src.start(at, rnd() * 1.5);
        src.stop(at + dur + 0.05);
        addStream({ t0: at, t1: at + dur, density: 170, sparkle: 0, amp: (t) => 0.12 * amp * shape(t), target: v });
        later(at + dur + 1, () => v.dispose());
    }

    // 叩く: 指先で硬いものを叩く音。自由棒の固有振動比 1 : 2.756 : 5.404 で RGBCMY の高さ。
    function tap({ at, az = 95, el = 0, dist = 0.14, color, amp = 1 }) {
        const key = color || pick(KEYS);
        emit({ type: 'tap', t: at, az, el, dist, color: key, amp });
        const v = makeVoice(0.03);
        v.place(preroll(at), az, el, dist, false);
        const f0 = RGBCMY[key] * 2 * r(0.99, 1.01);
        const modes = [
            [1, 1, 0.09],
            [2.756, 0.45, 0.04],
            [5.404, 0.22, 0.018],
        ];
        for (const [ratio, a, decay] of modes) {
            const o = ctx.createOscillator();
            o.frequency.value = f0 * ratio;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, at);
            g.gain.linearRampToValueAtTime(0.09 * a * amp, at + 0.0015);
            g.gain.exponentialRampToValueAtTime(1e-4, at + decay * r(0.8, 1.25));
            o.connect(g);
            g.connect(v.input);
            o.start(at);
            o.stop(at + 0.15);
        }
        // 爪先の click
        const s = ctx.createBufferSource();
        s.buffer = noise;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2500;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.25 * amp, at);
        cg.gain.exponentialRampToValueAtTime(1e-4, at + 0.004);
        s.connect(hp);
        hp.connect(cg);
        cg.connect(v.input);
        s.start(at, rnd() * 1.9, 0.01);
        // 指の腹の thump (耳元の物理感)
        const th = ctx.createOscillator();
        // スピーカーは低域が出ないので 1 オクターブ上で「コツッ」の重みを出す
        th.frequency.setValueAtTime(SPK ? 320 : 160, at);
        th.frequency.exponentialRampToValueAtTime(SPK ? 170 : 85, at + 0.03);
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0, at);
        tg.gain.linearRampToValueAtTime(0.12 * amp, at + 0.002);
        tg.gain.exponentialRampToValueAtTime(1e-4, at + 0.035);
        th.connect(tg);
        tg.connect(v.input);
        th.start(at);
        th.stop(at + 0.05);
        later(at + 0.5, () => v.dispose());
    }

    // 叩くパターン: 左右の耳元で 1〜4 回ずつ、少し揺らぎのあるリズム
    function taps({ at, dur = 4, amp = 1, gap = [0.7, 1.6] }) {
        let t = at;
        let side = rnd() < 0.5 ? -1 : 1;
        while (t < at + dur) {
            const n = 1 + Math.floor(rnd() * 4);
            const color = pick(KEYS);
            const az = side * r(75, 115);
            const el = r(-10, 25);
            const dist = r(0.11, 0.2);
            for (let i = 0; i < n; i++) {
                tap({ at: t + i * r(0.09, 0.18), az: az + r(-6, 6), el, dist, color, amp: amp * r(0.7, 1) });
            }
            t += n * 0.14 + r(gap[0], gap[1]);
            if (rnd() < 0.7) side = -side;
        }
    }

    // ── ベッド: 110Hz の灰色の芯。110 と 110.1 のうなり = 10 秒の呼吸 ──
    const bed = { gain: null, lp: null, partials: [], oscs: [], level: 0, started: false, tl: timeline(0) };
    function ensureBed(at) {
        if (bed.started) return;
        bed.started = true;
        bed.gain = ctx.createGain();
        bed.gain.gain.value = 0;
        bed.lp = ctx.createBiquadFilter();
        bed.lp.type = 'lowpass';
        bed.lp.frequency.value = BED_LP;
        bed.lp.Q.value = 0.3;
        const bedSend = ctx.createGain();
        bedSend.gain.value = 0.25;
        bed.gain.connect(bed.lp);
        bed.lp.connect(dry);
        bed.lp.connect(bedSend);
        bedSend.connect(send);
        const add = (freq, type, g) => {
            const o = ctx.createOscillator();
            o.type = type;
            o.frequency.value = freq;
            const og = ctx.createGain();
            og.gain.value = g;
            o.connect(og);
            og.connect(bed.gain);
            o.start(at);
            bed.oscs.push(o);
            return og;
        };
        add(ROOT, 'sine', 1);
        add(ROOT + 0.1, 'sine', 0.55);
        add(ROOT * 1.5, 'sine', 0.16);
        if (SPK) {
            // ミッシング・ファンダメンタル: 3〜5 倍音だけでも脳は 110Hz の高さを聞く。
            // スマホ (〜650Hz 以下が出ない) 向けに、5 度と 8 度だけの上の倍音 (E5/A5/E6/A6) で光輪を足す。
            // 10 秒の呼吸 (ヘッドホン版の 0.1Hz うなり) は LFO で付ける。
            const voicing = ctx.createGain();
            voicing.gain.value = 0.7;
            const lfo = ctx.createOscillator();
            lfo.frequency.value = 0.1;
            const depth = ctx.createGain();
            depth.gain.value = 0.3;
            lfo.connect(depth);
            depth.connect(voicing.gain);
            lfo.start(at);
            bed.oscs.push(lfo);
            voicing.connect(bed.gain);
            for (const [k, g] of [[3, 0.45], [4, 0.42], [5, 0.3], [6, 0.3], [8, 0.26], [12, 0.12], [16, 0.06]]) {
                const o = ctx.createOscillator();
                o.frequency.value = ROOT * k;
                const og = ctx.createGain();
                og.gain.value = g;
                o.connect(og);
                og.connect(voicing);
                o.start(at);
                bed.oscs.push(o);
            }
        }
        // 倍音 2x〜7x は frisson の溜めで順に灯る
        for (let k = 2; k <= 7; k++) bed.partials.push({ k, g: add(ROOT * k, 'sine', 0) });
    }
    function bedOn({ at, fade = 4, level = 0.025 }) {
        ensureBed(at);
        bed.gain.gain.setValueAtTime(bed.level, at);
        bed.gain.gain.linearRampToValueAtTime(level, at + fade);
        bed.tl.to(at, fade, level);
        bed.level = level;
    }
    function bedOff({ at, fade = 3 }) {
        if (!bed.started) return;
        bed.gain.gain.setValueAtTime(bed.level, at);
        bed.gain.gain.linearRampToValueAtTime(0, at + fade);
        bed.tl.to(at, fade, 0);
        bed.level = 0;
    }

    // ── frisson: 接近 (looming) → 間 → RGBCMY 開花。開花の時刻を返す ──
    // astra 拡張オプション (すべて省略時は従来どおり):
    //   body: false     … 開花の E2 の体鳴りを出さない (低い一打は呼び出し側が 1 つだけ鳴らす)
    //   bed: false      … エンジンの 110Hz の芯に触らない (起動もしない)
    //   approach: false … 溜めと「間」を作らず、at + build + silence に開花だけ置く (間とタップは呼び出し側)。
    //                     この経路は bloomPrepare() に任せる (芯には触らない)
    //   prepare: true   … (approach:false のみ) 開花を at に「準備」だけして { fire(時刻, shape), cancel() } を返す。
    //                     発振器とボイスを先に作っておくので、fire は軽く、鳴り始める前なら何度でも時刻を直せる
    //   shape: { burst, decay, tail, peak, floor, grainEnd, densEnd } … 開花の包絡。「爆ぜる burst 秒 + 減衰 decay 秒」→ 柔らかい尾 tail 秒
    //          (floor = 減衰後の音量比 / grainEnd, densEnd = 減衰後の色の粒の音量比と密度)
    // function frisson({ at, build = 10, silence = 0.75, amp = 1 }) { // 旧シグネチャ
    function frisson({ at, build = 10, silence = 0.75, amp = 1, body = true, bed: useBed = true, approach = true, shape = null, prepare = false, life = 12 }) {
        const tPeak = at + build;
        const tBloom = tPeak + silence;
        director.quietUntil = Math.max(director.quietUntil, tBloom + 4);
        if (!approach) {
            const b = bloomPrepare({ at, amp, body, shape, life });
            if (prepare) return b;
            b.fire(tBloom);
            return tBloom;
        }
        // ensureBed(at); // 旧: 常に芯を起動
        if (useBed) ensureBed(at);
        const base = bed.level || 0.025;
        emit({ type: 'frisson', t: at, build, silence, tPeak, tBloom, wheel: WHEEL });

        // 1) 溜め: 粒子雲が遠く (1.6m) から耳元 (13cm) へ迫り、回転が加速、粒が増える
        cloudTo({ at, dur: 0.01, radius: 1.6 });
        cloudTo({ at: at + 0.01, dur: build, radius: 0.13, spin: 0.7 });
        grains({
            at,
            dur: build,
            density: [[0, 12], [build * 0.6, 45], [build, 150]],
            sparkle: [[0, 0.04], [build, 0.3]],
            amp: [[0, 0.4 * amp], [build, 0.55 * amp]],
        });
        if (useBed) {
            // 倍音が 2x から順に灯り、ローパスが開く (= グレーの中の虹が見えてくる)
            bed.partials.forEach((p, i) => {
                const t = at + build * (0.1 + 0.13 * i);
                p.g.gain.setValueAtTime(0, t);
                p.g.gain.linearRampToValueAtTime([0.35, 0.25, 0.18, 0.12, 0.09, 0.07][i], t + 1.2);
            });
            bed.lp.frequency.setValueAtTime(BED_LP, at);
            bed.lp.frequency.exponentialRampToValueAtTime(5000, tPeak);
            bed.gain.gain.setValueAtTime(bed.level, at);
            bed.gain.gain.linearRampToValueAtTime(base, at + 0.5);
            bed.gain.gain.linearRampToValueAtTime(base * 1.8, tPeak);
            bed.tl.to(at, 0.5, base);
            bed.tl.to(at + 0.5, build - 0.5, base * 1.8);
            bed.tl.to(tPeak, 0.012, 0);
        }
        // 上昇するノイズの渦 (共鳴の強い細い帯域 = 息には聞こえない)
        {
            const v = makeVoice(0.02);
            const steps = Math.ceil(build * 30);
            v.place(preroll(at), 0, 0, 1.8, false);
            for (let k = 0; k <= steps; k++) {
                const u = k / steps;
                v.place(at + u * build, 720 * u * u, 10 * Math.sin(6 * u), 1.8 - 1.65 * u, true);
            }
            const src = ctx.createBufferSource();
            src.buffer = noise;
            src.loop = true;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.Q.value = 6;
            bp.frequency.setValueAtTime(1500, at);
            bp.frequency.exponentialRampToValueAtTime(9000, tPeak);
            const g = ctx.createGain();
            g.gain.setValueAtTime(1e-4, at);
            g.gain.exponentialRampToValueAtTime(0.12 * amp, tPeak - 0.02);
            g.gain.linearRampToValueAtTime(0, tPeak);
            src.connect(bp);
            bp.connect(g);
            g.connect(v.input);
            src.start(at);
            src.stop(tPeak + 0.01);
            later(tPeak + 1, () => v.dispose());
        }

        // 2) 間: 全部が一瞬で消える。残響も切る (余韻が残ると「間」にならない)
        if (useBed) {
            bed.gain.gain.linearRampToValueAtTime(0, tPeak + 0.012);
            bed.lp.frequency.setValueAtTime(BED_LP, tPeak + 0.05);
            for (const p of bed.partials) p.g.gain.setValueAtTime(0, tPeak + 0.03);
        }
        wet.gain.setValueAtTime(0.7, tPeak);
        wet.gain.linearRampToValueAtTime(0, tPeak + 0.02);
        wet.gain.setValueAtTime(0, tBloom - 0.01);
        wet.gain.linearRampToValueAtTime(0.7, tBloom);
        // 無音の中、右耳のすぐ横で一度だけ叩く = 「ずっといた自分に気づく」
        tap({ at: tPeak + silence * 0.5, az: 95, el: 5, dist: 0.1, color: 'C', amp: 0.9 * amp });

        // 3) 開花: RGBCMY の 6 音が色相環の位置で頭の周りに灯る (灰色の芯 110Hz は抜く = 101%)
        WHEEL.forEach(([key, az], i) => {
            const v = makeVoice(0.0);
            // const t = tBloom + i * 0.025; // 旧
            const t = tBloom + i * (shape ? 0.008 : 0.025); // 爆ぜる時は 6 色をほぼ同時に
            const bloomEnd = shape ? t + shape.burst + shape.decay + shape.tail : t + 10;
            const hb = hold(v, bloomEnd + 0.1, [], false); // fadeAll / hush で途中でも消せるように
            v.place(preroll(tBloom), az, r(-5, 25), 2.4, false);
            v.place(tBloom + 9, az + 30, 10, 1.3, true);
            const f = RGBCMY[key];
            // スピーカーは基音 (C4〜D5) が痩せるので 2 倍音を厚くする
            const partials = SPK
                ? [[1, 'sine', 1], [2, 'sine', 0.45], [3, 'triangle', 0.15]]
                : [[1, 'sine', 1], [2, 'sine', 0.22], [3, 'triangle', 0.05]];
            for (const [mul, type, a] of partials) {
                const o = ctx.createOscillator();
                o.type = type;
                o.frequency.value = f * mul * r(0.998, 1.002);
                const g = ctx.createGain();
                g.gain.setValueAtTime(0, t);
                if (shape) {
                    // 爆ぜる (burst の間いちばん明るい) → decay で柔らかい尾へ → tail で消える
                    const P = 0.055 * a * amp * (shape.peak ?? 1.6);
                    g.gain.linearRampToValueAtTime(P, t + 0.012);
                    g.gain.linearRampToValueAtTime(P * 0.85, t + shape.burst);
                    g.gain.exponentialRampToValueAtTime(P * (shape.floor ?? 0.16), t + shape.burst + shape.decay);
                    g.gain.exponentialRampToValueAtTime(1e-4, bloomEnd);
                } else {
                    g.gain.linearRampToValueAtTime(0.055 * a * amp, t + 0.05);
                    g.gain.linearRampToValueAtTime(0.035 * a * amp, t + 1.6);
                    g.gain.exponentialRampToValueAtTime(1e-4, t + 10);
                }
                o.connect(g);
                // g.connect(v.input); // 旧: 直結 (hb.out は gain 1 なので音は同じ)
                g.connect(hb.out);
                o.start(t);
                // o.stop(t + 10.1); // 旧
                o.stop(bloomEnd + 0.1);
                hb.srcs.push(o);
            }
            later(tBloom + 11, () => v.dispose());
        });
        // 5 度 (E2) の体の鳴り — root を抜いて 5th を露出 (cosmos-audio-harmonic の cross flash と同じ思想)
        // スピーカーでは E2 自体が出ないので、その倍音 (E3 / B3 / E4) で同じ高さを感じさせる
        // for (const [mul, a] of SPK ? [[1, 1], [2, 0.6], [3, 0.4], [4, 0.25]] : [[1, 1]]) { // 旧: 常に鳴らす
        for (const [mul, a] of !body ? [] : SPK ? [[1, 1], [2, 0.6], [3, 0.4], [4, 0.25]] : [[1, 1]]) {
            const o = ctx.createOscillator();
            o.frequency.value = ROOT * 0.75 * mul;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, tBloom);
            g.gain.linearRampToValueAtTime(0.1 * a * amp, tBloom + 0.03);
            g.gain.exponentialRampToValueAtTime(1e-4, tBloom + 3.5);
            o.connect(g);
            g.connect(dry);
            o.start(tBloom);
            o.stop(tBloom + 3.6);
        }
        // 色の粒が頭の内側から宇宙へ弾け出る (視点の転換: 内 → 外)
        cloudTo({ at: tBloom, dur: 0.01, radius: 0.1, spin: 0.6 });
        cloudTo({ at: tBloom + 0.01, dur: 3, radius: 3 });
        cloudTo({ at: tBloom + 3, dur: 5, spin: 0.05 });
        if (shape) {
            // 色の粒も「爆ぜる + 減衰」に合わせる (尾は呼び出し側の次の演出が引き継ぐ)
            const b = shape.burst;
            const e = shape.burst + shape.decay;
            // through: 開花は「間」の終わりそのものなので、間の判定に巻き込まれない
            grains({
                at: tBloom,
                dur: e + 0.5,
                density: [[0, 260], [b, 190], [b + shape.decay * 0.25, 80], [b + shape.decay * 0.5, 36], [e, shape.densEnd ?? 12], [e + 0.5, 2]],
                sparkle: 0.6,
                amp: [[0, 0.62 * amp], [b, 0.6 * amp], [b + shape.decay * 0.3, 0.34 * amp], [e, 0.62 * (shape.grainEnd ?? 0.35) * amp], [e + 0.5, 0.4 * (shape.grainEnd ?? 0.35) * amp]],
            }).through = true;
        } else {
            grains({
                at: tBloom,
                dur: 7,
                density: [[0, 220], [0.5, 120], [2, 40], [7, 4]],
                sparkle: 0.55,
                amp: 0.6 * amp,
            });
        }
        // 灰色の芯が戻る (中に虹を抱えたまま)
        if (useBed) {
            bed.gain.gain.setValueAtTime(0, tBloom + 2.5);
            bed.gain.gain.linearRampToValueAtTime(base, tBloom + 7.5);
            bed.tl.to(tBloom + 2.5, 5, base);
            bed.level = base;
        }
        return tBloom;
    }

    // 常時モード (HP 想定): 灰色の芯 + まばらな粒 + たまに撫でる/叩く
    function ambient({ at, level = 0.022 }) {
        bedOn({ at, fade: 5, level });
        cloudTo({ at, dur: 4, radius: 0.7, spin: 0.05 });
        director.on = true;
        director.next = at + r(4, 7);
        return addStream({
            t0: at,
            t1: Infinity,
            density: (t) => 5 + 3 * Math.sin(t * 0.07) + 2 * Math.sin(t * 0.23),
            sparkle: 0.07,
            amp: 0.4,
        });
    }
    function ambientOff({ at }) {
        director.on = false;
        for (const s of streams) if (s.t1 === Infinity) s.t1 = at;
        bedOff({ at, fade: 2 });
    }

    // カーソル追従: 動かした分だけ、その方向の耳元で粒が鳴る (止まれば無音)。
    // x, y は -1..1 (y は上が +)。「見られている = personal attention」を声なしで作る。
    let ptr = null;
    function pointer(x, y) {
        const now = ctx.currentTime;
        const az = clamp(x, -1, 1) * 100;
        const el = clamp(y, -1, 1) * 35;
        if (!ptr) {
            ptr = { v: makeVoice(0.03), x, y, t: now };
            ptr.v.place(now, az, el, 0.22, false);
            return;
        }
        const dt = clamp(now - ptr.t, 0.001, 0.25);
        const speed = Math.hypot(x - ptr.x, y - ptr.y) / dt;
        ptr.v.place(now + 0.04, az, el, 0.22, true);
        const expected = Math.min(90, speed * 40) * dt;
        const n = Math.min(8, Math.floor(expected) + (rnd() < expected % 1 ? 1 : 0));
        for (let i = 0; i < n; i++) {
            const t = now + 0.02 + rnd() * dt;
            const kind = grain(t, ptr.v.input, 0.45, 0.06);
            emit({ type: 'grain', t, az, el, dist: 0.22, color: kind === 'pop' ? null : kind, pop: kind === 'pop', amp: 0.45 });
        }
        ptr.x = x;
        ptr.y = y;
        ptr.t = now;
    }
    // 商品カードの hover など: その側の耳元で 1 回叩く
    function hover({ side = 1, color } = {}) {
        tap({ at: ctx.currentTime + 0.01, az: side * 95, el: 8, dist: 0.15, color, amp: 0.7 });
    }

    // 譜面の終わり: 全体をフェードし、芯を止めてから master を戻す (ライブで続けて鳴らせるように)
    function fadeOut({ at, dur = 3 }) {
        master.gain.setValueAtTime(cfg.gain, at);
        master.gain.linearRampToValueAtTime(0, at + dur);
        bedOff({ at: at + dur, fade: 0.05 });
        master.gain.setValueAtTime(0, at + dur + 0.1);
        master.gain.linearRampToValueAtTime(cfg.gain, at + dur + 0.2);
        fadeTl.to(at, dur, 0);
        fadeTl.to(at + dur + 0.1, 0.1, 1);
        emit({ type: 'fade', t: at, dur });
    }
    function setGain(g) {
        cfg.gain = g;
        master.gain.setTargetAtTime(g, ctx.currentTime, 0.05);
    }

    // ═════════════════════════════════════════════════════════════
    // astra 拡張 (2026-12): 音色つき・定位つきの粒 / 持続音 / 「間」/ まとめて消す
    // ここから下の API を呼ばない限り、従来の音は 1 サンプルも変わらない。
    // ═════════════════════════════════════════════════════════════

    // 直近に予約した粒 (hush で「間」に食い込む分を止める)
    const recent = [];
    let curStream = null; // いま粒を置いている流れ (planStreams が設定)
    function note(n, t) {
        recent.push({ n, t, s: curStream });
    }
    // 「間」: fn(t) = 次の間まであと何秒か (0 以下 = 今が間 / Infinity = 予定なし)。null で解除
    let quietFn = null;
    function quiet(fn) {
        quietFn = fn || null;
    }

    // ヘッドホンは glue + makeup が無いぶん持続音が小さく聞こえるので、新しい持続音だけ持ち上げる
    const SUS = SPK ? 1 : 3;
    // 持続音の登録簿。out (gain 1) を通しておくと、fadeAll / hush で途中でも消せる
    const held = new Set();
    function hold(v, tEnd, srcs = [], own = true) {
        const out = ctx.createGain();
        out.connect(v.input);
        const h = { out, srcs, tEnd, killed: false };
        held.add(h);
        later(tEnd + 0.4, () => {
            held.delete(h);
            out.disconnect();
            if (own) v.dispose();
        });
        return h;
    }
    function kill(h, at, fade) {
        if (h.killed || at >= h.tEnd) return;
        h.killed = true;
        h.out.gain.setValueAtTime(1, at);
        h.out.gain.linearRampToValueAtTime(0, at + fade);
        for (const src of h.srcs) {
            try {
                src.stop(at + fade + 0.005);
            } catch (e) {
                /* まだ start していない等 */
            }
        }
    }

    // 数値 | [[相対秒, 値], ...] → 相対秒 x の値 (折れ線)
    function pathAt(spec, x) {
        if (!Array.isArray(spec)) return spec;
        if (x <= spec[0][0]) return spec[0][1];
        for (let i = 1; i < spec.length; i++) {
            if (x <= spec[i][0]) {
                const [t0, v0] = spec[i - 1];
                const [t1, v1] = spec[i];
                return v0 + (v1 - v0) * ((x - t0) / Math.max(t1 - t0, 1e-6));
            }
        }
        return spec[spec.length - 1][1];
    }
    // ボイスを at から dur 秒、az / el / dist の折れ線に沿って動かす
    function placePath(v, at, dur, az, el, dist, wetOv) {
        v.place(preroll(at), pathAt(az, 0), pathAt(el, 0), pathAt(dist, 0), false, wetOv);
        if (!Array.isArray(az) && !Array.isArray(el) && !Array.isArray(dist)) return;
        const steps = Math.max(2, Math.ceil(dur * 30));
        for (let k = 0; k <= steps; k++) {
            const x = (k / steps) * dur;
            v.place(at + x, pathAt(az, x), pathAt(el, x), pathAt(dist, x), true, wetOv);
        }
    }

    // ── 音色つきの粒 ──
    //   paper  … 乾いた紙のパチパチ (低めの帯域・短い)        = CMY / 物質
    //   glass  … ガラスの粒 (RGBCMY の高さで短く鳴る)          = RGB / 光
    //   matte  … 曇った粒 (こもって柔らかい・立ち上がりが丸い)  = 50% グレー
    //   dark   … 暗く締まった粒 (低く短く硬い)                 = 高密度
    //   silver … 細く高い銀の霞 (細い帯域・柔らかい)            = 磨かれた銀
    //   color  … 色の粒 (RGBCMY の正弦波。pitch で音高を動かせる)
    const NOISE_GRAIN = {
        paper: { f: [850, 2500], q: [0.7, 1.6], d: [0.004, 0.013], atk: 0.0006, g: 1.0 },
        matte: { f: [750, 1700], q: [0.4, 0.9], d: [0.008, 0.02], atk: 0.003, g: 0.75 },
        dark: { f: SPK ? [600, 1600] : [320, 1200], q: [1, 2.4], d: [0.002, 0.006], atk: 0.0004, g: 1.15 },
        silver: { f: [3600, 6800], q: [3, 7], d: [0.02, 0.055], atk: 0.004, g: 1.5 },
    };
    function grainT(t, target, amp, timbre, pitch = 1, maxLen = 1) {
        if (timbre === 'glass' || timbre === 'color') {
            const key = pick(KEYS);
            const glass = timbre === 'glass';
            const f = RGBCMY[key] * 8 * pitch * r(0.995, 1.005); // 2.1〜4.7kHz (pitch 1)
            const d = Math.min(glass ? r(0.07, 0.19) : r(0.05, 0.11), Math.max(0.012, maxLen - 0.006));
            const a = amp * (SPK ? 0.5 : 0.35) * (glass ? 0.8 : 1);
            // ガラスは自由棒の 2 つ目の固有振動 (×2.756) を短く足す = 硬い面の「チン」
            for (const [mul, pa, pd] of glass ? [[1, 1, 1], [2.756, 0.22, 0.35]] : [[1, 1, 1]]) {
                if (f * mul > 14000) continue;
                const o = ctx.createOscillator();
                o.frequency.value = f * mul;
                const g = ctx.createGain();
                g.gain.setValueAtTime(0, t);
                g.gain.linearRampToValueAtTime(a * pa, t + 0.0015);
                g.gain.exponentialRampToValueAtTime(1e-4, t + Math.max(0.01, d * pd));
                o.connect(g);
                g.connect(target);
                o.start(t);
                o.stop(t + d * pd + 0.01);
                o.onended = () => g.disconnect();
                note(o, t);
            }
            return key;
        }
        const k = NOISE_GRAIN[timbre] || NOISE_GRAIN.paper;
        const n = timbre === 'paper' && rnd() < 0.22 ? 2 : 1; // 紙はたまに二度鳴る (折れる音)
        for (let i = 0; i < n; i++) {
            const t0 = t + i * r(0.009, 0.02);
            const s = ctx.createBufferSource();
            s.buffer = noise;
            const f = ctx.createBiquadFilter();
            f.type = 'bandpass';
            f.frequency.value = Math.min(12000, rlog(k.f[0], k.f[1]) * pitch);
            f.Q.value = r(k.q[0], k.q[1]);
            const g = ctx.createGain();
            const d = rlog(k.d[0], k.d[1]);
            g.gain.setValueAtTime(0, t0);
            g.gain.linearRampToValueAtTime((SPK ? 3 : 2.2) * amp * k.g * Math.exp(r(-0.6, 0.25)), t0 + k.atk);
            g.gain.exponentialRampToValueAtTime(1e-4, t0 + k.atk + d);
            s.connect(f);
            f.connect(g);
            g.connect(target);
            s.start(t0, rnd() * 1.9, k.atk + d + 0.005);
            s.onended = () => g.disconnect();
            note(s, t0);
        }
        return null;
    }

    // 拡張ストリームの粒 1 個
    function planX(s, t, maxLen) {
        const amp = valueAt(s.amp, t);
        if (!(amp > 0.0005)) return;
        let tb = typeof s.timbre === 'function' ? s.timbre(t) : s.timbre;
        if (tb && typeof tb === 'object') tb = rnd() < tb.mix ? tb.b : tb.a;
        const target = s.vs
            ? s.vs[Math.floor(rnd() * s.vs.length)].input
            : cloud.emitters[Math.floor(rnd() * cloud.emitters.length)].v.input;
        const sp = valueAt(s.sparkle, t);
        if (!tb || tb === 'grey') {
            grain(t, target, amp, sp, maxLen);
            return;
        }
        const pitch = valueAt(s.pitch, t);
        if (sp > 0 && rnd() < sp && maxLen > 0.1) grainT(t, target, amp, 'color', pitch, maxLen);
        else grainT(t, target, amp, tb, pitch, maxLen);
    }
    // 定位つきストリームのボイスを動かす (粒子雲と同じ 15Hz)
    function placeStream(s, t, ramp) {
        const az = valueAt(s.pos.az, t);
        if (!(az === az)) return; // NaN = 進行が止まっている。動かさない
        const el = valueAt(s.pos.el, t);
        const dist = valueAt(s.pos.dist, t);
        const sp = valueAt(s.pos.spread, t);
        const wetOv = s.pos.wet === undefined ? undefined : valueAt(s.pos.wet, t);
        const n = s.vs.length;
        s.vs.forEach((v, k) => v.place(t, az + (n > 1 ? sp * ((k / (n - 1)) * 2 - 1) : 0), el + (k % 2 ? 6 : -4), dist, ramp, wetOv));
    }
    function planPlaced(from, until) {
        const dt = 1 / CLOUD_HZ;
        for (const s of streams) {
            if (!s.vs) continue;
            if (s.pt === undefined) s.pt = Math.max(from, s.t0);
            while (s.pt + dt <= until) {
                s.pt += dt;
                placeStream(s, s.pt, true);
            }
        }
    }

    /**
     * 音色つきの粒の流れ。az を渡すとその方向に置く (渡さなければ粒子雲から鳴る)。
     * density / amp / pitch / sparkle / az / dist / spread / wet は 数値 | 関数(t) | [[相対秒, 値], ...]
     * timbre は 'grey'|'paper'|'glass'|'matte'|'dark'|'silver'|'color' | 関数(t) | { a, b, mix }
     * even (0..1) は粒の間隔の均し具合 (0 = 完全にランダム / 大きいほど長い穴が空かない)
     */
    function stream({ at, dur = 3600, density = 10, amp = 0.5, timbre = 'grey', pitch = 1, sparkle = 0, az, el = 0, dist = 0.4, spread = 0, voices = 1, wet, through = false, even = 0 }) {
        const s = {
            t0: at,
            t1: at + dur,
            density: keyframes(at, density),
            sparkle: keyframes(at, sparkle),
            amp: keyframes(at, amp),
            pitch: keyframes(at, pitch),
            timbre,
            through,
            even: clamp(even, 0, 1),
            x: true,
        };
        if (az !== undefined) {
            s.vs = [];
            for (let i = 0; i < voices; i++) s.vs.push(makeVoice(0));
            s.pos = { az: keyframes(at, az), el: keyframes(at, el), dist: keyframes(at, dist), spread: keyframes(at, spread), wet: wet === undefined ? undefined : keyframes(at, wet) };
            placeStream(s, preroll(at), false);
        }
        s.end = ({ at: t, fade = 0.6 }) => endStream(s, t, fade);
        return addStream(s);
    }
    function endStream(s, at, fade) {
        if (s.t1 <= at) return;
        const a0 = s.amp;
        s.amp = (t) => valueAt(a0, t) * clamp(1 - (t - at) / Math.max(fade, 1e-3), 0, 1);
        s.t1 = Math.min(s.t1, at + fade);
    }

    // 粒子雲の半径・回転・残響を関数(t) で持つ (進行に同期させる用)。null で通常の timeline に戻す
    function cloudFn(f) {
        const t = live ? ctx.currentTime : plannedTo;
        if (!f) {
            cloud.radius = timeline(valueAt(cloud.radius, t));
            cloud.spin = timeline(valueAt(cloud.spin, t));
            cloud.wet = null;
            return;
        }
        const wrap = (fn) => ({ at: fn, to() {} }); // to() は無視 = 呼び出し側が雲を握る
        if (f.radius) cloud.radius = wrap(f.radius);
        if (f.spin) cloud.spin = wrap(f.spin);
        cloud.wet = f.wet ? wrap(f.wet) : null;
    }

    /**
     * 持続する純音。freq / az / el / dist / amp は 数値 | [[相対秒, 値], ...]。
     * freq の折れ線は指数補間 (= グリッサンド)。amp を折れ線で渡すと attack / release は使わない。
     */
    function tone({ at, dur = 1, freq = 440, amp = 0.05, attack = 0.02, release = 0.08, az = 0, el = 0, dist = 0.5, wet = 0.1, partials = [[1, 1]], shimmer = 0 }) {
        const v = makeVoice(0);
        const tEnd = at + dur;
        const h = hold(v, tEnd + 0.05);
        placePath(v, at, dur, az, el, dist, wet);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, at);
        if (Array.isArray(amp)) {
            for (const [x, a] of amp) env.gain.linearRampToValueAtTime(a * SUS, at + Math.max(x, 0.002));
        } else {
            env.gain.linearRampToValueAtTime(amp * SUS, at + attack);
            env.gain.setValueAtTime(amp * SUS, Math.max(at + attack, tEnd - release));
        }
        env.gain.linearRampToValueAtTime(0, tEnd);
        env.connect(h.out);
        for (const [mul, a] of partials) {
            for (const cents of shimmer ? [-shimmer, shimmer] : [0]) {
                const o = ctx.createOscillator();
                o.detune.value = cents;
                if (Array.isArray(freq)) {
                    o.frequency.setValueAtTime(Math.min(freq[0][1] * mul, 20000), at);
                    for (let i = 1; i < freq.length; i++) o.frequency.exponentialRampToValueAtTime(Math.min(freq[i][1] * mul, 20000), at + freq[i][0]);
                } else {
                    o.frequency.value = freq * mul;
                }
                const g = ctx.createGain();
                g.gain.value = a * (shimmer ? 0.5 : 1);
                o.connect(g);
                g.connect(env);
                o.start(at);
                o.stop(tEnd + 0.03);
                h.srcs.push(o);
            }
        }
        return h;
    }

    // グリッサンド: freqs を等間隔で滑らかに通り抜けながら from → to へ動く細い線
    function gliss({ at, dur = 0.4, freqs, from = -70, to = 70, el = 0, dist = 0.3, amp = 0.05, wet = 0.15, partials = [[1, 1], [2, 0.25]], shimmer = 3 }) {
        const fs = freqs || KEYS.split('').map((k) => RGBCMY[k] * 4);
        const n = fs.length - 1;
        return tone({
            at,
            dur,
            freq: fs.map((f, i) => [(i / n) * dur * 0.92, f]),
            az: [[0, from], [dur, to]],
            el,
            dist,
            amp: [[dur * 0.12, amp], [dur * 0.55, amp * 0.8], [dur, 0]],
            wet,
            partials,
            shimmer,
        });
    }

    // ガラスの小さな鐘 (自由棒の固有振動比。基音にごく浅いうなり = 薄膜の揺らぎ)
    function bell({ at, freq, color, octave = 4, az = 0, el = 0, dist = 0.6, amp = 1, decay = 1.4, wet = 0.3 }) {
        const f0 = freq || RGBCMY[color || pick(KEYS)] * octave;
        const v = makeVoice(0);
        const h = hold(v, at + decay + 0.05);
        v.place(preroll(at), az, el, dist, false, wet);
        for (const [ratio, a, dm, cents] of [[1, 1, 1, 0], [1, 0.45, 0.8, 7], [2.756, 0.28, 0.45, 0], [5.404, 0.09, 0.2, 0]]) {
            if (f0 * ratio > 15000) continue;
            const o = ctx.createOscillator();
            o.frequency.value = f0 * ratio;
            o.detune.value = cents;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, at);
            g.gain.linearRampToValueAtTime(0.05 * a * amp * SUS, at + 0.003);
            g.gain.exponentialRampToValueAtTime(1e-4, at + decay * dm);
            o.connect(g);
            g.connect(h.out);
            o.start(at);
            o.stop(at + decay * dm + 0.02);
            h.srcs.push(o);
        }
        return h;
    }

    // 白いささやき: 広い帯域のノイズがふわっと立ち、高い方へ細くなって消える (RGB を混ぜると白)
    function whisper({ at, dur = 2.4, attack = 0.7, amp = 1, az = 0, el = 0, dist = 0.5, wet = 0.12 }) {
        const v = makeVoice(0);
        const tEnd = at + dur;
        const h = hold(v, tEnd + 0.05);
        v.place(preroll(at), az, el, dist, false, wet);
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600;
        bp.Q.value = 0.35;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.Q.value = 0.5;
        hp.frequency.setValueAtTime(500, at);
        hp.frequency.setValueAtTime(500, at + attack);
        hp.frequency.exponentialRampToValueAtTime(6500, tEnd); // 細くなる
        const env = ctx.createGain();
        const A = 0.05 * amp * SUS;
        const curve = new Float32Array(96);
        for (let i = 0; i < curve.length; i++) {
            const x = (i / (curve.length - 1)) * dur;
            const up = clamp(x / attack, 0, 1);
            const down = clamp((dur - x) / (dur - attack), 0, 1);
            curve[i] = A * up * up * (3 - 2 * up) * Math.pow(down, 1.6);
        }
        env.gain.setValueAtTime(0, at);
        env.gain.setValueCurveAtTime(curve, at, dur);
        src.connect(bp);
        bp.connect(hp);
        hp.connect(env);
        env.connect(h.out);
        src.start(at, rnd() * 1.5);
        src.stop(tEnd + 0.03);
        h.srcs.push(src);
        return h;
    }

    // スイッチの「カチッ」: 乾いた 2 つの小さな打点 (カ = 低め / チ = 高め)。残響なし
    function click({ at, az = 0, el = 0, dist = 0.3, amp = 1 }) {
        const v = makeVoice(0);
        v.place(preroll(at), az, el, dist, false, 0);
        for (const [dt, fN, fS, a] of [[0, 2300, 1900, 1], [0.034, 4200, 3300, 0.7]]) {
            const t = at + dt;
            const s = ctx.createBufferSource();
            s.buffer = noise;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = fN;
            bp.Q.value = 1.2;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(0.5 * a * amp, t + 0.0004);
            g.gain.exponentialRampToValueAtTime(1e-4, t + 0.006);
            s.connect(bp);
            bp.connect(g);
            g.connect(v.input);
            s.start(t, rnd() * 1.9, 0.012);
            const o = ctx.createOscillator();
            o.frequency.value = fS;
            const og = ctx.createGain();
            og.gain.setValueAtTime(0, t);
            og.gain.linearRampToValueAtTime(0.06 * a * amp, t + 0.0008);
            og.gain.exponentialRampToValueAtTime(1e-4, t + 0.012);
            o.connect(og);
            og.connect(v.input);
            o.start(t);
            o.stop(t + 0.03);
        }
        later(at + 0.5, () => v.dispose());
    }

    // 銀のきらめき: 細い銀の粒が左右に広がって散り、小さな鐘が 2 つ残る
    function shimmer({ at, dur = 0.9, az = 0, spread = 80, dist = 0.8, amp = 1, wet = 0.4 }) {
        stream({
            at,
            dur,
            timbre: 'silver',
            density: [[0, 110], [dur * 0.3, 70], [dur, 4]],
            amp: [[0, 0.42 * amp], [dur, 0.12 * amp]],
            pitch: [[0, 0.9], [dur, 1.2]],
            az,
            spread: [[0, spread * 0.25], [dur, spread]],
            voices: 3,
            dist,
            wet,
        });
        bell({ at: at + 0.02, freq: 3520, az: az - spread * 0.4, dist, amp: 0.3 * amp, decay: 0.8, wet });
        bell({ at: at + 0.14, freq: 4698.6, az: az + spread * 0.4, dist, amp: 0.2 * amp, decay: 0.7, wet });
    }

    // 輪の床 (astra P3 の o): RGBCMY 6 音の静かな和音。止まらずに鳴り続け、set() で動かす。
    //   スマホのスピーカーで聞こえるよう、力は 1〜5kHz (各色の ×4 / ×8 倍音) に置く。低い音は ×2 (523Hz〜) を薄く足すだけ。
    //   set(t, { az, spread, el, bright (0..1), color (0..6 = R G B C M Y の並びを連続で), level (0..1) })
    //     color の近くの 3 音ほどが前に出る (残りはごく薄く残る = グレーの中に虹が眠っている)。
    //     各音は別々のゆっくりした周期 (9〜19s) で満ち引きする = 一定の拍で脈打たない。
    //   呼ばなければ従来の音は変わらない。fadeAll / stop() で消える。
    function pad({ at, dist = 0.5, wet = 0.25, amp = 1 }) {
        const order = ['R', 'G', 'B', 'C', 'M', 'Y'];
        const tEnd = at + 36000;
        const vs = [makeVoice(0), makeVoice(0)];
        const hs = vs.map((v) => hold(v, tEnd));
        vs[0].place(preroll(at), -28, 0, dist, false, wet);
        vs[1].place(preroll(at), 28, 0, dist, false, wet);
        const A = 0.021 * amp * (SPK ? 1 : 1.4);
        const cols = order.map((k, i) => {
            const h = hs[i % 2];
            const cg = ctx.createGain();
            cg.gain.value = 0;
            cg.connect(h.out);
            const hi = ctx.createGain();
            hi.gain.value = 0.3;
            hi.connect(cg);
            const f0 = RGBCMY[k];
            // [倍率, 量, ずらし Hz (ごく遅いうなり), 行き先]
            for (const [mul, a, beat, dst] of [[2, 0.3, 0, cg], [4, 0.6, 0, cg], [4, 0.4, 0.11 + 0.047 * i, cg], [8, 1, 0, hi], [8, 0.6, 0.17 + 0.061 * i, hi]]) {
                const o = ctx.createOscillator();
                o.frequency.value = f0 * mul + beat;
                const g = ctx.createGain();
                g.gain.value = a;
                o.connect(g);
                g.connect(dst);
                o.start(at);
                o.stop(tEnd);
                h.srcs.push(o);
            }
            return { cg, hi, rate: 0.33 + 0.071 * i, ph: i * 1.7 };
        });
        return {
            set(t, { az = 0, spread = 28, el = 0, bright = 0.5, color = 1, level = 1 } = {}) {
                if (hs[0].killed) return;
                vs[0].place(t, az - spread, el, dist, true, wet);
                vs[1].place(t, az + spread, el, dist, true, wet);
                const c = ((color % 6) + 6) % 6;
                cols.forEach((col, i) => {
                    let d = Math.abs(i - c);
                    if (d > 3) d = 6 - d;
                    const w = 0.07 + Math.exp((-d * d) / 2);
                    const lfo = 0.72 + 0.28 * Math.sin(t * col.rate + col.ph);
                    col.cg.gain.setTargetAtTime(A * clamp(level, 0, 1) * w * lfo, t, 0.12);
                    col.hi.gain.setTargetAtTime(0.1 + 0.5 * clamp(bright, 0, 1), t, 0.12);
                });
            },
            stop({ at: t, fade = 0.6 }) {
                for (const h of hs) kill(h, t, fade);
            },
        };
    }

    // 開花の準備: RGBCMY 6 色 (色相環の位置) のボイスと発振器を先に作り、無音で回しておく。
    // fire(tBloom, shape, { grains }) が包絡と色の粒を予約する。鳴り始める前なら何度呼び直してもよい (時刻の微修正)。
    // grains: false = 色の粒はまだ置かない (粒は数が多く、置くだけでメインスレッドを使う。時刻が決まった最後の 1 回で置く)。
    // tones: false = 包絡は直さず色の粒だけ置く。
    // life 秒以内に fire しなければそのまま消える。
    function bloomPrepare({ at, amp = 1, body = false, shape = null, life = 12 }) {
        const sh0 = { burst: 0.35, decay: 1.2, tail: 1.9, peak: 1.6, floor: 0.16, grainEnd: 0.35, densEnd: 12, ...(shape || {}) };
        const t0 = Math.max(at, live ? ctx.currentTime : 0);
        const parts = [];
        const holds = [];
        WHEEL.forEach(([key, az], i) => {
            const v = makeVoice(0.0);
            const hb = hold(v, t0 + life);
            holds.push(hb);
            v.place(preroll(t0), az, r(-5, 25), 2.4, false);
            const f = RGBCMY[key];
            // スピーカーは基音 (C4〜D5) が痩せるので 2 倍音を厚くする (frisson と同じ)
            const partials = SPK
                ? [[1, 'sine', 1], [2, 'sine', 0.45], [3, 'triangle', 0.15]]
                : [[1, 'sine', 1], [2, 'sine', 0.22], [3, 'triangle', 0.05]];
            for (const [mul, type, a] of partials) {
                const o = ctx.createOscillator();
                o.type = type;
                o.frequency.value = f * mul * r(0.998, 1.002);
                const g = ctx.createGain();
                g.gain.value = 0;
                o.connect(g);
                g.connect(hb.out);
                o.start(t0);
                o.stop(t0 + life);
                hb.srcs.push(o);
                parts.push({ g, o, a, i });
            }
        });
        let burst = null;
        let firedAt = null;
        let opened = false;
        let bodyDone = false;
        function fire(tBloom, shapeNow, opts = {}) {
            const sh = { ...sh0, ...(shapeNow || {}) };
            const b = sh.burst;
            const e = sh.burst + sh.decay;
            const end = tBloom + e + sh.tail;
            const tc = Math.max(live ? ctx.currentTime : 0, tBloom - 0.2); // 前回の予約だけを消す (hush の予約は残す)
            // tones: false = 包絡には触らず色の粒だけ置く (もう鳴り始めている時)
            for (const p of opts.tones === false ? [] : parts) {
                const t = tBloom + p.i * 0.008; // 爆ぜる: 6 色はほぼ同時
                const P = 0.055 * p.a * amp * sh.peak;
                p.g.gain.cancelScheduledValues(tc);
                p.g.gain.setValueAtTime(0, t);
                p.g.gain.linearRampToValueAtTime(P, t + 0.012);
                p.g.gain.linearRampToValueAtTime(P * 0.85, t + b); // burst の間がいちばん明るい
                p.g.gain.exponentialRampToValueAtTime(P * sh.floor, t + e); // decay で柔らかい尾へ
                p.g.gain.exponentialRampToValueAtTime(1e-4, end); // tail で消える
                p.g.gain.setValueAtTime(0, end + 0.01);
                try {
                    p.o.stop(end + 0.1);
                } catch (err) {
                    /* 停止済み */
                }
            }
            for (const hb of holds) hb.tEnd = Math.max(hb.tEnd, end + 0.1);
            // 色の粒: 前回の予約 (まだ鳴っていない) を取り消して置き直す
            if (burst) {
                burst.t1 = 0;
                for (const x of recent) {
                    if (x.s !== burst) continue;
                    try {
                        x.n.stop(0);
                    } catch (err) {
                        /* 終了済み */
                    }
                }
            }
            burst = null;
            if (opts.grains !== false) {
                burst = grains({
                    at: tBloom,
                    dur: e + 0.5,
                    density: [[0, 260], [b, 190], [b + sh.decay * 0.25, 80], [b + sh.decay * 0.5, 36], [e, sh.densEnd], [e + 0.5, 2]],
                    sparkle: 0.6,
                    amp: [[0, 0.62 * amp], [b, 0.6 * amp], [b + sh.decay * 0.3, 0.34 * amp], [e, 0.62 * sh.grainEnd * amp], [e + 0.5, 0.4 * sh.grainEnd * amp]],
                });
                burst.through = true; // 開花は「間」の終わりそのもの。間の判定に巻き込まれない
                burst.la = 0.12; // 毎秒 260 粒を 0.3s 先まで一度に置くと、その処理で映像のフレームが伸びる (遅い端末)
            }
            // 色の粒が頭の内側から宇宙へ弾け出る (cloudFn で雲を握っている呼び出し側では無視される)
            cloudTo({ at: tBloom, dur: 0.01, radius: 0.1, spin: 0.6 });
            cloudTo({ at: tBloom + 0.01, dur: 3, radius: 3 });
            cloudTo({ at: tBloom + 3, dur: 5, spin: 0.05 });
            // hush() で切った残響を、開花の瞬間に戻す
            if ((hushed || opened) && opts.tones !== false) {
                hushed = false;
                opened = true;
                wet.gain.cancelScheduledValues(tc);
                wet.gain.setValueAtTime(0, Math.max(tc, tBloom - 0.005));
                wet.gain.linearRampToValueAtTime(0.7, tBloom);
            }
            // 5 度 (E2) の体の鳴り (body: true の時だけ。時刻の直しには付いていかない)
            if (body && !bodyDone && opts.tones !== false) {
                bodyDone = true;
                for (const [mul, a] of SPK ? [[1, 1], [2, 0.6], [3, 0.4], [4, 0.25]] : [[1, 1]]) {
                    const o = ctx.createOscillator();
                    o.frequency.value = ROOT * 0.75 * mul;
                    const g = ctx.createGain();
                    g.gain.setValueAtTime(0, tBloom);
                    g.gain.linearRampToValueAtTime(0.1 * a * amp, tBloom + 0.03);
                    g.gain.exponentialRampToValueAtTime(1e-4, tBloom + 3.5);
                    o.connect(g);
                    g.connect(dry);
                    o.start(tBloom);
                    o.stop(tBloom + 3.6);
                }
            }
            firedAt = tBloom;
            emit({ type: 'bloom', t: tBloom, wheel: WHEEL });
            return tBloom;
        }
        function cancel() {
            const t = live ? ctx.currentTime : 0;
            for (const hb of holds) kill(hb, t, 0.05);
            if (burst) burst.t1 = Math.min(burst.t1, t);
        }
        return {
            fire,
            cancel,
            get at() {
                return firedAt;
            },
        };
    }

    // n 個の粒を無音で置いてみて、かかった時間 (ms) を返す。
    // 遅い端末で「粒を置く処理そのものが映像のフレームを何 ms 遅らせるか」を、本番の直前に測るため
    function warm(n = 30) {
        const p0 = performance.now();
        const sink = ctx.createGain();
        sink.gain.value = 0;
        sink.connect(dry);
        const t = ctx.currentTime + 0.05;
        for (let i = 0; i < n; i++) grain(t + i * 0.002, sink, 0.3, 0.6, 1);
        later(t + 1, () => sink.disconnect());
        return performance.now() - p0;
    }

    // 「間」に入る: at の瞬間に粒・持続音・残響をすべて切る。その後に鳴らした音 (タップ等) は普通に鳴る。
    // 残響は release() (または frisson の approach:false) が開花の瞬間に戻す。
    let hushed = false;
    function hush({ at }) {
        hushed = true;
        gate.gain.setValueAtTime(1, at - 0.008);
        gate.gain.linearRampToValueAtTime(0, at);
        gate.gain.setValueAtTime(0, at + 0.02);
        gate.gain.linearRampToValueAtTime(1, at + 0.026);
        for (const x of recent) {
            if (x.t < at - 0.3) continue;
            try {
                x.n.stop(at + 0.01);
            } catch (e) {
                /* 終了済み */
            }
        }
        for (const h of held) kill(h, at - 0.02, 0.02);
        wet.gain.setValueAtTime(0.7, at - 0.012); // 残響も at までに切り終える
        wet.gain.linearRampToValueAtTime(0, at);
    }
    function release({ at }) {
        if (!hushed) return;
        hushed = false;
        wet.gain.cancelScheduledValues(at - 0.006);
        wet.gain.setValueAtTime(0, at - 0.005);
        wet.gain.linearRampToValueAtTime(0.7, at);
    }

    // いま鳴っている / 予約済みの拡張音をすべて fade 秒で消す (フェーズ切替・進行の飛び)
    function fadeAll({ at, fade = 0.6 }) {
        for (const h of held) kill(h, at, fade);
        for (const s of streams) endStream(s, at, fade);
        director.on = false;
        if (hushed) release({ at: at + Math.min(fade, 0.2) });
    }

    // ── 映像用 ──
    // 時刻 t の状態 (音と同じ timeline から読む)。fade は 0..1 (譜面末のフェード)
    function stateAt(t) {
        return {
            radius: valueAt(cloud.radius, t),
            spin: valueAt(cloud.spin, t),
            angle: angleAt(t),
            bed: bed.tl.at(t),
            fade: fadeTl.at(t),
        };
    }
    function emitterPos(i, t) {
        return emitterAt(cloud.emitters[i], t, angleAt(t));
    }
    // 溜まったイベントを渡して空にする
    function drain() {
        return feed.splice(0, feed.length);
    }

    // 表示用: 粒子雲 emitter の現在位置
    function snapshot() {
        return {
            cloud: cloud.emitters.map((e) => e.v.pos),
            pointer: ptr ? ptr.v.pos : null,
        };
    }

    function dispose() {
        if (timer) clearInterval(timer);
        timer = null;
        streams.length = 0;
        director.on = false;
        for (const o of bed.oscs) o.stop();
        for (const e of cloud.emitters) e.v.dispose();
        if (ptr) ptr.v.dispose();
        master.disconnect();
    }

    return {
        ctx,
        master,
        plan,
        clock,
        cloudTo,
        grains,
        brush,
        tap,
        taps,
        bedOn,
        bedOff,
        frisson,
        ambient,
        ambientOff,
        pointer,
        hover,
        fadeOut,
        setGain,
        snapshot,
        stateAt,
        emitterPos,
        drain,
        output: cfg.output,
        emitters: cfg.emitters,
        dispose,
        // astra 拡張
        // 出力段 (コンプレッサーの先読み 6ms × 段数 + 2x オーバーサンプル) の遅れ。映像に合わせる側が引く
        latency: SPK ? 0.0147 : 0.0087,
        stream,
        cloudFn,
        tone,
        gliss,
        bell,
        whisper,
        click,
        shimmer,
        pad,
        quiet,
        hush,
        release,
        warm,
        fadeAll,
    };
}

// ── 譜面 (オフライン書き出しとラボ再生で共通) ─────────────────
// build(eng, t0) は t0 からの相対で全イベントを組む。

function particles(eng, t0) {
    eng.bedOn({ at: t0, fade: 5 });
    eng.cloudTo({ at: t0, dur: 0.01, radius: 1.4, spin: 0.04 });
    eng.cloudTo({ at: t0 + 0.01, dur: 12, radius: 0.32, spin: 0.12 });
    eng.cloudTo({ at: t0 + 13, dur: 9, radius: 0.9, spin: 0.06 });
    eng.grains({
        at: t0,
        dur: 24,
        density: [[0, 4], [4, 14], [12, 38], [16, 22], [24, 8]],
        sparkle: 0.08,
        amp: 0.5,
    });
    eng.brush({ at: t0 + 8, dur: 2.2, from: -95, to: -265 });
    eng.brush({ at: t0 + 17.5, dur: 2.4, from: 95, to: 265, amp: 0.8 });
}

function brushTap(eng, t0) {
    eng.bedOn({ at: t0, fade: 3, level: 0.02 });
    eng.cloudTo({ at: t0, dur: 0.01, radius: 0.8, spin: 0.05 });
    eng.grains({ at: t0, dur: 22, density: 5, sparkle: 0.06, amp: 0.4 });
    eng.taps({ at: t0 + 1, dur: 4.5 });
    eng.brush({ at: t0 + 6.5, dur: 2.2, from: -95, to: -265 });
    eng.taps({ at: t0 + 9.5, dur: 3.5 });
    // 頭の上を越えて左 → 右
    eng.brush({ at: t0 + 13.5, dur: 2.6, from: -90, to: 90, el: 0, arc: 75, dist: 0.2 });
    eng.taps({ at: t0 + 16.8, dur: 3 });
    eng.brush({ at: t0 + 20, dur: 2.2, from: 95, to: 265, amp: 0.85 });
}

function frisson101(eng, t0) {
    eng.bedOn({ at: t0, fade: 3 });
    eng.grains({ at: t0, dur: 4, density: [[0, 3], [4, 10]], sparkle: 0.05, amp: 0.4 });
    eng.frisson({ at: t0 + 4, build: 10 });
}

export const SCORES = {
    particles: { title: '01 粒子 — 頭の周りを回る粒', dur: 30, seed: 11, build: particles },
    brushTap: { title: '02 撫でる / 叩く — 耳から耳へ', dur: 27, seed: 22, build: brushTap },
    frisson101: { title: '03 101% — 接近 → 間 → 開花', dur: 27, seed: 33, build: frisson101 },
    full: {
        title: '00 通し — 粒子 → 撫でる/叩く → 101%',
        dur: 76,
        seed: 101,
        build(eng, t0) {
            particles(eng, t0);
            brushTap(eng, t0 + 23);
            eng.frisson({ at: t0 + 46, build: 10 });
            eng.fadeOut({ at: t0 + 72, dur: 4 });
        },
    },
};
// 単体譜面も最後に 3 秒でフェードアウト
for (const key of ['particles', 'brushTap', 'frisson101']) {
    const s = SCORES[key];
    const build = s.build;
    s.build = (eng, t0) => {
        build(eng, t0);
        eng.fadeOut({ at: t0 + s.dur - 3, dur: 3 });
    };
}
