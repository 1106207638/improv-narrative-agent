import { ARC1_CHAPTERS, type Chapter } from '../../utils/content'
import { buildCanonPacket } from '../../utils/rag/canon-packet'
import { selectStyleAnchorsForChapter } from '../../utils/prompt-a/style-inject'
import type { RetrievedChunk } from '../../utils/prompt-a/types'

const ARC_CHAPTERS: Record<number, Chapter[]> = {
  1: ARC1_CHAPTERS, // 本仓库只带第一卷
}

export interface ImprovBrief {
  arc: number
  chapterIndex: number
  nodeId: string
  sectPath: string
  precedingNarration: string
  nodeSkeleton: string
  arcSegmentCanonEvents: string[]
  playerChoice: string
  canonPacket: string
  styleAnchors: RetrievedChunk[]
  rejoinHint: string
  chapterTitle: string
}

export function buildImprovBrief(p: {
  arc: number
  chapterIndex: number
  nodeId: string
  playerChoice: string
  sectPath?: string
}): ImprovBrief {
  const sectPath = p.sectPath ?? 'qingsong'
  const chapters = ARC_CHAPTERS[p.arc]
  if (!chapters) throw new Error(`buildImprovBrief: 不存在的 arc=${p.arc}`)
  const chapter = chapters.find((c) => c.chapterIndex === p.chapterIndex)
  if (!chapter) throw new Error(`buildImprovBrief: Arc${p.arc} 找不到 c${p.chapterIndex}`)

  const flat = chapter.sections.flatMap((s) => s.slots)
  const idx = flat.findIndex((s) => s.id === p.nodeId)
  if (idx < 0) throw new Error(`buildImprovBrief: c${p.chapterIndex} 找不到 nodeId=${p.nodeId}`)

  const precedingNarration = flat.slice(0, idx).map((s) => s.skeleton).join('\n\n')
  const rejoinHint = flat[idx + 1]?.skeleton ?? ''

  return {
    arc: p.arc,
    chapterIndex: p.chapterIndex,
    nodeId: p.nodeId,
    sectPath,
    precedingNarration,
    nodeSkeleton: flat[idx].skeleton,
    arcSegmentCanonEvents: chapter.arcSegmentCanonEvents ?? [],
    playerChoice: p.playerChoice,
    // 即兴链用裁剪版事实包(当前章 newFacts 不进),防同章未读事件被即兴当已发生
    canonPacket: buildCanonPacket(p.arc, p.chapterIndex, sectPath, { excludeCurrentChapterFacts: true }),
    styleAnchors: selectStyleAnchorsForChapter(p.chapterIndex),
    rejoinHint,
    chapterTitle: chapter.title,
  }
}
