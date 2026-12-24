/** Covers the page while files are dragged over it */
export default function DropVeil({ show, children = 'Drop them here' }: { show: boolean; children?: string }) {
  if (!show) return null
  return (
    <div role="status" aria-label="Drop zone active" className="drop-veil pointer-events-none fixed inset-x-0 bottom-0 top-15 z-50 grid place-items-center bg-[#10162a]/80 dark:bg-night/80">
      <i aria-hidden="true" className="top-[18%]" />
      <i aria-hidden="true" className="top-[18%]" />
      <i aria-hidden="true" className="top-[16%]" />
      <p className="text-[1.75rem] font-semibold text-white">{children}</p>
    </div>
  )
}
