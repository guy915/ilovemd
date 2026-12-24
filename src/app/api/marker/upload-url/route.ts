import { NextResponse } from 'next/server'
import type { MarkerUploadUrlResponse } from '@/lib/marker/types'
import { requestUploadUrl } from '@/server/marker/datalab'
import { handleErrors } from '@/server/marker/http'
import { readUploadRequest } from '@/server/marker/submission'

/**
 * Get a presigned URL so the browser can upload a PDF straight to Datalab storage.
 *
 * PDFs can't be sent through our own API routes when they are larger than the
 * hosting platform's request body limit (about 4.5 MB on Vercel). This route only
 * handles a small JSON request; the file itself never passes through our server.
 *
 * Body (JSON): { apiKey, filename, size }
 */
export const POST = handleErrors<MarkerUploadUrlResponse>(
  'POST /api/marker/upload-url',
  'An unexpected error occurred while processing your request. Please try again.',
  async (request) => {
    const { apiKey, filename } = await readUploadRequest(request)
    return NextResponse.json({ success: true, ...(await requestUploadUrl(filename, apiKey)) })
  }
)
