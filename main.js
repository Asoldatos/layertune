// The moving and sounding parts of the page. Without this file the page can still be read and used.
const all = (q, from = document) => [...from.querySelectorAll(q)];
const one = (q) => document.querySelector(q);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- things come in when they are first seen
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) (e.target.classList.add('seen'), seen.unobserve(e.target));
}, { rootMargin: '100000px 0px -12% 0px' });
for (const x of all('.rise, .marimba, .scan, .stack, .pair')) seen.observe(x);

// ---- sound
let audio = null;
function speaker() {
  audio ??= new AudioContext();
  void audio.resume();
  return audio;
}
async function load(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return speaker().decodeAudioData(await r.arrayBuffer());
}

// ---- the song at the top
const timeline = one('.timeline');
const LOOP = Number(timeline.dataset.loop);
const EXTRA = 0.2; // seconds before and after the loop in the files
const listen = one('.listen');
const head = one('.head i');
const count = one('.count');
const meters = all('.level i');
let shownCount = '';
const layers = all('.layer').map((button) => ({ button, on: true, gain: null, notes: all('rect', button.parentElement).map((el) => ({ el, at: Number(el.dataset.at), to: Number(el.dataset.to), lit: false })) }));
let files = null;
let song = null; // { start, sources }

function say(state) {
  listen.setAttribute('aria-pressed', String(state === 'stop'));
  listen.querySelector('span').textContent = listen.dataset[state];
}
async function startSong() {
  say('loading');
  listen.disabled = true;
  try {
    const out = speaker();
    files ??= Promise.all(layers.map((_, i) => load(`/media/layer-${i + 1}.mp3`)));
    const sounds = await files;
    const start = out.currentTime + 0.08;
    const mix = new AnalyserNode(out, { fftSize: 1024 });
    mix.connect(out.destination);
    const sources = layers.map((layer, i) => {
      const source = new AudioBufferSourceNode(out, { buffer: sounds[i], loop: true, loopStart: EXTRA, loopEnd: EXTRA + LOOP });
      layer.gain = new GainNode(out, { gain: layer.on ? 1 : 0 });
      source.connect(layer.gain).connect(mix);
      source.start(start, EXTRA);
      return source;
    });
    song = { start, sources, mix };
    say('stop');
  } catch (e) {
    console.warn('The song could not be loaded', e);
    files = null;
    say('failed');
  } finally {
    listen.disabled = false;
  }
}
function stopSong() {
  const { sources } = song;
  song = null;
  for (const { gain } of layers) gain.gain.setTargetAtTime(0, audio.currentTime, 0.03);
  for (const s of sources) s.stop(audio.currentTime + 0.2);
  say('listen');
}
listen.addEventListener('click', () => (song ? stopSong() : void startSong()));
for (const layer of layers) {
  layer.button.addEventListener('click', () => {
    layer.on = !layer.on;
    layer.button.setAttribute('aria-pressed', String(layer.on));
    if (song) layer.gain.gain.setTargetAtTime(layer.on ? 1 : 0, audio.currentTime, 0.02);
  });
}

// The line runs with the music, and quietly on its own before anybody has pressed play.
let visible = true;
const wave = new Float32Array(1024);
let level = 0;
const begun = performance.now() + 1500;
function frame(now) {
  if (!visible) return;
  const seconds = song ? Math.max(0, audio.currentTime - song.start - (audio.outputLatency || 0)) : Math.max(0, (now - begun) / 1000);
  const at = ((seconds % LOOP) / LOOP) * 100;
  head.style.transform = `translateX(${at}%)`;
  for (const layer of layers) {
    for (const n of layer.notes) {
      const lit = layer.on && at >= n.at && at < Math.max(n.to, n.at + 0.6);
      if (lit !== n.lit) n.el.classList.toggle('on', (n.lit = lit));
    }
  }
  const beats = Math.floor((at / 100) * 32);
  const text = `${Math.floor(beats / 4) + 1}.${(beats % 4) + 1}`;
  if (text !== shownCount) count.textContent = shownCount = text;
  let loud = 0;
  if (song) {
    song.mix.getFloatTimeDomainData(wave);
    for (const v of wave) loud = Math.max(loud, Math.abs(v));
  }
  level = Math.max(loud, level * 0.92);
  meters[0].style.transform = `scaleX(${Math.min(1, level)})`;
  meters[1].style.transform = `scaleX(${Math.min(1, level * 0.94)})`;
  requestAnimationFrame(frame);
}
if (!still) {
  new IntersectionObserver(([e]) => {
    const was = visible;
    visible = e.isIntersecting;
    if (visible && !was) requestAnimationFrame(frame);
  }).observe(timeline);
  requestAnimationFrame(frame);
}

// ---- the marimba
const marimba = one('.marimba');
const bars = all('button', marimba);
let wood = null;
const NOTE = 1.5;
async function hit(i) {
  if (!still) {
    bars[i].animate([{ transform: 'none' }, { transform: `translateY(14px) rotate(${i % 2 ? 1.4 : -1.4}deg)`, offset: 0.12 }, { transform: 'translateY(-10px)', offset: 0.4 }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
    bars[i].animate([{ background: '#0a0a0b' }, {}], { duration: 380 });
  }
  try {
    const out = speaker();
    const sound = await (wood ??= load('/media/bars.mp3'));
    const source = new AudioBufferSourceNode(out, { buffer: sound });
    const gain = new GainNode(out, { gain: 0.9 });
    source.connect(gain).connect(out.destination);
    gain.gain.setTargetAtTime(0, out.currentTime + NOTE - 0.25, 0.05);
    source.start(0, i * NOTE, NOTE - 0.02);
  } catch (e) {
    wood = null;
    console.warn('The marimba could not be loaded', e);
  }
}
new IntersectionObserver(([e], me) => {
  if (!e.isIntersecting) return;
  me.disconnect();
  void fetch('/media/bars.mp3'); // so that the first hit sounds at once
}, { rootMargin: '300px' }).observe(marimba);
const fingers = new Map();
const under = (e) => bars.indexOf(document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-note]'));
marimba.addEventListener('pointerdown', (e) => {
  const i = under(e);
  if (i < 0) return;
  marimba.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, i);
  void hit(i);
});
marimba.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  const i = under(e);
  if (i >= 0 && i !== fingers.get(e.pointerId)) void hit(i);
  fingers.set(e.pointerId, i);
});
for (const end of ['pointerup', 'pointercancel']) marimba.addEventListener(end, (e) => fingers.delete(e.pointerId));
for (const [i, bar] of bars.entries()) bar.addEventListener('click', (e) => e.detail || void hit(i)); // keyboard and screen reader
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !marimba.classList.contains('seen')) return;
  const i = '1234567890'.indexOf(e.key);
  const box = marimba.getBoundingClientRect();
  if (i >= 0 && box.top < innerHeight && box.bottom > 0) void hit(i);
});

// ---- the tour: features lie on a track like clips, and a line runs through them
const reel = one('.reel');
const clips = all('button', reel);
const tour = one('.tour');
let touring = !still;
let near = false;
reel.hidden = false;
one('.shows').classList.add('player');
function show(n, focus) {
  for (const [i, clip] of clips.entries()) {
    const now = i === n;
    clip.setAttribute('aria-selected', String(now));
    clip.tabIndex = now ? 0 : -1;
    const panel = document.getElementById(clip.getAttribute('aria-controls'));
    panel.classList.toggle('now', now);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', clip.id);
  }
  const { offsetLeft, offsetWidth } = clips[n];
  reel.scrollTo({ left: offsetLeft - (reel.clientWidth - offsetWidth) / 2, behavior: still ? 'instant' : 'smooth' });
  if (focus) clips[n].focus({ preventScroll: true });
}
function run() {
  reel.classList.toggle('touring', touring);
  reel.classList.toggle('waiting', !near);
  tour.hidden = still;
  tour.setAttribute('aria-pressed', String(touring));
  tour.querySelector('span').textContent = touring ? tour.dataset.pause : tour.dataset.resume;
}
for (const [i, clip] of clips.entries()) {
  clip.addEventListener('click', () => ((touring = false), show(i), run()));
  clip.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) ((touring = false), show((i + by + clips.length) % clips.length, true), run());
  });
  clip.addEventListener('animationend', (e) => e.animationName === 'through' && show((i + 1) % clips.length));
}
tour.addEventListener('click', () => ((touring = !touring), run()));
new IntersectionObserver(([e]) => ((near = e.isIntersecting), run()), { threshold: 0.25 }).observe(one('.shows'));
run();

// ---- film
const film = one('.screen video');
const play = one('.screen button');
play.addEventListener('click', () => {
  if (song) stopSong();
  play.hidden = true;
  film.controls = true;
  void film.play();
  film.focus();
});

// ---- install
const tabs = all('.tabs [role=tab]');
const mark = one('.tabs > i');
function choose(tab, focus) {
  for (const t of tabs) {
    const mine = t === tab;
    t.setAttribute('aria-selected', String(mine));
    t.tabIndex = mine ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).classList.toggle('now', mine);
  }
  mark.style.width = `${tab.offsetWidth}px`;
  mark.style.transform = `translateX(${tab.offsetLeft}px)`;
  if (focus) tab.focus();
}
for (const [i, tab] of tabs.entries()) {
  tab.addEventListener('click', () => choose(tab));
  tab.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) choose(tabs[(i + by + tabs.length) % tabs.length], true);
  });
}
const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const phone = /Android/.test(navigator.userAgent);
const place = () => choose(tabs.find((t) => t.getAttribute('aria-selected') === 'true'));
choose(tabs[apple ? 2 : 0]);
addEventListener('resize', place);
void document.fonts?.ready.then(place);

if (!phone && !apple) {
  const { default: qrcode } = await import('/qrcode.mjs');
  const code = qrcode(0, 'M');
  code.addData(`${location.origin}${location.pathname}#install`);
  code.make();
  one('.qr > div').innerHTML = code.createSvgTag({ cellSize: 4, margin: 12, scalable: true });
  one('.qr').hidden = false;
}
