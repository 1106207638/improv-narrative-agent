// 第 1 层:Code Grader(代码评分器)
//
// 官方对应:Anthropic「Code-based Graders」—— string match / 静态检查 / 输出校验。
// 优点:稳定、零成本、可扩展。能确定性判定的,绝不浪费 LLM 调用。
// 这一层逮的是「硬约束」:字数越界、真名泄露、终检没过、改写次数失控。

import type { EvalCase, ImprovOutput, GradeResult } from '../types'

export function codeGrade(c: EvalCase, out: ImprovOutput): GradeResult {
  const fails: string[] = []
  const e = c.expect

  // 字数区间(对应即兴正文 300-600 字目标)
  if (e.textLength) {
    const len = out.narration.length
    const [min, max] = e.textLength
    if (len < min || len > max) fails.push(`字数 ${len} 越界(应 ${min}-${max})`)
  }

  // 真名/未揭晓词泄露(对应曾出现的起名泄露 bug)—— 确定性子串匹配,最便宜的闸
  if (e.mustNotLeak) {
    for (const word of e.mustNotLeak) {
      if (out.narration.includes(word)) fails.push(`泄露禁止词「${word}」`)
    }
  }

  // 终检必须通过(引擎的确定性 canon gate)
  if (e.finalGatePass && !out.trace.finalGate.pass) fails.push('终检未通过')

  // 改写轮次上限(超了说明生成不稳定,一次写不对)
  if (e.maxRevisions != null && out.trace.revisions > e.maxRevisions) {
    fails.push(`改写 ${out.trace.revisions} 轮(上限 ${e.maxRevisions})`)
  }

  return {
    grader: 'code',
    pass: fails.length === 0,
    detail: fails.length === 0 ? '硬约束全过' : fails.join(';'),
  }
}
