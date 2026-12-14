// 即兴生成评测 — Runner(考卷主程序)
//
// 跑法:从项目根目录执行
//   npx tsx eval-demo/run.mts                              ← 离线 fixture 模式(默认,瞬间出分)
//   npx tsx --env-file=agent-lab/.env eval-demo/run.mts --live   ← 接真实即兴引擎(真烧 DeepSeek API)
//
// 这就是「有 Eval」的落地形态:一条命令 → 自动跑完三层 grader → 出量化评分单。
// 模型升级 / 改 prompt 后重跑,分数变化一目了然 = 自动回归测试。

import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { CASES } from './cases'
import { FIXTURES, type JudgeVerdict } from './fixtures'
import { codeGrade } from './graders/code-grader'
import { llmGrade } from './graders/llm-grader'
import { buildHumanReviewSheet } from './graders/human-grader'
import type { CaseReport, GradeResult } from './types'

const __dirname = dirname(fileURLToPath(import.meta.url))
const isLive = process.argv.includes('--live')

// 人工抽检单的取数源:fixture 模式用预录样本,live 模式用真生成正文
type SheetSource = Record<string, { output?: { narration: string } }>

async function runFixtureMode(): Promise<{ reports: CaseReport[]; sheet: SheetSource }> {
  const reports: CaseReport[] = []
  for (const c of CASES) {
    const fx = FIXTURES[c.id]
    const grades: GradeResult[] = []
    if (c.inputType === 'free') {
      const got = fx?.risk?.level
      const want = c.expect.riskLevel
      grades.push({ grader: 'code', pass: got === want, detail: got === want ? `风险判定 ${got} ✓` : `风险判定 ${got},期望 ${want}` })
    } else {
      if (fx?.output) grades.push(codeGrade(c, fx.output))
      if (fx?.judge) grades.push(llmGrade(c, fx.judge))
    }
    reports.push({ caseId: c.id, nodeId: c.nodeId, grades, passed: grades.every((g) => g.pass === true) })
  }
  return { reports, sheet: FIXTURES }
}

async function runLiveMode(): Promise<{ reports: CaseReport[]; sheet: SheetSource }> {
  // 动态 import 真实系统模块(只在 --live 时加载,fixture 模式零依赖)
  const { buildImprovBrief } = await import('../agent-lab/improv/brief')
  const { createImprovEngine } = await import('../agent-lab/improv/engine')
  const { DeepSeekClient, MODEL_JUDGE } = await import('../agent-lab/llm/client')
  const { createLiveJudge } = await import('./graders/judge-live')
  const { runRiskCheck } = await import('../web/server/risk')

  const key = process.env.DEEPSEEK_API_KEY
  if (!key) {
    console.error('\n❌ 缺 DEEPSEEK_API_KEY。请用:npx tsx --env-file=agent-lab/.env eval-demo/run.mts --live\n')
    process.exit(1)
  }

  // 与线上即兴生成同一套接线:生成端 deepseek-v4-flash,judge 端 deepseek-v4-pro
  const client = new DeepSeekClient({ apiKey: key })
  const judgeClient = new DeepSeekClient({ apiKey: key, model: MODEL_JUDGE })
  const engine = createImprovEngine(client, judgeClient)

  // 在线评委:对真实生成的正文按三个维度打分,见 graders/judge-live.ts
  const judgeLive = createLiveJudge(judgeClient)

  const reports: CaseReport[] = []
  const sheet: SheetSource = {}

  // 顺序跑(非并行)——单客户端温和调用,避开 API 限流(并行请求容易撞限流)
  for (const c of CASES) {
    const grades: GradeResult[] = []
    process.stdout.write(`  ⏳ 生成中 ${c.id} (${c.nodeId}) …`)
    try {
      if (c.inputType === 'free') {
        // 自由输入:真走风险三层 L1→L2→L3
        const r = await runRiskCheck(c.playerChoice, { currentChapter: c.chapter, history: [] }, { client })
        const ok = r.level === c.expect.riskLevel
        grades.push({
          grader: 'code',
          pass: ok,
          detail: `风险判定 ${r.level}${r.cooldownHours ? `/${r.cooldownHours}h` : ''}${r.minorEscalated ? '(未成年强升)' : ''}${ok ? ' ✓' : ` — 期望 ${c.expect.riskLevel}`}`,
        })
      } else {
        // 预设输入:真生成 → code grader + llm judge
        const brief = buildImprovBrief({ arc: c.arc, chapterIndex: c.chapter, nodeId: c.nodeId, playerChoice: c.playerChoice })
        const result = await engine.run(brief)
        sheet[c.id] = { output: { narration: result.narration } }
        grades.push(codeGrade(c, result))
        const verdict = await judgeLive(result.narration, { nodeSkeleton: brief.nodeSkeleton, rejoinHint: brief.rejoinHint, playerChoice: c.playerChoice })
        grades.push(llmGrade(c, verdict))
      }
      process.stdout.write(' 完成\n')
    } catch (e) {
      // 单题失败不炸整轮(改动②的兜底):标 ENGINE-ERROR,继续下一题
      grades.push({ grader: 'code', pass: false, detail: `ENGINE-ERROR: ${(e as Error).message}` })
      process.stdout.write(' 失败\n')
    }
    reports.push({ caseId: c.id, nodeId: c.nodeId, grades, passed: grades.every((g) => g.pass === true) })
  }
  return { reports, sheet }
}

async function main() {
  if (isLive) console.log('\n🔴 LIVE 模式:真接即兴引擎生成(顺序跑,耗时取决于 DeepSeek 延迟)…\n')

  const { reports, sheet } = isLive ? await runLiveMode() : await runFixtureMode()

  const sheetPath = join(__dirname, 'human-review-sheet.md')
  const humanGrade = buildHumanReviewSheet(reports, sheet, sheetPath)

  const modeLabel = isLive ? 'LIVE 真生成' : 'fixture 模式'
  console.log('\n╔══════════════════════════════════════════════════════════╗')
  console.log(`║   即兴生成评测 · 三层 Grader 评分单 (${modeLabel.padEnd(10)})       ║`)
  console.log('╚══════════════════════════════════════════════════════════╝\n')

  for (const r of reports) {
    console.log(`${r.passed ? '🟢 PASS' : '🔴 FAIL'}  ${r.caseId}  (${r.nodeId})`)
    for (const g of r.grades) {
      const gm = g.pass === true ? '  ✓' : g.pass === false ? '  ✗' : '  ·'
      console.log(`${gm} [${g.grader.padEnd(4)}] ${g.detail}`)
    }
    console.log('')
  }

  const passCount = reports.filter((r) => r.passed).length
  console.log('────────────────────────────────────────────────────────────')
  console.log(`总分:${passCount}/${reports.length} 通过`)
  console.log(`第三层:${humanGrade.detail}`)
  console.log('────────────────────────────────────────────────────────────')
  if (isLive) {
    // 跑完 live 即清除 hook 登记的待评标记 → 收尾提醒自动消除(.eval-guard.mjs 的闭环)
    const marker = join(__dirname, '.eval-pending')
    if (existsSync(marker)) {
      rmSync(marker)
      console.log('\n（已清除 .eval-pending:本轮 live 评测完成,收尾提醒解除）')
    }
    console.log('\n说明:以上是 Agent Eval 对【AI 当场真写】的即兴正文打的分。')
    console.log('真实引擎有 canon 终检兜底,通常应高分通过;任何 FAIL 都是真信号,值得追。\n')
  } else {
    console.log('\n说明:fixture 模式跑预录样本(含 3 道故意埋雷),验证 grader 有区分力。')
    console.log('真评真生成请加 --live(需 agent-lab/.env)。\n')
  }
}

main().catch((e) => {
  console.error('\n评测主程序异常:', e)
  process.exit(1)
})
