import { describe, it, expect, vi, afterEach } from 'vitest'
import { API_ENDPOINTS, MARKER_CONFIG } from '@/lib/marker/config'
import { convertFile } from './convertFile'
import { conversionRun, runRequest, type ConversionAccess } from './index'

const options = MARKER_CONFIG.DEFAULT_OPTIONS
const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })

afterEach(() => {
  vi.restoreAllMocks()
})

it.each<[ConversionAccess, string, string]>([
  [{ mode: 'free', geminiApiKey: null }, API_ENDPOINTS.MARKER_LOCAL, 'Conversion request failed: 400 - nope'],
  [{ mode: 'paid', apiKey: 'key' }, API_ENDPOINTS.MARKER, 'API request failed: 400 - nope'],
])('uses the service for %o', async (access, endpoint, error) => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({ success: false, error: 'nope' }, { status: 400 }))
  const request = runRequest(access, options)
  expect(request.options).toBe(options)
  expect(request.service.mode).toBe(access.mode)
  await expect(convertFile({ file }, request.service, options)).rejects.toThrow(error)
  expect(fetchSpy.mock.calls[0][0]).toBe(endpoint)
})

it('has one idle run for the tab', () => {
  expect(conversionRun.getState()).toMatchObject({ phase: 'idle', files: [] })
})
