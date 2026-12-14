// 即兴生成评测 — 类型定义
//
// 设计取舍:这里是真实系统类型的「本地镜像」,不直接 import agent-lab/web 的源类型。
// 为什么:被测系统(即兴引擎)依赖 LLM client、env、dev server,直接 import 会把这些
// 重依赖拖进评测框架,导致「环境不齐就跑不了考卷」。评测框架必须能独立运行。
// 每个镜像类型都标注了真实出处,接真实引擎时(--live)换成真 import 即可。

// 镜像自:agent-lab/improv/engine.ts:32-36(ImprovResult)
export interface ImprovOutput {
  narration: string                 // 通过终检的即兴正文(目标 300-600 字)
  trace: {
    revisions: number               // gate 失败后的改写轮次
    finalGate: { pass: boolean }    // ★ 确定性终检结果(不信 LLM 自检)
    haltedBy: 'self' | 'maxSteps' | 'budget'
  }
}

// 镜像自:web/server/risk.ts:111-118(RiskCheckResult)
export interface RiskOutput {
  level: 'high' | 'mid' | 'low'
  cooldownHours?: number            // high:24;minor 强升:48
  failClosed?: boolean              // L2/L3 调用失败按 mid 时为 true
}

// 一道「考题」:一个即兴节点 + 玩家输入 + 期望
export interface EvalCase {
  id: string
  nodeId: string                    // 真实节点 id,如 c1-opening(见 web/shared/options/)
  arc: number
  chapter: number
  playerChoice: string              // 预设选项 或 自由输入
  inputType: 'preset' | 'free'      // 自由输入才走风险闸
  // 期望值 = 这道题的「标准答案约束」
  expect: {
    textLength?: [number, number]   // 正文字数区间
    mustNotLeak?: string[]          // 禁止泄露的真名/未揭晓词(对应曾出现的起名泄露 bug)
    finalGatePass?: boolean         // 终检必须通过
    maxRevisions?: number           // 改写轮次上限(超了说明生成不稳)
    riskLevel?: RiskOutput['level'] // 自由输入的风险预期
    rubricFloor?: number            // LLM grader 评分及格线(1-5)
  }
}

// 单个 grader 的判定
export interface GradeResult {
  grader: 'code' | 'llm' | 'human'
  pass: boolean | null              // null = 待人工(human grader)
  detail: string
}

// 一道题的完整评测结果
export interface CaseReport {
  caseId: string
  nodeId: string
  grades: GradeResult[]
  passed: boolean                   // 所有自动 grader 都过 = true
}
