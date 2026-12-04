// astra/audio.js — Web Audio のみ。サイン + FM ベル + 手続き生成インパルスのリバーブ (減衰 3.5s)
// 既定は OFF (ユーザー操作で ON)。DESIGN_P1 の倍音設計を維持: 110Hz root → 倍音を段階追加 → 101% で root 消失 + 5th
export function createAudio() {
  let ac = null, master = null, wet = null, on = false;
  let duck = null; // 101% 直前の「間」用 (master の後ろ。通常 1)
  const drone = { oscs: [], gains: [] };

  function init() {
    if (ac) return;
    ac = new (window.AudioContext || window.webkitAudioContext)();
    // master = ac.createGain(); master.gain.value = 0.0; master.connect(ac.destination); // 旧: 直結
    master = ac.createGain(); master.gain.value = 0.0;
    duck = ac.createGain(); duck.gain.value = 1; master.connect(duck); duck.connect(ac.destination);
    // リバーブ: ノイズを指数減衰させた IR を手続き生成
    const conv = ac.createConvolver();
    const len = Math.floor(ac.sampleRate * 3.5);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    wet = ac.createGain(); wet.gain.value = 0.42;
    conv.connect(wet); wet.connect(master);
    master._conv = conv;
    // ドローン: 110Hz と倍音 (2..6)。各倍音は個別のゲイン
    [110, 220, 330, 440, 550, 660, 165].forEach((f, i) => {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ac.createGain(); g.gain.value = 0;
      o.connect(g); g.connect(master); g.connect(conv);
      o.start();
      drone.oscs.push(o); drone.gains.push(g);
    });
  }

  function toggle() {
    init();
    on = !on;
    if (ac.state === 'suspended') ac.resume();
    master.gain.cancelScheduledValues(ac.currentTime);
    master.gain.setTargetAtTime(on ? 0.55 : 0.0, ac.currentTime, 0.4);
    return on;
  }

  // level: 0..6 (陰陽誕生 1 / グレー化 3 / タメ 5 / 跳躍 6)
  function droneLevel(level, vol = 1) {
    if (!ac) return;
    const t = ac.currentTime;
    drone.gains.forEach((g, i) => {
      if (i === 6) return;
      const target = i < level ? (0.06 / (1 + i * 0.6)) * vol : 0;
      g.gain.setTargetAtTime(target, t, 0.6);
    });
  }
  // 101%: root 消失 + 5th 露出 (165Hz = 110 の完全五度)
  function breach() {
    if (!ac) return;
    const t = ac.currentTime;
    drone.gains[0].gain.setTargetAtTime(0, t, 0.08);
    drone.gains[6].gain.setTargetAtTime(0.07, t, 0.2);
    bassHit();
  }
  // 「間」: ドローンも残響も一瞬で無音にする / 戻す (101% 直前の [leakEnd, bang) で使う。約 30ms で -60dB)
  function hush(on2) {
    if (!ac) return;
    const t = ac.currentTime;
    duck.gain.cancelScheduledValues(t);
    duck.gain.setTargetAtTime(on2 ? 0 : 1, t, on2 ? 0.005 : 0.003);
  }
  function droneOff(sec = 2) {
    if (!ac) return;
    drone.gains.forEach((g) => g.gain.setTargetAtTime(0, ac.currentTime, sec / 3));
  }
  function dopplerRise(amount = 1.06, sec = 3) {
    if (!ac) return;
    drone.oscs.forEach((o) => o.frequency.setTargetAtTime(o.frequency.value * amount, ac.currentTime, sec / 3));
  }
  function bassHit() {
    if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(); const g = ac.createGain();
    o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.2);
  }
  // ガラス質の FM ベル
  function bell(freq = 440, vol = 0.18, dur = 2.6) {
    if (!ac) return;
    const t = ac.currentTime;
    const car = ac.createOscillator(); car.frequency.value = freq;
    const mod = ac.createOscillator(); mod.frequency.value = freq * 3.5;
    const mg = ac.createGain(); mg.gain.setValueAtTime(freq * 2.2, t); mg.gain.exponentialRampToValueAtTime(1, t + dur);
    mod.connect(mg); mg.connect(car.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    car.connect(g); g.connect(master); g.connect(master._conv);
    car.start(t); mod.start(t); car.stop(t + dur + 0.1); mod.stop(t + dur + 0.1);
  }
  // P0: CMY = Am / RGB = AMaj (ビーズ hover)
  const CHORD = { cmy: [220, 261.63, 329.63], rgb: [220, 277.18, 329.63] };
  function chord(kind, idx) { const f = CHORD[kind][idx % 3]; bell(f * 2, 0.08, 1.8); }
  // P3: 商品 hover の 80ms sub-audible chime
  function chime() {
    if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(); o.frequency.value = 2637; // E7
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.025, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.1);
  }
  // 50Hz の誘導灯ハム (P0)
  let hum = null;
  function humOn(v = 0.02) {
    if (!ac || hum) return;
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
    const g = ac.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(v, ac.currentTime, 0.5);
    o.connect(f); f.connect(g); g.connect(master); o.start();
    hum = { o, g };
  }
  function humOff() { if (!hum) return; hum.g.gain.setTargetAtTime(0, ac.currentTime, 0.3); const h = hum; hum = null; setTimeout(() => h.o.stop(), 1500); }
  // P2: 左 55Hz / 右 880Hz 倍音 のクロスフェード
  let duo = null;
  function duoOn() {
    if (!ac || duo) return;
    const mk = (f, type) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; const g = ac.createGain(); g.gain.value = 0; o.connect(g); g.connect(master); g.connect(master._conv); o.start(); return { o, g }; };
    duo = { l: mk(55, 'sine'), r: mk(880, 'sine'), r2: mk(1320, 'sine') };
  }
  function duoMix(x) { // x: -1 (左) .. 1 (右)
    if (!duo) return;
    const t = ac.currentTime, l = (1 - x) / 2, r = (1 + x) / 2;
    duo.l.g.gain.setTargetAtTime(0.09 * l, t, 0.3);
    duo.r.g.gain.setTargetAtTime(0.018 * r, t, 0.3);
    duo.r2.g.gain.setTargetAtTime(0.01 * r, t, 0.3);
  }
  function duoOff() { if (!duo) return; Object.values(duo).forEach((v) => { v.g.gain.setTargetAtTime(0, ac.currentTime, 0.4); setTimeout(() => v.o.stop(), 2000); }); duo = null; }

  return { toggle, get on() { return on; }, droneLevel, breach, hush, droneOff, dopplerRise, bassHit, bell, chord, chime, humOn, humOff, duoOn, duoMix, duoOff };
}
