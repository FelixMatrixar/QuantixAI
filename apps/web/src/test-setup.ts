import '@testing-library/jest-dom'

// jsdom doesn't implement canvas 2d context — stub it for useDrawing tests
const ctx2d = {
  clearRect:   vi.fn(),
  save:        vi.fn(),
  restore:     vi.fn(),
  setLineDash: vi.fn(),
  fillRect:    vi.fn(),
  strokeRect:  vi.fn(),
  beginPath:   vi.fn(),
  moveTo:      vi.fn(),
  lineTo:      vi.fn(),
  stroke:      vi.fn(),
  arc:         vi.fn(),
  strokeStyle: '',
  lineWidth:   0,
  fillStyle:   '',
}

HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(ctx2d)
