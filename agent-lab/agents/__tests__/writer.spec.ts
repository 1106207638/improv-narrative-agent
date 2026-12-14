import { describe, it, expect } from 'vitest'
import { createWriter } from '../writer'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'
import type { BeatPlan } from '../types'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [{ name: '神秘老人', toneHint: '温和含蓄' }],
  styleAnchors: [
    { entityId: 'style-c1-1', arc: 1, chapter: 1, text: '你是被自己的心跳吵醒的。', spoilerLevel: 1 },
  ],
  canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}
const PLAN: BeatPlan = { beats: [{ goal: '开场失忆', constraints: ['不写真名'], type: 'description' }] }

function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createWriter', () => {
  it('返回 LLM 生成的正文(trim)', async () => {
    const draft = await createWriter(mockClient('  山风过处,少年睁开眼。  ')).run({ brief: BRIEF, plan: PLAN })
    expect(draft).toBe('山风过处,少年睁开眼。')
  })

  it('prompt 含 beat 计划目标 + 文风 anchor 逐字片段(文风可控)', async () => {
    let captured: ChatMessage[] = []
    await createWriter(mockClient('正文', (m) => (captured = m))).run({ brief: BRIEF, plan: PLAN })
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('开场失忆')        // beat goal
    expect(joined).toContain('你是被自己的心跳吵醒的') // 文风 anchor 逐字
  })

  it('无文风 anchor 时仍能生成(prompt 不崩)', async () => {
    const briefNoAnchor = { ...BRIEF, styleAnchors: [] }
    const draft = await createWriter(mockClient('正文')).run({ brief: briefNoAnchor, plan: PLAN })
    expect(draft).toBe('正文')
  })
})
