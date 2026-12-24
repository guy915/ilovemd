'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/classNames'

type Director = ReturnType<typeof import('./paper/director').direct>

/**
 * The page on the desk that turns from a PDF into Markdown. A picture of it is there from the
 * start; the moving one takes its place once the rest of the page has loaded.
 */
export default function PaperStage({ active, className }: { active: boolean; className?: string }) {
  const stage = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const director = useRef<Director | null>(null)
  const [live, setLive] = useState(false)
  const [turned, setTurned] = useState(false)

  useEffect(() => {
    const element = canvas.current
    const hero = element?.closest<HTMLElement>('.desk')
    if (!element || !hero || !stage.current || !('ResizeObserver' in window)) return
    let stopped = false

    const start = async () => {
      try {
        const { direct } = await import('./paper/director')
        const monoFont = getComputedStyle(document.documentElement).getPropertyValue('--font-dm-mono') || 'monospace'
        // Rejects when the fallback font is not on this computer, which does not matter
        await document.fonts?.load(`37px ${monoFont}`).catch(() => [])
        if (stopped || !stage.current) return
        director.current = direct({
          hero,
          stage: stage.current,
          canvas: element,
          monoFont,
          still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          onTurned: setTurned,
        })
        setLive(true)
      } catch {
        // No WebGL: the picture stays
      }
    }
    const lost = () => setLive(false)
    element.addEventListener('webglcontextlost', lost)
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 200))
    idle(() => void (!stopped && start()))

    return () => {
      stopped = true
      element.removeEventListener('webglcontextlost', lost)
      director.current?.dispose()
      director.current = null
    }
  }, [])

  useEffect(() => director.current?.setOpen(active), [active, live])

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" className={cn('pointer-events-none absolute inset-0 -z-10 size-full transition-opacity duration-300', !live && 'opacity-0')} />
      <button
        ref={stage}
        type="button"
        aria-pressed={turned}
        aria-label="Turn the sample page over, from PDF to Markdown"
        onClick={() => director.current?.toggle()}
        className={cn('paper-stage block aspect-square touch-pan-y rounded-3xl', live ? 'is-live' : 'pointer-events-none', className)}
      />
    </>
  )
}
