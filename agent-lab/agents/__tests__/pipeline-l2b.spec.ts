import { describe, it, expect } from 'vitest'
import { createL2bPipeline } from '../pipeline-l2b'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { ChapterBrief } from '../../data/brief'

const BRIEF: ChapterBrief = {
  arc: 1, chapterIndex: 1, title: '醒', mainEvent: '主角失忆醒来',
  skeleton: 's', arcSegmentCanonEvents: ['C-1:失忆醒来'],
  npcDirectives: [], styleAnchors: [], canonPacket: '[Canon - Arc 1 第1章]', sectPath: 'qingsong',
}

/**
 * 脚本化 mock:按 SYSTEM 关键词分派。关键词隔离规则(与 pipeline.spec.ts 一致):
 * 专家/编辑词独立,先于 导演/评审/修订 判;reviser 含「修订」与「评审」→ 先判修订。
 */
function scriptedClient(criticPasses: boolean[], plannerJson: string): { client: LLMClient; calls: string[] } {
  const calls: string[] = []
  let criticIdx = 0
  const client: LLMClient = {
    async chat(messages: ChatMessage[]) {
      const sys = messages[0]?.content ?? ''
      if (sys.includes('对话专家')) { calls.push('expert:dialogue'); return { content: '【对话段】' } }
      if (sys.includes('动作专家')) { calls.push('expert:action'); return { content: '【动作段】' } }
      if (sys.includes('描写专家')) { calls.push('expert:description'); return { content: '【描写段】' } }
      if (sys.includes('编辑')) { calls.push('editor'); return { content: '【缝合整章】' } }
      if (sys.includes('修订')) { calls.push('reviser'); return { content: '【修订整章】' } }
      if (sys.includes('导演')) { calls.push('planner'); return { content: plannerJson } }
      if (sys.includes('评审')) {
        const pass = criticPasses[Math.min(criticIdx, criticPasses.length - 1)]
        criticIdx++
        calls.push(`critic:${pass}`)
        return { content: JSON.stringify({ pass, issues: pass ? [] : ['改'], dimensions: { coherence: 4, styleFit: 4, canonCompliance: 5, engagement: 4 } }) }
      }
      throw new Error('unexpected system: ' + sys.slice(0, 20))
    },
  }
  return { client, calls }
}

const THREE_BEATS = JSON.stringify({
  beats: [
    { goal: '对话拍', constraints: [], type: 'dialogue' },
    { goal: '动作拍', constraints: [], type: 'action' },
    { goal: '描写拍', constraints: [], type: 'description' },
  ],
})

describe('createL2bPipeline', () => {
  it('concat 档:按 beat type 路由三专家、裸拼、首评 pass(rounds=0)', async () => {
    const { client, calls } = scriptedClient([true], THREE_BEATS)
    const r = await createL2bPipeline(client, { stitchMode: 'concat' }).run(BRIEF)
    expect(calls).toEqual(['planner', 'expert:dialogue', 'expert:action', 'expert:description', 'critic:true'])
    expect(r.finalDraft).toBe('【对话段】\n\n【动作段】\n\n【描写段】') // 裸拼
    expect(r.segments).toEqual(['【对话段】', '【动作段】', '【描写段】'])
    expect(r.expertHits).toEqual({ dialogue: 1, action: 1, description: 1 })
    expect(r.rounds).toBe(0)
  })

  it('editor 档:产段后走 Editor 缝合(finalDraft=缝合整章)', async () => {
    const { client, calls } = scriptedClient([true], THREE_BEATS)
    const r = await createL2bPipeline(client, { stitchMode: 'editor' }).run(BRIEF)
    expect(calls).toEqual(['planner', 'expert:dialogue', 'expert:action', 'expert:description', 'editor', 'critic:true'])
    expect(r.finalDraft).toBe('【缝合整章】')
    expect(r.segments).toEqual(['【对话段】', '【动作段】', '【描写段】']) // 原始段仍留痕
  })

  it('默认 stitchMode=concat', async () => {
    const { client, calls } = scriptedClient([true], THREE_BEATS)
    await createL2bPipeline(client).run(BRIEF)
    expect(calls).not.toContain('editor')
  })

  it('Critic 不过 → 走 Reviser,沿用 ≤2 轮上限', async () => {
    const { client, calls } = scriptedClient([false, true], THREE_BEATS)
    const r = await createL2bPipeline(client, { stitchMode: 'concat', maxReviseRounds: 2 }).run(BRIEF)
    expect(r.rounds).toBe(1)
    expect(r.finalDraft).toBe('【修订整章】')
    expect(calls.filter((c) => c === 'reviser').length).toBe(1)
    expect(calls.filter((c) => c.startsWith('critic')).length).toBe(2)
  })

  it('全 description beats 全路由描写专家(命中计数正确)', async () => {
    const allDesc = JSON.stringify({ beats: [
      { goal: 'a', constraints: [], type: 'description' },
      { goal: 'b', constraints: [], type: 'description' },
    ] })
    const { client } = scriptedClient([true], allDesc)
    const r = await createL2bPipeline(client, { stitchMode: 'concat' }).run(BRIEF)
    expect(r.expertHits).toEqual({ description: 2 })
  })
})
