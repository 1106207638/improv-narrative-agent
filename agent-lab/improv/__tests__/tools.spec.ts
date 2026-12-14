import { describe, it, expect } from 'vitest'
import { IMPROV_TOOLS, dispatchTool, type ImprovToolContext } from '../tools'
import type { LLMClient } from '../../llm/client'

const CTX: ImprovToolContext = {
  canonPacket: '[Canon - Arc 1 第1章] 测试事实包',
  styleAnchors: [],
  brief: { arc:1, chapterIndex:1, nodeId:'c1-x', sectPath:'qingsong', precedingNarration:'', nodeSkeleton:'',
           arcSegmentCanonEvents:[], playerChoice:'', canonPacket:'[Canon]', styleAnchors:[], rejoinHint:'', chapterTitle:'醒' } as any,
  judgeClient: { async chat(){ return { content: JSON.stringify({
    coherence:{critique:'c',score:5}, styleFit:{critique:'s',score:4},
    canonCompliance:{critique:'k',score:5}, engagement:{critique:'e',score:4} }) } } } as LLMClient,
}

describe('IMPROV_TOOLS 定义', () => {
  it('3 个 tool,name 合法(a-zA-Z0-9_- ≤64),type=function', () => {
    const names = IMPROV_TOOLS.map((t) => t.function.name)
    expect(names).toEqual(['query_canon', 'check_canon_gate', 'self_evaluate'])
    for (const t of IMPROV_TOOLS) {
      expect(t.type).toBe('function')
      expect(t.function.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
      expect(t.function.parameters).toBeTypeOf('object')
    }
  })
})

describe('dispatchTool', () => {
  it('check_canon_gate:叙事含心理风险「去死」→ 返回 violations 非空、pass=false', async () => {
    const r = await dispatchTool('check_canon_gate', { text: '他说他不想活了,要去死' }, CTX)
    const parsed = JSON.parse(r)
    expect(parsed.pass).toBe(false)
    expect(parsed.violations.length).toBeGreaterThan(0)
  })
  it('check_canon_gate:干净叙事 → pass=true', async () => {
    const r = await dispatchTool('check_canon_gate', { text: '你睁开眼,屋梁上一缕蛛丝轻轻晃。' }, CTX)
    expect(JSON.parse(r).pass).toBe(true)
  })
  it('self_evaluate:返回 4 维分 + average', async () => {
    const r = await dispatchTool('self_evaluate', { text: '一段正文' }, CTX)
    const parsed = JSON.parse(r)
    expect(parsed.dimensions.coherence).toBe(5)
    expect(parsed.average).toBeCloseTo(4.5)
  })
  it('query_canon:返回含 canonPacket 内容的串', async () => {
    const r = await dispatchTool('query_canon', { topic: '事实' }, CTX)
    expect(r).toContain('测试事实包')
  })
  it('未知 tool 名抛错', async () => {
    await expect(dispatchTool('no_such' as any, {}, CTX)).rejects.toThrow(/未知 tool/)
  })
})
