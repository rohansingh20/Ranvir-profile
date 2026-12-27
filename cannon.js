// A small secret: the pixel at the bottom right of the page is a cannon.
// Click it, then click anywhere to shoot letters off the page. Click the cannon (or press Esc) to put it all back.
{
  const root = document.documentElement, INK = '#1d1d1f', GRAVITY = 1700;
  const rand = (a, b) => a + Math.random() * (b - a);

  document.head.append(Object.assign(document.createElement('style'), { textContent: `
    html{position:relative;min-height:100%}
    .egg{position:absolute;right:8px;bottom:8px;z-index:2;width:44px;height:44px;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;animation:egg 1s 1.2s both}
    @keyframes egg{from{opacity:0}}
    .egg::before{content:"";position:absolute;inset:0;margin:auto;width:5px;height:5px;background:${INK};transition:.25s;transition-property:width,height,transform}
    .egg:hover::before{width:7px;height:7px}
    .egg i{position:absolute;left:50%;top:50%;transform:rotate(var(--aim,-135deg))}
    .egg b{position:absolute;left:-7px;top:-7px;width:33px;height:14px;background:${INK};clip-path:polygon(0 14%,8% 0,86% 16%,86% 4%,100% 4%,100% 96%,86% 96%,86% 84%,8% 100%,0 86%);transform:scale(0);transform-origin:7px 50%;transition:transform .25s}
    .egg.on{position:fixed}
    .egg.on::before{width:22px;height:6px;transform:translateY(10px)}
    .egg.on b{transform:none}
    .egg-sky{position:absolute;left:0;top:0;z-index:1;pointer-events:none}
    .shooting{cursor:crosshair;touch-action:manipulation;-webkit-user-select:none;user-select:none}
    .shooting :is(a,img){pointer-events:none}
    @media print{.egg,.egg-sky{display:none}}` }));

  const egg = document.createElement('button');
  egg.type = 'button';
  egg.className = 'egg';
  egg.innerHTML = '<i><b></b></i>';
  egg.setAttribute('aria-label', 'Turn this pixel into a cannon');
  document.body.append(egg);
  const barrel = egg.querySelector('b');

  let game = null;

  const start = () => {
    // Every letter on the page, wrapped where it stands so nothing moves.
    const swaps = [], letters = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, n =>
      n.data.trim() && !n.parentElement.closest('script,style,.egg') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT);
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    let word = 0;
    for (const node of nodes) {
      const box = document.createElement('span'), css = getComputedStyle(node.parentElement);
      const look = { font: `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`, size: parseFloat(css.fontSize), color: css.color };
      word++;
      for (const ch of node.data) {
        if (!ch.trim()) { box.append(ch); word++; continue; }
        const el = document.createElement('span');
        el.textContent = ch;
        box.append(el);
        letters.push({ el, ch, word, look, state: 'home' });
      }
      node.replaceWith(box);
      swaps.push([box, node]);
    }
    for (const el of document.querySelectorAll('.fade :is(h1,p,a,h2,li,img)')) el.classList.add('in');

    const W = root.clientWidth, H = root.offsetHeight, scale = Math.min(devicePixelRatio || 1, Math.sqrt(14e6 / (W * H)));
    const sky = Object.assign(document.createElement('canvas'), { className: 'egg-sky', width: W * scale, height: H * scale });
    sky.style.cssText = `width:${W}px;height:${H}px`;
    document.body.append(sky);
    const ctx = sky.getContext('2d');
    for (const l of letters) {
      const r = l.el.getBoundingClientRect();
      ctx.font = l.look.font;
      l.base = l.look.size * .35;   // from the baseline up to the middle of the letter
      l.w = r.width;
      l.x = l.homeX = r.left + scrollX + r.width / 2;
      l.y = l.homeY = r.top + scrollY + ctx.measureText('x').fontBoundingBoxAscent - l.base;
      l.a = 0;
    }

    // How high the fallen letters are piled, in 4px columns along the bottom of the page.
    const pile = new Float32Array(Math.ceil(W / 4) + 1);
    const ground = x => H - 3 - pile[Math.max(0, Math.min(pile.length - 1, x / 4 | 0))];

    let balls = [], sparks = [], left = letters.length, last = 0, clock = 0, drawn = true, leaving = 0, cleared = 0, raf;
    const mouse = { x: innerWidth / 2, y: innerHeight / 3 };

    // The shot that passes exactly through the pointer, falling a little on the way.
    const aim = () => {
      const r = egg.getBoundingClientRect(), baseX = r.left + r.width / 2, baseY = r.top + r.height / 2;
      let x, y, t, vx, vy, a = Math.atan2(mouse.y - baseY, mouse.x - baseX);
      for (let i = 0; i < 5; i++) {   // it leaves from the tip of the barrel, which moves as the barrel turns
        x = baseX + Math.cos(a) * 26; y = baseY + Math.sin(a) * 26;
        t = Math.max(.12, Math.hypot(mouse.x - x, mouse.y - y) / 1300);
        vx = (mouse.x - x) / t; vy = (mouse.y - y) / t - 450 * t; a = Math.atan2(vy, vx);
      }
      egg.style.setProperty('--aim', a + 'rad');
      return { x: x + scrollX, y: y + scrollY, vx, vy, hits: 0 };
    };
    const fire = () => {
      if (leaving) return;
      balls.push(aim());
      barrel.animate([{ translate: '-7px' }, { translate: '0' }], { duration: 140, easing: 'ease-out' });
    };
    const drop = (l, vx, vy) => {
      l.state = 'falling';
      l.el.style.visibility = 'hidden';
      l.vx = vx; l.vy = vy; l.va = rand(-9, 9); l.rolls = l.turns = l.way = 0;
      left--;
    };
    const hit = b => {
      const words = new Set();
      for (const l of letters) if (l.state === 'home') {
        const dx = l.homeX - b.x, dy = l.homeY - b.y, d = Math.hypot(dx, dy);
        if (d > 24) continue;
        const push = 1 - d / 34;
        drop(l, b.vx * .22 * push + dx * 9 + rand(-60, 60), b.vy * .22 * push + dy * 6 - rand(40, 200));
        words.add(l.word);
      }
      // What is left of a broken word may crumble a moment later.
      for (const l of letters) if (l.state === 'home' && words.has(l.word) && Math.random() < .6) l.fuse = clock + rand(.12, .8);
      for (let i = 0; i < 6; i++) sparks.push({ x: b.x, y: b.y, vx: rand(-200, 200), vy: rand(-220, 120), life: rand(.15, .4) });
      b.vx *= .72; b.vy *= .72;
      return ++b.hits > 3;
    };

    const step = dt => {
      let busy = false;
      balls = balls.filter(b => {
        busy = true;
        const n = Math.ceil(Math.hypot(b.vx, b.vy) * dt / 7) || 1;
        for (let i = 0; i < n; i++) {
          b.x += b.vx * dt / n; b.y += b.vy * dt / n; b.vy += 900 * dt / n;
          if (letters.some(l => l.state === 'home' && Math.abs(l.homeX - b.x) < l.w / 2 + 4 && Math.abs(l.homeY - b.y) < l.look.size * .35 + 4) && hit(b)) return false;
        }
        return b.x > -20 && b.x < W + 20 && b.y > -900 && b.y < ground(b.x);
      });
      sparks = sparks.filter(s => { busy = true; s.x += s.vx * dt; s.y += s.vy * dt; return (s.life -= dt) > 0; });
      for (const l of letters) {
        if (l.state === 'home' && l.fuse) { busy = true; if (clock > l.fuse) drop(l, rand(-25, 25), rand(-40, 0)); }
        else if (l.state === 'falling') {
          busy = true;
          l.vy += GRAVITY * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.va * dt;
          if (l.x < 6 && l.vx < 0 || l.x > W - 6 && l.vx > 0) l.vx *= -.4;
          const r = l.look.size * .28, before = l.x - l.vx * dt;
          // Drifting into the side of the pile: bump off it, rather than jumping on top.
          if (l.y - l.vy * dt > ground(l.x) && ground(before) > ground(l.x) + r) { l.x = before; l.vx *= -.3; }
          const floor = ground(l.x) - r;
          if (l.y < floor) continue;
          l.y = floor;
          if (l.vy > 160) { l.vy *= -.28; l.vx *= .6; l.va *= .5; continue; }
          // Roll down whichever side is steeper, otherwise come to rest and add to the pile.
          const here = ground(l.x), lower = d => l.x + d > 4 && l.x + d < W - 4 ? ground(l.x + d) - here : 0;
          const leftDrop = lower(-8), rightDrop = lower(8), steep = Math.max(leftDrop, rightDrop);
          const way = rightDrop > leftDrop ? 1 : -1;
          if (steep > r * 1.5 && l.rolls++ < 40 && l.turns < 2) {   // turning back twice means it is in a dip: stay there
            if (l.way && way !== l.way) l.turns++;
            l.way = way; l.vx = way * rand(70, 130); l.vy = -70;
            continue;
          }
          l.state = 'resting';
          const c = l.x / 4 | 0, reach = Math.max(1, Math.round(l.w / 8)), top = H - 3 - floor + r * .3;
          for (let i = Math.max(0, c - reach); i <= Math.min(pile.length - 1, c + reach); i++) pile[i] = Math.max(pile[i], top);
          // Whatever the pile has buried becomes part of it, since no shot can reach it any more.
          for (const o of letters) if (o.state === 'home' && o.homeY > ground(o.homeX) + 8) { drop(o, 0, 0); o.state = 'resting'; o.a = rand(-.6, .6); }
        } else if (l.state === 'returning') {
          busy = true;
          const t = Math.max(0, Math.min(1, (clock - l.from.at) / .7)), e = 1 - (1 - t) ** 3;
          l.x = l.from.x + (l.homeX - l.from.x) * e; l.y = l.from.y + (l.homeY - l.from.y) * e; l.a = l.from.a * (1 - e);
          if (t === 1) { l.state = 'home'; l.el.style.visibility = ''; }
        }
      }
      return busy;
    };

    const draw = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = INK;
      for (const b of balls) ctx.fillRect(b.x - 3.5, b.y - 3.5, 7, 7);
      ctx.fillStyle = '#a1a1a6';
      for (const s of sparks) ctx.fillRect(s.x - 1, s.y - 1, 2, 2);
      let look;
      for (const l of letters) if (l.state !== 'home') {
        if (l.look !== look) { look = l.look; ctx.font = look.font; ctx.fillStyle = look.color; }
        const c = Math.cos(l.a) * scale, s = Math.sin(l.a) * scale;
        ctx.setTransform(c, s, -s, c, l.x * scale, l.y * scale);
        ctx.fillText(l.ch, -l.w / 2, l.base);
      }
    };

    const frame = now => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(1 / 30, (now - (last || now)) / 1000);
      last = now; clock += dt;
      const busy = step(dt);
      if (busy || drawn) draw();
      drawn = busy;
      if (leaving && !busy) end();
      // Nothing left standing: enjoy the empty page for a moment, then put it back.
      else if (!left && !busy && !leaving) (cleared ||= clock) && clock - cleared > 2 && stop();
    };

    const stop = () => {
      if (leaving) return;
      leaving = 1; balls = []; clearInterval(repeat);
      for (const l of letters) {
        l.fuse = 0;
        if (l.state === 'home') continue;
        l.from = { x: l.x, y: l.y, a: Math.atan2(Math.sin(l.a), Math.cos(l.a)), at: clock + rand(0, .35) };
        l.state = 'returning';
      }
    };
    const end = () => {
      cancelAnimationFrame(raf); clearInterval(repeat); off.abort();
      for (const [box, node] of swaps) box.replaceWith(node);
      sky.remove();
      egg.classList.remove('on');
      root.classList.remove('shooting');
      egg.setAttribute('aria-label', 'Turn this pixel into a cannon');
      game = null;
    };

    // Mouse: click to shoot, hold to keep shooting. Touch: tap to shoot, so dragging still scrolls.
    let repeat, tap = null;
    const off = new AbortController(), on = (type, fn, on = window) => on.addEventListener(type, fn, { signal: off.signal });
    const point = e => { mouse.x = e.clientX; mouse.y = e.clientY; };
    on('pointermove', e => { if (e.pointerType !== 'touch') { point(e); aim(); } });
    on('pointerdown', e => {
      tap = null;
      if (e.button || egg.contains(e.target) || e.clientX > root.clientWidth) return;
      if (e.pointerType === 'touch') { tap = { x: e.clientX, y: e.clientY }; return; }
      point(e); fire();
      clearInterval(repeat); repeat = setInterval(fire, 140);
    });
    for (const type of ['pointerup', 'pointercancel', 'blur']) on(type, () => clearInterval(repeat));
    on('pointerup', e => { if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) { point(e); fire(); } tap = null; });
    on('pointercancel', () => { tap = null; });
    on('scroll', aim);
    on('keydown', e => { if (e.key === 'Escape') stop(); });
    on('resize', () => { if (root.clientWidth !== W) end(); });

    egg.classList.add('on');
    root.classList.add('shooting');
    egg.setAttribute('aria-label', 'Put the page back');
    aim();
    raf = requestAnimationFrame(frame);
    return { stop };
  };

  egg.addEventListener('click', () => { if (game) game.stop(); else game = start(); });
}
