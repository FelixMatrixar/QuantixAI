import { PdfEngineClient } from '../pdf-engine.client'
import { SteelDbClient }   from '../steel-db.client'
import { BomExportClient }  from '../bom-export.client'

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }

beforeEach(() => {
  jest.resetAllMocks()
  process.env.PYTHON_PDF_ENGINE_URL = 'http://localhost:8001'
  process.env.PYTHON_STEEL_DB_URL   = 'http://localhost:8002'
  process.env.PYTHON_BOM_EXPORT_URL = 'http://localhost:8003'
  global.fetch = jest.fn()
})

afterEach(() => {
  delete process.env.PYTHON_PDF_ENGINE_URL
  delete process.env.PYTHON_STEEL_DB_URL
  delete process.env.PYTHON_BOM_EXPORT_URL
})

test('app refuses to start when PYTHON_PDF_ENGINE_URL missing', () => {
  delete process.env.PYTHON_PDF_ENGINE_URL
  expect(() => new PdfEngineClient(mockLogger as any)).toThrow(/PYTHON_PDF_ENGINE_URL/)
})

test('app refuses to start when PYTHON_STEEL_DB_URL missing', () => {
  delete process.env.PYTHON_STEEL_DB_URL
  expect(() => new SteelDbClient(mockLogger as any)).toThrow(/PYTHON_STEEL_DB_URL/)
})

test('app refuses to start when PYTHON_BOM_EXPORT_URL missing', () => {
  delete process.env.PYTHON_BOM_EXPORT_URL
  expect(() => new BomExportClient(mockLogger as any)).toThrow(/PYTHON_BOM_EXPORT_URL/)
})

test('PdfEngineClient sends POST to correct endpoint', async () => {
  const mockFetch = global.fetch as jest.Mock
  mockFetch.mockResolvedValueOnce({
    ok:   true,
    json: async () => ({ page_count: 3 }),
  })

  const client = new PdfEngineClient(mockLogger as any)
  const result = await client.call('/page-count', { pdf_path: 'test.pdf' })

  expect(result).toEqual({ page_count: 3 })
  expect(mockFetch).toHaveBeenCalledWith(
    'http://localhost:8001/page-count',
    expect.objectContaining({ method: 'POST' }),
  )
})

test('PdfEngineClient throws and logs on non-ok response', async () => {
  const mockFetch = global.fetch as jest.Mock
  mockFetch.mockResolvedValueOnce({
    ok:     false,
    status: 500,
    text:   async () => 'internal error',
  })

  const client = new PdfEngineClient(mockLogger as any)
  await expect(client.call('/scale', {})).rejects.toThrow(/500/)
  expect(mockLogger.error).toHaveBeenCalled()
})
