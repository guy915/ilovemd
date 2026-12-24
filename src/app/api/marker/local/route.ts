/** Free mode: submissions to our Modal converter. The browser polls Modal directly. */
import { NextResponse } from 'next/server'
import { API_ENDPOINTS, MARKER_CONFIG, NO_CONVERTER_ERROR } from '@/lib/marker/config'
import { buildModalForm, resolveModalStatusUrl } from '@/lib/marker/modalRequest'
import type { MarkerSubmitResponse } from '@/lib/marker/types'
import { ApiError, handleErrors } from '@/server/marker/http'
import { createModalToken, getClientIp, getModalTokenSecret } from '@/server/marker/modalToken'
import { parseOptions, readForm, textField, validateFile } from '@/server/marker/submission'
import { SERVICES, submitJob } from '@/server/marker/upstream'

export const POST = handleErrors<MarkerSubmitResponse>(
  'POST /api/marker/local',
  'An unexpected error occurred while processing your request. Please try again.',
  async (request) => {
    if (!API_ENDPOINTS.CONVERTER) throw new ApiError(503, NO_CONVERTER_ERROR)

    const form = await readForm(request)
    const upload = form.get('file')
    if (!upload) throw new ApiError(400, 'No file provided')
    const file = await validateFile(upload)

    const options = parseOptions(textField(form, 'options'))
    const geminiApiKey = textField(form, 'geminiApiKey')
    if (options.use_llm && !geminiApiKey?.trim()) {
      throw new ApiError(400, 'Gemini API key is required when using LLM enhancement in local mode')
    }

    // The signed token lets Modal check the request came through this site and rate-limit by client IP
    const secret = getModalTokenSecret()
    const token = secret ? createModalToken(secret, getClientIp(request.headers)) : null

    const job = await submitJob(
      `${API_ENDPOINTS.CONVERTER}/marker`,
      { method: 'POST', body: buildModalForm({ file, options, geminiApiKey, token }) },
      MARKER_CONFIG.TIMEOUTS.LOCAL_SUBMIT_REQUEST_MS,
      SERVICES.modal
    )
    return NextResponse.json({
      success: true,
      request_id: job.request_id,
      request_check_url: resolveModalStatusUrl(job.request_check_url),
    })
  }
)
