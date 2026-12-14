import { describe, it, expect } from 'vitest'
import { createPlanner } from '../planner'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: '心跳如擂鼓将你吵醒……', arcSegmentCanonEvents: ['C-1:主角失忆醒来'],
  npcDirectives: [{ name: '神秘老人', toneHint: '温和含蓄' }],
  styleAnchors: [], canonPacket: '[确定性 Canon 事实包 - Arc 1 第1章]', sectPath: 'qingsong',
}

function mockClient(content: string, capture?: (m: ChatMessage[]) => void): LLMClient {
  return {
    async chat(messages) {
      capture?.(messages)
      return { content }
    },
  }
}

describe('createPlanner', () => {
  it('解析 LLM 返回的 beat 计划 JSON', async () => {
    const json = JSON.stringify({
      beats: [
        { goal: '开场:失忆惊醒', constraints: ['不写真名', '体现怒而非怕'] },
        { goal: '老人进门', constraints: ['老人含蓄岔话'] },
      ],
    })
    const planner = createPlanner(mockClient(json))
    const plan = await planner.run(BRIEF)
    expect(plan.beats).toHaveLength(2)
    expect(plan.beats[0].goal).toContain('失忆')
    expect(plan.beats[0].constraints).toContain('不写真名')
  })

  it('容忍裹 fence 的 JSON', async () => {
    const raw = '```json\n{"beats":[{"goal":"g","constraints":[]}]}\n```'
    const plan = await createPlanner(mockClient(raw)).run(BRIEF)
    expect(plan.beats[0].goal).toBe('g')
  })

  it('prompt 含 skeleton + 必触发事件 + NPC(供 LLM 据此规划)', async () => {
    let captured: ChatMessage[] = []
    const planner = createPlanner(
      mockClient('{"beats":[{"goal":"g","constraints":[]}]}', (m) => (captured = m)),
    )
    await planner.run(BRIEF)
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('心跳如擂鼓')
    expect(joined).toContain('C-1')
    expect(joined).toContain('神秘老人')
  })

  it('LLM 返回无 beats 字段时抛错(不静默吞)', async () => {
    const planner = createPlanner(mockClient('{"wrong":"shape"}'))
    await expect(planner.run(BRIEF)).rejects.toThrow(/beats/i)
  })

  it('beats 为空数组时抛错(规划必须产出节拍)', async () => {
    const planner = createPlanner(mockClient('{"beats":[]}'))
    await expect(planner.run(BRIEF)).rejects.toThrow(/beats|空|empty/i)
  })

  it('解析 beat 的 type 字段(对话/动作/描写)', async () => {
    const json = JSON.stringify({
      beats: [
        { goal: '对峙', constraints: [], type: 'dialogue' },
        { goal: '出剑', constraints: [], type: 'action' },
      ],
    })
    // withTypes:true —— L2-b Orchestrator 模式,LLM 应标 type
    const plan = await createPlanner(mockClient(json), { withTypes: true }).run(BRIEF)
    expect(plan.beats[0].type).toBe('dialogue')
    expect(plan.beats[1].type).toBe('action')
  })

  it('type 缺失或非法时兜底 description(类型安全,两 mode 均生效)', async () => {
    const json = JSON.stringify({
      beats: [
        { goal: '无type', constraints: [] },
        { goal: '坏type', constraints: [], type: 'nonsense' },
      ],
    })
    // withTypes:true(Orchestrator 模式)兜底
    const typed = await createPlanner(mockClient(json), { withTypes: true }).run(BRIEF)
    expect(typed.beats[0].type).toBe('description')
    expect(typed.beats[1].type).toBe('description')
    // 默认 withTypes:false(L1 模式)同样兜底 —— 名实相符覆盖「两 mode」
    const base = await createPlanner(mockClient(json)).run(BRIEF)
    expect(base.beats[0].type).toBe('description')
    expect(base.beats[1].type).toBe('description')
  })

  it('prompt 指示 LLM 为每个 beat 标 type(withTypes:true)', async () => {
    let captured: ChatMessage[] = []
    await createPlanner(
      mockClient('{"beats":[{"goal":"g","constraints":[],"type":"description"}]}', (m) => (captured = m)),
      { withTypes: true },
    ).run(BRIEF)
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).toContain('标注内容类型')
    expect(joined).toContain('type 三选一')
  })

  it('默认 withTypes=false:prompt 不提 type 要求,beat.type 兜底 description', async () => {
    let captured: ChatMessage[] = []
    const plan = await createPlanner(
      mockClient('{"beats":[{"goal":"g","constraints":[]}]}', (m) => (captured = m)),
    ).run(BRIEF)
    const joined = captured.map((m) => m.content).join('\n')
    expect(joined).not.toContain('标注内容类型')
    expect(joined).not.toContain('type 三选一')
    expect(plan.beats[0].type).toBe('description') // 兜底
  })
})
