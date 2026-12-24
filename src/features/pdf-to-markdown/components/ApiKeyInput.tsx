import { useState } from 'react'
import { MARKER_CONFIG } from '@/lib/marker/config'
import { FIELD } from './fields'

const SERVICES = {
  datalab: {
    label: 'Datalab API key',
    url: MARKER_CONFIG.SIGN_UP_URL,
    linkText: 'Get a key from Datalab',
    note: 'New accounts get $5 to $10 free.'
  },
  gemini: {
    label: 'Gemini API key',
    url: 'https://aistudio.google.com/app/apikey',
    linkText: 'Get a free key from Google',
    note: null
  }
}

interface ApiKeyInputProps {
  service: keyof typeof SERVICES
  value: string
  onChange: (key: string) => void
}

export function ApiKeyInput({ service, value, onChange }: ApiKeyInputProps) {
  const { label, url, linkText, note } = SERVICES[service]
  const [visible, setVisible] = useState(false)
  const id = `${service}-api-key`

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-semibold">{label}</label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={`${id}-help`}
          className={`${FIELD} pr-16`}
        />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={`${visible ? 'Hide' : 'Show'} the ${label}`}
          className="absolute inset-y-0 right-0 min-w-11 rounded-xl px-3 text-sm font-medium text-accent-ink hover:underline"
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      <p id={`${id}-help`} className="mt-1 text-sm text-pretty text-muted">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${linkText} (opens in new tab)`}
          className="text-accent-ink underline"
        >
          {linkText}
        </a>
        . {note} Saved only in this browser.
      </p>
    </div>
  )
}
