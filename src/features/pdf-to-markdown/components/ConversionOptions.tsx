import { DATALAB_MODES } from '@/lib/marker/config'
import { parsePageRange } from '@/lib/marker/pageRange'
import type { MarkerOptions, PageFormatOption } from '@/lib/marker/types'
import type { ConversionMode } from '../hooks/useConversionMode'
import { ApiKeyInput } from './ApiKeyInput'
import { FIELD, OptionCheckbox, OptionRadios, SettingsGroup } from './fields'

interface ConversionOptionsProps {
  mode: ConversionMode
  options: MarkerOptions
  onOptionChange: (key: keyof MarkerOptions, value: boolean | string) => void
  datalabKey: string
  onDatalabKeyChange: (key: string) => void
  geminiKey: string
  onGeminiKeyChange: (key: string) => void
}

const PAGE_BREAKS: { value: PageFormatOption; label: string }[] = [
  { value: 'none', label: 'Not marked' },
  { value: 'separators_only', label: 'A line' },
  { value: 'with_numbers', label: 'A line and the page number' }
]

function PageRangeInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const parsed = parsePageRange(value)

  return (
    <div>
      <label htmlFor="page-range" className="mb-1.5 block font-semibold">Pages to convert</label>
      <input
        id="page-range"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="All pages"
        autoComplete="off"
        aria-invalid={!parsed.ok}
        aria-describedby="page-range-help"
        className={FIELD}
      />
      <p id="page-range-help" className={`mt-1 text-sm ${parsed.ok ? 'text-muted' : 'text-danger'}`}>
        {parsed.ok ? 'Such as 1-5, 8. Applies to every PDF.' : parsed.error}
      </p>
    </div>
  )
}

/** Everything that changes the result. What each option does is in docs and in MarkerOptions. */
export function ConversionOptions({
  mode,
  options,
  onOptionChange,
  datalabKey,
  onDatalabKeyChange,
  geminiKey,
  onGeminiKeyChange
}: ConversionOptionsProps) {
  // In free mode Gemini does some of the work. Those choices are kept while it is off,
  // and the page doesn't send them then.
  const usesGemini = mode === 'free' && options.use_llm

  return (
    <>
      <SettingsGroup title="Accuracy">
        {mode === 'paid' ? (
          <>
            <ApiKeyInput service="datalab" value={datalabKey} onChange={onDatalabKeyChange} />
            <OptionRadios
              legend="Quality"
              choices={DATALAB_MODES}
              selected={options.datalab_mode}
              onSelect={(id) => onOptionChange('datalab_mode', id)}
            />
          </>
        ) : (
          <OptionCheckbox
            name="Improve with Gemini"
            description="Fixes headings, tables and tricky parts. Google sees those parts."
            checked={options.use_llm}
            onChange={(checked) => onOptionChange('use_llm', checked)}
          />
        )}

        {usesGemini && (
          <div className="space-y-3 rounded-xl bg-sunken p-4">
            <ApiKeyInput service="gemini" value={geminiKey} onChange={onGeminiKeyChange} />
            <OptionCheckbox
              name="Recheck equations"
              description="Only those on their own line. 1 Gemini request each."
              checked={options.redo_inline_math ?? false}
              onChange={(checked) => onOptionChange('redo_inline_math', checked)}
            />
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup title="Pages">
        <PageRangeInput value={options.page_range} onChange={(value) => onOptionChange('page_range', value)} />
        <div>
          <label htmlFor="page-breaks" className="mb-1.5 block font-semibold">Between pages</label>
          <select
            id="page-breaks"
            value={options.paginate ? options.pageFormat : 'none'}
            onChange={(e) => {
              onOptionChange('paginate', e.target.value !== 'none')
              onOptionChange('pageFormat', e.target.value)
            }}
            className={FIELD}
          >
            {PAGE_BREAKS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <OptionCheckbox
          name="Keep headers and footers"
          description="The text that repeats on every page."
          checked={options.keep_headers_footers}
          onChange={(checked) => onOptionChange('keep_headers_footers', checked)}
        />
      </SettingsGroup>

      <SettingsGroup title="Images">
        <OptionCheckbox
          name="Leave out images"
          description="You get only the text."
          checked={options.disable_image_extraction}
          onChange={(checked) => onOptionChange('disable_image_extraction', checked)}
        />
        <OptionCheckbox
          name="Describe images"
          description={
            (options.disable_image_extraction
              ? 'Puts a description in place of each image.'
              : 'Adds a description under each image.') +
            (usesGemini ? ' 1 Gemini request each.' : '')
          }
          checked={options.describe_images}
          onChange={(checked) => onOptionChange('describe_images', checked)}
          unavailable={mode === 'free' && !usesGemini && 'Needs Improve with Gemini.'}
        />
      </SettingsGroup>
    </>
  )
}
