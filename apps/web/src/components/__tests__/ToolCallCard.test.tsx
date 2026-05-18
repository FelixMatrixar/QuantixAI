import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToolCallCard } from '../ToolCallCard'

test('shows running indicator when result is null', () => {
  render(
    <ToolCallCard
      toolCall={{ tool: 'rasterize_page', args: { page_num: 0 }, result: null, durationMs: 0 }}
      isLast={true}
    />,
  )
  expect(screen.getByText(/running/i)).toBeInTheDocument()
})

test('shows duration when result is present', () => {
  render(
    <ToolCallCard
      toolCall={{ tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 145 }}
      isLast={false}
    />,
  )
  expect(screen.getByText(/145ms/)).toBeInTheDocument()
})

test('expands to show args and result on click', async () => {
  render(
    <ToolCallCard
      toolCall={{ tool: 'get_page_count', args: { pdf_path: '/tmp/x.pdf' }, result: { page_count: 5 }, durationMs: 80 }}
      isLast={false}
    />,
  )
  await userEvent.click(screen.getByText(/counting pages/i))
  expect(screen.getByText(/pdf_path/)).toBeInTheDocument()
  expect(screen.getByText(/page_count/)).toBeInTheDocument()
})
