'use strict';
/* 천하쟁패 효과음
 * - 기본은 sounds/ 폴더의 효과음(Stable Audio Open 으로 만든 소리)을 재생한다
 * - 파일이 아직 안 받아졌거나 없는 소리(불길·심지·승패 음악)는 Web Audio로 합성한다 */
(function () {
  let ac = null;
  let master = null;
  let noiseBuf = null;
  let enabled = true;

  // 이름 → 파일 후보(무작위로 하나 재생), 음량
  const FILES = {
    select: [['select'], 0.5],
    click: [['click'], 0.5],
    card: [['card', 'whoosh'], 0.7],
    slash: [['slash1', 'slash2'], 0.9],
    hit: [['hit1', 'hit2'], 1],
    heavy: [['thud'], 1],
    block: [['block1', 'block2'], 0.9],
    miss: [['miss'], 0.8],
    heal: [['heal'], 0.7],
    arrowhit: [['arrowhit'], 0.9],
    clash: [['clash1', 'clash2'], 0.9],
    equip: [['equip1', 'equip2'], 0.9],
    unsheathe: [['unsheathe'], 0.8],
    draw: [['draw1', 'draw2'], 0.8],
    discard: [['discard1', 'discard2'], 0.8],
    steal: [['steal'], 0.9],
    coins: [['coins'], 0.7],
    shatter: [['shatter'], 0.9],
    plank: [['plank'], 0.8],
    chop: [['chop'], 0.9],
    burn: [['burn'], 0.5],
    death: [['bell1'], 0.9],
    turn: [['bell2'], 0.6],
    tick: [['tick'], 0.6],
    chat: [['chat'], 0.5],
    open: [['open'], 0.5],
    close: [['close'], 0.5],
    error: [['error'], 0.6],
  };
  const buffers = {};
  let loading = false;

  function init() {
    if (ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.7;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loadAll();
  }

  function decode(arr) {
    // 구형 사파리는 콜백 방식만 지원
    return new Promise((res, rej) => {
      const p = ac.decodeAudioData(arr, res, rej);
      if (p && p.then) p.then(res, rej);
    });
  }

  function loadAll() {
    if (loading) return;
    loading = true;
    const names = new Set();
    for (const [files] of Object.values(FILES)) files.forEach((f) => names.add(f));
    for (const n of names) {
      fetch(`sounds/${n}.wav`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then(decode)
        .then((b) => { buffers[n] = b; })
        .catch(() => { /* 없으면 합성음으로 대체 */ });
    }
  }

  // ── 배경 음악: 한 곡을 반복. 효과음과 따로 켜고 끈다 ──
  // 곡마다 음량은 만들 때 맞춰 두었다(RMS 약 -20dBFS). 효과음 밑에 깔리도록 낮게
  const MUSIC_VOL = 0.3;
  // 대기 화면에서는 조금 크게, 게임 중에는 잔잔하게 (곡 위에 한 단계 더 거는 음량)
  const LEVELS = { lobby: 1.25, game: 0.5 };
  let musicLevel = 'lobby';
  let levelGain = null;
  function levelNode() {
    if (!levelGain) {
      levelGain = ac.createGain();
      levelGain.gain.value = LEVELS[musicLevel];
      levelGain.connect(ac.destination);
    }
    return levelGain;
  }
  let musicWant = false;
  let musicTrack = 'bgm';          // 시작 화면은 bgm, 전장마다 bgm_<전장>
  const musicBufs = {};
  const musicLoading = {};
  let musicSrc = null;
  let musicGain = null;
  // 한 곡이 끝나면 천천히 빠지고, 잠시 조용히 쉬었다가, 처음부터 천천히 다시 들어온다
  const FADE_IN = 4;
  const FADE_OUT = 6;
  const REST = 5;
  let restTimer = 0;
  function musicSync() {
    if (!ac) return;
    const on = musicWant && enabled && ac.state === 'running' && !document.hidden;
    if (!on && restTimer) { clearTimeout(restTimer); restTimer = 0; }
    if (on && !musicSrc && !restTimer) {
      const name = musicTrack;
      const musicBuf = musicBufs[name];
      if (!musicBuf) {
        if (!musicLoading[name]) {
          musicLoading[name] = true;
          fetch(`sounds/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(decode)
            .then((b) => { musicBufs[name] = b; musicSync(); })
            .catch(() => { musicLoading[name] = false; if (name !== 'bgm') { musicTrack = 'bgm'; musicSync(); } });
        }
        return;
      }
      const now = ac.currentTime;
      const dur = musicBuf.duration;
      musicGain = ac.createGain();
      const g = musicGain.gain;
      g.setValueAtTime(0, now);
      g.linearRampToValueAtTime(MUSIC_VOL, now + FADE_IN);                 // 천천히 들어오고
      g.setValueAtTime(MUSIC_VOL, now + Math.max(FADE_IN, dur - FADE_OUT));
      g.linearRampToValueAtTime(0, now + dur);                              // 끝에서 천천히 빠진다
      musicGain.connect(levelNode());
      const src = ac.createBufferSource();
      src.buffer = musicBuf;
      src.track = name;
      src.connect(musicGain);
      src.onended = () => {
        if (musicSrc !== src) return;                                       // 꺼졌거나 곡이 바뀌어 멈춘 것
        musicSrc = null; musicGain = null;
        restTimer = setTimeout(() => { restTimer = 0; musicSync(); }, REST * 1000); // 잠시 쉬었다가 다시
      };
      musicSrc = src;
      src.start(now);
    } else if (musicSrc && (!on || musicSrc.track !== musicTrack)) {
      const src = musicSrc; const g = musicGain;
      musicSrc = null; musicGain = null;
      g.gain.cancelScheduledValues(ac.currentTime);
      g.gain.setValueAtTime(g.gain.value, ac.currentTime);
      g.gain.linearRampToValueAtTime(0, ac.currentTime + 2);                // 끌 때·곡 바꿀 때도 천천히
      src.stop(ac.currentTime + 2.05);
      if (on) musicSync(); // 곡이 바뀐 경우: 앞 곡이 빠지는 동안 새 곡이 들어온다
    }
  }
  document.addEventListener('visibilitychange', musicSync); // 다른 앱으로 가면 멈춘다

  // 아이폰: 게임 소리를 '미디어 재생'으로 다뤄 미디어 음량을 따르게 한다 (Safari 16.4+)
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* 무시 */ }

  // iOS·안드로이드는 사용자가 화면을 만질 때 오디오를 켜야 함.
  // 아이폰은 잠금·앱 전환 뒤 'interrupted' 로 멈추기도 해서, 만질 때마다 다시 깨운다
  let primed = false;
  function unlock() {
    init();
    if (!ac) return;
    if (!primed) {
      // 손을 댄 그 순간에 아주 짧은 무음을 한 번 재생해야 아이폰 사파리가 소리를 열어 준다
      primed = true;
      const s = ac.createBufferSource();
      s.buffer = ac.createBuffer(1, 1, ac.sampleRate);
      s.connect(ac.destination);
      s.start(0);
    }
    if (ac.state !== 'running') ac.resume().then(musicSync, () => {});
    else musicSync();
  }
  ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'].forEach((e) => addEventListener(e, unlock, { passive: true }));

  /** 녹음 효과음 재생. 성공하면 true */
  function sample(name, { t = 0, vol = 1, rate = 1 } = {}) {
    const spec = FILES[name];
    if (!spec) return false;
    const ready = spec[0].filter((f) => buffers[f]);
    if (!ready.length) return false;
    const s = ac.createBufferSource();
    s.buffer = buffers[ready[Math.floor(Math.random() * ready.length)]];
    // 같은 소리가 반복돼도 덜 기계적으로 들리게 음높이를 살짝 흔든다
    s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = ac.createGain();
    g.gain.value = spec[1] * vol;
    s.connect(g);
    g.connect(master);
    s.start(ac.currentTime + t);
    return true;
  }

  /* ── 합성음 (대체용) ── */
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone({ type = 'sine', f = 440, f2 = null, t = 0, a = 0.005, d = 0.2, v = 0.3 }) {
    const now = ac.currentTime + t;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + a + d);
    const g = ac.createGain();
    env(g, now, a, v, d);
    o.connect(g);
    g.connect(master);
    o.start(now);
    o.stop(now + a + d + 0.05);
  }
  function noise({ t = 0, a = 0.005, d = 0.2, v = 0.3, type = 'bandpass', f = 1000, f2 = null, q = 1 }) {
    const now = ac.currentTime + t;
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const fl = ac.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, now);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, now + a + d);
    fl.Q.value = q;
    const g = ac.createGain();
    env(g, now, a, v, d);
    s.connect(fl);
    fl.connect(g);
    g.connect(master);
    s.start(now, Math.random() * 1.2);
    s.stop(now + a + d + 0.05);
  }
  const SYNTH = {
    select() { tone({ type: 'triangle', f: 900, d: 0.05, v: 0.12 }); },
    card() { noise({ f: 500, f2: 3200, a: 0.02, d: 0.25, v: 0.28, q: 0.7 }); },
    slash() { noise({ type: 'highpass', f: 1800, f2: 7000, a: 0.01, d: 0.16, v: 0.4 }); },
    hit() { tone({ f: 150, f2: 42, d: 0.35, v: 0.7 }); noise({ type: 'lowpass', f: 1000, f2: 200, d: 0.18, v: 0.45 }); },
    block() { tone({ type: 'triangle', f: 520, d: 0.3, v: 0.28 }); noise({ f: 3200, d: 0.07, v: 0.2 }); },
    miss() { noise({ f: 1600, f2: 350, a: 0.02, d: 0.32, v: 0.2, q: 2 }); },
    heal() { [523, 659, 784, 1047].forEach((f, i) => tone({ f, t: i * 0.07, d: 0.45, v: 0.12 })); },
    fire() {
      noise({ type: 'lowpass', f: 300, f2: 1600, a: 0.06, d: 0.55, v: 0.5 });
      for (let i = 0; i < 7; i++) noise({ type: 'highpass', f: 2500, t: 0.05 + Math.random() * 0.45, d: 0.02, v: 0.25 });
    },
    whoosh() { noise({ f: 4200, f2: 1100, a: 0.01, d: 0.16, v: 0.3, q: 3 }); },
    burn() {
      noise({ type: 'lowpass', f: 500, f2: 2400, a: 0.08, d: 0.7, v: 0.35 });
      for (let i = 0; i < 8; i++) noise({ type: 'highpass', f: 3000, t: Math.random() * 0.7, d: 0.02, v: 0.2 });
    },
    clash() { tone({ type: 'triangle', f: 2150, d: 0.45, v: 0.11 }); noise({ f: 5200, d: 0.06, v: 0.35 }); },
    equip() { tone({ type: 'triangle', f: 330, d: 0.1, v: 0.16 }); tone({ f: 1320, t: 0.02, d: 0.2, v: 0.1 }); },
    draw() { noise({ type: 'highpass', f: 2600, d: 0.05, v: 0.16 }); },
    steal() { noise({ f: 700, f2: 2600, a: 0.02, d: 0.22, v: 0.24 }); },
    shatter() { for (let i = 0; i < 6; i++) noise({ f: 1800 + Math.random() * 3500, t: i * 0.03, d: 0.09, v: 0.22, q: 4 }); },
    death() { tone({ f: 98, d: 2.2, v: 0.5 }); tone({ f: 147, d: 1.8, v: 0.2 }); },
    turn() { tone({ f: 115, f2: 48, d: 0.4, v: 0.75 }); noise({ type: 'lowpass', f: 700, d: 0.12, v: 0.45 }); },
    tick() { tone({ type: 'square', f: 1650, d: 0.025, v: 0.07 }); },
    fuse() { for (let i = 0; i < 3; i++) noise({ type: 'highpass', f: 3500, t: Math.random() * 0.2, d: 0.015, v: 0.12 }); },
    chat() { tone({ f: 660, d: 0.07, v: 0.1 }); tone({ f: 990, t: 0.06, d: 0.1, v: 0.08 }); },
    victory() {
      [392, 440, 523, 587, 659, 784].forEach((f, i) => tone({ type: 'triangle', f, t: i * 0.11, d: 0.3, v: 0.16 }));
      [523, 659, 784, 1047].forEach((f) => tone({ type: 'triangle', f, t: 0.75, d: 1.4, v: 0.1 }));
    },
    defeat() {
      [392, 349, 311, 262].forEach((f, i) => tone({ type: 'triangle', f, t: i * 0.3, d: 0.5, v: 0.14 }));
      tone({ f: 82, t: 1.2, d: 1.8, v: 0.4 });
    },
  };

  /* ── 게임에서 부르는 이름 → 실제 소리 조합 ── */
  const PLAY = {
    hit(n = 1) {
      sample('hit') || SYNTH.hit();
      if (n >= 2) sample('heavy', { t: 0.04 });
    },
    fire() {
      SYNTH.fire();
      sample('burn', { vol: 0.6 });
    },
    arrow() {
      sample('card', { rate: 1.4, vol: 0.6 }) || SYNTH.whoosh();
      sample('arrowhit', { t: 0.22 });
    },
    equip() {
      sample('unsheathe', { vol: 0.6 });
      sample('equip', { t: 0.08 }) || SYNTH.equip();
    },
    steal() {
      sample('card', { vol: 0.7 });
      sample('steal', { t: 0.15 }) || SYNTH.steal();
    },
    shatter() {
      sample('plank', { vol: 0.7 });
      sample('shatter', { t: 0.05 }) || SYNTH.shatter();
    },
    burn() { sample('burn') || SYNTH.burn(); },
    death() {
      sample('heavy');
      sample('death', { t: 0.12 }) || SYNTH.death();
    },
    victory() { sample('turn', { rate: 1.12 }); SYNTH.victory(); },
    defeat() { sample('death', { rate: 0.8, vol: 0.7 }); SYNTH.defeat(); },
    fuse() { SYNTH.fuse(); },
    turn() {
      sample('heavy', { vol: 0.8 });
      sample('turn', { t: 0.05 }) || SYNTH.turn();
    },
  };

  window.SFX = {
    play(name, ...args) {
      if (!enabled) return;
      init();
      if (!ac || ac.state !== 'running') return;
      try {
        if (PLAY[name]) PLAY[name](...args);
        else if (!sample(name) && SYNTH[name]) SYNTH[name](...args);
      } catch (e) { /* 소리 실패는 게임에 영향 없음 */ }
    },
    setEnabled(v) { enabled = !!v; if (v) unlock(); else musicSync(); },
    setMusic(v) { musicWant = !!v; if (ac) musicSync(); },
    /** 'lobby'(대기 화면) | 'game'(게임 중): 2초에 걸쳐 음량을 바꾼다 */
    setMusicLevel(k) {
      if (!LEVELS[k] || k === musicLevel) return;
      musicLevel = k;
      if (ac && levelGain) {
        const g = levelGain.gain;
        g.cancelScheduledValues(ac.currentTime);
        g.setValueAtTime(g.value, ac.currentTime);
        g.linearRampToValueAtTime(LEVELS[k], ac.currentTime + 2);
      }
    },
    setTrack(name) {
      const next = name || 'bgm';
      if (next !== musicTrack && restTimer) { clearTimeout(restTimer); restTimer = 0; } // 쉬는 중이면 바로 새 곡
      musicTrack = next;
      if (ac) musicSync();
    },
    get enabled() { return enabled; },
  };
})();
