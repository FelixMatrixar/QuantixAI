import { LlmService } from '../llm.service'

// ---- helpers ----------------------------------------------------------------

function makeSseStream(chunks: string[]): Response {
  const lines = [
    ...chunks.map(c =>
      `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`,
    ),
    'data: [DONE]\n\n',
  ].join('')

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(lines))
      controller.close()
    },
  })

  return {
    ok:   true,
    body: stream,
    json: async () => ({}),
  } as unknown as Response
}

// ---- mocks ------------------------------------------------------------------

let mockFetch: jest.Mock

const mockChat = {
  logLlmCall: jest.fn().mockResolvedValue(undefined),
}

const mockLogger = {
  info:  jest.fn(),
  warn:  jest.fn(),
  error: jest.fn(),
}

let service: LlmService

// ---- setup ------------------------------------------------------------------

beforeEach(() => {
  jest.resetAllMocks()
  mockChat.logLlmCall.mockResolvedValue(undefined)

  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_MODEL   = 'google/gemini-2.5-flash-lite'

  mockFetch = jest.fn()
  global.fetch = mockFetch

  service = new LlmService(mockChat as any, mockLogger as any)
})

afterEach(() => {
  delete process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_MODEL
})

// ---- tests ------------------------------------------------------------------

test('throws on startup when OPENROUTER_API_KEY is missing', () => {
  delete process.env.OPENROUTER_API_KEY
  expect(() => new LlmService(mockChat as any, mockLogger as any)).toThrow(/OPENROUTER_API_KEY/)
})

test('throws on startup when OPENROUTER_MODEL is missing', () => {
  delete process.env.OPENROUTER_MODEL
  expect(() => new LlmService(mockChat as any, mockLogger as any)).toThrow(/OPENROUTER_MODEL/)
})

test('sends correct model in request body', () => {
  process.env.OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite'
  const body = service.buildRequest([{ role: 'user', content: 'Hello' }])
  expect(body.model).toBe('google/gemini-2.5-flash-lite')
})

test('throws and logs when OpenRouter returns 429', async () => {
  mockFetch.mockResolvedValueOnce({
    ok:     false,
    status: 429,
    json:   async () => ({ error: 'rate limited' }),
  })

  await expect(
    service.call([{ role: 'user', content: 'test' }]),
  ).rejects.toThrow()

  expect(mockLogger.error).toHaveBeenCalled()
  expect(mockChat.logLlmCall).toHaveBeenCalledWith(
    expect.objectContaining({ success: false, errorCode: '429' }),
  )
})

test('streams tokens via onToken callback', async () => {
  mockFetch.mockResolvedValueOnce(makeSseStream(['Hello', ' world', '!']))

  const tokens: string[] = []
  const result = await service.call(
    [{ role: 'user', content: 'hi' }],
    { onToken: t => tokens.push(t) },
  )

  expect(tokens).toEqual(['Hello', ' world', '!'])
  expect(result.text).toBe('Hello world!')
})
