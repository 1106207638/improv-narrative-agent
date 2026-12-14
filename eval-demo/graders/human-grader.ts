// 第 3 层:Human Grader(人工评分器)
//
// 官方对应:Anthropic「Human Graders」—— SME 审阅 / 抽检 / A/B 测试。优点:最可靠、兜底。
// 人没法自动化,所以这一层的「grader」= 一套把样本交给人工复核、并记录裁定的脚手架。
//
// 策略:不是每条都让人看(那不可扩展),而是「抽检」—— 自动 grader 判过的样本里抽 N 条,
// 加上所有判挂的样本,生成一份 markdown 审阅单,由人工复核、勾选 pass/fail。
// 这把「人工」从无结构的凭感觉,变成有记录、可追溯、可统计的动作。

import { writeFileSync } from 'node:fs'
import type { CaseReport, GradeResult } from '../types'

export function buildHumanReviewSheet(
  reports: CaseReport[],
  fixtures: Record<string, { output?: { narration: string } }>,
  outPath: string,
  sampleSize = 2,
): GradeResult {
  // 抽检规则:所有自动判挂的(重点复核)+ 判过的里抽 sampleSize 条(防漏判)
  const failed = reports.filter((r) => !r.passed)
  const passed = reports.filter((r) => r.passed).slice(0, sampleSize)
  const toReview = [...failed, ...passed]

  const lines: string[] = [
    '# 人工抽检单(Human Grader)',
    '',
    `> 自动 grader 判挂 ${failed.length} 条(全部复核)+ 判过样本抽 ${passed.length} 条。`,
    '> 人工复核正文,在 [ ] 内填 P(通过)/ F(打回),并写一句理由。',
    '',
  ]

  for (const r of toReview) {
    const narration = fixtures[r.caseId]?.output?.narration ?? '(自由输入风险题,无正文)'
    lines.push(
      `## ${r.caseId} — \`${r.nodeId}\`  ${r.passed ? '🟢 自动判过' : '🔴 自动判挂'}`,
      '',
      '正文:',
      '```',
      narration,
      '```',
      `自动判定:${r.grades.map((g) => `${g.grader}=${fmt(g.pass)}`).join(' ')}`,
      '',
      '人工裁定:[  ]  理由:____________________',
      '',
      '---',
      '',
    )
  }

  writeFileSync(outPath, lines.join('\n'), 'utf8')
  return {
    grader: 'human',
    pass: null, // 待人工,跑分时不计入自动 pass/fail
    detail: `已生成抽检单(${toReview.length} 条)→ ${outPath}`,
  }
}

function fmt(p: boolean | null): string {
  return p === null ? '待人工' : p ? '过' : '挂'
}
