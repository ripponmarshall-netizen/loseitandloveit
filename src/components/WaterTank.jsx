import { useEffect, useRef, useState } from 'react'
import { createWater, heightAt } from '../lib/water.js'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** The look's water colours (the --water-* tokens), as the #rrggbb the drawing needs. */
function waterColours(el) {
  const css = getComputedStyle(el)
  const pen = document.createElement('canvas').getContext('2d')
  // A canvas gives any CSS colour back as #rrggbb, however the build has shortened it.
  const hex = (token) => ((pen.fillStyle = css.getPropertyValue(token).trim()), pen.fillStyle)
  return {
    skyTop: hex('--sheet'), // the same as the sheet, so the water stands in the sheet itself
    skyLow: hex('--water-sky'),
    shallow: hex('--water-shallow'),
    deep: hex('--water-deep'),
    light: hex('--water-light'),
    dark: hex('--water-dark'),
    glow: Number(css.getPropertyValue('--water-glow')) || 0.5,
  }
}

/**
 * A body of water that stands as high as `level` (0 to 1, the share of the
 * day's goal; past 1 it stays full). When `pours` goes up, the new water is
 * poured in from above; any other change just moves the surface. The drawing
 * is src/lib/water.js, shared with the Soft Habits app: change it there first,
 * then copy it here. It handles Reduce Motion itself.
 */
export function WaterTank({ level, pours, children }) {
  const canvas = useRef(null)
  const water = useRef(null)
  const poured = useRef(pours)
  const latest = useRef(level)
  latest.current = level
  const [plain, setPlain] = useState(false) // no WebGL: a flat fill instead

  useEffect(() => {
    const w = createWater(canvas.current, { level: latest.current, colours: waterColours(canvas.current) })
    water.current = w
    setPlain(!w)
    if (!w) return
    const mq = window.matchMedia?.(DARK_QUERY)
    const repaint = () => w.paint(waterColours(canvas.current))
    mq?.addEventListener('change', repaint)
    return () => {
      mq?.removeEventListener('change', repaint)
      water.current = null
      w.stop()
    }
  }, [])

  useEffect(() => {
    water.current?.to(level, { pour: pours > poured.current })
    poured.current = pours
  }, [level, pours])

  return (
    <div className="water-tank">
      <canvas ref={canvas} aria-hidden="true" />
      {plain && <i className="water-plain" style={{ '--h': heightAt(level) }} />}
      {children}
    </div>
  )
}
