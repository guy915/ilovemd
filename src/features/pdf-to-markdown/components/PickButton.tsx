import { useRef } from 'react'
import { FolderIcon, PlusIcon } from '@/components/common/icons'
import RoundButton from '@/components/tool/RoundButton'
import { takePicked } from '@/components/tool/ToolStart'
import { AddButton } from '@/components/tool/Workspace'
import { CONVERTIBLE_ACCEPT } from '@/lib/marker/fileTypes'

interface PickButtonProps {
  children: string
  folder?: boolean
  /** Next to the files: how many there are */
  count?: number
  /** On the desk, not on paper */
  onDesk?: boolean
  onPick: (files: File[], fromFolder: boolean) => void
}

/** Opens the file picker, or the folder picker, to add more files */
export function PickButton({ children, folder = false, count, onDesk, onPick }: PickButtonProps) {
  const input = useRef<HTMLInputElement>(null)
  const open = () => input.current?.click()

  return (
    <>
      {count !== undefined ? (
        <AddButton count={count} label={children} onClick={open} />
      ) : (
        <RoundButton
          label={children}
          look={onDesk ? 'desk' : 'accent'}
          icon={folder ? <FolderIcon className="size-4.5" /> : <PlusIcon />}
          side={folder ? 'left' : 'below'}
          onClick={open}
        />
      )}
      <input
        ref={input}
        type="file"
        accept={CONVERTIBLE_ACCEPT}
        multiple
        webkitdirectory={folder ? '' : undefined}
        hidden
        data-testid={folder ? 'folder-input' : 'file-input'}
        onChange={(event) => {
          const files = takePicked(event)
          if (files.length > 0) onPick(files, folder)
        }}
      />
    </>
  )
}
