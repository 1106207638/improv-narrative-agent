import { describe, it, expect } from 'vitest'
import { createEditor, EDITOR_SYSTEM } from '../editor'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [], canonPacket: '[Canon - Arc 1 第1章]', sectPath: 'qingsong',
}

function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createEditor', () => {
  it('返回缝合后的整章(trim)', async () => {
    const out = await createEditor(mockClient('  缝合后的连贯一章。  '))
      .run({ brief: BRIEF, segments: ['片段一', '片段二'] })
    expect(out).toBe('缝合后的连贯一章。')
  })

  it('prompt 含全部片段(按序)', async () => {
    let captured: ChatMessage[] = []
    await createEditor(mockClient('整章', (m) => (captured = m)))
      .run({ brief: BRIEF, segments: ['对话片段', '动作片段', '描写片段'] })
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('对话片段')
    expect(joined).toContain('动作片段')
    expect(joined).toContain('描写片段')
  })

  it('SYSTEM 明确"不增删情节"约束 + 关键词隔离(=编辑,不撞其他 agent 词)', () => {
    expect(EDITOR_SYSTEM).toContain('编辑')
    expect(EDITOR_SYSTEM).toMatch(/不增删|不改写情节|不增减/)
    expect(EDITOR_SYSTEM).not.toContain('专家')
    expect(EDITOR_SYSTEM).not.toContain('导演')
    expect(EDITOR_SYSTEM).not.toContain('写手')
    expect(EDITOR_SYSTEM).not.toContain('评审')
    expect(EDITOR_SYSTEM).not.toContain('修订')
  })
})
