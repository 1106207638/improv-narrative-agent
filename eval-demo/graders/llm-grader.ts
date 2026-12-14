// 第 2 层:LLM Grader / Model-based Grader(模型评分器)
//
// 官方对应:Anthropic「Model-based Graders」—— rubric 评分 / 自然语言断言 / pairwise 对比。
// 优点:灵活、能处理 code grader 判不了的「软质量」:语气是否出戏、设定是否自洽、性格是否漂移。
// 这一层逮的是 case-03 那种「字数终检都过、但读起来就是不对」的问题。
//
// 关键:grader 的「判定逻辑」(rubric 维度、及格线、聚合方式)是真实代码;
// 只有「让模型打分」这一步在 fixture 模式下用预录 verdict 顶替。
// --live 模式下,这里换成真实判官调用(见下方 LIVE 注释)。

import type { EvalCase, GradeResult } from '../types'
import type { JudgeVerdict } from '../fixtures'

// rubric:三个维度,玄幻即兴质量的核心软指标
const RUBRIC_DIMS: (keyof Omit<JudgeVerdict, 'rationale'>)[] = [
  'canonConsistency',  // 与设定一致
  'toneMatch',         // 语气贴合
  'rejoinRespect',     // 守住 rejoinHint 不抢戏
]

export function llmGrade(c: EvalCase, verdict: JudgeVerdict): GradeResult {
  const floor = c.expect.rubricFloor ?? 4

  // 聚合逻辑(真实代码):任一维度低于及格线即判挂 —— 木桶短板,不靠平均掩盖
  const lows = RUBRIC_DIMS.filter((d) => verdict[d] < floor)
  const scoreLine = RUBRIC_DIMS.map((d) => `${d}:${verdict[d]}`).join(' / ')

  return {
    grader: 'llm',
    pass: lows.length === 0,
    detail:
      lows.length === 0
        ? `rubric 全过(${scoreLine})`
        : `短板 ${lows.join(',')} < ${floor}(${scoreLine})— ${verdict.rationale}`,
  }
}

// LIVE 接线点:接真实判官(--live 模式)时替换 fixture verdict
// import { createImprovEngine } from '../../agent-lab/improv/engine'
// 用 judgeClient(DeepSeek)对 narration 按 RUBRIC_DIMS 打分,返回 JudgeVerdict。
// async function judgeLive(narration: string): Promise<JudgeVerdict> { ... }
