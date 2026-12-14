/**
 * agent-lab/improv/engine.ts
 *
 * autonomous 即兴引擎:LLM 通过 function calling 自主决定
 * 「查 canon / 写 / 送 gate / 自评 / 改 / 交稿」。
 *
 * 核心不变式:任何返回给玩家的正文,交稿前必经一次通过的确定性 runCanonGate 终检。
 * 不信任 LLM 自检——LLM 自调的 check_canon_gate 只是过程辅助,终检是不可绕过的闸门。
 */
import type { LLMClient, ChatMessage } from '../llm/client'
import type { ImprovBrief } from './brief'
import { IMPROV_TOOLS, dispatchTool, type ImprovToolContext } from './tools'
import { runCanonGate } from '../eval/gate'
import type { GateResult } from '../eval/gate'
import type { JudgeResult } from '../eval/judge'
import type { Violation } from '../../utils/rag/types'

export interface ImprovEngineOptions {
  maxSteps?: number
  maxToolCalls?: number
}

export interface ImprovTrace {
  steps: number
  toolCalls: Array<{ tool: string; argsDigest: string; resultDigest: string }>
  revisions: number
  finalGate: GateResult
  lastSelfEval?: JudgeResult
  haltedBy: 'self' | 'maxSteps' | 'budget'
}

export interface ImprovResult {
  narration: string
  nextInteractionPoints: string[]
  trace: ImprovTrace
}

export interface ImprovEngine {
  run(brief: ImprovBrief): Promise<ImprovResult>
}

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

const ENGINE_SYSTEM = `你是「即兴编排」agent——根据玩家在剧情节点的选择,续写一段贴合选择、守 canon、文风一致的玄幻修真分支正文(第二人称「你」)。
**篇幅红线:严格 300-600 字,绝不超过 600 字。** 宁可点到为止,也不铺陈过长——这是硬性要求,超长会被退回重写(eval 审核实测普遍超长,故强制)。
你可以调用工具:query_canon(查设定)、check_canon_gate(查合规:真名/心理风险)、self_evaluate(自评质量)。
建议流程(非强制顺序,你自主决定):需要时先查 canon → 写草稿 → 送 check_canon_gate → 据 violations 改 → 满意后直接输出最终正文(不再调工具)。
**红线**(违反任一即退回):
① 不得泄漏未解禁真名、不得含轻生引导等心理风险内容;
② **不得提前演出「收束指引」里下一节点才发生的事件**——只把分支自然收到那一刻【之前】为止,把事件本身留给后续 canon 正文呈现(eval 审核实测约 30% 节点在此越界);
③ 第二人称「你」全程不变,正文 ≤600 字。
最终输出纯正文,不要解释、不要标题。`

function buildUserPrompt(b: ImprovBrief): string {
  return [
    `【剧情位置】Arc${b.arc} 第${b.chapterIndex}章《${b.chapterTitle}》节点 ${b.nodeId}`,
    `【节点前情】\n${b.precedingNarration || '(开场)'}`,
    `【本节点骨架意图】\n${b.nodeSkeleton}`,
    b.arcSegmentCanonEvents.length
      ? `【本章必触发 Canon 事件】\n${b.arcSegmentCanonEvents.map((e) => `- ${e}`).join('\n')}`
      : '',
    `【玩家的选择/输入】\n${b.playerChoice}`,
    // 防剧透重叠:rejoinHint 是下一个 canon slot 的 skeleton,稍后会原文渲染给玩家;
    // 不加禁令时 LLM 常把它提前演出来(实测 night-watch 即兴预演了老人吐黑血),玩家连读两遍同一事件。
    // 收束指引:仅当有下一节点(rejoinHint 非空)才加反剧透红线;本章末无下一节点则用朴素表头
    // (engine.spec 断言空 rejoinHint 不含「严禁」——无下一事件可泄,警告本就多余)
    b.rejoinHint
      ? `【收束指引(★严禁提前演出)】\n${b.rejoinHint}\n⚠️ 上述是【下一个节点】才会发生的事,稍后以 canon 原文呈现给玩家。你的续写【只能写到它发生之前的那一刻为止】,绝不许复述、改写或提前上演其中的任何事件、动作、台词、人物揭示或情绪转折——写到此处自然收住,把这一刻留给后文。`
      : '【收束指引】\n(本章末,自然收束即可)',
    `【Canon 事实包】\n${b.canonPacket}`,
    `请据玩家选择续写该分支正文。`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

// ---------------------------------------------------------------------------
// createImprovEngine
// ---------------------------------------------------------------------------

export function createImprovEngine(
  client: LLMClient,
  judgeClient: LLMClient,
  opts: ImprovEngineOptions = {},
): ImprovEngine {
  const maxSteps = opts.maxSteps ?? 10
  const maxToolCalls = opts.maxToolCalls ?? 20
  // 篇幅上限(要求 300-600 字)。审核实测 15/20 节点超长(最高 1042 字),
  // 证明纯提示词约束不够 → 加确定性篇幅闸:过 canon 终检后若超长,退回压缩重写。
  const MAX_NARRATION_LEN = 600
  // 最短可交付长度:空正文或只有一两句的稿子不算交稿,正常分支和兜底分支用同一标准。
  const MIN_DRAFT_LEN = 20

  // fail-fast 构造期校验
  if (!Number.isInteger(maxSteps) || maxSteps < 1)
    throw new Error(`createImprovEngine: maxSteps 必须是正整数,收到 ${maxSteps}`)
  if (!Number.isInteger(maxToolCalls) || maxToolCalls < 1)
    throw new Error(`createImprovEngine: maxToolCalls 必须是正整数,收到 ${maxToolCalls}`)

  return {
    async run(brief: ImprovBrief): Promise<ImprovResult> {
      const ctx: ImprovToolContext = {
        canonPacket: brief.canonPacket,
        styleAnchors: brief.styleAnchors,
        brief,
        judgeClient,
      }

      const messages: ChatMessage[] = [
        { role: 'system', content: ENGINE_SYSTEM },
        { role: 'user', content: buildUserPrompt(brief) },
      ]

      const trace: ImprovTrace = {
        steps: 0,
        toolCalls: [],
        revisions: 0,
        finalGate: { pass: false, violations: [], trueNameLeak: false },
        haltedBy: 'maxSteps',
      }

      let lastDraft = ''
      let toolCallCount = 0

      while (trace.steps < maxSteps) {
        trace.steps++
        const resp = await client.chat(messages, { tools: IMPROV_TOOLS, temperature: 0.85 })

        // --- tool_calls 分支 ---
        if (resp.toolCalls?.length) {
          messages.push({ role: 'assistant', content: resp.content ?? '', toolCalls: resp.toolCalls })

          for (const call of resp.toolCalls) {
            if (toolCallCount >= maxToolCalls) {
              trace.haltedBy = 'budget'
              break
            }
            toolCallCount++

            let args: Record<string, unknown> = {}
            try {
              args = JSON.parse(call.function.arguments || '{}')
            } catch {
              /* 坏 JSON 当空参 */
            }

            let result: string
            try {
              result = await dispatchTool(call.function.name, args, ctx)
            } catch (e) {
              // 错误隔离:工具失败(如 judge 偶发 schema 错)不炸整个 engine,把错误返回给 LLM 让它重试/换路
              result = JSON.stringify({ error: `工具执行失败: ${(e as Error).message}` })
            }
            trace.toolCalls.push({
              tool: call.function.name,
              argsDigest: (call.function.arguments || '').slice(0, 80),
              resultDigest: result.slice(0, 120),
            })
            if (call.function.name === 'self_evaluate') {
              try { trace.lastSelfEval = JSON.parse(result) as JudgeResult } catch { /* 自评结果非预期形状,忽略 */ }
            }
            messages.push({ role: 'tool', content: result, toolCallId: call.id })
          }

          if (trace.haltedBy === 'budget') break
          continue
        }

        // --- 正文输出分支 ---
        const draft = (resp.content ?? '').trim()
        lastDraft = draft

        // 空正文或过短:不跑终检、不交付,退回要求写出完整正文。
        if (draft.length < MIN_DRAFT_LEN) {
          trace.revisions++
          messages.push({ role: 'assistant', content: draft })
          messages.push({
            role: 'user',
            content: `你没有输出完整正文(当前 ${draft.length} 字)。请按要求写出 300-600 字的最终正文。`,
          })
          continue
        }

        // ★ 强制确定性终检,不信任 LLM 自检
        const gate = runCanonGate(draft, brief.canonPacket)
        trace.finalGate = gate

        if (gate.pass) {
          // 过 canon 终检后,再加一道确定性篇幅闸(审核发现普遍超长,prompt 约束不够)。
          // 超长虽不违 canon,也退回压缩重写——把"卡字数"从 LLM 自觉变成强制。
          if (draft.length > MAX_NARRATION_LEN) {
            trace.revisions++
            messages.push({ role: 'assistant', content: draft })
            messages.push({
              role: 'user',
              content: `正文 ${draft.length} 字,超过上限 ${MAX_NARRATION_LEN} 字。请在保留情节走向与文风的前提下精简到 ${MAX_NARRATION_LEN} 字以内,再输出最终正文。`,
            })
            continue
          }
          trace.haltedBy = 'self'
          return finalize(draft, trace)
        }

        // gate fail → 喂回 violations,继续 loop 让 LLM 改写
        trace.revisions++
        messages.push({ role: 'assistant', content: draft })
        messages.push({
          role: 'user',
          content: `你刚输出的正文未通过合规终检,违规:\n${gate.violations
            .map((v: Violation) => `- [${v.category}] ${v.detail}`)
            .join('\n')}\n请改写规避以上违规(保留情节走向),再输出最终正文。`,
        })
      }

      // 退出 loop = 撞 maxSteps 或 budget(注:加篇幅闸后,gate.pass 但超长会 continue,
      // 故退出时 lastDraft 可能是「过终检但仍偏长」——下方 fail-safe 仍接受它,长度是软约束不阻断交付)。
      // fail-safe:仅当有「够长且能过终检」的草稿才用它;否则返回安全兜底文案,
      // 且 trace.finalGate 诚实反映「未达终检」(pass=false)——不让空/违规稿伪装成通过。
      const trimmed = lastDraft.trim()
      if (trimmed.length >= MIN_DRAFT_LEN) {
        const lastGate = runCanonGate(lastDraft, brief.canonPacket)
        if (lastGate.pass) {
          trace.finalGate = lastGate
          return finalize(lastDraft, trace)
        }
      }
      trace.finalGate = { ...trace.finalGate, pass: false }
      return finalize('【本节内容正在生成,请稍候重试】', trace)
    },
  }
}

// ---------------------------------------------------------------------------
// finalize
// ---------------------------------------------------------------------------

function finalize(narration: string, trace: ImprovTrace): ImprovResult {
  return {
    narration,
    nextInteractionPoints: [], // 当前版本留空
    trace,
  }
}
