import { expect, it } from 'vitest'
import { claudeContextReportFromControl } from './claude-context-usage'

it('preserves the message total without recording tool names, paths or unsent attachments', () => {
  const report = {
    model: 'claude',
    totalTokens: 1900,
    rawMaxTokens: 200000,
    categories: [{ name: 'Messages', tokens: 1900 }],
    memoryFiles: [{ path: '/private/file' }],
    messageBreakdown: {
      toolResultTokens: 900,
      toolCallTokens: 100,
      userMessageTokens: 300,
      assistantMessageTokens: 0,
      toolCallsByType: [{ name: 'privateTool', resultTokens: 900 }],
      attachmentTokens: 40000
    }
  }
  expect(claudeContextReportFromControl(report, 1)).toEqual({
    model: 'claude',
    usedTokens: 1900,
    windowTokens: 200000,
    percentage: 1,
    capturedAt: 1,
    categories: [
      { name: 'Tool results', tokens: 900 },
      { name: 'Tool calls', tokens: 100 },
      { name: 'User messages', tokens: 300 },
      { name: 'Other message tokens', tokens: 600 }
    ]
  })
  expect(
    claudeContextReportFromControl({ ...report, messageBreakdown: { toolResultTokens: 2000 } }, 1)
      ?.categories
  ).toEqual([{ name: 'Messages', tokens: 1900 }])
})
