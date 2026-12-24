import { ArrowLeftIcon, ArrowRightIcon } from '@/components/common/icons'
import { TileButton } from './FileTile'

interface MoveButtonsProps {
  name: string
  /** 1-based position in the order */
  position: number
  total: number
  onMove: (toIndex: number) => void
}

/** Moves a file one place, for the keyboard and for touch */
export function MoveButtons({ name, position, total, onMove }: MoveButtonsProps) {
  const place = `position ${position} of ${total}`
  // The card's place changes while its own button keeps focus, so the buttons are never
  // really disabled: that would drop the focus at the first and last place
  const move = (toIndex: number) => {
    if (toIndex >= 0 && toIndex < total) onMove(toIndex)
  }
  return (
    <>
      <TileButton onClick={() => move(position - 2)} aria-disabled={position === 1} aria-label={`Move ${name} earlier (${place})`}>
        <ArrowLeftIcon />
      </TileButton>
      <TileButton onClick={() => move(position)} aria-disabled={position === total} aria-label={`Move ${name} later (${place})`}>
        <ArrowRightIcon />
      </TileButton>
    </>
  )
}
