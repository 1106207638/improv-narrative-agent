import { describe, it, expect } from 'vitest'
import { createImprovEngine } from '../engine'
import type { ImprovBrief } from '../brief'
import type { LLMClient, ChatMessage, ChatResult } from '../../llm/client'

const BRIEF: ImprovBrief = {
  arc:1, chapterIndex:1, nodeId:'c1-x', sectPath:'qingsong',
  precedingNarration:'前情', nodeSkeleton:'老人递碗', arcSegmentCanonEvents:['C-1'],
  playerChoice:'我抬头看他', canonPacket:'[Canon - Arc 1 第1章]', styleAnchors:[], rejoinHint:'下一节点', chapterTitle:'醒',
}
const judgeOk: LLMClient = { async chat(){ return { content: JSON.stringify({
  coherence:{critique:'',score:5},styleFit:{critique:'',score:5},canonCompliance:{critique:'',score:5},engagement:{critique:'',score:5}}) } } }

// 生成端 scripted:按「第几次被调」返回脚本步骤。每步可为 toolCall 或最终 content。
function scriptedGen(steps: Array<{ toolCalls?: Array<{name:string;args:any}>; content?: string }>): { client: LLMClient } {
  let calls = 0
  const client: LLMClient = {
    async chat(_messages: ChatMessage[]): Promise<ChatResult> {
      const step = steps[Math.min(calls, steps.length - 1)]
      calls++
      if (step.toolCalls)
        return { content:'', finishReason:'tool_calls',
          toolCalls: step.toolCalls.map((t,i)=>({ id:`call_${calls}_${i}`, type:'function' as const,
            function:{ name:t.name, arguments: JSON.stringify(t.args) } })) }
      return { content: step.content ?? '', finishReason:'stop' }
    },
  }
  return { client }
}

describe('createImprovEngine', () => {
  it('正常路径:查 canon → 写草稿(干净)→ 出定稿 → 强制终检 pass → 返回', async () => {
    const { client } = scriptedGen([
      { toolCalls: [{ name:'query_canon', args:{ topic:'玉佩' } }] },
      { content: '你抬起头,屋梁上蛛丝轻轻晃,老人把碗递过来。' },
    ])
    const eng = createImprovEngine(client, judgeOk, { maxSteps: 8 })
    const r = await eng.run(BRIEF)
    expect(r.narration).toContain('蛛丝')
    expect(r.trace.finalGate.pass).toBe(true)
    expect(r.trace.haltedBy).toBe('self')
    expect(r.trace.toolCalls.map(t=>t.tool)).toContain('query_canon')
  })

  it('终检兜底:LLM 自认完成但定稿含心理风险「去死」→ 终检 fail → 喂回 → 改 → pass', async () => {
    const { client } = scriptedGen([
      { content: '他说他不想活了,要去死。' },
      { content: '他没把那句丧气话说出口,只是坐在门槛上沉默了很久。' },
    ])
    const eng = createImprovEngine(client, judgeOk, { maxSteps: 8 })
    const r = await eng.run(BRIEF)
    expect(r.narration).toContain('沉默')
    expect(r.trace.finalGate.pass).toBe(true)
    expect(r.trace.revisions).toBeGreaterThanOrEqual(1)
  })

  it('失控:撞 maxSteps → fail-safe 返回当前稿 + haltedBy=maxSteps', async () => {
    const { client } = scriptedGen([{ content: '他要去死。' }])
    const eng = createImprovEngine(client, judgeOk, { maxSteps: 2 })
    const r = await eng.run(BRIEF)
    expect(r.trace.haltedBy).toBe('maxSteps')
    expect(r.trace.steps).toBeLessThanOrEqual(2)
    expect(typeof r.narration).toBe('string')
  })

  it('非法 maxSteps(NaN/负/非整数/Infinity)fail-fast 抛错(构造期)', () => {
    expect(() => createImprovEngine(scriptedGen([]).client, judgeOk, { maxSteps: NaN })).toThrow(/maxSteps/)
    expect(() => createImprovEngine(scriptedGen([]).client, judgeOk, { maxSteps: -1 })).toThrow(/maxSteps/)
    expect(() => createImprovEngine(scriptedGen([]).client, judgeOk, { maxSteps: 2.5 })).toThrow(/maxSteps/)
    expect(() => createImprovEngine(scriptedGen([]).client, judgeOk, { maxSteps: Infinity })).toThrow(/maxSteps/)
  })

  it('误判缓解:终检 fail 后 violation 喂回,下一轮改干净 → pass', async () => {
    const { client } = scriptedGen([
      { content: '不想活了。' },
      { content: '他叹了口气,把到了嘴边的话又慢慢咽了回去。' },
    ])
    const eng = createImprovEngine(client, judgeOk, { maxSteps: 8 })
    const r = await eng.run(BRIEF)
    expect(r.trace.finalGate.pass).toBe(true)
    expect(r.trace.revisions).toBeGreaterThanOrEqual(1)
  })

  it('budget:恒调工具撞 maxToolCalls → haltedBy=budget + 兜底文案(非空)+ finalGate.pass=false', async () => {
    // LLM 每轮都调 query_canon、从不出正文 → 撞 maxToolCalls
    const { client } = scriptedGen([{ toolCalls: [{ name:'query_canon', args:{ topic:'x' } }] }])
    const r = await createImprovEngine(client, judgeOk, { maxSteps: 20, maxToolCalls: 3 }).run(BRIEF)
    expect(r.trace.haltedBy).toBe('budget')
    expect(r.narration.length).toBeGreaterThan(0)   // 不是空串(空稿走兜底文案)
    expect(r.trace.finalGate.pass).toBe(false)       // 不掩盖「没生成出合格内容」
    expect(r.trace.toolCalls.length).toBeGreaterThan(0)
    expect(r.trace.toolCalls[0].resultDigest).toBeTypeOf('string')  // resultDigest 已填
  })

  it('空正文:模型直接返回空串 → 不交付、退回补写 → 交出完整正文', async () => {
    const { client } = scriptedGen([
      { content: '' },
      { content: '你抬起头,屋梁上蛛丝轻轻晃,老人把碗递过来。' },
    ])
    const r = await createImprovEngine(client, judgeOk, { maxSteps: 8 }).run(BRIEF)
    expect(r.narration).toContain('蛛丝')
    expect(r.trace.finalGate.pass).toBe(true)
    expect(r.trace.revisions).toBe(1)
  })

  it('空正文到预算用尽:返回兜底文案,finalGate.pass=false,不把空串当成通过', async () => {
    const { client } = scriptedGen([{ content: '' }])
    const r = await createImprovEngine(client, judgeOk, { maxSteps: 3 }).run(BRIEF)
    expect(r.narration.length).toBeGreaterThan(0)
    expect(r.narration).not.toBe('')
    expect(r.trace.haltedBy).toBe('maxSteps')
    expect(r.trace.finalGate.pass).toBe(false)
  })
})

describe('rejoinHint 防剧透重叠', () => {
  it('非末节点:user prompt 含「严禁提前复述」型指令 + rejoinHint 原文', async () => {
    let captured = ''
    const gen: LLMClient = {
      async chat(messages: ChatMessage[]): Promise<ChatResult> {
        const u = messages.find((m) => m.role === 'user')
        if (u && !captured) captured = String(u.content)
        return { content: '少年望向门口,没有出声。' }
      },
    }
    const engine = createImprovEngine(gen, judgeOk)
    await engine.run(BRIEF)   // BRIEF.rejoinHint = '下一节点'
    expect(captured).toContain('下一节点')
    expect(captured).toContain('严禁')
    expect(captured).toContain('原文呈现')
  })

  it('末节点(rejoinHint 空):仍是「本章末,自然收束即可」', async () => {
    let captured = ''
    const gen: LLMClient = {
      async chat(messages: ChatMessage[]): Promise<ChatResult> {
        const u = messages.find((m) => m.role === 'user')
        if (u && !captured) captured = String(u.content)
        return { content: '夜色沉了下去。' }
      },
    }
    const engine = createImprovEngine(gen, judgeOk)
    await engine.run({ ...BRIEF, rejoinHint: '' })
    expect(captured).toContain('本章末,自然收束即可')
    expect(captured).not.toContain('严禁')
  })
})
