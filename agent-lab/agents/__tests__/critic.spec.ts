import { describe, it, expect } from 'vitest'
import { createCritic } from '../critic'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [],
  canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}
function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return { async chat(messages) { capture?.(messages); return { content } } }
}

describe('createCritic', () => {
  it('解析 critique JSON(pass + issues + 4 维自评)', async () => {
    const json = JSON.stringify({
      pass: false,
      issues: ['开场节奏偏慢', '老人口吻不够含蓄'],
      dimensions: { coherence: 4, styleFit: 3, canonCompliance: 5, engagement: 3 },
    })
    const c = await createCritic(mockClient(json)).run({ brief: BRIEF, draft: '正文' })
    expect(c.pass).toBe(false)
    expect(c.issues).toHaveLength(2)
    expect(c.dimensions.canonCompliance).toBe(5)
  })

  it('prompt 含 draft + canonPacket + 必触发事件(供对照挑错)', async () => {
    let captured: ChatMessage[] = []
    await createCritic(mockClient('{"pass":true,"issues":[],"dimensions":{"coherence":5,"styleFit":5,"canonCompliance":5,"engagement":5}}', (m) => (captured = m)))
      .run({ brief: BRIEF, draft: '这是待审正文' })
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('这是待审正文')
    expect(joined).toContain('确定性 Canon 事实包')
    expect(joined).toContain('C-1')
  })

  it('维度越界被 clamp 到 1-5', async () => {
    const json = JSON.stringify({ pass: true, issues: [], dimensions: { coherence: 9, styleFit: 0, canonCompliance: 5, engagement: -2 } })
    const c = await createCritic(mockClient(json)).run({ brief: BRIEF, draft: 'x' })
    expect(c.dimensions.coherence).toBe(5)
    expect(c.dimensions.styleFit).toBe(1)
    expect(c.dimensions.engagement).toBe(1)
  })

  it('pass=true 时 issues 容许为空', async () => {
    const json = JSON.stringify({ pass: true, issues: [], dimensions: { coherence: 5, styleFit: 5, canonCompliance: 5, engagement: 5 } })
    const c = await createCritic(mockClient(json)).run({ brief: BRIEF, draft: 'x' })
    expect(c.pass).toBe(true)
    expect(c.issues).toEqual([])
  })

  it('LLM 输出不含 dimensions 时抛错(评审必须给分)', async () => {
    await expect(createCritic(mockClient('{"pass":true,"issues":[]}')).run({ brief: BRIEF, draft: 'x' }))
      .rejects.toThrow(/dimensions|维度/i)
  })
})
