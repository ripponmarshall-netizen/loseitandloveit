// Stick-figure rig for the exercise animations: angles in, SVG paths out.
// Pure (no browser imports), so tests/pose.test.js can check every exercise.
//
// Angles are degrees and absolute (not relative to the parent bone):
//   0 = straight down, 90 = forward (the way the figure faces), 180 = up,
//   -90 = backward. Side view faces right.
//   Front view: `n` is the limb on the left of the screen, `f` the one on the
//   right, and positive angles point outward (away from the body).
//
// A pose (a key frame):
//   t   torso, hip to shoulder (default 180, upright)
//   h   head and neck (default: same as t)
//   b   spine bow: + rounds the back (cat), - arches it (cow)
//   a   [nUpperArm, nForearm, fUpperArm, fForearm]
//   l   [nThigh, nShin, fThigh, fShin]
//   f   [nFoot, fFoot] (default 90: flat, toes forward)
//   y   lift off the ground (jumps)
//   pin the joint that stays where it was in the previous key ('f.wrist');
//       defaults to the animation's `fix` joint
// Any limb angle can be [angle, scale] to shorten it (pointing at the viewer).
//
// An animation: { view: 'side' | 'front', fix: joint kept in place (default
//   'n.ankle'), fixY: hold that joint at this height instead of standing the
//   figure on its lowest point, keys: [pose, ...], loop: play the keys in
//   order and restart (default: there and back), plant: joints that stay
//   exactly where the first key put them (hands on the floor in a push-up;
//   the arm or leg bends to reach), props: [...] }

export const LEN = { torso: 25, neck: 3, head: 6, ua: 13.5, fa: 12.5, th: 19.5, sh: 19.5, ft: 6, shW: 13, hipW: 8 }
// How far each joint's flesh reaches, so a lying body rests on the floor rather than sinking into it.
const RADIUS = { head: 6, hip: 3.5, shoulder: 3.5, neck: 2, knee: 2.2, elbow: 2.2, ankle: 2, wrist: 1.8, toe: 1.2 }
const LIMB_JOINTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'toe']

export const VIEW_W = 120
export const VIEW_H = 100
const MARGIN = 5
const GROUND_Y = VIEW_H - 9

const RAD = Math.PI / 180
const angleOf = (v) => (Array.isArray(v) ? v[0] : v)
const scaleOf = (v) => (Array.isArray(v) ? (v[1] ?? 1) : 1)
const lerp = (a, b, u) => a + (b - a) * u

function step(p, v, len, flip = 1) {
  const a = angleOf(v) * RAD
  const k = len * scaleOf(v)
  return [p[0] + Math.sin(a) * k * flip, p[1] + Math.cos(a) * k]
}

/** Joint positions for a pose, with the hip at (0, 0) and y pointing down. */
export function solve(pose, view = 'side') {
  const t = pose.t ?? 180
  const h = pose.h ?? t
  const front = view === 'front'
  const hip = [0, 0]
  const shoulder = step(hip, t, LEN.torso)
  const neck = step(shoulder, h, LEN.neck)
  const head = step(neck, h, LEN.head)
  const [nUA = 0, nFA = 0, fUA = 0, fFA = 0] = pose.a || []
  const [nTh = 0, nSh = 0, fTh = 0, fSh = 0] = pose.l || []
  const [nFt = 90, fFt = 90] = pose.f || []
  const limb = (side, ua, fa, th, sh, ft) => {
    const flip = front ? (side === 'n' ? -1 : 1) : 1
    const s = front ? [shoulder[0] + (flip * LEN.shW) / 2, shoulder[1]] : shoulder
    const hp = front ? [hip[0] + (flip * LEN.hipW) / 2, hip[1]] : hip
    const elbow = step(s, ua, LEN.ua, flip)
    const wrist = step(elbow, fa, LEN.fa, flip)
    const knee = step(hp, th, LEN.th, flip)
    const ankle = step(knee, sh, LEN.sh, flip)
    const toe = step(ankle, ft, front ? LEN.ft * 0.6 : LEN.ft, flip)
    return { shoulder: s, elbow, wrist, hip: hp, knee, ankle, toe }
  }
  return {
    view,
    hip,
    shoulder,
    neck,
    head,
    bow: pose.b || 0,
    n: limb('n', nUA, nFA, nTh, nSh, nFt),
    f: limb('f', fUA, fFA, fTh, fSh, fFt),
  }
}

/** A joint by path: 'hip', 'head', 'n.wrist', 'f.ankle'… */
export function joint(j, path) {
  const [a, b] = String(path).split('.')
  const p = b ? j[a]?.[b] : j[a]
  if (!p) throw new Error(`Unknown joint ${path}`)
  return p
}

function eachPoint(j, fn) {
  fn(j.hip, RADIUS.hip)
  fn(j.shoulder, RADIUS.shoulder)
  fn(j.neck, RADIUS.neck)
  fn(j.head, RADIUS.head)
  for (const side of ['n', 'f']) for (const k of LIMB_JOINTS) fn(j[side][k], RADIUS[k])
}

/** The lowest edge of the body (y grows downwards). */
export function lowest(j) {
  let low = -Infinity
  eachPoint(j, (p, r) => {
    if (p[1] + r > low) low = p[1] + r
  })
  return low
}

function shift(j, dx, dy) {
  const mv = (p) => [p[0] + dx, p[1] + dy]
  const limb = (l) => Object.fromEntries(LIMB_JOINTS.map((k) => [k, mv(l[k])]))
  return { ...j, hip: mv(j.hip), shoulder: mv(j.shoulder), neck: mv(j.neck), head: mv(j.head), n: limb(j.n), f: limb(j.f) }
}

const lerpAngle = (a, b, u) => {
  if (!Array.isArray(a) && !Array.isArray(b)) return lerp(a, b, u)
  return [lerp(angleOf(a), angleOf(b), u), lerp(scaleOf(a), scaleOf(b), u)]
}
const lerpList = (a = [], b = [], u, fallback) =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => lerpAngle(a[i] ?? fallback, b[i] ?? fallback, u))

/** In-between pose: u = 0 gives a, u = 1 gives b. */
export function lerpPose(a, b, u) {
  const ta = a.t ?? 180
  const tb = b.t ?? 180
  return {
    t: lerp(ta, tb, u),
    h: lerp(a.h ?? ta, b.h ?? tb, u),
    b: lerp(a.b || 0, b.b || 0, u),
    y: lerp(a.y || 0, b.y || 0, u),
    a: lerpList(a.a, b.a, u, 0),
    l: lerpList(a.l, b.l, u, 0),
    f: lerpList(a.f, b.f, u, 90),
  }
}

const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u)

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Two-bone reach: the middle joint (elbow or knee) and end point for a limb
// rooted at `a` reaching for `target`, bending the way `hint` already bends.
function reach(a, target, l1, l2, hint) {
  const d = [target[0] - a[0], target[1] - a[1]]
  const far = Math.hypot(d[0], d[1]) || 0.001
  const r = Math.min(far, l1 + l2 - 0.01)
  const base = Math.atan2(d[0], d[1])
  const alpha = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + r * r - l2 * l2) / (2 * l1 * r))))
  const c1 = [a[0] + Math.sin(base + alpha) * l1, a[1] + Math.cos(base + alpha) * l1]
  const c2 = [a[0] + Math.sin(base - alpha) * l1, a[1] + Math.cos(base - alpha) * l1]
  const mid = dist(c1, hint) <= dist(c2, hint) ? c1 : c2
  const end = far <= l1 + l2 - 0.01 ? target : [a[0] + (d[0] / far) * r, a[1] + (d[1] / far) * r]
  return [mid, end]
}

// Hold planted joints at their targets by bending the limb to reach them.
function plantJoints(j, plant, targets) {
  if (!plant?.length) return j
  const out = { ...j, n: { ...j.n }, f: { ...j.f } }
  for (const path of plant) {
    const [side, end] = path.split('.')
    const limb = out[side]
    const target = targets[path]
    if (!limb || !target) continue
    if (end === 'wrist') {
      const [elbow, wrist] = reach(limb.shoulder, target, LEN.ua, LEN.fa, limb.elbow)
      Object.assign(limb, { elbow, wrist })
    } else if (end === 'ankle') {
      const [knee, ankle] = reach(limb.hip, target, LEN.th, LEN.sh, limb.knee)
      const toe = [ankle[0] + limb.toe[0] - limb.ankle[0], ankle[1] + limb.toe[1] - limb.ankle[1]]
      Object.assign(limb, { knee, ankle, toe })
    }
  }
  return out
}

// Ground the pose (lowest point on the floor, or the fixed joint at fixY) and
// return its joints moved so `pinPath` lands at x = pinX.
function placeAt(anim, pose, pinPath, pinX) {
  const j = solve(pose, anim.view)
  const fix = anim.fix || 'n.ankle'
  const dy = anim.fixY != null ? anim.fixY - joint(j, fix)[1] - (pose.y || 0) : -lowest(j) - (pose.y || 0)
  return shift(j, pinX - joint(j, pinPath)[0], dy)
}

/** Each key frame placed on the floor, pinned where the previous one left off. */
export function placeKeys(anim) {
  const fix = anim.fix || 'n.ankle'
  const out = []
  anim.keys.forEach((k, i) => {
    if (i === 0) out.push(placeAt(anim, k, fix, 0))
    else {
      const pin = k.pin || fix
      out.push(placeAt(anim, k, pin, joint(out[i - 1], pin)[0]))
    }
  })
  const targets = plantTargets(anim, out)
  return out.map((j) => plantJoints(j, anim.plant, targets))
}

function plantTargets(anim, placed) {
  const targets = {}
  for (const path of anim.plant || []) targets[path] = joint(placed[0], path)
  return targets
}

/** The order the keys play in: [from, to, pin] for each segment of one cycle. */
export function segments(anim) {
  const keys = anim.keys
  const fix = anim.fix || 'n.ankle'
  if (keys.length < 2) return []
  const forward = keys.slice(1).map((k, i) => [i, i + 1, k.pin || fix])
  if (anim.loop) return forward
  return [...forward, ...forward.map(([a, b, p]) => [b, a, p]).reverse()]
}

/** Placed joints at a point in the cycle (phase 0 to 1). */
export function frameAt(anim, phase, placed = placeKeys(anim)) {
  const segs = segments(anim)
  if (!segs.length) return placed[0]
  const p = ((phase % 1) + 1) % 1
  const x = p * segs.length
  const i = Math.min(segs.length - 1, Math.floor(x))
  const [a, b, pin] = segs[i]
  const u = ease(x - i)
  const pose = lerpPose(anim.keys[a], anim.keys[b], u)
  const pinX = lerp(joint(placed[a], pin)[0], joint(placed[b], pin)[0], u)
  return plantJoints(placeAt(anim, pose, pin, pinX), anim.plant, plantTargets(anim, placed))
}

// ---------------------------------------------------------------- props

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const len2 = (v) => Math.hypot(v[0], v[1]) || 1

// Where a prop sits: its own x/y, or relative to a joint of a key (the first unless `key` says).
function anchorOf(prop, placed) {
  if (!prop.at) return [prop.x ?? 0, prop.y ?? 0]
  const p = joint(placed[prop.key ?? 0] || placed[0], prop.at)
  return [p[0] + (prop.dx ?? 0), p[1] + (prop.dy ?? 0)]
}

// Static props in placed coordinates (ground at y = 0): [{ kind, ... }] for the renderer.
function staticProps(anim, placed) {
  const out = []
  for (const prop of anim.props || []) {
    const [x, y] = anchorOf(prop, placed)
    const w = prop.w ?? 16
    if (prop.k === 'chair' || prop.k === 'bench' || prop.k === 'seat') {
      // Seat top just under the anchor joint (or at -h when given).
      const top = prop.h != null ? -prop.h : y + (prop.at ? 3.6 : 0)
      out.push({ k: 'box', x0: x - w / 2, x1: x + w / 2, top, legs: prop.k !== 'seat' || prop.legs !== false })
      if (prop.back) out.push({ k: 'post', x: prop.back === 'front' ? x + w / 2 : x - w / 2, y0: top, y1: top - (prop.backH ?? 22) })
    } else if (prop.k === 'back') {
      // A back pad along the torso of the first key.
      const first = placed[prop.key ?? 0] || placed[0]
      const a = joint(first, 'hip')
      const b = joint(first, 'shoulder')
      const d = sub(b, a)
      const n = [d[1] / len2(d), -d[0] / len2(d)] // towards the figure's back
      const off = prop.off ?? 5.5
      out.push({ k: 'thick', pts: [[a[0] + n[0] * off, a[1] + n[1] * off], [b[0] + n[0] * off, b[1] + n[1] * off]] })
    } else if (prop.k === 'wall') {
      out.push({ k: 'line', pts: [[x, 0], [x, -92]] })
    } else if (prop.k === 'counter') {
      const top = y + 2.6
      out.push({ k: 'line', pts: [[x - 3, top], [x + 22, top]] }, { k: 'line', pts: [[x + 19, top], [x + 19, 0]] })
    } else if (prop.k === 'step') {
      out.push({ k: 'box', x0: x - w / 2, x1: x + w / 2, top: -(prop.h ?? 10), solid: true })
    } else if (prop.k === 'frame') {
      // A machine's upright, for the cable and lever stations.
      out.push({ k: 'line', pts: [[x, 0], [x, -(prop.h ?? 92)]] })
      if (prop.top) out.push({ k: 'line', pts: [[x, -(prop.h ?? 92)], [x + prop.top, -(prop.h ?? 92)]] })
    }
  }
  return out
}

// Props that move with the body (cables, levers, rollers, dumbbells, a rope).
function dynamicProps(anim, j, placed, phase) {
  const out = []
  for (const prop of anim.props || []) {
    if (prop.k === 'pulley' || prop.k === 'lever' || prop.k === 'arm') {
      const from = anchorOf(prop, placed)
      const to = joint(j, prop.to)
      if (prop.k === 'pulley') out.push({ k: 'cable', pts: [from, to] }, { k: 'dot', c: from, r: 2.2 }, { k: 'dot', c: to, r: 1.6, fill: true })
      else if (prop.k === 'lever') out.push({ k: 'thick', pts: [from, to] }, { k: 'dot', c: from, r: 1.8, fill: true })
      else out.push({ k: 'thick', pts: [from, to] }, { k: 'dot', c: to, r: 3, fill: true }) // roller pad
    } else if (prop.k === 'db') {
      for (const path of prop.to === 'goblet' ? [] : [].concat(prop.to || 'n.wrist')) out.push({ k: 'db', c: joint(j, path) })
      if (prop.to === 'goblet') {
        const a = joint(j, 'n.wrist')
        out.push({ k: 'dbv', c: [a[0] + 1, a[1] - 1] })
      }
    } else if (prop.k === 'plate') {
      const a = joint(j, prop.to || 'n.ankle')
      const t = joint(j, prop.to2 || 'n.toe')
      const d = sub(t, a)
      const n = [-d[1] / len2(d), d[0] / len2(d)]
      const c = [(a[0] + t[0]) / 2 + (d[0] / len2(d)) * 1.5, (a[1] + t[1]) / 2 + (d[1] / len2(d)) * 1.5]
      out.push({ k: 'thick', pts: [[c[0] - n[0] * 9, c[1] - n[1] * 9], [c[0] + n[0] * 9, c[1] + n[1] * 9]] })
    } else if (prop.k === 'rope') {
      // Seen from the front, the rope's middle sweeps from over the head to under the feet.
      const a = joint(j, 'n.wrist')
      const b = joint(j, 'f.wrist')
      const c = joint(j, 'hip')
      const peak = [c[0], c[1] - 8 - Math.cos(phase * 2 * Math.PI) * 48]
      out.push({ k: 'rope', pts: [a, peak, b] })
    }
  }
  return out
}

// ---------------------------------------------------------------- fitting and drawing

/** Scale and centre so the whole animation and its props fit the view box. */
export function fitAnim(anim, placed = placeKeys(anim)) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = 0
  const add = (p, r = 0) => {
    minX = Math.min(minX, p[0] - r)
    maxX = Math.max(maxX, p[0] + r)
    minY = Math.min(minY, p[1] - r)
  }
  const samples = Math.max(1, segments(anim).length) * 10
  for (let i = 0; i <= samples; i++) {
    const j = frameAt(anim, i / samples, placed)
    eachPoint(j, add)
    for (const d of dynamicProps(anim, j, placed, i / samples)) for (const p of d.pts || [d.c]) add(p, d.r || 2)
  }
  for (const s of staticProps(anim, placed)) {
    if (s.k === 'box') {
      add([s.x0, s.top])
      add([s.x1, s.top])
    } else if (s.k === 'post') {
      add([s.x, s.y1])
    } else for (const p of s.pts) add(p)
  }
  const w = maxX - minX || 1
  const h = -minY || 1
  const scale = Math.min(1.35, (VIEW_W - 2 * MARGIN) / w, (GROUND_Y - MARGIN) / h)
  return { scale, cx: (minX + maxX) / 2 }
}

const r2 = (n) => Math.round(n * 100) / 100
const pt = (p) => `${r2(p[0])} ${r2(p[1])}`
const circle = (c, r) => `M${r2(c[0] - r)} ${r2(c[1])}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0`

function toScreen(fit) {
  return (p) => [VIEW_W / 2 + (p[0] - fit.cx) * fit.scale, GROUND_Y + p[1] * fit.scale]
}

function limbPath(l, S) {
  return `M${pt(S(l.shoulder))}L${pt(S(l.elbow))}L${pt(S(l.wrist))}M${pt(S(l.hip))}L${pt(S(l.knee))}L${pt(S(l.ankle))}L${pt(S(l.toe))}`
}

/** The fixed parts of the drawing: the floor and any furniture. */
export function renderStatic(anim, fit, placed = placeKeys(anim)) {
  const S = toScreen(fit)
  let line = ''
  let fill = ''
  for (const s of staticProps(anim, placed)) {
    if (s.k === 'box') {
      const a = S([s.x0, s.top])
      const b = S([s.x1, 0])
      if (s.solid) fill += `M${pt(a)}H${r2(b[0])}V${r2(b[1])}H${r2(a[0])}Z`
      else {
        line += `M${pt(a)}H${r2(b[0])}`
        if (s.legs) line += `M${r2(a[0] + 1.5)} ${r2(a[1])}V${r2(b[1])}M${r2(b[0] - 1.5)} ${r2(a[1])}V${r2(b[1])}`
      }
    } else if (s.k === 'post') {
      line += `M${pt(S([s.x, s.y0]))}L${pt(S([s.x, s.y1]))}`
    } else if (s.k === 'thick') {
      fill += `M${pt(S(s.pts[0]))}L${pt(S(s.pts[1]))}`
    } else {
      line += `M${pt(S(s.pts[0]))}L${pt(S(s.pts[1]))}`
    }
  }
  return { ground: `M2 ${GROUND_Y}H${VIEW_W - 2}`, props: line, pads: fill }
}

/** Every moving part of one frame as SVG path data (in view-box units). */
export function renderFrame(anim, phase, fit, placed = placeKeys(anim)) {
  const j = frameAt(anim, phase, placed)
  const S = toScreen(fit)
  const s = fit.scale
  let torso
  if (j.view === 'front') {
    const sl = S(j.n.shoulder)
    const sr = S(j.f.shoulder)
    const hl = S(j.n.hip)
    const hr = S(j.f.hip)
    torso = `M${pt(sl)}L${pt(sr)}L${pt(hr)}L${pt(hl)}Z M${pt(S(j.shoulder))}L${pt(S(j.neck))}`
  } else {
    const a = j.hip
    const b = j.shoulder
    const d = sub(b, a)
    const n = [d[1] / len2(d), -d[0] / len2(d)]
    const c = [(a[0] + b[0]) / 2 + n[0] * j.bow, (a[1] + b[1]) / 2 + n[1] * j.bow]
    torso = `M${pt(S(a))}Q${pt(S(c))} ${pt(S(b))}L${pt(S(j.neck))}`
  }
  let thin = ''
  let thick = ''
  let solid = ''
  let rope = ''
  for (const d of dynamicProps(anim, j, placed, phase)) {
    if (d.k === 'cable') thin += `M${pt(S(d.pts[0]))}L${pt(S(d.pts[1]))}`
    else if (d.k === 'thick') thick += `M${pt(S(d.pts[0]))}L${pt(S(d.pts[1]))}`
    else if (d.k === 'dot') (d.fill ? (solid += circle(S(d.c), d.r * s)) : (thin += circle(S(d.c), d.r * s)))
    else if (d.k === 'db') {
      const c = S(d.c)
      solid += circle(c, 2.6 * s)
    } else if (d.k === 'dbv') {
      const c = S(d.c)
      const hw = 2.2 * s
      const hh = 4.2 * s
      solid += `M${r2(c[0] - hw)} ${r2(c[1] - hh)}h${r2(2 * hw)}v${r2(1.8 * s)}h${r2(-hw * 0.45)}v${r2(2 * hh - 3.6 * s)}h${r2(hw * 0.45)}v${r2(1.8 * s)}h${r2(-2 * hw)}v${r2(-1.8 * s)}h${r2(hw * 0.45)}v${r2(-(2 * hh - 3.6 * s))}h${r2(-hw * 0.45)}Z`
    } else if (d.k === 'rope') {
      const [a, p, b] = d.pts.map(S)
      // A quadratic through the peak: control = 2 x peak - midpoint of the ends.
      rope += `M${pt(a)}Q${pt([2 * p[0] - (a[0] + b[0]) / 2, 2 * p[1] - (a[1] + b[1]) / 2])} ${pt(b)}`
    }
  }
  const head = S(j.head)
  return {
    far: limbPath(j.f, S),
    near: limbPath(j.n, S),
    torso,
    head: { cx: r2(head[0]), cy: r2(head[1]), r: r2(LEN.head * s) },
    thin: thin + rope,
    thick,
    solid,
  }
}

/** Everything the figure component needs for one exercise animation. */
export function prepare(anim) {
  const placed = placeKeys(anim)
  const fit = fitAnim(anim, placed)
  return { anim, placed, fit, still: renderStatic(anim, fit, placed) }
}
