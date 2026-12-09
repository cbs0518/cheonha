'use strict';
/* 천하쟁패 이펙트: 캔버스 파티클 + DOM 오버레이 (game.js보다 먼저 로드) */
(function () {
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  canvas.id = 'fxCanvas';
  const layer = document.createElement('div');
  layer.id = 'fxLayer';
  document.body.append(canvas, layer);
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  addEventListener('resize', resize);

  /* ── 루프 ── */
  const parts = [];
  const anims = [];
  let running = false;
  let last = 0;

  let rafPending = false;
  function schedule() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame((t) => { rafPending = false; loop(t); });
  }
  function kick() {
    if (running) return;
    running = true;
    last = performance.now();
    schedule();
  }
  // 화면이 가려져 프레임이 멈추면 타이머로 대신 진행해 카드가 화면에 남지 않게 한다
  setInterval(() => {
    const now = performance.now();
    if (running && now - last > 300) loop(now);
  }, 250);

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, W, H);

    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i];
      const k = (now - a.start) / a.dur;
      if (k >= 1) {
        // 프레임이 밀려 건너뛰어도 마지막 모습은 반드시 그린다 (DOM 위치가 어긋나지 않게)
        ctx.save(); a.draw(1, dt); ctx.restore();
        anims.splice(i, 1);
        if (a.done) a.done();
        continue;
      }
      if (k >= 0) { ctx.save(); a.draw(k, dt); ctx.restore(); }
    }

    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.vx *= p.drag; p.vy *= p.drag;
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      drawPart(p);
    }

    if (parts.length || anims.length) schedule();
    else { running = false; ctx.clearRect(0, 0, W, H); }
  }

  function drawPart(p) {
    const a = Math.max(0, p.life / p.max);
    ctx.save();
    ctx.globalAlpha = p.fade ? a : Math.min(1, a * 2);
    if (p.glow) ctx.globalCompositeOperation = 'lighter';
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    const s = p.size * (p.shrink ? 0.3 + 0.7 * a : 1);
    switch (p.shape) {
      case 'spark':
        ctx.lineWidth = Math.max(1, s * 0.35);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-p.vx * 0.03, -p.vy * 0.03);
        ctx.stroke();
        break;
      case 'leaf':
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'shard':
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.4); ctx.lineTo(s, -s * 0.7); ctx.lineTo(s * 0.3, s * 0.8);
        ctx.closePath();
        ctx.fill();
        break;
      case 'petal':
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      default: {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = p.core ? p.color : g;
        ctx.beginPath();
        ctx.arc(0, 0, s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function burst(x, y, n, o) {
    if (reduce) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const ang = (o.angle ?? 0) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2);
      const sp = (o.speed ?? 200) * (0.35 + Math.random() * 0.65);
      const life = (o.life ?? 0.7) * (0.6 + Math.random() * 0.4);
      const colors = o.colors || [o.color || '#fff'];
      parts.push({
        x: x + (Math.random() - 0.5) * (o.jitter ?? 0),
        y: y + (Math.random() - 0.5) * (o.jitterY ?? o.jitter ?? 0),
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        g: o.g ?? 0, drag: o.drag ?? 0.92,
        life, max: life,
        size: (o.size ?? 4) * (0.6 + Math.random() * 0.8),
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: o.shape || 'dot', glow: o.glow ?? true, shrink: o.shrink ?? true, fade: o.fade ?? true,
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * (o.spin ?? 0), core: o.core,
      });
    }
    kick();
  }

  function anim(dur, draw, delay = 0) {
    return new Promise((res) => {
      const k = globalThis.ANIM_SPEED || 1; // 연출 속도 설정 (클수록 느리게)
      anims.push({ start: performance.now() + delay * k, dur: dur * k, draw, done: res });
      kick();
    });
  }

  /* ── 위치 ── */
  function center(el) {
    if (!el || !el.getBoundingClientRect) return { x: W / 2, y: H / 2, w: 0, h: 0 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  /* ── DOM 오버레이 ── */
  function domFx(cls, html, x, y, dur) {
    const d = document.createElement('div');
    d.className = `fx ${cls}`;
    d.innerHTML = html;
    d.style.left = x + 'px';
    d.style.top = y + 'px';
    layer.appendChild(d);
    setTimeout(() => d.remove(), dur);
    return d;
  }

  function floatText(el, text, cls) {
    const c = center(el);
    domFx(`float ${cls}`, text, c.x + (Math.random() - 0.5) * 16, c.y - 6, 1100);
  }

  function shake(strength = 6) {
    if (reduce) return;
    const app = document.getElementById('app');
    if (!app || !app.animate) return;
    app.animate([
      { transform: 'translate(0,0)' },
      { transform: `translate(${-strength}px, ${strength / 2}px)` },
      { transform: `translate(${strength}px, ${-strength / 2}px)` },
      { transform: `translate(${-strength / 2}px, 0)` },
      { transform: 'translate(0,0)' },
    ], { duration: 320, easing: 'ease-out' });
  }

  function vignette(color) {
    const d = domFx('vignette', '', 0, 0, 600);
    d.style.setProperty('--vc', color);
  }

  /* ── 카드 연출 도우미 ── */
  const CW = 74, CH = 104;
  const BACK_HTML = '<div class="cb-seal">覇</div>';
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  function rectOf(x) {
    if (!x) return { left: W / 2 - CW / 2, top: H * 0.4 - CH / 2, width: CW, height: CH };
    if (x.getBoundingClientRect) return x.getBoundingClientRect();
    return x;
  }
  /** 어떤 요소(또는 사각형)의 중심에 놓인 카드 크기 사각형 */
  function cardBox(at) {
    const r = rectOf(at);
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return { left: cx - CW / 2, top: cy - CH / 2, width: CW, height: CH, cx, cy };
  }
  function makeCard(html, cls, box, transform) {
    const d = document.createElement('div');
    d.className = `fxc ${cls}`;
    d.innerHTML = html;
    d.style.left = box.left + 'px';
    d.style.top = box.top + 'px';
    if (transform) d.style.transform = transform;
    layer.appendChild(d);
    return d;
  }

  /** 카드가 아래에서부터 타들어 가며 재가 되어 사라짐 */
  function burnEl(el, delay) {
    let r = null;
    return anim(820, (k) => {
      if (!r) r = el.getBoundingClientRect();
      const t = k;
      el.style.clipPath = `inset(0 0 ${t * 100}% 0)`;
      el.style.webkitClipPath = el.style.clipPath;
      el.style.filter = `sepia(${Math.min(1, t * 2.2)}) brightness(${1 - t * 0.35})`;
      const y = r.bottom - t * r.height;
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(0, y - 12, 0, y + 3);
      g.addColorStop(0, 'rgba(255,120,30,0)');
      g.addColorStop(0.7, 'rgba(255,160,50,.85)');
      g.addColorStop(1, 'rgba(255,240,190,1)');
      ctx.fillStyle = g;
      ctx.fillRect(r.left - 2, y - 12, r.width + 4, 15);
      if (Math.random() < 0.95) {
        burst(r.left + Math.random() * r.width, y, 2, {
          speed: 70, angle: -Math.PI / 2, spread: 1.5, colors: ['#ffe08a', '#ff9a3a', '#ff5a1f'], size: 4, life: 0.7, g: -110,
        });
      }
      if (Math.random() < 0.35) {
        burst(r.left + Math.random() * r.width, y - 6, 1, {
          speed: 30, angle: -Math.PI / 2, spread: 1, colors: ['rgba(70,55,45,.55)', 'rgba(40,30,25,.5)'],
          size: 12, life: 1.1, g: -50, glow: false, shrink: false,
        });
      }
    }, delay).then(() => el.remove());
  }

  /* ── 공개 API ── */
  const FX = {
    /** 카드 사용: 카드가 시전자에게서 날아올라 보였다 사라지고, 대상이 있으면 조준선 */
    play(fromEl, toEl, def) {
      const a = center(fromEl);
      const card = domFx(`fxcard t-${def.type}`, `<div class="cn">${def.name}</div>`, a.x, a.y, 1000);
      const midX = toEl ? lerp(a.x, center(toEl).x, 0.5) : W / 2;
      const midY = toEl ? lerp(a.y, center(toEl).y, 0.5) : H * 0.38;
      if (card.animate) {
        card.animate([
          { transform: 'translate(-50%,-50%) scale(.35) rotate(-8deg)', opacity: 0 },
          { transform: `translate(calc(-50% + ${midX - a.x}px), calc(-50% + ${midY - a.y}px)) scale(1.15) rotate(0deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(calc(-50% + ${midX - a.x}px), calc(-50% + ${midY - a.y}px)) scale(1.1)`, opacity: 1, offset: 0.7 },
          { transform: `translate(calc(-50% + ${midX - a.x}px), calc(-50% + ${midY - a.y - 20}px)) scale(1.25)`, opacity: 0 },
        ], { duration: 950, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
      }
      if (toEl) FX.aim(fromEl, toEl, def.type === 'tactic' ? '#7fb2ff' : '#ff5a3c');
    },

    aim(fromEl, toEl, color) {
      const a = center(fromEl), b = center(toEl);
      anim(650, (k) => {
        const t = ease(Math.min(1, k * 1.6));
        const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t);
        ctx.globalAlpha = 1 - k;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 7]);
        ctx.lineDashOffset = -k * 60;
        ctx.shadowColor = color; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(x, y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(b.x, b.y, 14 + 22 * (1 - k), 0, Math.PI * 2); ctx.stroke();
      });
    },

    /** 베기 명중: 대각선 검광 + 불꽃 */
    slash(el) {
      const c = center(el);
      const w = Math.max(70, c.w * 0.9), h = Math.max(50, c.h * 0.9);
      anim(420, (k) => {
        const grow = Math.min(1, k / 0.35);
        const fade = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65;
        const x0 = c.x - w / 2, y0 = c.y - h / 2, x1 = c.x + w / 2, y1 = c.y + h / 2;
        const xe = lerp(x0, x1, grow), ye = lerp(y0, y1, grow);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.globalAlpha = fade;
        ctx.shadowColor = '#ff3b1f'; ctx.shadowBlur = 24;
        ctx.strokeStyle = 'rgba(255,80,40,.9)'; ctx.lineWidth = 12;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(c.x + w * 0.18, c.y - h * 0.3, xe, ye); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(c.x + w * 0.18, c.y - h * 0.3, xe, ye); ctx.stroke();
      });
      burst(c.x, c.y, 22, { speed: 340, colors: ['#fff3c4', '#ffb347', '#ff5a3c'], shape: 'spark', size: 7, life: 0.45, drag: 0.9 });
    },

    /** 막기·갑옷: 방패 고리 */
    block(el, label = '막기!') {
      const c = center(el);
      anim(550, (k) => {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#8fd3ff';
        ctx.shadowColor = '#4fb4ff'; ctx.shadowBlur = 20;
        ctx.lineWidth = 5 * (1 - k) + 1;
        const r = 18 + ease(k) * Math.min(56, Math.max(40, c.w * 0.45));
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = Math.PI / 6 + (i * Math.PI) / 3;
          const px = c.x + Math.cos(ang) * r, py = c.y + Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.stroke();
      });
      burst(c.x, c.y, 12, { speed: 180, colors: ['#bfe6ff', '#6cc0ff'], shape: 'spark', size: 5, life: 0.4 });
      floatText(el, label, 'blue');
    },

    /** 글씨만 띄우기 (소리·불꽃 없이): 누가 무엇을 당했는지 알려 줄 때 */
    tag(el, label, cls = 'muted') {
      floatText(el, label, cls);
    },

    miss(el, label = '빗나감!') {
      const c = center(el);
      burst(c.x, c.y, 10, { speed: 90, colors: ['#e6d8ff', '#b59bff'], size: 6, life: 0.6, g: -60 });
      floatText(el, label, 'muted');
    },

    /** 피해: 붉은 파편 + 숫자 + 흔들림 */
    damage(el, n, isMe) {
      const c = center(el);
      burst(c.x, c.y, 18 + n * 8, { speed: 260, colors: ['#ff4a2e', '#c8211a', '#ff9a7a'], size: 6, life: 0.6, g: 380, drag: 0.95, core: true, glow: false });
      floatText(el, `-${n}`, n >= 2 ? 'red big' : 'red');
      if (isMe) { shake(8); vignette('rgba(200,30,20,.55)'); } else if (n >= 2) shake(5);
    },

    heal(el, n) {
      const c = center(el);
      burst(c.x, c.y + 10, 16, { speed: 70, angle: -Math.PI / 2, spread: 1.6, colors: ['#9fe6a0', '#5fbf6a', '#d8ffcf'], shape: 'leaf', size: 6, life: 1.1, g: -90, spin: 6, drag: 0.97 });
      anim(700, (k) => {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (1 - k) * 0.7;
        const r = 10 + ease(k) * Math.min(70, Math.max(36, c.w * 0.4));
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
        g.addColorStop(0, 'rgba(120,230,140,.5)'); g.addColorStop(1, 'rgba(120,230,140,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill();
      });
      floatText(el, `+${n}`, 'green');
    },

    /** 화공: 불덩이가 날아가 터짐 */
    fireball(fromEl, toEl) {
      const a = center(fromEl), b = center(toEl);
      const dur = 380;
      return anim(dur, (k) => {
        const t = ease(k);
        const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t) - Math.sin(t * Math.PI) * 40;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(x, y, 0, x, y, 18);
        g.addColorStop(0, '#fff6c0'); g.addColorStop(0.4, '#ffa733'); g.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fill();
        if (Math.random() < 0.8) burst(x, y, 1, { speed: 30, colors: ['#ff8a2a', '#ffcf5a'], size: 7, life: 0.35, g: -80 });
      }).then(() => {
        burst(b.x, b.y, 30, { speed: 160, angle: -Math.PI / 2, spread: 2.6, colors: ['#ffdf6a', '#ff8a2a', '#ff4a1a'], size: 9, life: 0.8, g: -160, jitter: b.w * 0.5, jitterY: b.h * 0.4 });
      });
    },

    /** 다시 섞기: 버린 더미의 카드가 덱으로 줄지어 날아가고, 덱이 들썩이며 섞인다 */
    reshuffle(fromEl, toEl, n) {
      if (!fromEl || !toEl) return Promise.resolve();
      const k = Math.min(8, Math.max(3, Math.round(n / 6)));
      const flights = [];
      for (let i = 0; i < k; i++) {
        flights.push(new Promise((res) => setTimeout(() => {
          if (globalThis.SFX) globalThis.SFX.play('draw');
          FX.flyCard({ from: fromEl, to: toEl, s0: 0.6, s1: 0.6, r0: (i % 2 ? 1 : -1) * 20, r1: (i % 2 ? -1 : 1) * 8, arc: 34, dur: 380 }).then(res);
        }, i * 70)));
      }
      return Promise.all(flights).then(() => {
        toEl.classList.remove('shuffling');
        void toEl.offsetWidth;
        toEl.classList.add('shuffling');
        setTimeout(() => toEl.classList.remove('shuffling'), 800);
      });
    },

    /** 맞받아치기 소리만 (그림은 lunge 가 그린다) */
    clang() {},

    /** 화공에 맞음: 맞은 자리에서 불길이 치솟는다 */
    burnHit(el) {
      const b = center(el);
      burst(b.x, b.y, 34, { speed: 170, angle: -Math.PI / 2, spread: 2.6, colors: ['#ffdf6a', '#ff8a2a', '#ff4a1a'], size: 9, life: 0.85, g: -170, jitter: b.w * 0.5, jitterY: b.h * 0.4 });
    },

    /** 기습: 화살 */
    arrow(fromEl, toEl) {
      const a = center(fromEl), b = center(toEl);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      return anim(300, (k) => {
        const t = ease(k);
        const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t);
        ctx.translate(x, y); ctx.rotate(ang);
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#ffe3a8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-60, 0); ctx.lineTo(-20, 0); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#d9b67a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(4, 0); ctx.stroke();
        ctx.fillStyle = '#eee';
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(2, -5); ctx.lineTo(2, 5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#c8432f';
        ctx.fillRect(-28, -4, 6, 8);
      }).then(() => {
        burst(b.x, b.y, 8, { speed: 150, colors: ['#ffe3a8', '#fff'], shape: 'spark', size: 5, life: 0.3 });
      });
    },

    /** 일기토: 두 장수 사이에서 칼이 부딪힘 */
    clash(aEl, bEl) {
      const a = center(aEl), b = center(bEl);
      const mx = lerp(a.x, b.x, 0.5), my = lerp(a.y, b.y, 0.5);
      anim(300, (k) => {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
        ctx.shadowColor = '#ffd27a'; ctx.shadowBlur = 18;
        const r = 10 + k * 40;
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + k;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * r * 0.4, my + Math.sin(ang) * r * 0.4);
          ctx.lineTo(mx + Math.cos(ang) * r, my + Math.sin(ang) * r);
          ctx.stroke();
        }
      });
      burst(mx, my, 24, { speed: 320, colors: ['#fff6d0', '#ffd27a', '#ff9a3a'], shape: 'spark', size: 6, life: 0.45, g: 200 });
    },

    equip(el, def) {
      const c = center(el);
      burst(c.x, c.y, 18, { speed: 120, colors: ['#ffe08a', '#e0b45c', '#fff6d0'], size: 5, life: 0.9, g: -40, jitter: c.w * 0.6, jitterY: c.h * 0.5 });
      floatText(el, def.name, 'gold');
    },

    /**
     * 카드 한 장이 날아감 (탈취 등)
     * o: { from, to, html, cls, face(처음에 앞면?), flip(중간에 뒤집기), s0, s1, r0, r1, arc, dur, hold }
     */
    flyCard(o) {
      const a = cardBox(o.from), b = cardBox(o.to);
      const showFace = !!o.face;
      const s0 = o.s0 ?? 0.55, s1 = o.s1 ?? 0.55;
      const el = makeCard(showFace ? o.html : BACK_HTML, showFace ? o.cls : 'cback', a, `scale(${s0}) rotate(${o.r0 || 0}deg)`);
      let swapped = false;
      const dx = b.left - a.left, dy = b.top - a.top;
      return anim(o.dur ?? 700, (k) => {
        const t = easeInOut(k);
        const lift = Math.sin(t * Math.PI);
        const x = dx * t, y = dy * t - lift * (o.arc ?? 50);
        let sy = lerp(s0, s1, t) * (1 + lift * 0.35);
        let sx = sy;
        if (o.flip) {
          sx *= Math.max(0.02, Math.abs(Math.cos(t * Math.PI)));
          if (!swapped && t >= 0.5) {
            swapped = true;
            el.className = `fxc ${showFace ? 'cback' : o.cls}`;
            el.innerHTML = showFace ? BACK_HTML : o.html;
          }
        }
        el.style.transform = `translate(${x}px,${y}px) rotate(${lerp(o.r0 || 0, o.r1 || 0, t)}deg) scale(${sx},${sy})`;
      }).then(() => new Promise((res) => setTimeout(res, o.hold || 0))).then(() => {
        if (o.fadeOut === false) return el;
        if (el.animate) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
        setTimeout(() => el.remove(), 170);
        return el;
      });
    },

    /** 덱에서 카드 뒷면이 자리로 날아감 (AI가 카드를 뽑을 때) */
    dealTo(el, n, deckEl) {
      const from = deckEl || document.getElementById('deckPile') || document.getElementById('deckInfo');
      for (let i = 0; i < Math.min(n, 4); i++) {
        FX.flyCard({ from, to: el, s0: 0.25, s1: 0.32, r0: 30, r1: -8 + i * 8, arc: 20, dur: 420 + i * 90 });
      }
    },

    /**
     * 버린 카드가 불타 사라짐
     * items: [{ html, cls, from, r0 }]  o.reveal: 화면 가운데로 모아 보여준 뒤 태움(상대의 버리기)
     */
    burnCards(items, o = {}) {
      const n = items.length;
      return Promise.all(items.map((it, i) => {
        const a = cardBox(it.from);
        const s0 = o.reveal ? 0.4 : 1;
        const r0 = it.r0 || 0;
        const el = makeCard(it.html, it.cls, a, `scale(${s0}) rotate(${r0}deg)`);
        let dx = 0, dy = -16;
        if (o.reveal) {
          const gap = Math.min(84, (W - 90) / Math.max(1, n - 1 || 1));
          const cx = W / 2 + (i - (n - 1) / 2) * (n > 1 ? gap : 0);
          dx = cx - a.cx;
          dy = H * 0.4 - a.cy;
        }
        return anim(o.reveal ? 460 : 240, (k) => {
          const t = ease(k);
          el.style.transform = `translate(${dx * t}px,${dy * t}px) rotate(${r0 * (1 - t) + (o.reveal ? (i - (n - 1) / 2) * 4 * t : 0)}deg) scale(${lerp(s0, 1.05, t)})`;
        }, i * 90).then(() => burnEl(el, (o.hold ?? 260) + i * 140));
      }));
    },

    /** 교란: 빼앗긴 카드가 드러난 뒤 금이 가며 산산조각 */
    shatterCard(it, o = {}) {
      const a = cardBox(it.from);
      const tgt = o.to ? cardBox(o.to) : { cx: W / 2, cy: H * 0.4 };
      const dx = tgt.cx - a.cx, dy = tgt.cy - a.cy;
      const el = makeCard(it.html, it.cls, a, 'scale(.5)');
      return anim(380, (k) => {
        const t = ease(k);
        el.style.transform = `translate(${dx * t}px,${dy * t - Math.sin(t * Math.PI) * 30}px) rotate(${lerp(-14, 0, t)}deg) scale(${lerp(0.5, 1.15, t)})`;
      }).then(() => {
        el.classList.add('cracked');
        return anim(420, (k) => {
          const j = k < 0.8 ? 3.5 : 0;
          el.style.transform = `translate(${dx + (Math.random() - 0.5) * j}px,${dy + (Math.random() - 0.5) * j}px) scale(${1.15 + k * 0.05})`;
        });
      }).then(() => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        el.remove();
        burst(cx, cy, 34, { speed: 330, colors: ['#f4e6c6', '#e2cc9c', '#b89a64'], shape: 'shard', size: 10, life: 0.9, g: 560, spin: 14, glow: false, drag: 0.97, jitter: r.width * 0.6, jitterY: r.height * 0.6 });
        burst(cx, cy, 14, { speed: 260, colors: [o.tint || '#8e2a1c'], shape: 'shard', size: 7, life: 0.8, g: 520, spin: 14, glow: false, drag: 0.97 });
        burst(cx, cy, 10, { speed: 200, colors: ['#fff3c4', '#ffd27a'], shape: 'spark', size: 6, life: 0.35 });
        domFx('stamp', '破', cx, cy, 1300);
        shake(4);
      });
    },

    shatter(el) {
      const c = center(el);
      burst(c.x, c.y, 20, { speed: 260, colors: ['#f1e3c4', '#c9b07f', '#8a6d45'], shape: 'shard', size: 7, life: 0.8, g: 420, spin: 12, glow: false, drag: 0.97 });
    },

    drawCards(el, n) {
      floatText(el, `+${n}장`, 'gold');
    },

    /** 돌진 공격: 공격하는 사람의 초상을 들어 올려 상대에게 내리찍고 제자리로 돌아온다 (하스스톤식) */
    lunge(aEl, bEl, dur = 900, repel = false) {
      const pick = (el) => el && (el.matches && el.matches('.por, .sp-por') ? el : el.querySelector && el.querySelector('.por, .sp-por'));
      const src = pick(aEl);
      if (!src || !bEl || !bEl.getBoundingClientRect || reduce) return Promise.resolve();
      const r = src.getBoundingClientRect();
      const t = center(bEl);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = t.x - cx, dy = t.y - cy;
      // 동그란 초상이 크게 부풀어 올라 날아간다
      const big = Math.round(Math.min(170, Math.max(110, r.width * 2.1)));
      const make = (from, cls) => {
        const fr = from.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = `strike-por ${cls}`;
        el.innerHTML = from.innerHTML;
        const x = fr.left + fr.width / 2, y = fr.top + fr.height / 2;
        Object.assign(el.style, { left: `${x - big / 2}px`, top: `${y - big / 2}px`, width: `${big}px`, height: `${big}px` });
        document.body.appendChild(el);
        return el;
      };
      const hideRule = (el) => {
        const holder = el.closest('[data-pid], [data-spid]');
        if (!holder) return '';
        return holder.dataset.pid != null
          ? `.seat[data-pid="${holder.dataset.pid}"] .tok .por{visibility:hidden}`
          : `[data-spid="${holder.dataset.spid}"] .sp-por{visibility:hidden}`;
      };
      const trails = [make(src, 'trail t2'), make(src, 'trail t1')].reverse(); // 잔상을 먼저 붙여 본 초상 아래에 깔리게
      const ghost = make(src, 'main');
      src.style.visibility = 'hidden';
      // 날아가는 동안 화면이 다시 그려져도 원래 자리의 초상은 숨겨 둔다
      const hide = document.createElement('style');
      hide.textContent = hideRule(src);
      document.head.appendChild(hide);
      const s0 = r.width / big;
      const ang = Math.atan2(dy, dx);
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const back = Math.max(-14, Math.min(14, -dx / 18));
      const lean = Math.max(-16, Math.min(16, dx / 14));
      // 맞받아치면: 막는 쪽도 제자리에서 한 걸음 튀어나와 가운데서 '땅!' 부딪힌다
      const step = repel ? Math.min(len * 0.22, 60) : 0;               // 막는 쪽이 나오는 거리
      const reach = repel ? Math.max(len * 0.3, len - step - big * 0.82) : len * 0.82; // 치는 쪽이 가는 거리
      const hitX = cx + ux * reach, hitY = cy + uy * reach;
      const meetX = cx + ux * (reach + big * 0.41), meetY = cy + uy * (reach + big * 0.41); // 두 초상이 닿는 점
      // 박자: 일반 공격은 0.58 에 맞고, 맞받아치기는 둘이 함께 들썩였다가(0~0.3) 마주 달려 0.5 에 '땅!'
      const H = repel ? 0.5 : 0.58;
      const frames = repel ? [
        { transform: `translate(0,0) scale(${s0}) rotate(0deg)`, offset: 0 },
        { transform: `translate(${-ux * 14}px,${-uy * 14 - 20}px) scale(1) rotate(${back}deg)`, offset: 0.3, easing: 'cubic-bezier(.7,0,1,.6)' },
        { transform: `translate(${ux * reach}px,${uy * reach}px) scale(.88) rotate(${lean}deg)`, offset: 0.5, easing: 'cubic-bezier(.1,.9,.3,1)' },
        { transform: `translate(${ux * reach * 0.55}px,${uy * reach * 0.55}px) scale(.8) rotate(${-lean}deg)`, offset: 0.66 },
        { transform: `translate(${ux * reach * 0.55}px,${uy * reach * 0.55}px) scale(.8) rotate(${-lean}deg)`, offset: 0.74, easing: 'cubic-bezier(.5,0,.3,1)' },
        { transform: `translate(0,0) scale(${s0}) rotate(0deg)`, offset: 1 },
      ] : [
        { transform: `translate(0,0) scale(${s0}) rotate(0deg)`, offset: 0 },
        { transform: `translate(${-dx * 0.06}px,${-dy * 0.06 - 24}px) scale(1) rotate(${back}deg)`, offset: 0.34, easing: 'cubic-bezier(.7,0,.95,.5)' },
        { transform: `translate(${ux * reach}px,${uy * reach}px) scale(.85) rotate(${lean}deg)`, offset: 0.58 },
        { transform: `translate(${dx * 0.66}px,${dy * 0.66}px) scale(.86) rotate(${lean * 0.4}deg)`, offset: 0.7, easing: 'cubic-bezier(.3,0,.3,1)' },
        { transform: `translate(0,0) scale(${s0}) rotate(0deg)`, offset: 1 },
      ];
      const anim = ghost.animate(frames, { duration: dur, fill: 'forwards' });
      trails.forEach((el, i) => el.animate(frames.map((f) => ({ ...f, opacity: f.offset > H - 0.22 && f.offset < H + 0.04 ? 0.4 - i * 0.15 : 0 })), { duration: dur, delay: 28 * (i + 1), fill: 'forwards' }));
      // 막는 쪽 초상: 공격자와 같은 박자로 들썩였다가 마주 달려 나와 '땅!' 부딪힌다
      let pop = null, popHide = null;
      const dst = repel ? pick(bEl) : null;
      if (repel && dst && dst.isConnected) {
        const pr = dst.getBoundingClientRect();
        pop = make(dst, 'main parry');
        popHide = document.createElement('style');
        popHide.textContent = hideRule(dst);
        document.head.appendChild(popHide);
        const p0 = pr.width / big;
        const sx = -ux * step, sy = -uy * step;
        const tilt = -back;
        pop.animate([
          { transform: `scale(${p0})`, offset: 0 },
          { transform: `translate(${ux * 14}px,${uy * 14 - 20}px) scale(1) rotate(${tilt}deg)`, offset: 0.3, easing: 'cubic-bezier(.7,0,1,.6)' },
          { transform: `translate(${sx}px,${sy}px) scale(.88) rotate(${-lean}deg)`, offset: 0.5, easing: 'cubic-bezier(.1,.9,.3,1)' },
          { transform: `translate(${ux * 18}px,${uy * 18}px) scale(.8) rotate(${lean * 0.6}deg)`, offset: 0.66 },
          { transform: `translate(${ux * 18}px,${uy * 18}px) scale(.8) rotate(${lean * 0.6}deg)`, offset: 0.74, easing: 'cubic-bezier(.5,0,.3,1)' },
          { transform: `scale(${p0})`, offset: 1 },
        ], { duration: dur, fill: 'forwards' });
      }
      // 부딪히는 순간
      setTimeout(() => {
        ghost.classList.add('hit');
        if (repel) {
          if (pop) pop.classList.add('hit');
          shake(11);
          domFx('impact parry', '', meetX, meetY, 520);
          domFx('clang', '땅!', meetX, meetY - big * 0.2, 700);
          burst(meetX, meetY, 34, { speed: 320, colors: ['#ffffff', '#fff2c0', '#ffd36a', '#9fd0ff'], size: 4, life: 0.45, angle: ang + Math.PI / 2, spread: Math.PI * 2 });
        } else {
          shake(9);
          domFx('impact', '', t.x, t.y, 520);
          burst(t.x, t.y, 22, { speed: 240, colors: ['#fff2c0', '#ffb347', '#ff6a3a'], size: 5, life: 0.5, angle: ang, spread: 2.4 });
        }
        void hitX; void hitY;
      }, dur * H);
      return new Promise((res) => {
        let over = false;
        const done = () => {
          if (over) return; over = true;
          ghost.remove(); trails.forEach((el) => el.remove()); hide.remove(); src.style.visibility = '';
          if (pop) pop.remove();
          if (popHide) popHide.remove();
          res();
        };
        anim.onfinish = done;
        setTimeout(done, dur + 300); // 탭이 뒤에 있어 애니메이션이 멈춰도 원래대로
      });
    },

    /** 전사: 먹물 번짐 + 붉은 낙관 */
    death(el) {
      const c = center(el);
      burst(c.x, c.y, 26, { speed: 140, colors: ['#120a08', '#2a1510', '#3d1d16'], size: 16, life: 1.2, glow: false, drag: 0.9, core: true, shrink: false });
      domFx('stamp', '戰死', c.x, c.y, 1600);
      shake(6);
    },

    /** 타이머 심지 끝의 불씨 */
    ember(x, y) {
      burst(x, y, 3, { speed: 60, angle: -Math.PI / 2, spread: 2.2, colors: ['#ffe08a', '#ff9a3a', '#ff5a1f'], size: 4, life: 0.5, g: -40 });
    },

    /** 말풍선 (text는 이미 이스케이프된 문자열) */
    bubble(el, text, isMe) {
      if (!el || !el.getBoundingClientRect) return;
      const r = el.getBoundingClientRect();
      // 위쪽 공간이 모자라면 자리 아래에 띄운다
      const below = r.top < 70;
      const at = (q) => [
        Math.min(W - 120, Math.max(120, q.left + q.width / 2)),
        below ? q.bottom - 4 : (isMe ? q.top - 4 : q.top + 6),
      ];
      const [x, y] = at(r);
      const d = domFx(`bubble${isMe ? ' me' : ''}${below ? ' below' : ''}`, text, x, y, 2800);
      // 키보드가 닫히거나 화면이 밀려도(모바일 사파리) 말풍선이 장수 자리를 따라가게 한다
      const follow = () => {
        if (!d.isConnected || !el.isConnected) return;
        const [fx2, fy2] = at(el.getBoundingClientRect());
        d.style.left = fx2 + 'px';
        d.style.top = fy2 + 'px';
        requestAnimationFrame(follow);
      };
      requestAnimationFrame(follow);
      return d;
    },

    turn(text, sub) {
      const d = domFx('banner', `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`, W / 2, H * 0.42, 1300);
      return d;
    },

    victory(won) {
      const colors = won ? ['#ffe08a', '#e0b45c', '#ff9a7a', '#fff6d0'] : ['#6b5a50', '#4a3a30', '#8a7a6a'];
      const n = reduce ? 20 : 70;
      for (let i = 0; i < n; i++) {
        setTimeout(() => burst(Math.random() * W, -10, 1, {
          speed: 60, angle: Math.PI / 2, spread: 0.8, colors, shape: 'petal', size: 7, life: 3.2,
          g: 40, spin: 5, glow: false, drag: 0.995, shrink: false,
        }), Math.random() * 1600);
      }
    },
  };

  window.FX = FX;
})();
