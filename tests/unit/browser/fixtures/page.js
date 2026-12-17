// Fixture behaviour for the browser harness tests. Everything observable is on `window.fx`.
import { greeting } from './module.js';

const $ = (id) => document.getElementById(id);
const fx = (window.fx = {
  bootId: Math.random(),
  clicks: [],
  keys: [],
  hashes: [],
  strokes: [],
  touches: [],
  held: new Set(),
  heldFrames: 0,
  frames: 0,
});

$('module').textContent = greeting;

const showRoute = () => { $('route').textContent = location.hash || '(none)'; };
showRoute();
addEventListener('hashchange', () => { fx.hashes.push(location.hash); showRoute(); });

$('btn').addEventListener('click', (e) => {
  fx.clicks.push({ trusted: e.isTrusted, button: e.button, detail: e.detail, x: e.clientX, y: e.clientY, shift: e.shiftKey });
  $('count').textContent = String(fx.clicks.length);
});
$('far').addEventListener('click', () => { fx.farClicked = true; });
$('covered').addEventListener('click', () => { fx.coveredClicked = true; });
$('log').addEventListener('click', () => console.log('hello', 42, { a: 1, b: 'two' }, [1, 2, 3]));
$('fail').addEventListener('click', () => console.error('fixture error', new Error('inner')));
$('throw').addEventListener('click', () => setTimeout(() => { throw new TypeError('fixture exploded'); }, 0));

for (const type of ['keydown', 'keyup']) {
  addEventListener(type, (e) => {
    fx.keys.push({ type, key: e.key, code: e.code, keyCode: e.keyCode, repeat: e.repeat, trusted: e.isTrusted,
      meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey });
    if (type === 'keydown') fx.held.add(e.key); else fx.held.delete(e.key);
    $('down').textContent = [...fx.held].join(' ');
  });
}

// A game-style loop: the runner moves one pixel per frame while ArrowRight is held.
const tick = () => {
  fx.frames++;
  if (fx.held.has('ArrowRight')) {
    fx.heldFrames++;
    $('held').textContent = String(fx.heldFrames);
    $('runner').style.left = fx.heldFrames + 'px';
  }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

const pad = $('pad');
const ctx = pad.getContext('2d');
let stroke = null;
const at = (e) => { const r = pad.getBoundingClientRect(); return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) }; };
pad.addEventListener('mousedown', (e) => { stroke = { button: e.button, points: [at(e)], buttons: [e.buttons] }; });
addEventListener('mousemove', (e) => {
  fx.lastMove = { x: e.clientX, y: e.clientY, buttons: e.buttons };
  if (!stroke) return;
  const from = stroke.points.at(-1);
  const to = at(e);
  stroke.points.push(to);
  stroke.buttons.push(e.buttons);
  ctx.strokeStyle = '#f0a030';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
});
addEventListener('mouseup', () => { if (stroke) { fx.strokes.push(stroke); stroke = null; } });
addEventListener('wheel', (e) => { fx.wheel = { dx: e.deltaX, dy: e.deltaY }; }, { passive: true });

for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
  $('touch').addEventListener(type, (e) => {
    fx.touches.push({ type, active: e.touches.length, changed: [...e.changedTouches].map((t) => t.identifier),
      x: Math.round(e.changedTouches[0].clientX), y: Math.round(e.changedTouches[0].clientY) });
  }, { passive: true });
}

fx.ready = true;
