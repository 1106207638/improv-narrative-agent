import { describe, it, expect } from 'vitest'
import { createExpert, EXPERT_SYSTEMS } from '../experts'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'
import type { Beat } from '../types'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [{ name: '神秘老人', toneHint: '温和含蓄' }],
  styleAnchors: [{ entityId: 'sa1', arc: 1, chapter: 1, text: '你是被自己的心跳吵醒的。', spoilerLevel: 1 }],
  canonPacket: '[Canon - Arc 1 第1章]', sectPath: 'qingsong',
}
const BEAT: Beat = { goal: '与老人交锋', constraints: ['不写真名'], type: 'dialogue' }

function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createExpert', () => {
  it('返回 LLM 生成片段(trim)', async () => {
    const seg = await createExpert(mockClient('  「你是谁。」你冷声问。  '), 'dialogue')
      .run({ brief: BRIEF, beat: BEAT, priorContext: '' })
    expect(seg).toBe('「你是谁。」你冷声问。')
  })

  it('prompt 含本 beat goal/constraints + 文风 anchor + priorContext', async () => {
    let captured: ChatMessage[] = []
    await createExpert(mockClient('片段', (m) => (captured = m)), 'dialogue')
      .run({ brief: BRIEF, beat: BEAT, priorContext: '前情:主角刚醒' })
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('与老人交锋')              // beat goal
    expect(joined).toContain('不写真名')                // constraint
    expect(joined).toContain('你是被自己的心跳吵醒的')  // 文风 anchor 逐字
    expect(joined).toContain('前情:主角刚醒')          // priorContext
  })

  it('三 role 各有专属 SYSTEM,关键词互不为子串、且不撞现有 agent 词', () => {
    expect(EXPERT_SYSTEMS.dialogue).toContain('对话专家')
    expect(EXPERT_SYSTEMS.action).toContain('动作专家')
    expect(EXPERT_SYSTEMS.description).toContain('描写专家')
    for (const sys of Object.values(EXPERT_SYSTEMS)) {
      expect(sys).not.toContain('导演')
      expect(sys).not.toContain('写手')
      expect(sys).not.toContain('评审')
      expect(sys).not.toContain('修订')
      expect(sys).not.toContain('编辑')
    }
  })

  it('priorContext 为空串时 prompt 不崩、仍能生成', async () => {
    const seg = await createExpert(mockClient('片段'), 'action')
      .run({ brief: BRIEF, beat: { ...BEAT, type: 'action' }, priorContext: '' })
    expect(seg).toBe('片段')
  })
})
