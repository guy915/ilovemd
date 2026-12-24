import { useEffect, useState, type RefObject } from 'react'

/** Also what is just outside of the screen, so that it is ready when it scrolls into view */
const MARGIN = '300px'

const canObserve = () => typeof IntersectionObserver !== 'undefined'

/** True from the moment an element first comes on the screen. For parts that take long to draw, in a long list. */
export function useWasOnScreen(element: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(() => !canObserve())

  useEffect(() => {
    if (seen || !element.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
    }, { rootMargin: MARGIN })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [seen, element])

  return seen
}
