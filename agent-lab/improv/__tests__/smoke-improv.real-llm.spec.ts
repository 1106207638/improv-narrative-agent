import { describe, it, expect } from 'vitest'
import { DeepSeekClient, MODEL_JUDGE } from '../../llm/client'
import { buildImprovBrief } from '../brief'
import { createImprovEngine } from '../engine'
import { ARC1_CHAPTERS } from '../../../utils/content'

const KEY = process.env.DEEPSEEK_API_KEY

describe.skipIf(!KEY)('improv engine 真 LLM 冒烟', () => {
  it('c1 节点即兴:产出 narration + 终检 pass + trace 合理', async () => {
    const slot =
      ARC1_CHAPTERS[0].sections.flatMap((s) => s.slots).find((s) => s.allowImprovise) ??
      ARC1_CHAPTERS[0].sections[0].slots[0]
    const brief = buildImprovBrief({
      arc: 1,
      chapterIndex: 1,
      nodeId: slot.id,
      playerChoice: '我没有接他的碗,只是盯着他的眼睛。',
    })
    const gen = new DeepSeekClient({ apiKey: KEY! })
    const judge = new DeepSeekClient({ apiKey: KEY!, model: MODEL_JUDGE })
    const r = await createImprovEngine(gen, judge, { maxSteps: 10 }).run(brief)
    expect(r.narration.length).toBeGreaterThan(50)
    expect(r.trace.finalGate.pass).toBe(true)
    expect(['self', 'maxSteps', 'budget']).toContain(r.trace.haltedBy)
    console.log(
      `[smoke] halted=${r.trace.haltedBy} steps=${r.trace.steps} tools=${r.trace.toolCalls.length} chars=${r.narration.length}`,
    )
  }, 120_000)
})
