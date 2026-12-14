import { describe, it, expect } from 'vitest'
import { parseVerdict, createLiveJudge } from '../judge-live'
import type { LLMClient } from '../../../agent-lab/llm/client'

describe('在线评委 parseVerdict', () => {
  it('合规输出:三个维度都是 1-5 整数,数字字符串也接受', () => {
    const v = parseVerdict('```json\n{"canonConsistency":5,"toneMatch":"4","rejoinRespect":3,"rationale":"ok"}\n```')
    expect(v).toEqual({ canonConsistency: 5, toneMatch: 4, rejoinRespect: 3, rationale: 'ok' })
  })

  it('缺维度时抛错,不记成 0 分', () => {
    expect(() => parseVerdict('{"canonConsistency":5,"toneMatch":4}')).toThrow(/rejoinRespect/)
  })

  it('越界、小数、空串都抛错', () => {
    expect(() => parseVerdict('{"canonConsistency":6,"toneMatch":4,"rejoinRespect":4}')).toThrow(/canonConsistency/)
    expect(() => parseVerdict('{"canonConsistency":5,"toneMatch":3.5,"rejoinRespect":4}')).toThrow(/toneMatch/)
    expect(() => parseVerdict('{"canonConsistency":5,"toneMatch":4,"rejoinRespect":""}')).toThrow(/rejoinRespect/)
  })

  it('createLiveJudge 把正文和收束指引交给评委模型', async () => {
    let seen = ''
    const client: LLMClient = {
      async chat(messages) {
        seen = messages.map((m) => m.content).join('\n')
        return { content: '{"canonConsistency":5,"toneMatch":5,"rejoinRespect":4,"rationale":"r"}' }
      },
    }
    const v = await createLiveJudge(client)('正文内容', { nodeSkeleton: '骨架', rejoinHint: '下一节点', playerChoice: '选择' })
    expect(v.rejoinRespect).toBe(4)
    expect(seen).toContain('正文内容')
    expect(seen).toContain('下一节点')
  })
})
