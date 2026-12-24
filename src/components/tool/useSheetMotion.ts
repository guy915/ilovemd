import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const PAPER = 'cubic-bezier(0.2, 0.9, 0.25, 1)'

/** False in reduced motion, and in browsers and tests without animations */
const canMove = () =>
  'animate' in Element.prototype && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Cards slide to their new place when the order changes, and new ones fly in from where they were
 * dropped. The list itself is in its final state at once: only the picture moves.
 */
export function useSheetMotion(list: RefObject<HTMLElement | null>, files: readonly unknown[], dragged: unknown = null) {
  const places = useRef(new Map<Element, DOMRect>())
  const dropped = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const remember = (event: DragEvent) => {
      dropped.current = { x: event.clientX, y: event.clientY }
    }
    document.addEventListener('drop', remember, true)
    return () => document.removeEventListener('drop', remember, true)
  }, [])

  useLayoutEffect(() => {
    if (!list.current || !canMove()) return
    const before = places.current
    const after = new Map<Element, DOMRect>()
    const cards = Array.from(list.current.children) as HTMLElement[]
    // Read every place first, then start the animations
    for (const card of cards) after.set(card, card.getBoundingClientRect())
    const screenHeight = innerHeight

    let added = 0
    for (const card of cards) {
      const now = after.get(card)!
      if (now.top > screenHeight || now.bottom < 0) continue
      const was = before.get(card)
      if (!was) {
        const from = dropped.current ?? { x: now.left + now.width / 2, y: screenHeight + 80 }
        const side = added % 2 ? 1 : -1
        card.animate(
          [
            {
              opacity: 0,
              transform: `translate(${from.x - now.left - now.width / 2}px, ${from.y - now.top - now.height / 2}px) perspective(900px) rotateX(50deg) rotateZ(${side * 24}deg) scale(0.55)`,
            },
            { opacity: 1, offset: 0.3 },
            { opacity: 1, transform: 'perspective(900px)' },
          ],
          { duration: 620, delay: Math.min(added, 10) * 38, easing: PAPER, fill: 'backwards' }
        )
        added++
        continue
      }
      const [dx, dy] = [was.left - now.left, was.top - now.top]
      if (Math.abs(dx) + Math.abs(dy) < 2) continue
      // A card on its way must not catch the pointer, or two cards would swap forever
      card.style.pointerEvents = 'none'
      const slide = card.animate(
        [{ transform: `translate(${dx}px, ${dy}px) rotate(${dx > 0 ? 2 : -2}deg)` }, { transform: 'none' }],
        { duration: 320, easing: PAPER }
      )
      const done = () => card.style.removeProperty('pointer-events')
      slide.finished.then(done, done)
    }
    if (added > 0) dropped.current = null
    places.current = after
  }, [list, files, dragged])
}

/** The cards gather into one pile, and a band goes around it. Resolves when the band is on. */
export async function bindSheets(list: HTMLElement | null): Promise<void> {
  if (!list || !canMove()) return
  const cards = (Array.from(list.children) as HTMLElement[])
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) => box.top < innerHeight && box.bottom > 0)
    .slice(0, 40)
  if (cards.length === 0) return

  const { width, height } = cards[0].box
  const area = list.getBoundingClientRect()
  const x = area.left + area.width / 2
  const y = Math.min(Math.max(area.top, 90) + height * 0.55, innerHeight * 0.5)
  const duration = 1150

  cards.forEach(({ card, box }, i) => {
    const angle = ((i * 37) % 9) - 4
    const pile = `translate(${x - box.left - width / 2}px, ${y - box.top - height / 2 - Math.min(i, 12) * 1.5}px) rotate(${angle}deg)`
    card.getAnimations().forEach((running) => running.cancel())
    card.animate(
      [
        { transform: 'none', easing: 'cubic-bezier(0.6, 0, 0.2, 1)', zIndex: i },
        { transform: pile, offset: 0.34, zIndex: i },
        { transform: pile.replace(/rotate\(.*?\)/, `rotate(${angle / 5}deg)`), offset: 0.48, zIndex: i },
        { transform: pile.replace(/rotate\(.*?\)/, `rotate(${angle / 5}deg)`), offset: 0.7, zIndex: i, easing: PAPER },
        { transform: 'none', zIndex: i },
      ],
      { duration }
    )
    // The names on the cards would lie on top of each other
    for (const caption of Array.from(card.querySelectorAll(':scope > :not([data-page])'))) {
      caption.animate([{ opacity: 1 }, { opacity: 0, offset: 0.12 }, { opacity: 0, offset: 0.78 }, { opacity: 1 }], { duration })
    }
  })

  const band = document.createElement('div')
  band.className = 'merge-band'
  band.setAttribute('aria-hidden', 'true')
  Object.assign(band.style, { left: `${x - width / 2 - 8}px`, top: `${y - height * 0.2}px`, width: `${width + 16}px` })
  document.body.append(band)
  const wrap = band.animate(
    [
      { transform: 'scaleX(0)', offset: 0 },
      { transform: 'scaleX(0)', offset: 0.4, easing: PAPER },
      { transform: 'scaleX(1)', offset: 0.54 },
      { transform: 'scaleX(1)', opacity: 1, offset: 0.7 },
      { transform: 'scaleX(1.06)', opacity: 0, offset: 0.8 },
      { transform: 'scaleX(1.06)', opacity: 0 },
    ],
    { duration, fill: 'both' }
  )
  const remove = () => band.remove()
  wrap.finished.then(remove, remove)
  await new Promise((resolve) => setTimeout(resolve, duration * 0.7))
}
