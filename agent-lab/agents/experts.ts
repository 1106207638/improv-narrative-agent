import type { LLMClient } from '../llm/client'
import type { ChapterBrief } from '../data/brief'
import type { Beat, ExpertRole } from './types'

/**
 * 三专家的 system prompt。关键词隔离约束:首词唯一、互不为子串,
 * 且不含 导演/写手/评审/修订/编辑(防 scriptedClient mock 撞词误路由)。
 * 严禁硬写任何具体真名(prompt 自身不得成泄漏源)。
 */
export const EXPERT_SYSTEMS: Record<ExpertRole, string> = {
  dialogue: `你是对话专家——玄幻修真小说里专精人物对话的执笔者。给定一个叙事节拍(beat)与人物口吻指示,你只写这一拍。
要求:① 用对话推进信息与冲突,善用潜台词、停顿、答非所问;② 严格区分不同人物口吻(据 NPC 指示);③ 第二人称视角("你"),只写本拍、不收尾全章;④ 严守约束,绝不写出被禁止的真名/秘密;⑤ 只输出正文片段,不加解释或标题。`,
  action: `你是动作专家——玄幻修真小说里专精动作与战斗场面的执笔者。给定一个叙事节拍(beat),你只写这一拍。
要求:① 动词密度高、节奏顿挫分明,招式有张力不拖沓;② 让力量与境界差距通过动作体现,而非旁白说明;③ 第二人称视角,只写本拍;④ 严守约束,绝不写出被禁止的真名/秘密;⑤ 只输出正文片段,不加解释或标题。`,
  description: `你是描写专家——玄幻修真小说里专精场景、氛围与内心戏的执笔者。给定一个叙事节拍(beat),你只写这一拍。
要求:① 场景有画面感、氛围服务情绪,不堆砌辞藻;② 第二人称内省自然;③ 世界观细节落到具体物象;④ 第二人称视角,只写本拍;⑤ 严守约束,绝不写出被禁止的真名/秘密;⑥ 只输出正文片段,不加解释或标题。`,
}

export interface ExpertInput {
  brief: ChapterBrief
  beat: Beat
  /** 前序 beat 的概要(弱衔接;裸拼档下这是唯一衔接手段) */
  priorContext: string
}

function buildExpertUser(input: ExpertInput): string {
  const { brief, beat, priorContext } = input
  const anchors = brief.styleAnchors.length
    ? brief.styleAnchors.map((a) => a.text).join('\n---\n')
    : '(无参考,按玄幻修真第二人称叙事笔调写)'
  const constraints = beat.constraints.length ? beat.constraints.join('；') : '(无)'
  return [
    `【章节】Arc${brief.arc} 第${brief.chapterIndex}章《${brief.title}》`,
    `【前情衔接(承接它,勿重复)】\n${priorContext || '(本拍为开篇,无前情)'}`,
    `【本拍要达成】${beat.goal}`,
    `【本拍硬约束】${constraints}`,
    `【NPC 口吻】\n${brief.npcDirectives.map((n) => `- ${n.name}:${n.toneHint}`).join('\n') || '(无)'}`,
    `【文风参考(模仿其笔调,勿照抄情节)】\n${anchors}`,
    `请只写这一拍的正文片段。`,
  ].join('\n\n')
}

export interface Expert {
  run(input: ExpertInput): Promise<string>
}

export function createExpert(client: LLMClient, role: ExpertRole): Expert {
  return {
    async run(input) {
      const res = await client.chat(
        [
          { role: 'system', content: EXPERT_SYSTEMS[role] },
          { role: 'user', content: buildExpertUser(input) },
        ],
        { temperature: 0.85 },
      )
      return res.content.trim()
    },
  }
}
