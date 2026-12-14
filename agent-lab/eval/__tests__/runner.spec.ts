import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRunner, aggregateReport, renderMarkdown, type ChapterEval } from '../runner'
import type { LLMClient, ChatMessage } from '../../llm/client'
import type { Pipeline } from '../../agents/pipeline'

// 脚本化 mock:生成端(planner/writer/critic/reviser)+ judge 端共用一个,按 system 分派。
// ⚠️ 分派顺序(与 pipeline.spec 相同):
//   WRITER_SYSTEM 含"写手"也含"导演"("按导演给的 beat 计划"),
//   REVISER_SYSTEM 含"修订"也含"评审"("评审的问题清单"),
//   若先判「导演」/「评审」则 writer/reviser 被误路由。
//   正确顺序:写手 > 修订 > 导演 > 评审 > 评委(更独有的词先判)。
function fullMock(): LLMClient {
  return {
    async chat(messages: ChatMessage[]) {
      const sys = messages[0]?.content ?? ''
      if (sys.includes('写手')) return { content: '少年握紧温热的玉佩,望向云雾山门。' } // 干净正文,过 gate
      if (sys.includes('修订')) return { content: '少年松开掌心,玉佩的温意仍在。' } // 修订正文(防御:当前 critic 恒 pass 不触发 reviser,与 pipeline.spec 对齐防未来扩展假绿)
      if (sys.includes('导演')) return { content: '{"beats":[{"goal":"g","constraints":[]}]}' }
      if (sys.includes('评审')) return { content: '{"pass":true,"issues":[],"dimensions":{"coherence":4,"styleFit":4,"canonCompliance":5,"engagement":4}}' }
      if (sys.includes('评委')) return { content: '{"coherence":{"score":4,"reason":"顺"},"styleFit":{"score":3,"reason":"尚可"},"canonCompliance":{"score":5,"reason":"无穿帮"},"engagement":{"score":4,"reason":"有张力"}}' }
      throw new Error('unexpected system')
    },
  }
}

describe('aggregateReport(纯函数)', () => {
  it('聚合多章 → run 级各维均分 + 总均分 + gate 统计', () => {
    const evals: ChapterEval[] = [
      { arc: 1, chapterIndex: 1, judge: { dimensions: { coherence: 4, styleFit: 4, canonCompliance: 5, engagement: 4 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 4.25 }, gate: { pass: true, violations: [], trueNameLeak: false }, rounds: 0, finalDraft: 'x' },
      { arc: 1, chapterIndex: 2, judge: { dimensions: { coherence: 2, styleFit: 2, canonCompliance: 3, engagement: 2 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 2.25 }, gate: { pass: false, violations: [{ category: '现代词汇', detail: 'x', severity: 'P1' }], trueNameLeak: false }, rounds: 2, finalDraft: 'y' },
    ]
    const report = aggregateReport('run-test', evals)
    expect(report.runLabel).toBe('run-test')
    expect(report.chapterCount).toBe(2)
    expect(report.aggregate.coherence).toBeCloseTo(3, 5)        // (4+2)/2
    expect(report.aggregate.canonCompliance).toBeCloseTo(4, 5)  // (5+3)/2
    expect(report.aggregate.overall).toBeCloseTo((4.25 + 2.25) / 2, 5)
    expect(report.gatePassCount).toBe(1)
    expect(report.gateFailCount).toBe(1)
    expect(report.trueNameLeakCount).toBe(0)
    expect(report.timestamp).toBeTruthy()
  })
})

describe('renderMarkdown(纯函数)', () => {
  it('markdown 含 run 标签、逐章分、聚合行、gate 列', () => {
    const report = aggregateReport('run-md', [
      { arc: 1, chapterIndex: 1, judge: { dimensions: { coherence: 4, styleFit: 4, canonCompliance: 5, engagement: 4 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 4.25 }, gate: { pass: true, violations: [], trueNameLeak: false }, rounds: 1, finalDraft: 'x' },
    ])
    const md = renderMarkdown(report)
    expect(md).toContain('run-md')
    expect(md).toContain('Arc1 c1')
    expect(md).toContain('4.25')
    expect(md).toMatch(/PASS|通过|✅/)
  })

  it('逐章含 route 列:L3 显示 l1/l2b,无 route 显示 -', () => {
    const report = aggregateReport('run-rt', [
      { arc: 1, chapterIndex: 1, route: 'l1', judge: { dimensions: { coherence: 5, styleFit: 5, canonCompliance: 5, engagement: 5 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 5 }, gate: { pass: true, violations: [], trueNameLeak: false }, rounds: 0, finalDraft: 'a' },
      { arc: 5, chapterIndex: 34, route: 'l2b', judge: { dimensions: { coherence: 4, styleFit: 4, canonCompliance: 5, engagement: 4 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 4.25 }, gate: { pass: true, violations: [], trueNameLeak: false }, rounds: 1, finalDraft: 'b' },
      { arc: 1, chapterIndex: 2, judge: { dimensions: { coherence: 5, styleFit: 5, canonCompliance: 5, engagement: 5 }, reasons: { coherence: '', styleFit: '', canonCompliance: '', engagement: '' }, average: 5 }, gate: { pass: true, violations: [], trueNameLeak: false }, rounds: 0, finalDraft: 'c' }, // 无 route → 显示 -
    ])
    const md = renderMarkdown(report)
    expect(md).toContain('| route |') // 表头有 route 列(精确匹配表格列,避免被 runLabel 等子串假命中)
    expect(md).toMatch(/\bl1\b/)
    expect(md).toMatch(/\bl2b\b/)
    expect(md).toMatch(/\|\s*-\s*\|/) // 无 route 的章渲染为 -
  })
})

describe('createRunner.run(端到端,真 fs + mock LLM)', () => {
  let dir: string
  afterEach(() => {
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  })

  it('跑 2 章 → 写出 <runLabel>.json + .md,内容可解析', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-lab-runs-'))
    const runner = createRunner({ generationClient: fullMock(), judgeClient: fullMock() })
    const report = await runner.run({
      runLabel: 'v1-baseline',
      chapters: [{ arc: 1, chapterIndex: 1 }, { arc: 1, chapterIndex: 2 }],
      outDir: dir,
    })
    expect(report.chapterCount).toBe(2)
    expect(report.gatePassCount).toBe(2) // 干净正文都过 gate

    const jsonPath = path.join(dir, 'v1-baseline.json')
    const mdPath = path.join(dir, 'v1-baseline.md')
    expect(existsSync(jsonPath)).toBe(true)
    expect(existsSync(mdPath)).toBe(true)
    const parsed = JSON.parse(readFileSync(jsonPath, 'utf8'))
    expect(parsed.runLabel).toBe('v1-baseline')
    expect(parsed.chapters).toHaveLength(2)
    expect(readFileSync(mdPath, 'utf8')).toContain('v1-baseline')
  })

  it('runLabel 含路径分隔符时抛错(防穿越写出 runs/ 外)', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-lab-runs-'))
    const runner = createRunner({ generationClient: fullMock(), judgeClient: fullMock() })
    await expect(
      runner.run({ runLabel: '../escape', chapters: [{ arc: 1, chapterIndex: 1 }], outDir: dir }),
    ).rejects.toThrow(/runLabel|非法|穿越/i)
  })
})

// judge 期望「critique-first」结构(L2-a 后):{ 维度: { critique, score } }
function fakeJudgeClient(): LLMClient {
  return {
    async chat() {
      return {
        content: JSON.stringify({
          coherence: { critique: 'ok', score: 5 },
          styleFit: { critique: 'ok', score: 5 },
          canonCompliance: { critique: 'ok', score: 5 },
          engagement: { critique: 'ok', score: 5 },
        }),
      }
    },
  }
}

describe('createRunner makePipeline 可插拔', () => {
  it('用注入的 makePipeline 而非默认 L1', async () => {
    let used = false
    const stubPipeline: Pipeline = {
      async run() {
        used = true
        return { finalDraft: '桩正文不含真名', plan: { beats: [] }, critiques: [], rounds: 0 }
      },
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-lab-runs-'))
    try {
      const runner = createRunner({
        generationClient: { async chat() { return { content: '' } } },
        judgeClient: fakeJudgeClient(),
        makePipeline: () => stubPipeline,
      })
      const report = await runner.run({ runLabel: 'inject-test', chapters: [{ arc: 1, chapterIndex: 1 }], outDir: dir })
      expect(used).toBe(true)
      expect(report.chapterCount).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
