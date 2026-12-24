/** Line icons, 24 by 24. They inherit the text colour and are hidden from screen readers. */
function icon(path: string) {
  return function Icon({ className = 'size-5' }: { className?: string }) {
    return (
      <svg
        className={`shrink-0 ${className}`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    )
  }
}

export const ArrowLeftIcon = icon('M19 12H5m6-6-6 6 6 6')
export const ArrowRightIcon = icon('M5 12h14m-6-6 6 6-6 6')
export const CheckIcon = icon('m5 12.5 4.5 4.5L19 7.5')
export const ChevronIcon = icon('m9 6 6 6-6 6')
export const CloseIcon = icon('M6 6l12 12M18 6 6 18')
export const DownloadIcon = icon('M12 4v11m-5-5 5 5 5-5M5 20h14')
export const RetryIcon = icon('M4 5v5h5M4.6 10A8 8 0 1 1 4 14')
export const FolderIcon = icon('M3 7a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z')
export const GearIcon = icon('M4 7h9m5 0h2M4 17h2m5 0h9M15.5 4.5v5M8.5 14.5v5')
export const InfoIcon = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-10v5.5m0-8.7v.1')
export const MenuIcon = icon('M3.5 6.5h17M3.5 12h17M3.5 17.5h17')
export const MoonIcon = icon('M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z')
export const PlusIcon = icon('M12 5v14M5 12h14')
export const SortIcon = icon('M6 4v16m0 0-3-3m3 3 3-3M13 10l3-6.5L19 10m-5-2h4M13.5 14H19l-5.5 6.5H19')
export const SunIcon = icon('M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')
