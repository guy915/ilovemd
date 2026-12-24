import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/classNames'

/** A text field or select. The text is at least 16px on phones, or iOS zooms in on focus. */
export const FIELD =
  'h-11 w-full rounded-lg border border-control bg-surface px-3.5 transition-[border-color] hover:border-ink text-base text-ink aria-invalid:border-danger disabled:opacity-50'

export interface Choice {
  id: string
  name: string
  description: string
}

const ROW = 'flex cursor-pointer items-start gap-3 py-1.5 has-disabled:cursor-not-allowed'

function OptionText({ name, description, dimmed }: { name: string; description: string; dimmed?: boolean }) {
  return (
    <span>
      <span className={cn('block font-semibold leading-6', dimmed && 'text-muted')}>{name}</span>
      <span className="block text-sm text-pretty text-muted">{description}</span>
    </span>
  )
}

interface OptionCheckboxProps {
  name: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Why the option can't be used now. Disables it and is shown in place of the description. */
  unavailable?: string | false
}

export function OptionCheckbox({ name, description, checked, onChange, unavailable }: OptionCheckboxProps) {
  return (
    <label className={ROW}>
      <input
        type="checkbox"
        checked={checked && !unavailable}
        disabled={!!unavailable}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.75 size-4.5 shrink-0"
      />
      <OptionText name={name} description={unavailable || description} dimmed={!!unavailable} />
    </label>
  )
}

interface OptionRadiosProps {
  legend: string
  choices: Choice[]
  selected: string
  onSelect: (id: string) => void
}

export function OptionRadios({ legend, choices, selected, onSelect }: OptionRadiosProps) {
  const group = useId()
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{legend}</legend>
      {choices.map(({ id, name, description }) => (
        <label key={id} className={ROW}>
          <input
            type="radio"
            name={group}
            checked={selected === id}
            onChange={() => onSelect(id)}
            className="mt-0.75 size-4.5 shrink-0"
          />
          <OptionText name={name} description={description} />
        </label>
      ))}
    </fieldset>
  )
}

export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 border-t border-line pt-5 text-lg">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}
