// A body of clear water, drawn on a canvas by the phone's graphics chip. It stands alone: no
// other file of the app is needed, so it can be used elsewhere as it is.
//
//   const water = createWater(canvas, { level: 0.3, colours })
//   water.to(0.5, { pour: true })   rises to half, with water poured in; quick calls join one pour
//   water.paint(colours)            other colours, for dark mode
//   water.stop()                    when it leaves the page
//
// `level` runs from 0 (nearly empty) to 1 (full). Everything moves on one clock. When the phone
// asks for less motion it draws a still picture instead. Returns null if the phone can't draw it.

/** How far up the canvas the surface sits, from an empty day to a finished one. */
export const heightAt = (level) => 0.16 + 0.68 * Math.min(1, Math.max(0, level))

const POUR = { x: 0.76, fall: 380, flow: 760 } // where it lands, how long it falls, and how long it runs after the last call

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'
const FRAGMENT = `
precision highp float;
uniform vec2 size;      // the canvas, in its own pixels
uniform float time;     // seconds
uniform float level;    // the surface, in canvas widths from the bottom
uniform float stir;     // how rough the water is, 0 calm to 1
uniform float slosh;    // a lean from side to side
uniform float hit;      // seconds since the pour landed, or below 0
uniform vec2 stream;    // the pour's lower and upper end, in canvas widths
uniform float spot;     // where it lands
uniform vec3 skyTop, skyLow, shallow, deep, light, dark;
uniform float glow;     // strength of the light in the water

float hash(vec2 p) { p = fract(p * vec2(127.13, 311.71)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
vec2 hash2(vec2 p) { float h = hash(p); return vec2(h, hash(p + h + 7.7)); }

/** How close a point is to the seams between drifting cells. The seams are the light on a pool floor. */
float seams(vec2 p, float t) {
  vec2 c = floor(p), f = p - c;
  float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = 0.5 + 0.42 * sin(t + 6.283 * hash2(c + g));
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return sqrt(b) - sqrt(a);
}
float caustics(vec2 p, float t) {
  // Bent twice, so the seams curl like light and never read as tiles.
  p += 0.34 * vec2(sin(p.y * 1.9 + t * 0.7), cos(p.x * 1.6 - t * 0.6));
  p += 0.13 * vec2(sin(p.y * 4.7 - t * 0.9 + 1.), cos(p.x * 4.1 + t * 0.8));
  float one = seams(p, t * 0.8), two = seams(p * 1.55 + 4.3, t * 0.95);
  float some = 0.5 + 0.5 * sin(p.x * 1.3 + 1.7 * sin(p.y * 0.9 + t * 0.3) + t * 0.25); // bright here, faint there
  float fine = exp(-one * 17.), wide = exp(-one * 4.2);
  return fine * (0.18 + 0.95 * some) + wide * (0.1 + 0.26 * some) + exp(-two * 13.) * 0.42 * (1. - some * 0.7) + exp(-two * 4.) * 0.12;
}

float ring(float x) {
  if (hit < 0.) return 0.;
  float d = abs(x - spot);
  float reach = smoothstep(0.06, -0.02, d - hit * 0.75);
  return 0.034 * reach * exp(-hit * 1.9 - d * 1.6) * sin(d * 34. - hit * 13.);
}
float surface(float x, float lag) {
  float t = time - lag;
  float swell = 0.026 * sin(x * 3.9 + t * 0.55 + 0.6) + (0.008 + 0.022 * stir) * sin(x * 6.1 - t * (1.1 + stir) + 1.3);
  float chop = (0.0026 + 0.009 * stir) * sin(x * 15. + t * 2.3) + 0.0016 * sin(x * 29. - t * 2.9);
  return level + swell + chop + slosh * (x - 0.5) + ring(x);
}

void main() {
  vec2 p = gl_FragCoord.xy / size.x;
  float px = 1.5 / size.x;
  float tall = size.y / size.x;
  float front = surface(p.x, 0.);
  float back = level + 0.03 + (surface(p.x + 0.09, 0.8) - level) * 0.82 + slosh * (p.x - 0.5) * 0.18;
  float under = front - p.y;
  float top = max(front, back);
  vec3 sky = mix(skyLow, skyTop, smoothstep(level, tall, p.y));
  vec3 c = sky;

  // The water, seen from the side.
  float down = clamp(under / 0.95, 0., 1.);
  vec3 body = mix(shallow, deep, pow(down, 0.8));
  vec2 q = vec2(p.x * 2.9, p.y * 4.1 - under * 0.7);
  float net = caustics(q, time * 0.62);
  float shine = net * smoothstep(0.0, 0.16, under) * (1. - 0.42 * down) * (0.8 + 0.5 * stir);
  body = mix(body, light, clamp(shine * glow, 0., 0.9));
  float beam = smoothstep(0.35, 1., sin(p.x * 7. + p.y * 2.6 + sin(time * 0.35) * 0.8) * 0.5 + 0.5);
  body = mix(body, light, beam * 0.1 * glow * exp(-under * 2.6));

  // Its top, seen a little from above: a bright, glassy strip between the near and the far edge.
  float wide = max(back - front, 0.0001);
  float s = clamp((p.y - front) / wide, 0., 1.);
  float line = sin((s * 2.4 + p.x * 3.1 + 0.25 * sin(p.x * 19. + time * 1.4)) * 3.1416);
  vec3 lens = mix(mix(shallow, light, 0.42), mix(shallow, sky, 0.45), s);
  lens = mix(lens, light, smoothstep(0.72, 1., line) * 0.75);
  lens = mix(lens, dark, smoothstep(0.8, 1., -line) * 0.24);

  float wet = smoothstep(-px, px, under);
  float cap = smoothstep(-px, px, back - p.y) * (1. - wet);
  c = mix(c, lens, cap);
  c = mix(c, body, wet);
  // The far edge, then the near one: a lit rim with a darker bend of light beneath it.
  float thick = smoothstep(0., 0.02, back - front);
  c = mix(c, light, 0.6 * thick * smoothstep(0.0035, 0., abs(p.y - back)));
  float flick = 0.62 + 0.38 * sin(p.x * 11. - time * 0.9);
  c = mix(c, dark, wet * (0.42 * exp(-pow((under - 0.017) / 0.0085, 2.)) * flick));
  c = mix(c, light, wet * 0.55 * exp(-pow((under - 0.036) / 0.011, 2.)) * (1.3 - flick));
  c = mix(c, light, 0.92 * smoothstep(0.0058, 0.0012, abs(under - 0.002)));

  // Bubbles: clear inside, a rim, and one spark of light.
  for (int i = 0; i < 11; i++) {
    float n = float(i);
    float a = hash(vec2(n, 3.1)), b = hash(vec2(n, 8.7));
    float r = 0.0045 + 0.0125 * b * b;
    float go = fract(a + time * (0.022 + 0.03 * b) * (1. + 0.6 * step(6., n)));
    float side = step(0.5, hash(vec2(n, 5.5)));
    float x = mix(0.05 + 0.24 * a, 0.7 + 0.26 * a, side) + 0.012 * sin(time * 1.3 + n * 2.);
    float roof = surface(x, 0.) - 0.03;
    vec2 at = p - vec2(x, go * roof);
    float d = length(at) / r;
    if (d < 1.3) {
      float show = smoothstep(0., 0.08, go) * smoothstep(1., 0.94, go) * step(7., n + 7. * step(n, 6.));
      float rim = smoothstep(0.62, 0.96, d) * smoothstep(1. + px / r, 1. - px / r, d);
      c = mix(c, dark, rim * 0.34 * show * smoothstep(-1., 1., at.y / r));
      c = mix(c, light, rim * 0.85 * show * smoothstep(0.7, -1., at.y / r));
      c = mix(c, light, 0.95 * show * smoothstep(0.34, 0.12, length(at / r - vec2(-0.36, 0.4))));
    }
  }

  // The pour, and what it throws up.
  if (stream.y > stream.x) {
    float inside = clamp((p.y - stream.x) / 0.12, 0., 1.);
    float girth = (0.0125 + 0.006 * smoothstep(level, tall, p.y)) * (0.55 + 0.45 * inside);
    float mid = spot + 0.0016 * sin(p.y * 9. + time * 11.);
    girth *= 1. + 0.09 * sin(p.y * 26. + time * 24.);
    float u = (p.x - mid) / girth;
    float on = smoothstep(1. + px / girth, 1. - px / girth, abs(u)) * step(front - 0.01, p.y) * smoothstep(stream.x - 0.012, stream.x + 0.012, p.y) * smoothstep(stream.y + 0.012, stream.y - 0.02, p.y);
    vec3 pipe = mix(shallow, deep, 0.35 + 0.45 * u * u);
    pipe = mix(pipe, light, 0.9 * smoothstep(0.24, 0.02, abs(u + 0.34)) + 0.35 * smoothstep(0.12, 0., abs(u - 0.55)));
    c = mix(c, pipe, on * 0.94);
  }
  if (hit >= 0. && hit < 1.4) {
    for (int i = 0; i < 9; i++) {
      float n = float(i);
      float a = hash(vec2(n, 1.7)), b = hash(vec2(n, 6.1));
      float t = hit - 0.07 * n;
      if (t > 0.) {
        vec2 at = vec2(spot + (a - 0.5) * 0.62 * t, level + 0.012 + (0.34 + 0.4 * b) * t - 1.25 * t * t);
        float r = 0.004 + 0.0052 * hash(vec2(n, 9.3));
        float d = length(p - at) / r;
        float on = smoothstep(1. + px / r, 1. - px / r, d) * step(front, at.y);
        c = mix(c, mix(mix(shallow, deep, 0.5), light, smoothstep(0.75, 0.1, length((p - at) / r - vec2(-0.25, 0.3)))), on);
      }
    }
    // A soft plume of air where it goes in.
    vec2 f = (p - vec2(spot, front - 0.03 - 0.05 * min(hit, 1.))) * vec2(1., 0.55);
    float churn = 0.8 + 0.2 * sin(p.x * 70. + time * 9.) * sin(p.y * 60. + time * 14.);
    c = mix(c, light, wet * 0.62 * exp(-dot(f, f) * 420.) * churn * smoothstep(1.4, 0.3, hit) * smoothstep(0., 0.12, hit));
  }
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 160., 1.); // the grain hides steps between shades
}`

const NAMES = ['size', 'time', 'level', 'stir', 'slosh', 'hit', 'stream', 'spot', 'skyTop', 'skyLow', 'shallow', 'deep', 'light', 'dark', 'glow']
export const LIGHT = { skyTop: '#fbf0e0', skyLow: '#f6e6d6', shallow: '#aedbee', deep: '#6fb1d8', light: '#ffffff', dark: '#3f7fa6', glow: 0.8 }
export const DARK = { skyTop: '#26211d', skyLow: '#322923', shallow: '#33677f', deep: '#1b465f', light: '#a9d6e8', dark: '#0f2c3f', glow: 0.32 }
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

function compile(gl) {
  const program = gl.createProgram()
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const a = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(a)
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
  return Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(program, n)]))
}

/** One frame. `at` is what `motion` gives. */
export function drawFrame(gl, u, w, h, at, colours) {
  gl.viewport(0, 0, w, h)
  const tall = h / w
  gl.uniform2f(u.size, w, h)
  for (const k of ['time', 'stir', 'slosh', 'hit']) gl.uniform1f(u[k], at[k])
  gl.uniform1f(u.level, heightAt(at.level) * tall)
  gl.uniform2f(u.stream, at.stream[0] * tall, at.stream[1] * tall)
  gl.uniform1f(u.spot, POUR.x)
  gl.uniform1f(u.glow, colours.glow)
  for (const k of ['skyTop', 'skyLow', 'shallow', 'deep', 'light', 'dark']) gl.uniform3fv(u[k], rgb(colours[k]))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}
export { compile }

const clamp = (v) => Math.min(1, Math.max(0, v))
/** Past the mark a little, then back, the way water settles. */
const settle = (t) => (t >= 1 ? 1 : 1 - Math.exp(-5.2 * t) * Math.cos(7.4 * t) * (1 - t))

/*
 * What is going on, as plain numbers, so any moment can be worked out and drawn on its own:
 *   from, to, at   the level moves between these, starting at `at` (milliseconds)
 *   pour           null, or { start, end }: when the water is let go and when it is shut off
 */
export const resting = (level) => ({ from: level, to: level, at: -1e9, pour: null })
const levelAt = (s, now) => s.from + (s.to - s.from) * settle(clamp((now - s.at) / (s.pour ? 2100 : 1100)))

/** A new level from `now` on. While a pour is still falling, another one only makes it run longer. */
export function change(s, to, now, pour = false) {
  const from = levelAt(s, now)
  if (!pour) return { from, to, at: now, pour: s.pour && now < s.pour.end + POUR.fall ? { ...s.pour, end: Math.min(s.pour.end, now) } : null }
  const falling = s.pour && now < s.pour.end + POUR.fall
  const start = falling ? s.pour.start : now
  return { from, to, at: Math.max(now, start + POUR.fall), pour: { start, end: now + POUR.flow } }
}

/** Everything `drawFrame` needs for one moment. `time`, in seconds, drives the drift that never stops. */
export function motion(now, s, time) {
  const level = levelAt(s, now)
  const t = now - s.at
  const top = 1.08
  const fall = (since) => { const x = clamp(since / POUR.fall); return top - (top - heightAt(level) + 0.02) * x * x }
  const landed = s.pour ? now - s.pour.start - POUR.fall : -1
  return {
    time, level,
    stream: s.pour && now < s.pour.end + POUR.fall ? [fall(now - s.pour.start), fall(now - s.pour.end)] : [0, 0],
    stir: t < 0 ? 0 : (s.pour ? 1 : 0.55) * Math.exp(-t / 1100) * clamp(t / 160),
    slosh: t < 0 ? 0 : (s.pour ? 0.075 : 0.05) * Math.sin(t / 235) * Math.exp(-t / 900),
    hit: landed >= 0 && landed < 6000 ? landed / 1000 : -1,
  }
}

export function createWater(canvas, { level = 0, colours = LIGHT } = {}) {
  let gl = null
  let u
  const open = () => { gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }); u = gl && compile(gl) }
  try { open() } catch { gl = null }
  if (!gl) return null
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  let now = resting(level)
  let frame = 0
  let lost = false
  const born = performance.now()
  const draw = (ms) => {
    if (lost || canvas.width < 2) return
    drawFrame(gl, u, canvas.width, canvas.height, still() ? motion(0, resting(now.to), 4) : motion(ms, now, 4 + (ms - born) / 1000), colours)
  }
  const tick = (ms) => { draw(ms); frame = requestAnimationFrame(tick) }
  const run = () => {
    cancelAnimationFrame(frame)
    frame = 0
    if (document.hidden) return
    if (still()) draw(performance.now())
    else frame = requestAnimationFrame(tick)
  }
  const measure = () => {
    // Water is soft, so 1.5 pixels to a point looks the same as 3 and costs a quarter.
    const k = Math.min(1.5, window.devicePixelRatio || 1)
    const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((v) => Math.round(v * k))
    if (!w || !h || (canvas.width === w && canvas.height === h)) return
    canvas.width = w
    canvas.height = h
    draw(performance.now())
  }
  const onLost = (e) => { e.preventDefault(); lost = true }
  const onBack = () => { try { open(); lost = false; run() } catch { /* stays as it was */ } }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onBack)
  document.addEventListener('visibilitychange', run)
  let ro
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(canvas) }
  measure()
  run()
  return {
    to(next, { pour = false } = {}) {
      if (next === now.to) return
      now = change(now, next, performance.now(), pour)
      if (still()) draw(performance.now())
    },
    paint(next) { colours = next; draw(performance.now()) },
    stop() {
      cancelAnimationFrame(frame)
      ro?.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onBack)
      document.removeEventListener('visibilitychange', run)
      gl.deleteProgram(gl.getParameter(gl.CURRENT_PROGRAM))
      canvas.width = canvas.height = 1 // hands the memory back, and the canvas can be started again
    },
  }
}
