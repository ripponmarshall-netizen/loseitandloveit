import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { displayWeight, weightUnit, weightValue } from '../lib/calc.js'
import { daysBetween, formatShortDate } from '../lib/dates.js'
import { BADGE_GROUPS } from '../lib/milestones.js'
import { CardHeader, Icon } from './ui.jsx'

// ---------------------------------------------------------------- labels

const r1 = (n) => Math.round(n * 10) / 10

/** Short label under a node: "−5 lb", "5%", "Goal". */
export function milestoneLabel(m, units) {
  if (m.kind === 'goal') return 'Goal'
  if (m.kind === 'health') return `${m.pct}%`
  return `−${r1(weightValue(m.lostKg, units))} ${weightUnit(units)}`
}

/** The label in a sentence, where a bare "5%" would be unclear. */
export function milestoneText(m, units) {
  return m.kind === 'health' ? `${m.pct}% lighter` : milestoneLabel(m, units)
}

function milestoneName(m, units) {
  if (m.kind === 'goal') return `your goal (${displayWeight(m.targetKg, units)})`
  if (m.kind === 'health') return `${m.pct}% lighter (${displayWeight(m.targetKg, units)})`
  return displayWeight(m.targetKg, units)
}

// ---------------------------------------------------------------- milestones card

export function MilestonesCard({ milestones, progress, goal, series, units, pcos }) {
  if (!milestones.length || !progress || !goal) return null
  const { next, last, toNextKg, fraction, reachedCount, total } = progress
  // The bar and the headline track the main goal from the profile; the mini
  // milestones are the stepping stones shown underneath.
  const goalPct = Math.round(goal.fraction * 100)
  const done = !next // the trend has reached the goal

  // A window of the path: the last two reached and the next few.
  const nextIdx = next ? milestones.indexOf(next) : milestones.length
  const from = Math.max(0, Math.min(nextIdx - 2, milestones.length - 6))
  const shown = milestones.slice(from, from + 6)
  const pct = Math.round(fraction * 100)

  return (
    <section className="card milestones" aria-labelledby="ms-title">
      <CardHeader id="ms-title" title="Milestones" note={`${reachedCount} of ${total}`} />

      {done ? (
        <>
          <div className="ms-next">Goal reached</div>
          <p className="small muted">Every milestone done. Time to set a maintenance plan.</p>
        </>
      ) : (
        <>
          <div className="ms-goal">
            <div className="ms-next num">{goal.reached ? 'At your goal weight' : <>{displayWeight(goal.toGoalKg, units)} <small>to go</small></>}</div>
            <span className="ms-pct num">{goalPct}%</span>
          </div>
          <div className="bar ms-bar" style={{ '--c': 'var(--weight)' }} aria-hidden="true"><i style={{ width: `${goalPct}%` }} /></div>
          <p className="small">
            {goal.reached ? (
              <span className="muted">It counts once your trend gets there too.</span>
            ) : (
              <>
                Next milestone: <strong className="num">{milestoneText(next, units)}</strong>
                {next.kind !== 'goal' &&
                  (toNextKg < 0.05 ? (
                    <span className="muted">. Your weigh-ins are there; the trend is catching up.</span>
                  ) : (
                    <span className="muted num">, {displayWeight(toNextKg, units)} away.</span>
                  ))}
              </>
            )}
            {last && <span className="muted"> Last: {milestoneText(last, units)} on {formatShortDate(last.reachedOn)}.</span>}
          </p>
        </>
      )}

      <ol className="ms-path" aria-label="Milestone path">
        {shown.map((m, i) => {
          const isNext = m === next
          const prevReached = i === 0 ? true : shown[i - 1].reached
          const fill = m.reached ? 1 : isNext && prevReached ? fraction : 0
          return (
            <li key={m.id} className={`ms-node ${m.kind}${m.reached ? ' done' : ''}${isNext ? ' next' : ''}`} style={{ '--i': i }}>
              {i > 0 && (
                <span className="ms-link" aria-hidden="true">
                  <i style={{ '--p': fill }} />
                </span>
              )}
              <span className="ms-dot" aria-hidden="true">
                {m.reached ? <Icon name="check" size={12} strokeWidth={3} /> : m.kind === 'goal' ? <Icon name="flag" size={12} strokeWidth={2} /> : null}
              </span>
              <span className="ms-label num">{milestoneLabel(m, units)}</span>
              <span className="sr-only">
                {milestoneName(m, units)}: {m.reached ? `reached ${formatShortDate(m.reachedOn)}` : isNext ? `next, ${pct}% of the way` : 'ahead'}
              </span>
            </li>
          )
        })}
      </ol>

      <MilestoneChart series={series} milestones={milestones} next={next} units={units} />

      <p className="tiny muted mt-3">
        Milestones count when your <strong>trend</strong> gets there, so one heavy morning can't take one away.{' '}
        {pcos
          ? 'With PCOS, the 5% and 10% marks can bring back regular cycles and help fertility, even while the goal is far off.'
          : 'The 5% and 10% marks already lower blood pressure and blood sugar.'}
      </p>
    </section>
  )
}

// ---------------------------------------------------------------- chart

const W = 340
const H = 170
const PAD = { l: 14, r: 50, t: 12, b: 22 }

/** Trend line since the start, milestone lines, and a marker where each was reached. */
export function MilestoneChart({ series, milestones, next, units }) {
  const geo = useMemo(() => {
    if (series.length < 2) return null
    const conv = (kg) => weightValue(kg, units)
    const pts = series.map((p) => ({ date: p.date, v: conv(p.trend) }))
    const reached = milestones.filter((m) => m.reached)
    // Show the reached milestones in range plus the next one ahead.
    const lines = milestones.filter((m) => m.reached || m === next)
    const vals = [...pts.map((p) => p.v), ...lines.map((m) => conv(m.targetKg))]
    let min = Math.min(...vals)
    let max = Math.max(...vals)
    const pad = (max - min) * 0.1 || 1
    min -= pad
    max += pad
    const first = pts[0].date
    const span = Math.max(1, daysBetween(first, pts[pts.length - 1].date))
    const x = (d) => PAD.l + (daysBetween(first, d) / span) * (W - PAD.l - PAD.r)
    const y = (v) => PAD.t + (1 - (v - min) / (max - min)) * (H - PAD.t - PAD.b)
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')
    // Too many labelled lines get cramped: label every other step when crowded.
    const crowded = lines.length > 6
    return { x, y, line, lines, reached, conv, crowded, first, last: pts[pts.length - 1] }
  }, [series, milestones, next, units])

  if (!geo) return <p className="small muted mt-3">Log a few more weigh-ins to see your milestone chart.</p>
  const { x, y, line, lines, reached, conv, crowded, first, last } = geo

  return (
    <div className="chart ms-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight trend with ${reached.length} milestones reached`}>
        {lines.map((m, i) => {
          const yy = y(conv(m.targetKg))
          const showLabel = !crowded || m.kind !== 'step' || m === next || i % 2 === 0
          return (
            <g key={m.id} className={`ms-line ${m.kind}${m.reached ? ' done' : ''}`}>
              <line x1={PAD.l} x2={W - PAD.r} y1={yy} y2={yy} />
              {showLabel && (
                <text x={W - PAD.r + 10} y={yy + 3}>
                  {milestoneLabel(m, units)}
                </text>
              )}
            </g>
          )
        })}
        <path className="draw" pathLength="1" d={line} fill="none" stroke="var(--weight)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
        {reached.map((m, i) => (
          <g key={m.id} className="ms-marker" style={{ '--i': i }} transform={`translate(${x(m.reachedOn).toFixed(1)} ${y(conv(m.targetKg)).toFixed(1)})`}>
            <circle r="3.5" />
          </g>
        ))}
        <circle cx={x(last.date)} cy={y(last.v)} r="4.5" className="ms-now" />
        <text x={PAD.l} y={H - 5}>{formatShortDate(first)}</text>
        <text x={W - PAD.r} y={H - 5} textAnchor="end">{formatShortDate(last.date)}</text>
      </svg>
    </div>
  )
}

// ---------------------------------------------------------------- badges

export function BadgeGrid({ badges, fresh = [], notes = {}, units, onOpen }) {
  const shown = badges.filter((b) => b.earned || !b.secret)
  const earned = shown.filter((b) => b.earned).length
  return (
    <section className="card" aria-labelledby="badges-title">
      <CardHeader id="badges-title" title="Badges" note={shown.length ? `${earned} of ${shown.length}` : null} />
      {BADGE_GROUPS.map(([id, title]) => {
        const list = shown.filter((b) => b.group === id)
        if (!list.length) return null
        return (
          <div className="award-group" role="group" aria-labelledby={`awards-${id}`} key={id}>
            <h3 className="award-heading" id={`awards-${id}`}>{title}</h3>
            <div className="award-grid">
              {list.map((b) => (
                <Award key={b.id} badge={b} units={units} fresh={fresh.includes(b.id)} note={b.earned && !!notes[b.id]} onClick={() => onOpen(b)} />
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}

function Award({ badge: b, units, fresh, note, onClick }) {
  return (
    <button
      type="button"
      className={`award${b.earned ? ' earned' : ''}${b.mark.top ? ' top' : ''}${fresh ? ' fresh' : ''}`}
      onClick={onClick}
      aria-label={`${b.title}: ${b.earned ? 'earned' : `locked, ${progressText(b, units)}`}${note ? ', with a note for you' : ''}`}
    >
      <span className="award-medal">
        <BadgeMark mark={b.mark} />
        {!b.earned && <AwardRing value={b.goal ? b.value / b.goal : 0} />}
        {note && <span className="award-note"><Icon name="heart" size={14} /></span>}
      </span>
      <span className="award-title">{b.title}</span>
      <span className="award-sub num">{b.earned ? (b.earnedOn ? formatShortDate(b.earnedOn) : 'Earned') : progressText(b, units)}</span>
    </button>
  )
}

/** What a badge shows: a number with a small unit, a line icon, or an icon over a number. */
function BadgeMark({ mark }) {
  if (mark.icon && mark.text) return <span className="award-pair" aria-hidden="true"><Icon name={mark.icon} />{mark.text}</span>
  if (mark.icon) return <Icon name={mark.icon} />
  return <span aria-hidden="true">{mark.text}{mark.unit && <small>{mark.unit}</small>}</span>
}

function progressText(b, units) {
  if (b.weightBased) return `${r1(weightValue(b.value, units))} / ${r1(weightValue(b.goal, units))} ${weightUnit(units)}`
  return `${Math.floor(b.value)} / ${b.goal}`
}

function AwardRing({ value }) {
  return (
    <svg className="award-ring" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="30.5" />
      <circle className="fg" cx="32" cy="32" r="30.5" pathLength="100" style={{ '--off': 100 - Math.round(Math.max(0, Math.min(1, value)) * 100) }} transform="rotate(-90 32 32)" />
    </svg>
  )
}

const CONFETTI = Array.from({ length: 14 }, (_, i) => i)

const GROUP_SHOWN = 9

/** Someone's own words, with who they're from. */
function BadgeNote({ note }) {
  return (
    <blockquote className="award-words">
      <p>{note.body}</p>
      {note.signed && <footer>{note.signed}</footer>}
    </blockquote>
  )
}

/** Full-screen moment for new badges: one to a screen, or several together (see `celebrations`). */
export function BadgeCelebration({ steps, notes = {}, units, onDone, onSeeAll }) {
  const [i, setI] = useState(0)
  const step = steps[i]
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onDone()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDone])
  if (!step) return null
  const after = steps[i + 1]
  const next = () => (after ? setI(i + 1) : onDone())
  const b = step.badge
  const note = b && notes[b.id]
  const title = b ? b.title : `${step.badges.length} new badges`
  const extra = b ? 0 : step.badges.length - GROUP_SHOWN
  // Portal to <body>: an animating page (transform) would otherwise trap this fixed overlay.
  return createPortal(
    <div className="celebrate" role="dialog" aria-modal="true" aria-label={b ? `${step.only ? 'A note for you' : 'New badge'}: ${title}` : title} onClick={next}>
      <div className={`celebrate-card${b ? '' : ' many'}`} key={i} onClick={(e) => e.stopPropagation()}>
        <div className="confetti" aria-hidden="true">
          {CONFETTI.map((k) => (
            <i key={k} style={{ '--k': k }} />
          ))}
        </div>
        {b ? (
          <>
            <div className={`celebrate-medal${b.mark.top ? ' top' : ''}`} aria-hidden="true">
              <BadgeMark mark={b.mark} />
            </div>
            <div className="eyebrow">{step.only ? 'A note for you' : 'New badge'}</div>
            <h2 className="celebrate-title">{title}</h2>
            {!step.only && <p className="muted">{b.desc}{b.weightBased ? ` (${displayWeight(b.goal, units)})` : ''}</p>}
            {note && <BadgeNote note={note} />}
          </>
        ) : (
          <>
            <h2 className="celebrate-title">{title}</h2>
            <p className="muted">From what you’ve already logged</p>
            <ul className="award-grid celebrate-grid">
              {step.badges.slice(0, GROUP_SHOWN).map((x) => (
                <li key={x.id} className={`award earned${x.mark.top ? ' top' : ''}`}>
                  <span className="award-medal"><BadgeMark mark={x.mark} /></span>
                  <span className="award-title">{x.title}</span>
                </li>
              ))}
            </ul>
            {extra > 0 && <p className="small muted">and {extra} more in Awards</p>}
          </>
        )}
        <button className="btn block" autoFocus onClick={next}>
          {after ? (notes[after.badge?.id] ? 'Read your note' : 'Next badge') : 'Done'}
        </button>
        {!after && onSeeAll && <button className="link small celebrate-all" onClick={onSeeAll}>See all awards</button>}
      </div>
    </div>,
    document.body,
  )
}

/** One badge's details, from a tap in the grid. */
export function BadgeDetail({ badge, note, units, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="celebrate quiet" role="dialog" aria-modal="true" aria-label={badge.title} onClick={onClose}>
      <div className="celebrate-card" onClick={(e) => e.stopPropagation()}>
        <div className={`celebrate-medal${badge.earned ? '' : ' locked'}${badge.earned && badge.mark.top ? ' top' : ''}`} aria-hidden="true">
          <BadgeMark mark={badge.mark} />
        </div>
        <h2 className="celebrate-title">{badge.title}</h2>
        <p className="muted">{badge.desc}</p>
        <p className="small">
          {badge.earned
            ? badge.earnedOn
              ? `Earned ${formatShortDate(badge.earnedOn)}`
              : 'Earned'
            : `Progress: ${progressText(badge, units)}`}
        </p>
        {badge.earned && note && <BadgeNote note={note} />}
        <button className="btn gray block" autoFocus onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  )
}
