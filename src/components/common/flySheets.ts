/**
 * Dropped files leave the pointer as sheets of paper and land in a pile. The sheets live outside
 * of React, so that they keep flying while the next page opens. Purely for show: nothing waits for it.
 */
export function flySheets(count: number, from: { x: number; y: number }): void {
  if (!('animate' in Element.prototype) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const layer = document.createElement('div')
  layer.className = 'fly-layer'
  layer.setAttribute('aria-hidden', 'true')
  document.body.append(layer)
  const to = { x: innerWidth * (innerWidth < 768 ? 0.5 : 0.36), y: Math.min(innerHeight * 0.5, 420) }

  const flights = Array.from({ length: Math.min(count, 7) }, (_, i) => {
    const sheet = document.createElement('div')
    sheet.className = 'fly-sheet'
    layer.append(sheet)
    const side = i % 2 ? 1 : -1
    const spin = side * (6 + ((i * 7) % 9))
    const at = (x: number, y: number, rest: string) => `translate3d(${x}px, ${y}px, 0) ${rest}`
    const middle = { x: (from.x + to.x) / 2 + side * (40 + i * 18), y: Math.min(from.y, to.y) - 90 - i * 14 }
    return sheet.animate(
      [
        { transform: at(from.x, from.y, `perspective(700px) rotateX(50deg) rotateZ(${spin * 2}deg) scale(0.5)`), opacity: 0 },
        { opacity: 1, offset: 0.12 },
        { transform: at(middle.x, middle.y, `perspective(700px) rotateX(-24deg) rotateY(${side * 34}deg) rotateZ(${spin}deg) scale(1.05)`), offset: 0.45, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
        { transform: at(to.x + i * 3, to.y - i * 4, `perspective(700px) rotateX(0deg) rotateZ(${spin / 4}deg) scale(0.9)`), opacity: 1, offset: 0.86 },
        { transform: at(to.x + i * 3, to.y - i * 4 + 8, `perspective(700px) rotateX(0deg) rotateZ(${spin / 4}deg) scale(0.88)`), opacity: 0 },
      ],
      { duration: 820, delay: i * 45, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' }
    ).finished
  })
  void Promise.allSettled(flights).then(() => layer.remove())
}
