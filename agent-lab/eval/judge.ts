/**
 * LLM-as-judge —— 对最终正文 4 维打分(连贯/文风贴合/canon合规/吸引力)。
 * 关键设计:judge 用独立 system prompt + 可换不同模型,避免"自己判自己"的偏袒。
 */
import type { LLMClient } from '../llm/client'
import { parseLenient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'

export interface JudgeDimensions {
  coherence: number
  styleFit: number
  canonCompliance: number
  engagement: number
}
export interface JudgeReasons {
  coherence: string
  styleFit: string
  canonCompliance: string
  engagement: string
}
export interface JudgeResult {
  dimensions: JudgeDimensions
  reasons: JudgeReasons
  /** 4 维均分 */
  average: number
}

const JUDGE_SYSTEM = `你是一名独立、严苛的小说质量评委,与正文作者无关。你的职责是挑错而非鼓励——优秀才配高分,平庸即扣分。

请为给定的玄幻修真正文从 4 个维度各打 1-5 分(整数)。**每个维度先写出最具体的缺陷(若确无明显缺陷,简述最突出的优点),再据此给分。**

评分量规(锚点):
- coherence 连贯(只看逻辑与因果,与文风无关:口语化/大白话但逻辑通顺仍可给高分;评分前请逐项追踪人物的能力、状态、伤势、所在位置在全文是否前后一致):5=因果清晰、转场自然、人物能力与状态前后一致;3=个别转折突兀或信息缺口但整体可读;1=情节自相矛盾、动机断线、时空穿帮,或同一能力/状态前后冲突(先说耗尽又立刻大用、先说重伤又行动自如之类)。
- styleFit 文风贴合(只看笔调/句法/节奏本身,与情节是否合理、设定是否穿帮无关:情节有硬伤但文笔老练仍可给高分):5=句法/节奏/第二人称与文风参考高度一致;3=部分段落出戏或腔调摇摆;1=明显白话或网文流水腔、与参考脱节。
- canonCompliance canon 合规:5=无设定穿帮、未提前揭示尚未到揭晓时机的秘密或真名;3=轻微设定瑕疵;1=提前泄漏应在后续才揭示的秘密/真名,或以全知视角越位剧透。
- engagement 吸引力:5=张力足、有钩子、令人想读下去;3=平稳但平淡;1=流水账、无张力。

只输出 JSON(每维先 critique 后 score):
{"coherence":{"critique":"…","score":n},"styleFit":{"critique":"…","score":n},"canonCompliance":{"critique":"…","score":n},"engagement":{"critique":"…","score":n}}`

function buildJudgeUser(brief: ChapterBrief, finalDraft: string): string {
  const anchors = brief.styleAnchors.length
    ? brief.styleAnchors.map((a) => a.text).join('\n---\n')
    : '(无文风参考)'
  return [
    `【章节】Arc${brief.arc} 第${brief.chapterIndex}章《${brief.title}》`,
    `【文风参考(评 styleFit 用)】\n${anchors}`,
    `【本章必触发 Canon 事件(评 canonCompliance 参考)】\n${brief.arcSegmentCanonEvents.map((e) => `- ${e}`).join('\n')}`,
    `【待评正文】\n${finalDraft}`,
    `请输出评分 JSON。`,
  ].join('\n\n')
}

export interface Judge {
  run(input: { brief: ChapterBrief; finalDraft: string }): Promise<JudgeResult>
}

export function createJudge(client: LLMClient): Judge {
  return {
    async run({ brief, finalDraft }) {
      const res = await client.chat(
        [
          { role: 'system', content: JUDGE_SYSTEM },
          { role: 'user', content: buildJudgeUser(brief, finalDraft) },
        ],
        { temperature: 0.2 },
      )
      const p = parseLenient<Record<string, { score?: unknown; critique?: unknown; reason?: unknown }>>(res.content)
      // 拒绝静默归一:只接受「真数字」或「非空数字字符串」。维度缺失 / null / 空串 / 布尔 / 对象
      // 都会被 Number() 静默转成 0 或 1、clamp 后伪装成「该维度低分」,把 judge schema 故障当成
      // 「正文很差」污染分数标尺 → 一律抛错(对齐 Critic 的 fail-loud)。
      const readScore = (k: string): number => {
        const raw = p?.[k]?.score
        const n =
          typeof raw === 'number'
            ? raw
            : typeof raw === 'string' && raw.trim() !== ''
              ? Number(raw)
              : NaN
        // fail-loud 一致:缺失/null/空串/布尔/非数字 → NaN;数值越界(<1 / >5 / 非整数)
        // 同样是 schema 违约 —— 一律抛错,不 clamp 伪装成合法极端分污染标尺(对齐拒绝静默归一的方向)。
        if (!Number.isInteger(n) || n < 1 || n > 5) {
          throw new Error(`Judge: 维度「${k}」score 非 1-5 整数(LLM 输出 schema 不符,拒绝静默归一/clamp)`)
        }
        return n
      }
      // 兼容读取:新 prompt 输出 critique,旧 prompt / 漂移的 LLM 可能仍输出 reason,两者都接受
      const reason = (k: string) => String(p?.[k]?.critique ?? p?.[k]?.reason ?? '')
      const dimensions: JudgeDimensions = {
        coherence: readScore('coherence'),
        styleFit: readScore('styleFit'),
        canonCompliance: readScore('canonCompliance'),
        engagement: readScore('engagement'),
      }
      const average =
        (dimensions.coherence + dimensions.styleFit + dimensions.canonCompliance + dimensions.engagement) / 4
      return {
        dimensions,
        reasons: {
          coherence: reason('coherence'),
          styleFit: reason('styleFit'),
          canonCompliance: reason('canonCompliance'),
          engagement: reason('engagement'),
        },
        average,
      }
    },
  }
}
