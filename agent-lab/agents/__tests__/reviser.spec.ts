import { describe, it, expect } from 'vitest'
import { createReviser } from '../reviser'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'
import type { Critique } from '../types'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [],
  canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}
const CRITIQUE: Critique = {
  pass: false, issues: ['开场节奏偏慢', '老人口吻不够含蓄'],
  dimensions: { coherence: 4, styleFit: 3, canonCompliance: 5, engagement: 3 },
}
function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createReviser', () => {
  it('返回修订后的正文(trim)', async () => {
    const out = await createReviser(mockClient('  修订后的正文。  ')).run({ brief: BRIEF, draft: '原正文', critique: CRITIQUE })
    expect(out).toBe('修订后的正文。')
  })

  it('prompt 含原 draft + 全部 critique issues(针对性改)', async () => {
    let captured: ChatMessage[] = []
    await createReviser(mockClient('改后', (m) => (captured = m))).run({ brief: BRIEF, draft: '原始草稿XYZ', critique: CRITIQUE })
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('原始草稿XYZ')
    expect(joined).toContain('开场节奏偏慢')
    expect(joined).toContain('老人口吻不够含蓄')
  })
})
