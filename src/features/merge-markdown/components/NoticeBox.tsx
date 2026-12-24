import Toast from '@/components/tool/Toast'
import type { Notice } from '../types'

const MAX_SHOWN = 10

export function NoticeBox({ notice: { title, messages }, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return (
    <Toast title={title} onDismiss={onDismiss}>
      <ul className="mt-1 list-inside list-disc space-y-0.5">
        {messages.slice(0, MAX_SHOWN).map((message, i) => (
          <li key={i}>{message}</li>
        ))}
        {messages.length > MAX_SHOWN && <li>and {messages.length - MAX_SHOWN} more</li>}
      </ul>
    </Toast>
  )
}
