import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cn } from '@/lib/classNames'

/** The list around the tiles: as many as fit, in the middle */
export const TILE_LIST = 'flex flex-wrap justify-center gap-x-2 gap-y-7 sm:gap-x-4'

/** While a tile is dragged, its place is an empty gap */
export const DRAGGED_TILE = 'cursor-grabbing *:opacity-0'

interface FileTileProps extends Omit<ComponentPropsWithRef<'li'>, 'title'> {
  name: string
  /** The page */
  preview: ReactNode
  /** Under the name, such as the size */
  children: ReactNode
  /** TileButtons, on the lower edge of the page */
  actions?: ReactNode
  /** Its number in the order */
  position?: number
}

/** A file as a page that lies on the desk, with its name below it */
export function FileTile({ name, preview, children, actions, position, className, ...rest }: FileTileProps) {
  return (
    <li className={cn('file-tile group/tile relative flex w-[calc(50%-0.25rem)] max-w-37 flex-col items-center text-center sm:w-49 sm:max-w-none', className)} {...rest}>
      <div data-page className="relative w-full">
        {preview}
        {position !== undefined && (
          <span className="absolute -left-0.5 -top-2 z-10 sm:left-0 min-w-7 rounded bg-night px-1.5 text-center text-sm font-semibold leading-7 tabular-nums text-night-ink shadow-button">{position}</span>
        )}
        {actions && (
          <div className="absolute inset-x-0 bottom-2 z-10 flex justify-center gap-1.5 transition-opacity duration-150 pointer-fine:opacity-0 pointer-fine:group-focus-within/tile:opacity-100 pointer-fine:group-hover/tile:opacity-100">
            {actions}
          </div>
        )}
      </div>
      <p className="mt-2.5 w-full text-sm leading-5">
        <span className="line-clamp-2 font-medium wrap-anywhere" title={name}>{name}</span>
        {children}
      </p>
    </li>
  )
}

export function TileButton({ className, ...rest }: ComponentPropsWithRef<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'grid size-8 place-items-center rounded-full bg-accent text-white shadow-button transition-[background-color] duration-100 hover:bg-accent-hover focus-visible:outline-ink aria-disabled:cursor-not-allowed aria-disabled:bg-[#8a94ab] pointer-coarse:size-10 [&>svg]:size-4.5',
        className
      )}
      {...rest}
    />
  )
}
