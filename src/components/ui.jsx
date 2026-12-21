import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PENGUIN_FACE, PENGUIN_THINKING, PENGUIN_WORKOUT } from '../assets/penguins.js'
import { SPRINGS, animateSpring, projectFling, rubberBand, trackVelocity } from '../lib/spring.js'

// ---------------------------------------------------------------- icons
// Simple line icons drawn for this app (SF Symbols-like, not copies).

const PATHS = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  updown: 'M8 9l4-4 4 4M8 15l4 4 4-4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.6-3.6',
  up: 'M12 19V5M6 11l6-6 6 6',
  camera: 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  sparkles: 'M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6zM18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8z',
  bolt: 'M13 3L5 13h6l-1 8 8-10h-6z',
  today: 'M8 3v7a2 2 0 0 1-2 2H5M5 3v9M11 3v7a2 2 0 0 1-2 2M8 12v9M17 3c-2 2-2.5 5-2.5 7.5 0 1 .5 1.5 1.5 1.5h1v9M17 3v18',
  chart: 'M4 19h16M7 16v-4M12 16V8M17 16v-7',
  trend: 'M4 17l5-5 4 3 7-8M15 7h5v5',
  chat: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-1.7 1l-.3 2h-4l-.3-2a7 7 0 0 1-1.7-1l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3L3 9.3l2-3.4 1.9.7a7 7 0 0 1 1.7-1l.3-2h4l.3 2a7 7 0 0 1 1.7 1l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z',
  scale: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 9.5a3 3 0 0 1 6 0M12 9.5l1.5-1.5',
  flame: 'M12 3c3 3.5 6 6.5 6 10.5A6 6 0 0 1 6 13.5c0-2 1-3.5 2.5-5 .3 1.6 1 2.6 2 3 0-3.2.5-5.8 1.5-8.5z',
  run: 'M15 2.75a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zM13.2 8L11 13.5M13.2 8l-3.7 1.3L7.5 12M13.2 8l2.3 2.8 3 .2M11 13.5l3 2.7-.7 4.8M11 13.5l-2.4 3.3-3.6.7',
  // Meals: sunrise, midday sun, moon and a star, an apple
  sunrise: 'M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5.6 9.6l2 2M18.4 9.6l-2 2M8 21h8',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moonStar: 'M18.5 14.5A7 7 0 0 1 9.5 5.5a7.5 7.5 0 1 0 9 9zM17 3v4M15 5h4',
  apple: 'M12 7.6C10.4 6.6 7.6 6.5 6.1 8.4 4.3 10.7 5 14.6 6.8 17.3 8 19.1 9.4 20.2 10.7 19.9c.5-.1.9-.4 1.3-.4s.8.3 1.3.4c1.3.3 2.7-.8 3.9-2.6 1.8-2.7 2.5-6.6.7-8.9-1.5-1.9-4.3-1.8-5.9-.8zM12 7.6c0-1.9.9-3.4 2.7-4.1',
  alert: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v5M12 16v.5',
  house: 'M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5M10 19v-5h4v5',
  target: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5v1',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c.8-3.5 3.5-5.5 7-5.5s6.2 2 7 5.5',
  ruler: 'M4 16L16 4l4 4L8 20zM8 12l2 2M11 9l2 2M14 6l2 2',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z',
  db: 'M5 6c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5S5 7.4 5 6zM5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5',
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7',
  globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8s1-5.5 3.5-8z',
  note: 'M6 4h9l3 3v13H6zM9 10h6M9 14h6M9 18h3',
  share: 'M12 15V4M8 8l4-4 4 4M6 12v7h12v-7',
  download: 'M12 4v11M8 11l4 4 4-4M6 19h12',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  logout: 'M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13',
  barcode: 'M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12',
  info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8v.5',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  check: 'M5 12.5l4.5 4.5L19 7',
  drop: 'M12 3.5c3.2 4 6 7.3 6 10.5a6 6 0 0 1-12 0c0-3.2 2.8-6.5 6-10.5z',
  smile: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.8 14c.8 1.3 1.9 2 3.2 2s2.4-.7 3.2-2M9.2 10v.5M14.8 10v.5',
  syringe: 'M15 3l6 6M18 6l-9.5 9.5M13.5 5.5l5 5M11 8l5 5-6.5 6.5H5v-4.5zM5 19.5L3 21.5M8 12.5l2 2M10.5 10l2 2',
  pill: 'M9.5 4.5a4.95 4.95 0 0 1 7 7l-5 5a4.95 4.95 0 0 1-7-7zM7 9.5l7 7',
  cup: 'M6 4h12l-1.5 15a1.5 1.5 0 0 1-1.5 1.4H9a1.5 1.5 0 0 1-1.5-1.4zM6.6 9h10.8',
  fork: 'M7 3v7a2 2 0 0 0 2 2M11 3v7a2 2 0 0 1-2 2M9 12v9M9 3v6M16.5 3C15 5 14.5 8 14.5 10.5c0 1 .5 1.5 1.5 1.5h1v9M17 3v18',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  grid: 'M5.5 4h4A1.5 1.5 0 0 1 11 5.5v4A1.5 1.5 0 0 1 9.5 11h-4A1.5 1.5 0 0 1 4 9.5v-4A1.5 1.5 0 0 1 5.5 4zM14.5 4h4A1.5 1.5 0 0 1 20 5.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 9.5v-4A1.5 1.5 0 0 1 14.5 4zM5.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 9.5 20h-4A1.5 1.5 0 0 1 4 18.5v-4A1.5 1.5 0 0 1 5.5 13zM14.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5z',
  cloud: 'M7 18.5a4 4 0 0 1-.6-7.95 5.5 5.5 0 0 1 10.7-1.3A4.6 4.6 0 0 1 17 18.5z',
  cloudOff: 'M4 4l16 16M9.2 6.3a5.5 5.5 0 0 1 7.9 2.95A4.6 4.6 0 0 1 20.6 16M17 18.5H7a4 4 0 0 1-.9-7.9',
  refresh: 'M19 6v4.5h-4.5M5 18v-4.5h4.5M18.3 10.5A6.8 6.8 0 0 0 6.4 8M5.7 13.5A6.8 6.8 0 0 0 17.6 16',
  calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10h16M8 4v4M16 4v4',
  bike: 'M6 13.5a3.5 3.5 0 1 0 .01 0M18 13.5a3.5 3.5 0 1 0 .01 0M6 17l4-7h6l2 7M10 10L8.5 6.5H7M16 10l-1-3.5h2.5',
  ball: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8.5l3 2.2-1.1 3.6h-3.8L9 10.7zM12 4v4.5M15 10.7l4.6-1.4M13.9 14.3l2.8 4M10.1 14.3l-2.8 4M9 10.7L4.4 9.3',
  wave: 'M3 9c2 0 2-1.5 4.5-1.5S10 9 12 9s2-1.5 4.5-1.5S19 9 21 9M3 15c2 0 2-1.5 4.5-1.5S10 15 12 15s2-1.5 4.5-1.5S19 15 21 15',
  dumbbell: 'M4 12h16M7 7.5v9M4.5 9.5v5M17 7.5v9M19.5 9.5v5',
  mountain: 'M3 19l6.5-11 4 6.5 2-3L21 19z',
  snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 6.5l2.5-2M9.5 19.5L12 17.5l2.5 2',
  music: 'M9 17.5V6l10-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  racquet: 'M14.5 3a6 6 0 1 0 .01 0M10.3 13.7L4 20M11.5 6l6 6M9 8.5l6 6',
  // Workout buddy
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  skip: 'M6 6l8 6-8 6zM17.5 6v12',
  swap: 'M5 8.5h13l-3.5-3.5M19 15.5H6l3.5 3.5',
  volume: 'M4.5 9.5h3l4.5-4v13l-4.5-4h-3zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  mute: 'M4.5 9.5h3l4.5-4v13l-4.5-4h-3zM15.5 9.5l5 5M20.5 9.5l-5 5',
  timer: 'M12 6.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 10v3.5l2.5 1.5M9.5 3h5',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.5M4.5 12h.5M4.5 17.5h.5',
}

// The area inside an icon, for two-tone (`duo`) and selected (`solid`) icons.
// `true` reuses the outline itself (closed shapes); a string is a separate
// area (e.g. the ground under a trend line). Icons not listed stay line-only.
const AREAS = {
  grid: true,
  gear: true,
  chat: true,
  drop: true,
  flame: true,
  heart: true,
  moon: true,
  pill: 'M9.5 4.5a4.95 4.95 0 0 1 7 7l-5 5a4.95 4.95 0 0 1-7-7z',
  scale: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  smile: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  target: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  trend: 'M4 17l5-5 4 3 7-8v13H4z',
  syringe: 'M11 8l5 5-6.5 6.5H5v-4.5z',
  cup: 'M6.6 9h10.8l-1.1 10a1.5 1.5 0 0 1-1.5 1.4H9.2a1.5 1.5 0 0 1-1.5-1.4z',
  calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  sunrise: 'M7 18a5 5 0 0 1 10 0z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moonStar: 'M18.5 14.5A7 7 0 0 1 9.5 5.5a7.5 7.5 0 1 0 9 9z',
  apple: 'M12 7.6C10.4 6.6 7.6 6.5 6.1 8.4 4.3 10.7 5 14.6 6.8 17.3 8 19.1 9.4 20.2 10.7 19.9c.5-.1.9-.4 1.3-.4s.8.3 1.3.4c1.3.3 2.7-.8 3.9-2.6 1.8-2.7 2.5-6.6.7-8.9-1.5-1.9-4.3-1.8-5.9-.8z',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  note: 'M6 4h9l3 3v13H6z',
  house: 'M6 9.5V19h12V9.5L12 4.5z',
  cloud: true,
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14z',
  play: true,
  timer: 'M12 6.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
}

/**
 * Line icon. `duo` adds a soft fill of the same colour inside the shape (for
 * tinted tiles); `solid` fills it fully, as iOS does for the selected tab.
 */
export function Icon({ name, size, className, style, strokeWidth = 2, duo = false, solid = false }) {
  const area = (duo || solid) && AREAS[name]
  const areaPath = area === true ? PATHS[name] : area
  // Solid fills only whole outlines; a separate area (under a trend line, a
  // scale's body with its dial on top) gets a strong tint so the lines still show.
  const opacity = solid ? (area === true ? 1 : 0.34) : 0.22
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {areaPath && <path d={areaPath} fill="currentColor" fillOpacity={opacity} fillRule="evenodd" stroke="none" />}
      <path d={PATHS[name]} />
    </svg>
  )
}

/** The grey › at the end of a row that opens something. */
export const Chevron = () => (
  <svg className="chev" viewBox="0 0 8 14" aria-hidden="true">
    <path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

// ---------------------------------------------------------------- layout

/**
 * The header every tab opens with: a small eyebrow line, the title, and
 * optional actions on the right. `lead` sits before the text (Mimi's face).
 * `eyebrow` can be an element (e.g. a "Back to today" link).
 */
export function PageHeader({ eyebrow, title, lead, children }) {
  const titleRef = useRef(null)
  const barRef = useRef(null)
  const scrolled = useScrolledUnder(titleRef, barRef)
  return (
    <>
      <header className="page-head">
        {lead && <div className="page-head-lead">{lead}</div>}
        <div className="page-head-text">
          {typeof eyebrow === 'string' ? <span className="eyebrow">{eyebrow}</span> : eyebrow}
          <h1 ref={titleRef}>{title}</h1>
        </div>
        {children && <div className="page-head-actions">{children}</div>}
      </header>
      {/* As on iOS: once the large title scrolls away, a small one stays at the
          top. Tapping it goes back to the top. Portalled so a sliding page
          can't carry it along. */}
      {createPortal(
        <div ref={barRef} className={`top-bar${scrolled ? ' on' : ''}`} aria-hidden="true" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <span className="top-bar-title">{title}</span>
        </div>,
        document.body,
      )}
    </>
  )
}

/**
 * True once the title has scrolled up under the bar. Checked on scroll and
 * whenever the title's size changes: a tab being hidden measures zero (so its
 * bar goes) and a tab coming back measures again. An IntersectionObserver
 * alone would miss the hiding: "out of view" to "hidden" isn't a change to it.
 */
function useScrolledUnder(titleRef, barRef) {
  const [under, setUnder] = useState(false)
  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    let raf = 0
    const check = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        setUnder(r.height > 0 && r.bottom <= (barRef.current?.offsetHeight || 44))
      })
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    ro?.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', check)
      ro?.disconnect()
    }
  }, [titleRef, barRef])
  return under
}

/** A title between cards ("Food"), with an optional quiet figure on the right. */
export function SectionTitle({ title, note }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      {note ? <span className="section-note">{note}</span> : null}
    </div>
  )
}

/**
 * A card's header: optional icon or face, an eyebrow, the title, then a quiet
 * figure (`note`) or an action (`children`) on the right. `sub` is a line of
 * muted text under the title row.
 */
export function CardHeader({ title, eyebrow, lead, note, sub, id, children }) {
  return (
    <>
      <div className={`card-head${sub ? ' has-sub' : ''}`}>
        {lead}
        {eyebrow ? (
          <div className="grow">
            <span className="eyebrow">{eyebrow}</span>
            <h2 id={id}>{title}</h2>
          </div>
        ) : (
          <h2 id={id}>{title}</h2>
        )}
        {note != null && <span className="card-note num">{note}</span>}
        {children}
      </div>
      {sub && <p className="small muted card-sub">{sub}</p>}
    </>
  )
}

// ---------------------------------------------------------------- penguins

export function Penguin({ kind = 'workout', size, className = '' }) {
  return (
    <span
      className={className}
      style={size ? { display: 'inline-block', width: size, height: size } : undefined}
      // Static markup from src/assets/penguins.js, never user input.
      dangerouslySetInnerHTML={{ __html: kind === 'thinking' ? PENGUIN_THINKING : PENGUIN_WORKOUT }}
    />
  )
}

/** Small static penguin head: the coach's face on tabs, buttons and bubbles. */
export function PenguinFace({ size = 28, className = '' }) {
  return (
    <span
      className={`pg-face-wrap ${className}`}
      style={{ width: size, height: size }}
      // Static markup from src/assets/penguins.js, never user input.
      dangerouslySetInnerHTML={{ __html: PENGUIN_FACE }}
    />
  )
}

/** Full-screen loader: the workout penguin (same as the pre-JS splash). */
export function PenguinLoader({ label = 'Warming up…' }) {
  return (
    <div className="loader" role="status" aria-live="polite">
      <Penguin kind="workout" />
      <p className="splash-sub">{label}</p>
    </div>
  )
}

/** Inline "the AI is thinking" row with the thinking penguin. */
export function Thinking({ status = 'Mimi is thinking…', size = 64 }) {
  return (
    <div className="thinking" role="status" aria-live="polite">
      <Penguin kind="thinking" size={size} />
      <span className="thinking-status">{status}</span>
    </div>
  )
}

// ---------------------------------------------------------------- avatar

/** The user's profile photo, or their initial on a gradient. */
export function Avatar({ profile, name, size = 60, className = '' }) {
  const initial = (name || profile?.display_name || '?').trim()[0]?.toUpperCase() || '?'
  const src = typeof profile?.avatar === 'string' && profile.avatar.startsWith('data:image/') ? profile.avatar : null
  return (
    <span className={`avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.43) }} aria-hidden="true">
      {src ? <img src={src} alt="" /> : initial}
    </span>
  )
}

// ---------------------------------------------------------------- numbers

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const fmtWhole = (n) => Math.round(n).toLocaleString('en-GB')

/**
 * A number that counts to its value: up from `from` when it first shows, then
 * from the old value to the new one whenever it changes. Plain text, so it
 * drops into any label. Respects Reduce Motion.
 */
export function CountUp({ value, format = fmtWhole, from = 0, duration = 600 }) {
  const target = Number(value)
  const ok = Number.isFinite(target)
  const [shown, setShown] = useState(() => (ok && !reducedMotion() ? from : target))
  const cur = useRef(shown)
  useEffect(() => {
    if (!ok) return
    const start = cur.current
    if (reducedMotion() || start === target) {
      cur.current = target
      setShown(target)
      return
    }
    const t0 = performance.now()
    let raf
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / duration)
      const v = k >= 1 ? target : start + (target - start) * (1 - Math.pow(1 - k, 4)) // ease out quart
      cur.current = v
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ok, duration])
  return ok ? format(shown) : String(value ?? '')
}

// ---------------------------------------------------------------- sheet

const CLOSE_MS = 280

// Sheets can stack (a food's editor over the meal breakdown). The page stays
// locked until the last one closes, whichever order they close in.
let openSheets = []
const lockPage = (id) => {
  openSheets = [...openSheets, id]
  document.body.style.overflow = 'hidden'
}
const unlockPage = (id) => {
  openSheets = openSheets.filter((x) => x !== id)
  if (!openSheets.length) document.body.style.overflow = ''
}
const isTopSheet = (id) => openSheets[openSheets.length - 1] === id

/**
 * For a sheet's own buttons (Save, Delete, Done): close it with the same
 * slide-down as the close button, instead of it vanishing mid-frame.
 *   const [sheetRef, dismiss] = useSheetClose(onClose)
 *   <Sheet ref={sheetRef} …> … dismiss()
 */
export function useSheetClose(onClose) {
  const ref = useRef(null)
  const dismiss = useCallback(() => (ref.current ? ref.current.close() : onClose?.()), [onClose])
  return [ref, dismiss]
}

/** Bottom sheet: slides up, swipe down on the header (or flick it) or tap outside to close. */
export function Sheet({ ref, title, onClose, children, action, tall = false }) {
  const [closing, setClosing] = useState(false) // false | 'slide' | 'flung'
  const sheetRef = useRef()
  const drag = useRef(null)
  const anim = useRef(null)
  const closeTimer = useRef()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const id = useRef(Symbol('sheet')).current

  const closingRef = useRef(false)
  const close = () => {
    if (closingRef.current) return
    closingRef.current = true
    anim.current?.stop()
    setClosing('slide')
    closeTimer.current = setTimeout(() => closeRef.current(), CLOSE_MS)
  }
  const animatedClose = useRef(close)
  animatedClose.current = close
  useImperativeHandle(ref, () => ({ close: () => animatedClose.current() }), [])

  useEffect(() => {
    lockPage(id)
    // Escape closes only the sheet on top.
    const onKey = (e) => e.key === 'Escape' && isTopSheet(id) && animatedClose.current()
    window.addEventListener('keydown', onKey)
    return () => {
      unlockPage(id)
      window.removeEventListener('keydown', onKey)
      anim.current?.stop()
      // Replaced by another sheet mid-close: its close mustn't shut the new one.
      clearTimeout(closeTimer.current)
    }
  }, [id])

  const offset = (y) => {
    sheetRef.current.style.transform = y ? `translateY(${y}px)` : ''
  }

  const onTouchStart = (e) => {
    if (closingRef.current) return
    // Catch a sheet that's still springing back: carry on from where it is.
    const from = anim.current && !anim.current.done ? anim.current.state().value : 0
    anim.current?.stop()
    const y = e.touches[0].clientY
    drag.current = { y0: y - from, dy: from, samples: [{ t: e.timeStamp, v: from }] }
  }
  const onTouchMove = (e) => {
    const d = drag.current
    if (!d) return
    const raw = e.touches[0].clientY - d.y0
    // Down follows the finger; up resists, like pulling on elastic.
    d.dy = raw >= 0 ? raw : rubberBand(raw, sheetRef.current.offsetHeight || 600)
    d.samples.push({ t: e.timeStamp, v: d.dy })
    if (d.samples.length > 8) d.samples.shift()
    offset(d.dy)
  }
  const onTouchEnd = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const el = sheetRef.current
    const h = el.offsetHeight || 600
    const v = trackVelocity(d.samples) // px/s, down is positive
    // Where the flick would carry it decides, not just where the finger let go.
    if (d.dy > 0 && (d.dy + projectFling(v) > h * 0.45 || v > 1100)) {
      closingRef.current = true
      setClosing('flung')
      anim.current = animateSpring({
        from: d.dy,
        to: h + 24,
        velocity: Math.max(v, 600),
        spring: SPRINGS.smooth,
        epsilon: 4,
        onUpdate: offset,
        onDone: () => closeRef.current(),
      })
    } else {
      anim.current = animateSpring({ from: d.dy, to: 0, velocity: v, spring: SPRINGS.smooth, onUpdate: offset })
    }
  }

  // Portal to <body> so no animated ancestor can trap the fixed backdrop.
  return createPortal(
    <div className={`sheet-backdrop${closing ? ` closing ${closing}` : ''}`} onClick={close}>
      <div ref={sheetRef} className={`sheet${tall ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
          <div className="sheet-grabber" />
          <div className="sheet-head">
            <h2 className="ellipsis">{title}</h2>
            <div className="row">
              {action}
              <button className="icon-btn filled" aria-label="Close" onClick={close}>
                <Icon name="close" strokeWidth={2.6} />
              </button>
            </div>
          </div>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * A full screen over the app (the buddy and the live workout): no swipe to
 * close, so a stray swipe mid-set can't lose anything. Sheets open above it.
 */
export function Screen({ title, eyebrow, onClose, closeIcon = 'close', closeLabel = 'Close', action, children, className = '', scrollKey }) {
  const id = useRef(Symbol('screen')).current
  const el = useRef(null)
  useEffect(() => {
    lockPage(id)
    return () => unlockPage(id)
  }, [id])
  // A new step (scrollKey changes) starts at the top, not where the last one was scrolled to.
  useEffect(() => {
    el.current?.scrollTo?.(0, 0)
  }, [scrollKey])
  return createPortal(
    <div ref={el} className={`screen ${className}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="screen-bar">
        <button type="button" className="icon-btn filled" aria-label={closeLabel} onClick={onClose}>
          <Icon name={closeIcon} strokeWidth={2.6} />
        </button>
        <div className="screen-title">
          {eyebrow && <span className="eyebrow ellipsis">{eyebrow}</span>}
          <h2 className="ellipsis">{title}</h2>
        </div>
        <div className="screen-action">{action}</div>
      </header>
      <div className="screen-body">{children}</div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------- controls

export function Segmented({ value, options, onChange, label }) {
  const found = options.findIndex(([v]) => v === value)
  const i = Math.max(0, found)
  return (
    <div className={`segmented${found < 0 ? ' empty' : ''}${options.length >= 5 ? ' many' : ''}`} role="radiogroup" aria-label={label} style={{ '--n': options.length, '--i': i }}>
      <span className="thumb" aria-hidden="true" />
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, color }) {
  return (
    <span className="switch" style={color ? { '--c': color } : undefined}>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
      <span className="knob" />
    </span>
  )
}

export function Stepper({ value, onChange, step = 0.5, min = 0.25, max = 50 }) {
  const set = (v) => onChange(Math.min(max, Math.max(min, Math.round(v * 100) / 100)))
  return (
    <div className="stepper">
      <button type="button" aria-label="Less" onClick={() => set(Number(value) - step)}>−</button>
      <input
        inputMode="decimal"
        aria-label="Servings"
        value={value}
        // Digits and one decimal point only (a comma counts as the point)
        onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
        onBlur={(e) => set(Number(e.target.value) || 1)}
      />
      <button type="button" aria-label="More" onClick={() => set(Number(value) + step)}>+</button>
    </div>
  )
}

// ---------------------------------------------------------------- grouped lists (iOS Settings style)

export function ListSection({ header, footer, children }) {
  return (
    <section className="list-section">
      {header && <div className="list-header">{header}</div>}
      <div className="list">{children}</div>
      {footer && <div className="list-footer">{footer}</div>}
    </section>
  )
}

function RowIcon({ icon, color }) {
  if (!icon) return null
  return (
    <span className="row-icon" style={{ '--c': color }}>
      <Icon name={icon} strokeWidth={2.2} duo />
    </span>
  )
}

/** Tappable row: icon, label (+ sub), value and chevron. */
export function ListRow({ icon, color, label, sub, value, onClick, chevron = !!onClick, className = '', children }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className={`list-row${icon ? ' has-icon' : ''} ${className}`} onClick={onClick}>
      <RowIcon icon={icon} color={color} />
      <span className="label">
        {label}
        {sub && <span className="sub">{sub}</span>}
      </span>
      {value != null && <span className="value num">{value}</span>}
      {children}
      {chevron && <Chevron />}
    </Tag>
  )
}

/** Row with an iOS switch. */
export function ToggleRow({ icon, color, label, sub, checked, onChange }) {
  return (
    <label className={`list-row${icon ? ' has-icon' : ''}`}>
      <RowIcon icon={icon} color={color} />
      <span className="label">
        {label}
        {sub && <span className="sub">{sub}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </label>
  )
}

/** Row that opens the native iOS picker: shows the current choice with ⌃⌄. */
export function MenuRow({ icon, color, label, sub, value, options, onChange }) {
  const current = options.find(([v]) => String(v) === String(value))
  return (
    <label className={`list-row menu-row${icon ? ' has-icon' : ''}`}>
      <RowIcon icon={icon} color={color} />
      <span className="label">
        {label}
        {sub && <span className="sub">{sub}</span>}
      </span>
      <span className="value">
        {current?.[2] || current?.[1]}
        <Icon name="updown" size={14} />
      </span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>{text}</option>
        ))}
      </select>
    </label>
  )
}

// ---------------------------------------------------------------- data display

export function MacroBar({ label, value, target, color }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0
  return (
    <div className="macro" style={{ '--c': color }}>
      <div className="macro-label">{label}</div>
      <div className="bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="caption muted num mt-1">
        {Math.round(value)} / {target} g
      </div>
    </div>
  )
}

// Tiny, safe renderer for coach replies: paragraphs, "- " bullets,
// "1." numbered steps, **bold**. Builds React elements (no innerHTML),
// so model output can't inject markup.
export function MiniMarkdown({ text }) {
  const blocks = []
  let list = null
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const m = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/)
    if (m) {
      const type = m[1] ? 'ul' : 'ol'
      if (!list || list.type !== type) {
        list = { type, start: Number(m[2]) || 1, items: [] }
        blocks.push(list)
      }
      list.items.push(m[3])
    } else if (line.trim()) {
      // A blank line doesn't end a list: steps are often spaced out, and
      // closing it there restarted every one at 1.
      list = null
      blocks.push({ type: 'p', text: line.replace(/^#+\s*/, '') })
    }
  }
  const inline = (s, k) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? <strong key={`${k}-${i}`}>{part.slice(2, -2)}</strong> : part,
    )
  return blocks.map((b, i) => {
    if (b.type === 'p') return <p key={i}>{inline(b.text, i)}</p>
    const List = b.type
    return (
      <List key={i} start={b.type === 'ol' && b.start > 1 ? b.start : undefined}>
        {b.items.map((it, j) => (
          <li key={j}>{inline(it, `${i}-${j}`)}</li>
        ))}
      </List>
    )
  })
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />
}
