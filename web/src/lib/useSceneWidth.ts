import { useLayoutEffect, useState, type RefObject } from 'react'

/** Échelle visée d'une scène qui s'adapte à la largeur (pixels par unité du viewBox) : les textes y sont lisibles. */
const MIN_SCALE = 1.1
/** Largeur supposée avant la première mesure. */
const FIRST_PX = 1000

/** Largeur d'une scène en unités du viewBox : mesurée avant d'être peinte, puis suivie. */
export function useSceneWidth(svg: RefObject<SVGSVGElement | null>): number {
  const [width, setWidth] = useState(FIRST_PX / MIN_SCALE)
  useLayoutEffect(() => {
    const el = svg.current
    if (!el) return
    const measure = () => {
      const px = el.getBoundingClientRect().width
      if (px > 0) setWidth(Math.round(px / MIN_SCALE))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [svg])
  return width
}
