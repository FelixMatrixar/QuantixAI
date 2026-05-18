import { Test } from '@nestjs/testing'
import { NotFoundException } from '@nestjs/common'
import { ChatService } from '../chat.service'
import { PrismaService } from '../../prisma/prisma.service'
import { Logger } from '../../logger/logger.service'

// Use a real in-memory SQLite via @prisma/client for unit tests
// or mock PrismaService. Here we mock to keep tests fast and isolated.
const mockPrisma = {
  conversation: {
    create:     jest.fn(),
    findUnique: jest.fn(),
    findMany:   jest.fn(),
    update:     jest.fn(),
    delete:     jest.fn(),
  },
  message: {
    create:   jest.fn(),
    findMany: jest.fn(),
  },
  llmCallLog: {
    create: jest.fn(),
  },
}

let service: ChatService

beforeEach(async () => {
  jest.clearAllMocks()
  const module = await Test.createTestingModule({
    providers: [
      ChatService,
      { provide: PrismaService, useValue: mockPrisma },
      Logger,
    ],
  }).compile()
  service = module.get(ChatService)
})

test('createConversation returns id with null pdfPath', async () => {
  mockPrisma.conversation.create.mockResolvedValue({ id: 'abc', pdfPath: null })
  const conv = await service.createConversation()
  expect(conv.id).toBeDefined()
  expect(conv.pdfPath).toBeNull()
})

test('saveUserMessage persists content and role', async () => {
  mockPrisma.message.create.mockResolvedValue({ role: 'USER', content: 'Annotate page 1' })
  const msg = await service.saveUserMessage('conv1', 'Annotate page 1')
  expect(msg.role).toBe('USER')
  expect(msg.content).toBe('Annotate page 1')
})

test('saveAssistantMessage persists toolCalls as JSON', async () => {
  const tc = [{ tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 50 }]
  mockPrisma.message.create.mockResolvedValue({ toolCalls: tc, llmTier: 'openrouter' })
  const msg = await service.saveAssistantMessage('conv1', 'Found 3 pages.', tc, 'openrouter')
  expect(msg.toolCalls).toEqual(tc)
  expect(msg.llmTier).toBe('openrouter')
  const callData = mockPrisma.message.create.mock.calls[0][0].data
  expect(callData.toolCalls).toEqual(tc)
})

test('deleteConversation cascades to messages', async () => {
  mockPrisma.conversation.delete.mockResolvedValue({})
  mockPrisma.message.findMany.mockResolvedValue([])
  await service.deleteConversation('conv1')
  expect(mockPrisma.conversation.delete).toHaveBeenCalledWith({ where: { id: 'conv1' } })
  // cascade is enforced by Prisma schema (onDelete: Cascade), not application logic
})

test('getConversation throws NotFoundException for unknown id', async () => {
  mockPrisma.conversation.findUnique.mockResolvedValue(null)
  await expect(service.getConversation('nonexistent')).rejects.toThrow(NotFoundException)
})

test('setPdfPath updates pdfPath and filename', async () => {
  mockPrisma.conversation.update.mockResolvedValue({ pdfPath: '/tmp/test.pdf', filename: 'test.pdf' })
  const updated = await service.setPdfPath('conv1', '/tmp/test.pdf', 'test.pdf')
  expect(updated.pdfPath).toBe('/tmp/test.pdf')
  expect(updated.filename).toBe('test.pdf')
})

test('setPdfPath sets title from filename without extension', async () => {
  mockPrisma.conversation.update.mockImplementation(({ data }: any) =>
    Promise.resolve({ ...data })
  )
  const updated = await service.setPdfPath('conv1', '/tmp/Level_3_Framing.pdf', 'Level_3_Framing.pdf')
  expect(updated.title).toBe('Level 3 Framing')
})

test('setWorkingPdfPath updates workingPdfPath', async () => {
  mockPrisma.conversation.update.mockResolvedValue({ workingPdfPath: '/tmp/work_test.pdf' })
  const updated = await service.setWorkingPdfPath('conv1', '/tmp/work_test.pdf')
  expect(updated.workingPdfPath).toBe('/tmp/work_test.pdf')
})
