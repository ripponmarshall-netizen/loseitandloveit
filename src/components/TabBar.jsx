import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { SPRINGS, animateSpring } from '../lib/spring.js'
import { GROW, tabAt, tabSlot } from '../lib/tabSlots.js'
import { Icon, PenguinFace } from './ui.jsx'
import { useMimi } from './MimiCheckin.jsx'

const TABS = [
  { id: 'today', icon: 'grid', label: 'Dashboard' },
  { id: 'progress', icon: 'trend', label: 'Progress' },
  { id: 'coach', label: 'Mimi', face: true },
]
export const TAB_LABEL = Object.fromEntries(TABS.map((t) => [t.id, t.label]))
const indexOf = (id) => Math.max(0, TABS.findIndex((t) => t.id === id))

const SCRUB_PX = 8 // a drag this far along the bar slides the lens instead of tapping

/**
 * The tab bar: always on screen, three tabs and the + beside them. Only the
 * current tab shows its name. A mark slides to it; drag along the bar to slide
 * the mark yourself and let go on a tab to open it.
 * `away`: Settings is open over the current tab, so tapping that tab returns to it.
 */
export default function TabBar({ tab, away = false, setTab, onLog }) {
  const barRef = useRef()
  const mimi = useMimi()
  const lensRef = useRef()
  const firstRef = useRef()
  const anim = useRef(null)
  const pos = useRef(null) // where the lens is now (px from the bar's left)
  const drag = useRef(null)
  const suppressClick = useRef(false)

  const paint = useCallback((x) => {
    pos.current = x
    if (lensRef.current) lensRef.current.style.transform = `translateX(${x}px)`
  }, [])

  const room = () => {
    const pad = firstRef.current.offsetLeft
    return { pad, inner: barRef.current.clientWidth - 2 * pad }
  }
  const slotOf = (id) => {
    const { inner, pad } = room()
    return tabSlot(indexOf(id), TABS.length, inner, pad)
  }

  const springTo = useCallback(
    (x, spring = SPRINGS.lens) => {
      const from = anim.current && !anim.current.done ? anim.current.state() : { value: pos.current ?? x, velocity: 0 }
      anim.current?.stop()
      anim.current = animateSpring({ from: from.value, to: x, velocity: from.velocity, spring, onUpdate: paint })
    },
    [paint],
  )

  // Place the lens under the current tab: at once the first time and on
  // resize, on a spring when the tab changes.
  useLayoutEffect(() => {
    const slot = slotOf(tab)
    lensRef.current.style.width = `${slot.w}px`
    if (pos.current == null) paint(slot.x)
    else if (!drag.current?.scrubbing) springTo(slot.x)
  }, [tab, paint, springTo])

  useEffect(() => {
    const onResize = () => {
      if (!lensRef.current) return
      const slot = slotOf(tab)
      anim.current?.stop()
      lensRef.current.style.width = `${slot.w}px`
      paint(slot.x)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [tab, paint])

  useEffect(() => () => anim.current?.stop(), [])

  // ---- drag along the bar to slide the lens
  const lensXAt = (e) => {
    const { inner, pad } = room()
    const { w } = slotOf(tab)
    const x = e.clientX - barRef.current.getBoundingClientRect().left - w / 2
    return Math.max(pad, Math.min(pad + inner - w, x))
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    drag.current = { id: e.pointerId, x0: e.clientX, scrubbing: false }
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (!d.scrubbing) {
      if (Math.abs(e.clientX - d.x0) < SCRUB_PX) return
      d.scrubbing = true
      barRef.current.setPointerCapture?.(e.pointerId)
      barRef.current.classList.add('scrub')
    }
    springTo(lensXAt(e), SPRINGS.snappy)
  }
  const endDrag = (e, cancelled = false) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.scrubbing) return
    barRef.current.classList.remove('scrub')
    suppressClick.current = true
    setTimeout(() => (suppressClick.current = false), 0)
    const { inner, pad } = room()
    const id = cancelled ? tab : TABS[tabAt(lensXAt(e), TABS.length, inner, pad)].id
    if (id !== tab || (away && !cancelled)) setTab(id)
    if (id === tab) springTo(slotOf(tab).x)
  }

  return (
    <nav className="tab-bar" aria-label="Main">
      <div
        ref={barRef}
        className="tab-set"
        style={{ '--grow': GROW }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e)}
        onPointerCancel={(e) => endDrag(e, true)}
      >
        <span ref={lensRef} className="tab-lens" aria-hidden="true" />
        {TABS.map((t, i) => {
          const on = t.id === tab
          return (
            <button
              key={t.id}
              ref={i === 0 ? firstRef : undefined}
              type="button"
              className={`tab-item${on ? ' on' : ''}`}
              aria-current={on && !away ? 'page' : undefined}
              aria-label={t.face && mimi.unseen ? `${t.label}: new check-in` : t.label}
              onClick={() => !suppressClick.current && setTab(t.id)}
            >
              <span className="tab-glyph" aria-hidden="true">
                {t.face ? <PenguinFace size={26} /> : <Icon name={t.icon} solid={on} strokeWidth={1.6} />}
                {t.face && mimi.busy && <span className="tab-busy" />}
                {t.face && mimi.unseen && !on && <span className="mimi-dot" />}
              </span>
              <span className="tab-label" aria-hidden="true">{t.label}</span>
            </button>
          )
        })}
      </div>
      <button type="button" className="tab-log" aria-label="Log food, drink, water, exercise, mood or a dose" onClick={onLog}>
        <Icon name="plus" strokeWidth={2.2} />
      </button>
    </nav>
  )
}
