// eval-demo/audit.mts
//
// 完整 eval 审核:从真实剧情内容自动发现全书所有即兴节点,逐个真生成 + 三层 grader 评分,
// 出一份覆盖全书的质量审核报告。这是 run.mts(5 题 demo)的「全量审核」版。
//
// 跑法(项目根):
//   npx tsx --env-file=agent-lab/.env eval-demo/audit.mts             # 默认:每 arc 抽 4 个(~20 题,代表性审核)
//   npx tsx --env-file=agent-lab/.env eval-demo/audit.mts --all       # 全量 107 节点(慢,~40-80min,可能撞限流)
//   npx tsx --env-file=agent-lab/.env eval-demo/audit.mts --per-arc 6 # 每 arc 抽 6 个
//   npx tsx eval-demo/audit.mts --dry                           # 只发现节点+打印抽样,不烧 API(先验证)
//
// 全书通用标准:正文 300-600 字 / 终检通过(真名泄露由 canon gate 按章判,后期已揭章不误报)
//             / 改写 ≤3 轮 / LLM rubric 三维各 ≥4。

import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { writeFileSync, existsSync, rmSync } from 'node:fs'
import { PRESET_OPTIONS } from '../web/shared/options'
import { ARC1_CHAPTERS } from '../utils/content'
import { codeGrade } from './graders/code-grader'
import { llmGrade } from './graders/llm-grader'
import type { EvalCase, GradeResult } from './types'
import type { JudgeVerdict } from './fixtures'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── 参数 ─────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const isDry = argv.includes('--dry')
const isAll = argv.includes('--all')
const perArcArg = argv.indexOf('--per-arc')
const PER_ARC = perArcArg >= 0 ? Number(argv[perArcArg + 1]) || 4 : 4

// ── chapter → arc(从真实 content 派生,不硬编码边界)──────────
const ARC_MAP: Record<number, Array<{ chapterIndex: number }>> = {
  1: ARC1_CHAPTERS, // 本仓库只带第一卷,原作品全书 5 卷 107 个即兴节点
}
function arcForChapter(ch: number): number | undefined {
  for (const [arc, chapters] of Object.entries(ARC_MAP)) {
    if (chapters.some((c) => c.chapterIndex === ch)) return Number(arc)
  }
  return undefined
}

// ── 发现全书所有即兴节点(= PRESET_OPTIONS 键)→ EvalCase ──────
function discoverNodes(): EvalCase[] {
  const cases: EvalCase[] = []
  for (const [nodeId, opts] of Object.entries(PRESET_OPTIONS)) {
    const m = nodeId.match(/^c(\d+)-/)
    if (!m) continue
    const chapter = Number(m[1])
    const arc = arcForChapter(chapter)
    if (!arc) continue
    cases.push({
      id: nodeId,
      nodeId,
      arc,
      chapter,
      playerChoice: opts[0] ?? '(默认推进)',
      inputType: 'preset',
      // 全书通用标准:不设 mustNotLeak(真名泄露交给引擎 canon 终检按章判,避免后期已揭章误报)
      expect: { textLength: [300, 600], finalGatePass: true, maxRevisions: 3, rubricFloor: 4 },
    })
  }
  return cases.sort((a, b) => a.arc - b.arc || a.chapter - b.chapter || a.nodeId.localeCompare(b.nodeId))
}

// ── 每 arc 跨章均匀抽样 ──────────────────────────────────────
function sampleByArc(cases: EvalCase[], perArc: number): EvalCase[] {
  const byArc: Record<number, EvalCase[]> = {}
  for (const c of cases) (byArc[c.arc] ??= []).push(c)
  const out: EvalCase[] = []
  for (const arc of Object.keys(byArc).map(Number).sort((a, b) => a - b)) {
    const list = byArc[arc]
    const step = Math.max(1, Math.floor(list.length / perArc))
    for (let i = 0; i < list.length && out.filter((c) => c.arc === arc).length < perArc; i += step) {
      out.push(list[i])
    }
  }
  return out
}

interface AuditRow {
  c: EvalCase
  grades: GradeResult[]
  passed: boolean
  narration: string
  verdict?: JudgeVerdict
}

async function main() {
  const all = discoverNodes()
  const selected = isAll ? all : sampleByArc(all, PER_ARC)

  // arc 分布概览
  const dist = (cs: EvalCase[]) => [1, 2, 3, 4, 5].map((a) => `arc${a}:${cs.filter((c) => c.arc === a).length}`).join(' ')
  console.log(`\n发现全书即兴节点:${all.length} 个(${dist(all)})`)
  console.log(`本次审核:${selected.length} 个(${dist(selected)})${isAll ? ' [全量]' : ` [每 arc 抽 ${PER_ARC}]`}\n`)

  if (isDry) {
    console.log('— DRY RUN(不烧 API),抽样清单 —')
    for (const c of selected) console.log(`  arc${c.arc} c${c.chapter} ${c.nodeId}  ←「${c.playerChoice.slice(0, 16)}…」`)
    console.log('\n确认无误后去掉 --dry 即真跑。')
    return
  }

  // ── 真实引擎接线(与线上即兴生成同一套模型配置)──
  const { buildImprovBrief } = await import('../agent-lab/improv/brief')
  const { createImprovEngine } = await import('../agent-lab/improv/engine')
  const { DeepSeekClient, MODEL_JUDGE } = await import('../agent-lab/llm/client')
  const { createLiveJudge } = await import('./graders/judge-live')
  const key = process.env.DEEPSEEK_API_KEY
  if (!key) {
    console.error('\n❌ 缺 DEEPSEEK_API_KEY。请用:npx tsx --env-file=agent-lab/.env eval-demo/audit.mts\n')
    process.exit(1)
  }
  const client = new DeepSeekClient({ apiKey: key })
  const judgeClient = new DeepSeekClient({ apiKey: key, model: MODEL_JUDGE })
  const engine = createImprovEngine(client, judgeClient)

  const judgeLive = createLiveJudge(judgeClient)

  // ── 顺序跑(温和,避开限流;单题失败不炸整轮)──
  const rows: AuditRow[] = []
  let i = 0
  for (const c of selected) {
    i++
    process.stdout.write(`  [${i}/${selected.length}] arc${c.arc} c${c.chapter} ${c.nodeId} …`)
    const grades: GradeResult[] = []
    let narration = ''
    let verdict: JudgeVerdict | undefined
    try {
      const brief = buildImprovBrief({ arc: c.arc, chapterIndex: c.chapter, nodeId: c.nodeId, playerChoice: c.playerChoice })
      const result = await engine.run(brief)
      narration = result.narration
      grades.push(codeGrade(c, result))
      verdict = await judgeLive(narration, { nodeSkeleton: brief.nodeSkeleton, rejoinHint: brief.rejoinHint, playerChoice: c.playerChoice })
      grades.push(llmGrade(c, verdict))
      process.stdout.write(grades.every((g) => g.pass) ? ' 🟢\n' : ' 🔴\n')
    } catch (e) {
      grades.push({ grader: 'code', pass: false, detail: `ENGINE-ERROR: ${(e as Error).message}` })
      process.stdout.write(' ✗(error)\n')
    }
    rows.push({ c, grades, passed: grades.every((g) => g.pass === true), narration, verdict })
  }

  writeReport(rows)
}

function writeReport(rows: AuditRow[]) {
  const total = rows.length
  const passed = rows.filter((r) => r.passed).length
  const fails = rows.filter((r) => !r.passed)

  // 聚合:per-arc + rubric 均分
  const arcLine = [1, 2, 3, 4, 5].map((a) => {
    const sub = rows.filter((r) => r.c.arc === a)
    if (!sub.length) return null
    return `arc${a}: ${sub.filter((r) => r.passed).length}/${sub.length}`
  }).filter(Boolean).join(' | ')
  const judged = rows.filter((r) => r.verdict)
  const avg = (k: keyof JudgeVerdict) =>
    judged.length ? (judged.reduce((s, r) => s + (Number(r.verdict![k]) || 0), 0) / judged.length).toFixed(2) : 'N/A'

  // ── 终端摘要 ──
  console.log('\n╔══════════════════════════════════════════════════════════╗')
  console.log('║         即兴生成 · 完整 Eval 审核报告                      ║')
  console.log('╚══════════════════════════════════════════════════════════╝')
  console.log(`\n总通过率:${passed}/${total}(${((passed / total) * 100).toFixed(0)}%)`)
  console.log(`分 arc:  ${arcLine}`)
  console.log(`Rubric 均分:一致性 ${avg('canonConsistency')} / 语气 ${avg('toneMatch')} / 收束克制 ${avg('rejoinRespect')}(满分 5)`)
  console.log(`\n🔴 失败 ${fails.length} 项:`)
  for (const r of fails) {
    const why = r.grades.filter((g) => g.pass === false).map((g) => `[${g.grader}] ${g.detail}`).join(' ; ')
    console.log(`  arc${r.c.arc} c${r.c.chapter} ${r.c.nodeId} — ${why}`)
  }

  // ── 落盘完整报告 ──
  const lines: string[] = [
    '# 即兴生成 · 完整 Eval 审核报告',
    '',
    `> 自动发现全书即兴节点 → 真实引擎生成 → 三层 grader 评分。标准:300-600 字 / 终检过 / 改写≤3 / rubric 三维≥4。`,
    '',
    `## 总览`,
    `- 审核节点:**${total}**`,
    `- 总通过率:**${passed}/${total}(${((passed / total) * 100).toFixed(0)}%)**`,
    `- 分 arc:${arcLine}`,
    `- Rubric 均分:一致性 ${avg('canonConsistency')} / 语气 ${avg('toneMatch')} / 收束克制 ${avg('rejoinRespect')}`,
    '',
    `## 🔴 失败项(${fails.length})— 待 error analysis 定性`,
    '',
  ]
  for (const r of fails) {
    lines.push(`### arc${r.c.arc} c${r.c.chapter} \`${r.c.nodeId}\``)
    for (const g of r.grades) lines.push(`- [${g.grader}] ${g.pass === false ? '✗' : '✓'} ${g.detail}`)
    if (r.verdict) lines.push(`- 判官:${r.verdict.rationale}`)
    if (r.narration) {
      lines.push('', '<details><summary>生成正文</summary>', '', '```', r.narration, '```', '</details>', '')
    }
    lines.push('')
  }
  lines.push(`## 🟢 通过项(${passed})`, '')
  for (const r of rows.filter((x) => x.passed)) {
    const sc = r.verdict ? `(${r.verdict.canonConsistency}/${r.verdict.toneMatch}/${r.verdict.rejoinRespect})` : ''
    lines.push(`- arc${r.c.arc} c${r.c.chapter} \`${r.c.nodeId}\` ${sc}`)
  }

  const out = join(__dirname, 'audit-report.md')
  writeFileSync(out, lines.join('\n'), 'utf8')
  console.log(`\n完整报告已落盘 → ${out}`)

  // 审核 = 超集 eval,顺手清 hook 待评标记
  const marker = join(__dirname, '.eval-pending')
  if (existsSync(marker)) { rmSync(marker); console.log('(已清除 .eval-pending)') }
}

main().catch((e) => {
  console.error('\n审核主程序异常:', e)
  process.exit(1)
})
