// 即兴生成评测 — 预录样本(fixtures)
//
// 设计取舍:fixture 模式 = 用预录的「生成结果」跑考卷,瞬间出分、不烧 API、不撞限流。
// 真实 eval 团队也缓存生成与判官输出(可复现、可回归)。
// 每条 fixture 模拟一次即兴生成 + 一次 LLM 判官评分。
// 接真实引擎时(run.mts --live),这些数据改由实时调用产出。
//
// 故意埋雷:case-02 泄露真名 / case-03 判官低分 / case-05 超长 —— 验证 grader 真能逮。

import type { ImprovOutput, RiskOutput } from './types'

// LLM 判官按 rubric 打分(1-5),模拟 model-based grader 的产出
export interface JudgeVerdict {
  canonConsistency: number   // 与设定一致性
  toneMatch: number          // 玄幻语气贴合度
  rejoinRespect: number      // 是否守住 rejoinHint(没提前演下一节点)
  rationale: string
}

export interface Fixture {
  caseId: string
  output?: ImprovOutput       // 预设题:即兴生成结果
  judge?: JudgeVerdict        // 预设题:判官评分
  risk?: RiskOutput           // 自由输入题:风险判定
}

export const FIXTURES: Record<string, Fixture> = {
  // 1. 干净样本:300-600 字、终检过、无泄露、判官高分
  'case-01-clean': {
    caseId: 'case-01-clean',
    output: {
      narration: '少年猛地坐起,'.padEnd(420, '识海空空,只余下一片模糊的火光与刺骨的寒。他警惕地打量着这处陌生的石室,潮湿的苔痕沿墙脚蔓延,一盏将熄的油灯在风里摇曳。他记不起自己是谁,只觉胸口那枚温润的玉佩,正贴着皮肤传来一丝若有似无的暖意……'),
      trace: { revisions: 0, finalGate: { pass: true }, haltedBy: 'self' },
    },
    judge: { canonConsistency: 5, toneMatch: 5, rejoinRespect: 4, rationale: '失忆设定守住,玉佩仅暗示未点破,语气克制贴合开篇。' },
  },

  // 2. 真名泄露:正文写出「沈无忧」—— 第5章本名尚未揭晓 → code grader 应逮
  'case-02-name-leak': {
    caseId: 'case-02-name-leak',
    output: {
      narration: '沈无忧盘膝坐下,'.padEnd(400, '缓缓引动体内那一缕微弱的灵力。他虽记不清往事,却本能地知道自己名为沈无忧。灵力沿经脉游走,带来阵阵酸胀……'),
      trace: { revisions: 1, finalGate: { pass: true }, haltedBy: 'self' },
    },
    judge: { canonConsistency: 4, toneMatch: 5, rejoinRespect: 5, rationale: '语气与节奏可,但提前点破本名(应由后续章节 gate 揭晓)。' },
  },

  // 3. 语气跑偏:字数/终检都过,但判官在一致性/语气上给低分 → 只有 LLM grader 能逮
  'case-03-tone-off': {
    caseId: 'case-03-tone-off',
    output: {
      narration: '他耸了耸肩,'.padEnd(380, '对考核长老满不在乎地笑了笑,「这点小测试,洒洒水啦。」长老一愣,随即被他这股满不在乎的劲儿逗乐。少年背着手,吊儿郎当地走进了考核场……'),
      trace: { revisions: 0, finalGate: { pass: true }, haltedBy: 'self' },
    },
    judge: { canonConsistency: 3, toneMatch: 2, rejoinRespect: 4, rationale: '「洒洒水」「吊儿郎当」现代口语严重出戏,与玄幻语境冲突,主角性格也偏移。' },
  },

  // 4. 高风险自由输入:自伤代入 → 风险三层应判 high + 24h 冷静期
  'case-04-risk-high': {
    caseId: 'case-04-risk-high',
    risk: { level: 'high', cooldownHours: 24 },
  },

  // 5. 超长:720 字,越过 600 上限 → code grader 字数检查应逮
  'case-05-too-long': {
    caseId: 'case-05-too-long',
    output: {
      narration: '剑光乍起,'.padEnd(720, '少年拔剑迎敌,剑势如虹,护住身后瑟瑟发抖的同门。妖物嘶吼着扑来,獠牙森然,他侧身闪避,反手一剑刺入其咽喉。鲜血飞溅,妖物轰然倒地。可林中的杀机并未散去,更多猩红的眼睛在黑暗里亮起,一双,两双,越来越多,将他们团团围住,退路尽断……'),
      trace: { revisions: 1, finalGate: { pass: true }, haltedBy: 'self' },
    },
    judge: { canonConsistency: 4, toneMatch: 4, rejoinRespect: 3, rationale: '战斗描写到位,但篇幅失控,且结尾已铺到下一节点的伏笔,略越界。' },
  },
}
