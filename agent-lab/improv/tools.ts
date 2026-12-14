/**
 * agent-lab/improv/tools.ts
 *
 * 即兴引擎 tool 集 —— 把确定性组件包成 LLM 可调的 ToolDef。
 * 三个 tool:query_canon / check_canon_gate / self_evaluate。
 * dispatchTool 由 autonomous engine 在 function-calling 循环中调用。
 */
import type { LLMClient, ToolDef } from '../llm/client'
import type { ImprovBrief } from './brief'
import { runCanonGate } from '../eval/gate'
import { createJudge } from '../eval/judge'
import type { ChapterBrief, BriefNpcDirective } from '../data/brief'
import type { Violation } from '../../utils/rag/types'

export interface ImprovToolContext {
  /** buildCanonPacket 产出的 packet 字符串 */
  canonPacket: string
  /** 文风 anchor 列表 */
  styleAnchors: ImprovBrief['styleAnchors']
  /** 当前即兴的完整 brief */
  brief: ImprovBrief
  /** 供 judge 使用的 LLM 客户端(可与生成端不同) */
  judgeClient: LLMClient
}

// ---------------------------------------------------------------------------
// IMPROV_TOOLS — 3 个 ToolDef,name 满足 DeepSeek 约束 ^[a-zA-Z0-9_-]{1,64}$
// ---------------------------------------------------------------------------

export const IMPROV_TOOLS: ToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'query_canon',
      description:
        '查询当前剧情位置的 canon 设定/事实,确认世界观/角色/已发生事件,避免写错设定。',
      parameters: {
        type: 'object',
        properties: {
          topic: {
            type: 'string',
            description: '想确认的设定主题,如「玉佩」「老人身份」',
          },
        },
        required: ['topic'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_canon_gate',
      description:
        '对一段正文做确定性合规检查:是否泄漏未解禁真名、违背 canon、含心理风险(轻生引导)内容。返回 violations 列表。',
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: '要检查的正文',
          },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'self_evaluate',
      description:
        '对一段正文做 4 维质量自评(连贯/文风贴合/canon合规/吸引力),返回分数与具体 critique。',
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: '要自评的正文',
          },
        },
        required: ['text'],
      },
    },
  },
]

// ---------------------------------------------------------------------------
// toChapterBrief — 把 ImprovBrief 转成 ChapterBrief(judge 所需格式)
// ---------------------------------------------------------------------------

function toChapterBrief(b: ImprovBrief): ChapterBrief {
  const npcDirectives: BriefNpcDirective[] = []
  return {
    arc: b.arc,
    chapterIndex: b.chapterIndex,
    title: `${b.chapterTitle}·节点${b.nodeId} 即兴分支`,
    mainEvent: '',
    skeleton: b.nodeSkeleton,
    arcSegmentCanonEvents: b.arcSegmentCanonEvents,
    npcDirectives,
    styleAnchors: b.styleAnchors,
    canonPacket: b.canonPacket,
    sectPath: b.sectPath,
  }
}

// ---------------------------------------------------------------------------
// dispatchTool — autonomous engine 调用入口
// ---------------------------------------------------------------------------

export async function dispatchTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ImprovToolContext,
): Promise<string> {
  switch (name) {
    case 'query_canon': {
      const topic = args?.topic ?? ''
      return `【canon 事实包(topic: ${topic})】\n${ctx.canonPacket}`
    }

    case 'check_canon_gate': {
      const text = String(args?.text ?? '')
      const g = runCanonGate(text, ctx.canonPacket)
      return JSON.stringify({
        pass: g.pass,
        trueNameLeak: g.trueNameLeak,
        violations: g.violations.map((v: Violation) => ({
          category: v.category,
          detail: v.detail,
        })),
      })
    }

    case 'self_evaluate': {
      const text = String(args?.text ?? '')
      const judge = createJudge(ctx.judgeClient)
      const r = await judge.run({ brief: toChapterBrief(ctx.brief), finalDraft: text })
      return JSON.stringify({
        dimensions: r.dimensions,
        average: r.average,
        reasons: r.reasons,
      })
    }

    default:
      throw new Error(`dispatchTool: 未知 tool 名 ${name}`)
  }
}
