import { Test } from '@nestjs/testing'
import { AgentService, LlmCaller, ToolExecutor } from '../agent.service'
import { ChatService } from '../../chat/chat.service'
import { Logger } from '../../logger/logger.service'
import { stripFencesAndParse, safeObservation } from '../agent.utils'
import { buildHistoryFromMessages } from '../../chat/chat.service'

const mockLlm: jest.Mocked<LlmCaller> = { call: jest.fn() }
const mockTools: jest.Mocked<ToolExecutor> = { execute: jest.fn() }
const mockChat = {
  getConversation:      jest.fn(),
  saveAssistantMessage: jest.fn(),
  buildHistory:         jest.fn((msgs: any[]) => buildHistoryFromMessages(msgs)),
}

const opts = {
  conversationId: 'conv1',
  pdfPath:        'uploads/work_conv1.pdf',
  pdfType:        'vector' as const,
  userMessage:    '',
}

let agent: AgentService

beforeEach(async () => {
  jest.resetAllMocks()   // flushes mockResolvedValueOnce queues too
  mockChat.getConversation.mockResolvedValue({ messages: [] })
  mockChat.saveAssistantMessage.mockResolvedValue({})
  mockChat.buildHistory.mockImplementation((msgs: any[]) => buildHistoryFromMessages(msgs))

  const module = await Test.createTestingModule({
    providers: [
      AgentService,
      { provide: 'LlmCaller',    useValue: mockLlm },
      { provide: 'ToolExecutor', useValue: mockTools },
      { provide: ChatService,    useValue: mockChat },
      Logger,
    ],
  }).compile()
  agent = module.get(AgentService)
})

test('single tool call resolves in two LLM iterations', async () => {
  mockLlm.call
    .mockResolvedValueOnce({ text: '<tool_call>{"tool":"get_page_count","args":{"pdf_path":"x.pdf"}}</tool_call>' })
    .mockResolvedValueOnce({ text: 'The PDF has 3 pages.' })
  mockTools.execute.mockResolvedValue({ result: { page_count: 3 }, durationMs: 10 })

  const result = await agent.run({ ...opts, userMessage: 'How many pages?' })
  expect(result.assistantMessage).toBe('The PDF has 3 pages.')
  expect(mockLlm.call).toHaveBeenCalledTimes(2)
})

test('stripFencesAndParse handles markdown-wrapped JSON', () => {
  const raw = '```json\n{"tool":"get_page_count","args":{}}\n```'
  expect(stripFencesAndParse(raw)).toEqual({ tool: 'get_page_count', args: {} })
})

test('malformed JSON in tool call is skipped and loop continues', async () => {
  mockLlm.call
    .mockResolvedValueOnce({ text: '<tool_call>NOT JSON AT ALL</tool_call>' })
    .mockResolvedValueOnce({ text: 'Something went wrong.' })
  const result = await agent.run({ ...opts, userMessage: 'test' })
  expect(mockTools.execute).not.toHaveBeenCalled()
  expect(result.assistantMessage).toBeTruthy()
})

test('MAX_ITERATIONS guard emits warning and stops', async () => {
  process.env.AGENT_MAX_ITERATIONS = '3'
  mockLlm.call.mockResolvedValue({
    text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>',
  })
  mockTools.execute.mockResolvedValue({ result: {}, durationMs: 1 })

  const result = await agent.run({ ...opts, userMessage: 'test' })
  expect(result.assistantMessage).toContain('maximum iterations')
  expect(mockLlm.call.mock.calls.length).toBeLessThanOrEqual(4)
  delete process.env.AGENT_MAX_ITERATIONS
})

test('multiple tool calls in one LLM response all executed', async () => {
  mockLlm.call
    .mockResolvedValueOnce({
      text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>\n<tool_call>{"tool":"get_drawing_scale","args":{"page_num":0}}</tool_call>',
    })
    .mockResolvedValueOnce({ text: 'Got both.' })
  mockTools.execute.mockResolvedValue({ result: {}, durationMs: 5 })
  await agent.run({ ...opts, userMessage: 'test' })
  expect(mockTools.execute).toHaveBeenCalledTimes(2)
})

test('scale_unknown in observation instructs agent to ask user', () => {
  const obs = safeObservation({ scale_unknown: true, message: 'Scale is unknown.' })
  expect(obs).toContain('SCALE_UNKNOWN')
  expect(obs).toContain('Ask the user')
})

test('needs_vision in observation instructs agent to call detect_scales_on_page', () => {
  const obs = safeObservation({ needs_vision: true, method: 'not_found', message: 'Not found.' })
  expect(obs).toContain('SCALE_NOT_FOUND_IN_TEXT')
  expect(obs).toContain('detect_scales_on_page')
})

test('drawing bbox context injected into user message text', async () => {
  mockLlm.call.mockResolvedValue({ text: 'Done.' })
  await agent.run({
    ...opts,
    userMessage: 'What is this?',
    drawingBbox: { x0: 100, y0: 200, x1: 300, y1: 250, page: 0 },
  })
  const messages = mockLlm.call.mock.calls[0][0]
  const userText = messages.find((m: any) => m.role === 'user')?.content
  expect(userText).toContain('inspect_region')
  expect(userText).toContain('page 1')
})

test('buildHistory maps USER messages to role user with content string', async () => {
  mockChat.getConversation.mockResolvedValue({
    messages: [
      { role: 'USER',      content: 'Hello',  toolCalls: null },
      { role: 'ASSISTANT', content: 'Hi!',    toolCalls: [] },
    ],
  })
  const history = await agent.buildHistory('conv1')
  expect(history[0].role).toBe('user')
  expect(history[0].content).toBe('Hello')
})

test('buildHistory omits failed tool calls from summary', async () => {
  mockChat.getConversation.mockResolvedValue({
    messages: [{
      role:      'ASSISTANT',
      content:   'Done.',
      toolCalls: [
        { tool: 'annotate_member', args: {}, result: null, error: '422', durationMs: 50 },
      ],
    }],
  })
  const history = await agent.buildHistory('conv1')
  expect(history[0].content).not.toContain('annotate_member')
})
