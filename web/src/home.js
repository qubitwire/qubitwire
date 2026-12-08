import { $, $$, esc, usd, pct, tone, ago, spark, change, watch, newsRow, callCard, stats, NO_CALL } from './common.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const layers = $$('.layer');
const chapters = $$('.ch');

// ---- words rise out of a mask ----
for (const h of $$('.split')) {
  h.innerHTML = h.innerHTML.split(/(<br\s*\/?>)/).map((part) => {
    if (/^<br/.test(part)) return part;
    const em = part.match(/^<em>(.*)<\/em>$/);
    const words = (em ? em[1] : part).trim().split(/\s+/).map((w) => `<span class="w"><span>${w}</span></span>`).join(' ');
    return em ? `<em>${words}</em>` : words;
  }).join('');
}

// ---- intro: the loader draws the wire, then the world fades up ----
function intro() {
  const loader = $('.loader');
  const first = $$('.w > span', chapters[0]);
  if (still) {
    loader.remove();
    return;
  }
  const n = { v: 0 };
  const tl = gsap.timeline();
  setTimeout(() => tl.progress(1), 5000); // never leave the page covered
  tl.to(n, { v: 100, duration: 1.4, ease: 'power2.inOut', onUpdate: () => ($('#count').textContent = String(Math.round(n.v)).padStart(3, '0')) })
    .fromTo('.loader-line i', { scaleX: 0 }, { scaleX: 1, duration: 1.4, ease: 'power2.inOut' }, 0)
    .fromTo('.loader-line b', { left: '0%' }, { left: '100%', duration: 1.4, ease: 'power2.inOut' }, 0)
    .to(loader, { autoAlpha: 0, duration: 0.6, onComplete: () => loader.remove() }, 1.45)
    .fromTo(layers[0], { scale: 1.18, filter: 'blur(14px) saturate(.6)' }, { scale: 1.04, filter: 'blur(0px) saturate(1)', duration: 2.2, ease: 'expo.out' }, 1.3)
    .from(first, { yPercent: 115, duration: 1.1, stagger: 0.06, ease: 'expo.out' }, 1.6)
    .from('#wire .kicker, #wire .lede, #wire .cta, #wire .panel, .top, .dock', { y: 22, autoAlpha: 0, duration: 0.9, stagger: 0.07, ease: 'power3.out' }, 1.8);
}
intro();

// ---- the world changes with the chapter ----
const show = (i) => layers.forEach((l, k) => l.classList.toggle('on', k === i));
show(0);
$('#chapters').innerHTML = chapters.map((c, i) => `<li><i></i><span>${String(i + 1).padStart(2, '0')} ${c.dataset.name}</span></li>`).join('');
const ticks = $$('#chapters li');
chapters.forEach((c, i) => {
  ScrollTrigger.create({
    trigger: c, start: 'top 55%', end: 'bottom 55%',
    onToggle: (s) => {
      if (!s.isActive) return;
      show(Number(c.dataset.art));
      document.body.classList.toggle('is-night', c.classList.contains('night'));
      ticks.forEach((t, k) => t.classList.toggle('on', k === i));
    },
    onUpdate: (s) => ticks[i].style.setProperty('--p', s.progress),
  });
  if (still || !i) return;
  gsap.from($$('.w > span', c), { yPercent: 115, duration: 1, stagger: 0.05, ease: 'expo.out', scrollTrigger: { trigger: c, start: 'top 70%' } });
  gsap.from($$('.kicker, .lede, .cta, .fine', c), { y: 24, autoAlpha: 0, duration: 0.8, stagger: 0.08, ease: 'power3.out', scrollTrigger: { trigger: c, start: 'top 65%' } });
  const panel = c.querySelector('.panel');
  if (panel) gsap.fromTo(panel, { clipPath: 'inset(100% 0 0 0 round 22px)', y: 40 }, { clipPath: 'inset(0% 0 0 0 round 22px)', y: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: c, start: 'top 60%' } });
});

if (!still) {
  // slow push-in on whatever is showing, and a little parallax under the pointer
  gsap.to('.stage img', { scale: 1.12, ease: 'none', scrollTrigger: { trigger: 'main', start: 'top top', end: 'bottom bottom', scrub: 1 } });
  const px = gsap.quickTo('.stage .layer', 'x', { duration: 1.2, ease: 'power3' });
  const py = gsap.quickTo('.stage .layer', 'y', { duration: 1.2, ease: 'power3' });
  addEventListener('pointermove', (e) => {
    px((e.clientX / innerWidth - 0.5) * -18);
    py((e.clientY / innerHeight - 0.5) * -12);
  });
  motes($('#motes'));
}

// ---- drifting gold motes over the painting ----
function motes(cv) {
  const ctx = cv.getContext('2d');
  const k = Math.min(devicePixelRatio, 2);
  let w, h, dots;
  const size = () => {
    w = cv.width = innerWidth * k;
    h = cv.height = innerHeight * k;
    dots = Array.from({ length: Math.round(innerWidth / 22) }, () => ({ x: Math.random() * w, y: Math.random() * h, r: (0.6 + Math.random() * 1.8) * k, v: 0.15 + Math.random() * 0.5, a: Math.random() * 6.28 }));
  };
  size();
  addEventListener('resize', size);
  let seen = true;
  document.addEventListener('visibilitychange', () => (seen = !document.hidden));
  const frame = () => {
    requestAnimationFrame(frame);
    if (!seen) return;
    ctx.clearRect(0, 0, w, h);
    for (const d of dots) {
      d.x += d.v * k;
      d.y -= d.v * 0.35 * k;
      d.a += 0.02;
      if (d.x > w + 10 || d.y < -10) Object.assign(d, { x: -10, y: Math.random() * h * 1.1 });
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(d.a);
      ctx.fillStyle = '#FFF3D6';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, 6.283);
      ctx.fill();
    }
  };
  frame();
}

// ---- UTC clock in the dock ----
const clock = () => ($('#clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC');
clock();
setInterval(clock, 1000);

// ---- live data ----
watch((s, err) => {
  const status = $('#status');
  if (!s) {
    status.textContent = 'The wire is unreachable. Retrying…';
    return;
  }
  const fresh = s.news.filter((n) => Date.now() - n.at < 24 * 3600e3).length;
  status.textContent = err || Date.now() - s.health.newsAt > 20 * 60e3 ? 'Feed delayed · showing the last data received' : `Live · ${fresh} headlines in 24h · ${s.tickers.filter((t) => t.price).length} tokens priced${s.score.calls ? ` · ${s.score.calls} calls on record` : ''}`;

  $('#board').innerHTML = s.tickers.map((t) => {
    const ch = change(t);
    return `<li><b>${t.t}</b><span>${esc(t.name)}</span>${spark(t.history)}<em>${usd(t.price)}</em><i class="${tone(ch)}">${pct(ch)}</i></li>`;
  }).join('');

  const named = s.news.filter((n) => n.tickers.length);
  $('#newsCount').textContent = `${named.length} recent`;
  $('#feed').innerHTML = named.slice(0, 5).map(newsRow).join('') || '<li class="empty">No headline in the window yet.</li>';

  $('#latest').innerHTML = s.calls[0] ? `${callCard(s.calls[0])}<p class="panel-n">${ago(s.calls[0].at)} ago · ${s.calls.length > 1 ? `${s.calls.length - 1} earlier calls in the app` : 'the first call on record'}</p>` : NO_CALL;
  $('#stats').innerHTML = stats(s);
});

fetch('/api/rules')
  .then((r) => r.json())
  .then(({ signals }) => {
    $('#weights').innerHTML = signals.map((g) => `<li class="${g.weight > 0 ? 'up' : 'down'}"><span>${esc(g.label)}</span><i style="--w:${Math.abs(g.weight)}"></i><b>${g.weight > 0 ? '+' : '−'}${Math.abs(g.weight)}</b></li>`).join('');
  })
  .catch(() => ($('#weights').innerHTML = '<li>The rulebook could not be loaded. It is listed in Docs.</li>'));

document.fonts.ready.then(() => ScrollTrigger.refresh());
