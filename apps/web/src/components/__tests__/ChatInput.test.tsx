import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatInput } from '../ChatInput'

const noop = () => {}

test('send button disabled when textarea is empty', () => {
  render(<ChatInput onSend={noop} disabled={false} drawingBbox={null} onClearDrawing={noop} onOpenUpload={noop} />)
  expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
})

test('Enter submits message and clears input', async () => {
  const onSend = vi.fn()
  render(<ChatInput onSend={onSend} disabled={false} drawingBbox={null} onClearDrawing={noop} onOpenUpload={noop} />)
  await userEvent.type(screen.getByRole('textbox'), 'Annotate page 1{Enter}')
  expect(onSend).toHaveBeenCalledWith('Annotate page 1', null)
  expect(screen.getByRole('textbox')).toHaveValue('')
})

test('Shift+Enter inserts newline without submitting', async () => {
  const onSend = vi.fn()
  render(<ChatInput onSend={onSend} disabled={false} drawingBbox={null} onClearDrawing={noop} onOpenUpload={noop} />)
  await userEvent.type(screen.getByRole('textbox'), 'line 1{Shift>}{Enter}{/Shift}line 2')
  expect(onSend).not.toHaveBeenCalled()
})

test('drawing badge visible when bbox is set', () => {
  const bbox = { x0: 10, y0: 10, x1: 100, y1: 100, page: 0 }
  render(<ChatInput onSend={noop} disabled={false} drawingBbox={bbox} onClearDrawing={noop} onOpenUpload={noop} />)
  expect(screen.getByText(/region selected/i)).toBeInTheDocument()
})

test('input disabled when agent is thinking', () => {
  render(<ChatInput onSend={noop} disabled={true} drawingBbox={null} onClearDrawing={noop} onOpenUpload={noop} />)
  expect(screen.getByRole('textbox')).toBeDisabled()
})
