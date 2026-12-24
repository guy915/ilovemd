import type { ConversionMode } from '../hooks/useConversionMode'

interface ConversionModeToggleProps {
  mode: ConversionMode
  setMode: (mode: ConversionMode) => void
}

const MODES: { value: ConversionMode; name: string; description: string }[] = [
  { value: 'free', name: 'Free', description: 'Most PDFs in under a minute, no key.' },
  { value: 'paid', name: 'Paid', description: 'Seconds per PDF, with your Datalab key.' }
]

/** Which converter to use */
export function ConversionModeToggle({ mode, setMode }: ConversionModeToggleProps) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">Converter</legend>
      <div className="grid gap-2">
        {MODES.map(({ value, name, description }) => (
          <label
            key={value}
            className="cursor-pointer rounded-lg border border-line p-3.5 transition-[background-color,border-color] duration-200 hover:bg-sunken has-checked:border-accent-ink has-checked:bg-accent-soft has-checked:ring-1 has-checked:ring-accent-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-ink"
          >
            <span className="flex items-center gap-2 font-semibold">
              <input
                type="radio"
                name="converter"
                checked={mode === value}
                onChange={() => setMode(value)}
                className="size-4.5 outline-none"
              />
              {name}
            </span>
            <span className="mt-1 block text-sm text-pretty text-muted">{description}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
