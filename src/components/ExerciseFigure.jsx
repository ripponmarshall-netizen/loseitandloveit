import { useEffect, useMemo, useRef } from 'react'
import { VIEW_H, VIEW_W, prepare, renderFrame, segments } from '../lib/pose.js'
import { MUSCLES } from '../data/exercises.js'

// The rig's work for each exercise only needs doing once.
const cache = new Map()
function prepared(ex) {
  if (!cache.has(ex.id)) cache.set(ex.id, prepare(ex.anim))
  return cache.get(ex.id)
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Where a yo-yo animation's far end is (the "finish" position), as a phase. */
export function endPhase(ex) {
  const n = segments(ex.anim).length
  if (!n) return 0
  return ex.anim.loop ? Math.min(1, 1 / n) : 0.5
}

/**
 * The exercise's stick figure. Animates (one cycle every `ex.tempo` seconds)
 * while on screen; still when `playing` is false or Reduce Motion is on, at
 * `phase` (0 = start position).
 */
export function ExerciseFigure({ ex, playing = true, phase = 0, className = '', label }) {
  const p = useMemo(() => prepared(ex), [ex])
  const svg = useRef(null)
  const parts = useRef({})
  const first = useMemo(() => renderFrame(p.anim, phase, p.fit, p.placed), [p, phase])

  useEffect(() => {
    if (!playing || reducedMotion() || !segments(p.anim).length) return
    const el = svg.current
    let raf = 0
    let visible = true
    const start = performance.now()
    const cycle = Math.max(0.4, ex.tempo || 3) * 1000
    const draw = (now) => {
      const f = renderFrame(p.anim, (phase + (now - start) / cycle) % 1, p.fit, p.placed)
      const r = parts.current
      r.far?.setAttribute('d', f.far)
      r.near?.setAttribute('d', f.near)
      r.torso?.setAttribute('d', f.torso)
      r.thin?.setAttribute('d', f.thin)
      r.thick?.setAttribute('d', f.thick)
      r.solid?.setAttribute('d', f.solid)
      if (r.head) {
        r.head.setAttribute('cx', f.head.cx)
        r.head.setAttribute('cy', f.head.cy)
      }
    }
    const loop = (now) => {
      draw(now)
      raf = requestAnimationFrame(loop)
    }
    const run = () => {
      cancelAnimationFrame(raf)
      if (visible && document.visibilityState === 'visible') raf = requestAnimationFrame(loop)
    }
    // Only animate while it can be seen: saves battery mid-workout.
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => {
          visible = e.isIntersecting
          run()
        })
      : null
    io?.observe(el)
    document.addEventListener('visibilitychange', run)
    run()
    return () => {
      cancelAnimationFrame(raf)
      io?.disconnect()
      document.removeEventListener('visibilitychange', run)
    }
  }, [p, playing, phase, ex.tempo])

  const ref = (k) => (el) => {
    parts.current[k] = el
  }
  return (
    <svg ref={svg} className={`fig ${className}`} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label={label || `${ex.name}: how it moves`}>
      <path className="fig-ground" d={p.still.ground} />
      <path className="fig-props" d={p.still.props} />
      <path className="fig-pads" d={p.still.pads} />
      <path ref={ref('far')} className="fig-far" d={first.far} />
      <path ref={ref('thin')} className="fig-cable" d={first.thin} />
      <path ref={ref('thick')} className="fig-pads" d={first.thick} />
      <path ref={ref('torso')} className="fig-body" d={first.torso} />
      <circle ref={ref('head')} className="fig-head" cx={first.head.cx} cy={first.head.cy} r={first.head.r} />
      <path ref={ref('near')} className="fig-near" d={first.near} />
      <path ref={ref('solid')} className="fig-solid" d={first.solid} />
    </svg>
  )
}

// ---------------------------------------------------------------- muscle map

// Simple front and back body, one shape per muscle group (60 x 120 each).
const FRONT = [
  ['shoulders', 'e', 17.5, 27, 5.5, 4.6], ['shoulders', 'e', 42.5, 27, 5.5, 4.6],
  ['chest', 'r', 21, 23.5, 8.6, 11.5], ['chest', 'r', 30.4, 23.5, 8.6, 11.5],
  ['biceps', 'e', 13.4, 39, 3.6, 7.6], ['biceps', 'e', 46.6, 39, 3.6, 7.6],
  [null, 'e', 11.6, 54.5, 3, 7.6], [null, 'e', 48.4, 54.5, 3, 7.6],
  ['core', 'r', 22.5, 36.5, 15, 23],
  [null, 'r', 21.5, 58.5, 17, 8],
  ['quads', 'e', 25.4, 78, 5, 12], ['quads', 'e', 34.6, 78, 5, 12],
  [null, 'e', 25, 101, 3.3, 9.5], [null, 'e', 35, 101, 3.3, 9.5],
]
const BACK = [
  ['shoulders', 'e', 17.5, 27, 5.5, 4.6], ['shoulders', 'e', 42.5, 27, 5.5, 4.6],
  ['back', 'r', 21, 22.5, 18, 16.5],
  ['triceps', 'e', 13.4, 39, 3.6, 7.6], ['triceps', 'e', 46.6, 39, 3.6, 7.6],
  [null, 'e', 11.6, 54.5, 3, 7.6], [null, 'e', 48.4, 54.5, 3, 7.6],
  ['lower_back', 'r', 23, 40.5, 14, 15],
  ['glutes', 'e', 25.2, 63.5, 5.4, 6], ['glutes', 'e', 34.8, 63.5, 5.4, 6],
  ['hamstrings', 'e', 25.4, 82, 4.6, 10], ['hamstrings', 'e', 34.6, 82, 4.6, 10],
  ['calves', 'e', 25, 101, 3.8, 9.5], ['calves', 'e', 35, 101, 3.8, 9.5],
]

function Body({ shapes, x, muscles }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <circle className="mm-base" cx="30" cy="10" r="7" />
      <rect className="mm-base" x="27" y="16" width="6" height="6" rx="2" />
      <ellipse className="mm-base" cx="24" cy="113.5" rx="4" ry="2.2" />
      <ellipse className="mm-base" cx="36" cy="113.5" rx="4" ry="2.2" />
      {shapes.map(([m, kind, a, b, c, d], i) => {
        const level = m ? muscles[m] : 0
        const cls = level === 1 ? 'mm-main' : level === 2 ? 'mm-also' : 'mm-base'
        return kind === 'e'
          ? <ellipse key={i} className={cls} cx={a} cy={b} rx={c} ry={d} />
          : <rect key={i} className={cls} x={a} y={b} width={c} height={d} rx="4" />
      })}
    </g>
  )
}

/** Front and back of a body with the muscles an exercise works shaded. */
export function MuscleMap({ muscles = {} }) {
  const main = Object.keys(muscles).filter((m) => muscles[m] === 1)
  const also = Object.keys(muscles).filter((m) => muscles[m] === 2)
  return (
    <div className="muscle-map">
      <svg viewBox="0 0 130 120" role="img" aria-label={`Works: ${main.map((m) => MUSCLES[m]).join(', ')}`}>
        <Body shapes={FRONT} x={0} muscles={muscles} />
        <Body shapes={BACK} x={70} muscles={muscles} />
      </svg>
      <div className="muscle-key">
        <p className="small m-0"><span className="mm-dot main" aria-hidden="true" /> {main.map((m) => MUSCLES[m]).join(', ') || '—'}</p>
        {also.length > 0 && <p className="small muted mt-1 mb-0"><span className="mm-dot also" aria-hidden="true" /> Also: {also.map((m) => MUSCLES[m]).join(', ')}</p>}
      </div>
    </div>
  )
}
