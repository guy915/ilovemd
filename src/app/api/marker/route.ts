/** Paid mode: conversions through the Datalab Convert API with the user's own key. */
import { NextResponse } from 'next/server'
import { API_ENDPOINTS, MARKER_CONFIG } from '@/lib/marker/config'
import type { MarkerPollResponse, MarkerSubmitResponse } from '@/lib/marker/types'
import { buildDatalabForm, confirmUpload, pollJob, readFileReference, toPollResponse } from '@/server/marker/datalab'
import { ApiError, handleErrors } from '@/server/marker/http'
import {
  assertApiKeyFormat,
  parseOptions,
  readForm,
  requireApiKey,
  textField,
  validateFile,
} from '@/server/marker/submission'
import { SERVICES, submitJob } from '@/server/marker/upstream'

// Submit a PDF
export const POST = handleErrors<MarkerSubmitResponse>(
  'POST /api/marker',
  'An unexpected error occurred while processing your request. Please try again.',
  async (request) => {
    const form = await readForm(request)
    // A large PDF can't be sent through this route (the hosting platform caps request
    // bodies at about 4.5 MB). Instead the browser uploads it straight to Datalab storage
    // and sends us only the file reference (see /api/marker/upload-url).
    const file = form.get('file')
    const upload = file ? null : readFileReference(form)
    const rawKey = requireApiKey(textField(form, 'apiKey'))
    const pdf = file ? await validateFile(file) : null

    const apiKey = rawKey.trim()
    if (apiKey.length < MARKER_CONFIG.VALIDATION.MIN_API_KEY_LENGTH) {
      throw new ApiError(400, 'Invalid API key format')
    }
    assertApiKeyFormat(apiKey)
    const options = parseOptions(textField(form, 'options'))

    // Confirm a direct upload finished before asking Marker to convert it
    if (upload) await confirmUpload(upload.fileId, apiKey)

    const job = await submitJob(
      API_ENDPOINTS.MARKER_EXTERNAL,
      { method: 'POST', headers: { 'X-Api-Key': apiKey }, body: buildDatalabForm(pdf ?? upload!.reference, options) },
      MARKER_CONFIG.TIMEOUTS.SUBMIT_REQUEST_MS,
      SERVICES.datalab
    )
    return NextResponse.json({ success: true, ...job })
  }
)

// Poll endpoint to check status
export const GET = handleErrors<MarkerPollResponse>(
  'GET /api/marker',
  'An unexpected error occurred while checking conversion status. Please try again.',
  async (request) => {
    const { searchParams } = new URL(request.url)
    const checkUrl = searchParams.get('checkUrl')
    const apiKey = request.headers.get('x-api-key')
    if (!checkUrl || !apiKey) throw new ApiError(400, 'Missing parameters')

    const data = await pollJob(checkUrl, apiKey)
    return NextResponse.json(toPollResponse(data, searchParams))
  }
)
