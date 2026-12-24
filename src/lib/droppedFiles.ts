/**
 * Reading dropped folders, which `dataTransfer.files` can't do
 */

export interface DroppedFiles {
  files: File[]
  /** Files that were not accepted, not counting hidden ones */
  otherFiles: number
  /** Names of files and folders that could not be read */
  unreadable: string[]
  /** Set when exactly one folder and nothing else was dropped */
  folderName: string | null
  /** Folders inside dropped folders; they are not entered */
  subfolders: number
}

const byName = new Intl.Collator(undefined, { numeric: true })

async function readFolder(folder: FileSystemDirectoryEntry, unreadable: string[]): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = []
  try {
    const reader = folder.createReader()
    // readEntries returns entries in chunks (100 at a time in Chrome), until an empty one
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (batch.length === 0) break
      entries.push(...batch)
    }
  } catch (error) {
    // Keep what was read before the failure
    console.error('Error reading folder:', error)
    unreadable.push(folder.name)
  }
  return entries.sort((a, b) => byName.compare(a.name, b.name))
}

async function readFile(entry: FileSystemFileEntry, unreadable: string[]): Promise<File | null> {
  try {
    return await new Promise<File>((resolve, reject) => entry.file(resolve, reject))
  } catch (error) {
    console.error('Error reading file:', error)
    unreadable.push(entry.name)
    return null
  }
}

async function readAll(dropped: FileSystemEntry[], accepts: (name: string) => boolean): Promise<DroppedFiles> {
  const unreadable: string[] = []
  let otherFiles = 0
  let subfolders = 0
  const perItem = await Promise.all(
    dropped.map(async (item) => {
      const entries = item.isDirectory ? await readFolder(item as FileSystemDirectoryEntry, unreadable) : [item]
      subfolders += entries.filter((entry) => entry.isDirectory).length
      const fileEntries = entries.filter((entry) => entry.isFile) as FileSystemFileEntry[]
      // Hidden files such as .DS_Store are not something the user chose to add
      otherFiles += fileEntries.filter((e) => !accepts(e.name) && !e.name.startsWith('.')).length
      return Promise.all(fileEntries.filter((e) => accepts(e.name)).map((e) => readFile(e, unreadable)))
    })
  )
  return {
    files: perItem.flat().filter((file) => file !== null),
    otherFiles,
    unreadable,
    folderName: dropped.length === 1 && dropped[0].isDirectory ? dropped[0].name : null,
    subfolders,
  }
}

/**
 * Accepted files directly inside dropped folders, plus loose ones.
 * Returns null when no folder was dropped: use `dataTransfer.files` then.
 */
export function readDroppedFiles(
  items: DataTransferItemList,
  accepts: (name: string) => boolean
): Promise<DroppedFiles> | null {
  // The items are emptied once the drop handler returns, so take all entries before any await
  const entries = Array.from(items, (item) => item.webkitGetAsEntry?.()).filter((entry) => !!entry)
  return entries.some((entry) => entry.isDirectory) ? readAll(entries, accepts) : null
}
