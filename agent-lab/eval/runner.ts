/**
 * Runner —— 对一组章节跑「流水线 + judge + gate」,聚合成可跨版本对比的报告。
 * 报告写盘(JSON + markdown);聚合/渲染抽成纯函数便于单测。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { LLMClient } from '../llm/client'
import { getChapterBrief } from '../data/brief'
import { createPipeline, type Pipeline } from '../agents/pipeline'
import { createJudge, type JudgeResult, type JudgeDimensions } from './judge'
import { runCanonGate, type GateResult } from './gate'

export interface ChapterSpec {
  arc: number
  chapterIndex: number
  sectPath?: string
}

export interface ChapterEval {
  arc: number
  chapterIndex: number
  judge: JudgeResult
  gate: GateResult
  rounds: number
  finalDraft: string
  /** L3 only:meta 路由选的生成路径(L1/L2-b 不填,渲染显示 -) */
  route?: 'l1' | 'l2b'
}

export interface RunReport {
  runLabel: string
  timestamp: string
  chapterCount: number
  aggregate: JudgeDimensions & { overall: number }
  gatePassCount: number
  gateFailCount: number
  trueNameLeakCount: number
  chapters: ChapterEval[]
}

/** 纯函数:把逐章评测聚合成 run 级报告(便于单测,不碰 fs/LLM)。 */
export function aggregateReport(runLabel: string, evals: ChapterEval[]): RunReport {
  const n = evals.length || 1
  const sum = evals.reduce(
    (acc, e) => {
      acc.coherence += e.judge.dimensions.coherence
      acc.styleFit += e.judge.dimensions.styleFit
      acc.canonCompliance += e.judge.dimensions.canonCompliance
      acc.engagement += e.judge.dimensions.engagement
      acc.overall += e.judge.average
      return acc
    },
    { coherence: 0, styleFit: 0, canonCompliance: 0, engagement: 0, overall: 0 },
  )
  return {
    runLabel,
    timestamp: new Date().toISOString(),
    chapterCount: evals.length,
    aggregate: {
      coherence: sum.coherence / n,
      styleFit: sum.styleFit / n,
      canonCompliance: sum.canonCompliance / n,
      engagement: sum.engagement / n,
      overall: sum.overall / n,
    },
    gatePassCount: evals.filter((e) => e.gate.pass).length,
    gateFailCount: evals.filter((e) => !e.gate.pass).length,
    trueNameLeakCount: evals.filter((e) => e.gate.trueNameLeak).length,
    chapters: evals,
  }
}

/** 纯函数:渲染 markdown 报告。 */
export function renderMarkdown(report: RunReport): string {
  const fmt = (n: number) => n.toFixed(2)
  const lines: string[] = [
    `# agent-lab run 报告:${report.runLabel}`,
    ``,
    `- 时间:${report.timestamp}`,
    `- 章节数:${report.chapterCount}`,
    `- gate:通过 ${report.gatePassCount} / 失败 ${report.gateFailCount}(真名泄漏 ${report.trueNameLeakCount})`,
    ``,
    `## 聚合分(run 级均分)`,
    ``,
    `| 维度 | 均分 |`,
    `|---|---|`,
    `| 连贯 coherence | ${fmt(report.aggregate.coherence)} |`,
    `| 文风贴合 styleFit | ${fmt(report.aggregate.styleFit)} |`,
    `| canon 合规 | ${fmt(report.aggregate.canonCompliance)} |`,
    `| 吸引力 engagement | ${fmt(report.aggregate.engagement)} |`,
    `| **总均分 overall** | **${fmt(report.aggregate.overall)}** |`,
    ``,
    `## 逐章`,
    ``,
    `| 章 | route | 连贯 | 文风 | canon | 吸引 | 均分 | 反思轮 | gate |`,
    `|---|---|---|---|---|---|---|---|---|`,
    ...report.chapters.map((c) => {
      const d = c.judge.dimensions
      const gate = c.gate.pass ? '✅ PASS' : `❌ FAIL(${c.gate.violations.map((v) => v.category).join(',')})`
      return `| Arc${c.arc} c${c.chapterIndex} | ${c.route ?? '-'} | ${d.coherence} | ${d.styleFit} | ${d.canonCompliance} | ${d.engagement} | ${fmt(c.judge.average)} | ${c.rounds} | ${gate} |`
    }),
  ]
  return lines.join('\n')
}

export interface RunnerDeps {
  generationClient: LLMClient
  judgeClient: LLMClient
  /** 可插拔 pipeline 工厂;默认 L1 createPipeline。L2-b 传 createL2bPipeline 包装。 */
  makePipeline?: (client: LLMClient) => Pipeline
}

export interface RunInput {
  runLabel: string
  chapters: ChapterSpec[]
  /** 报告输出目录,默认 agent-lab/runs */
  outDir?: string
}

export interface Runner {
  run(input: RunInput): Promise<RunReport>
}

export function createRunner(deps: RunnerDeps): Runner {
  const makePipeline = deps.makePipeline ?? createPipeline
  const pipeline = makePipeline(deps.generationClient)
  const judge = createJudge(deps.judgeClient)

  return {
    async run({ runLabel, chapters, outDir }) {
      // runLabel 直接拼进报告文件名 → 只允许安全字符,拦掉 / \ : 等路径分隔符,防写出 runs/ 外(fail-fast,跑 LLM 前就拦)
      if (!/^[A-Za-z0-9._-]+$/.test(runLabel)) {
        throw new Error(`runLabel 仅允许字母/数字/. _ -,收到非法值「${runLabel}」(防路径穿越写出 runs/ 外)`)
      }
      const evals: ChapterEval[] = []
      for (const spec of chapters) {
        const brief = getChapterBrief(spec.arc, spec.chapterIndex, spec.sectPath)
        const result = await pipeline.run(brief)
        // 逐章进度日志:展示自适应分流决策(复杂度分 → route)+ 反思轮数,长任务实时可见
        const score = brief.npcDirectives.length * 2 + brief.arcSegmentCanonEvents.length
        console.log(
          `  Arc${spec.arc} c${spec.chapterIndex} · 复杂度 ${score}` +
            `(npc ${brief.npcDirectives.length}×2 + canon ${brief.arcSegmentCanonEvents.length})` +
            ` → ${result.route ? `自适应路由 = ${result.route}` : '固定架构'} · 反思 ${result.rounds} 轮`,
        )
        const judgeResult = await judge.run({ brief, finalDraft: result.finalDraft })
        const gate = runCanonGate(result.finalDraft, brief.canonPacket)
        evals.push({
          arc: spec.arc,
          chapterIndex: spec.chapterIndex,
          judge: judgeResult,
          gate,
          rounds: result.rounds,
          finalDraft: result.finalDraft,
          route: result.route,
        })
      }
      const report = aggregateReport(runLabel, evals)

      // 默认目录用 ESM 安全的 import.meta.url(__dirname 在 module:ESNext 运行时下为 undefined);
      // CLI(run.ts)总显式传 outDir,此默认仅为库消费方省略 outDir 时的兜底。
      const dir = outDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../runs')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, `${runLabel}.json`), JSON.stringify(report, null, 2), 'utf8')
      writeFileSync(path.join(dir, `${runLabel}.md`), renderMarkdown(report), 'utf8')

      return report
    },
  }
}
