/**
 * 章节 brief 适配层 —— 把 utils/content 的 Chapter 转成 agent 流水线输入。
 * 复用:selectStyleAnchorsForChapter(文风 anchor)+ buildCanonPacket(Layer1 canon)。
 */
import {
  ARC1_CHAPTERS,
  type Chapter,
} from '../../utils/content'
import { selectStyleAnchorsForChapter } from '../../utils/prompt-a/style-inject'
import { buildCanonPacket } from '../../utils/rag/canon-packet'
import type { RetrievedChunk } from '../../utils/prompt-a/types'

const ARC_CHAPTERS: Record<number, Chapter[]> = {
  1: ARC1_CHAPTERS, // 本仓库只带第一卷
}

export interface BriefNpcDirective {
  name: string
  toneHint: string
}

export interface ChapterBrief {
  arc: number
  chapterIndex: number
  title: string
  mainEvent: string
  /** 本章 sections 所有 slot.skeleton 顺序拼接(段落骨架) */
  skeleton: string
  /** 本章必触发 Canon 事件(C-X 清单) */
  arcSegmentCanonEvents: string[]
  /** 本章 NPC 出场指示(去重,名 + toneHint) */
  npcDirectives: BriefNpcDirective[]
  /** 文风 anchor(逐字片段),来自 selectStyleAnchorsForChapter */
  styleAnchors: RetrievedChunk[]
  /** Layer1 确定性 Canon packet 字符串 */
  canonPacket: string
  /** 门派稳定 ID */
  sectPath: string
}

export function getChapterBrief(
  arc: number,
  chapterIndex: number,
  sectPath = 'qingsong',
): ChapterBrief {
  const chapters = ARC_CHAPTERS[arc]
  if (!chapters) throw new Error(`getChapterBrief: 不存在的 arc=${arc}`)
  const chapter = chapters.find((c) => c.chapterIndex === chapterIndex)
  if (!chapter) {
    throw new Error(`getChapterBrief: Arc${arc} 找不到 c${chapterIndex}`)
  }

  const skeleton = chapter.sections
    .flatMap((s) => s.slots.map((slot) => slot.skeleton))
    .join('\n\n')

  // NPC 去重(同名取首个 toneHint)
  const npcMap = new Map<string, BriefNpcDirective>()
  for (const sec of chapter.sections) {
    for (const npc of sec.npcs) {
      if (!npcMap.has(npc.name)) {
        npcMap.set(npc.name, { name: npc.name, toneHint: npc.toneHint })
      }
    }
  }

  return {
    arc,
    chapterIndex,
    title: chapter.title,
    mainEvent: chapter.mainEvent,
    skeleton,
    arcSegmentCanonEvents: chapter.arcSegmentCanonEvents ?? [],
    npcDirectives: [...npcMap.values()],
    styleAnchors: selectStyleAnchorsForChapter(chapterIndex),
    canonPacket: buildCanonPacket(arc, chapterIndex, sectPath),
    sectPath,
  }
}
