/**
 * 文风 anchor 静态注入兜底
 *
 * 背景:`ALL_STYLE_ANCHORS`(从原文提炼的 ~118 条逐字文风片段)原设计走 Layer 2 RAG 路径
 * (向量库),但运行时向量检索尚不可用(`runtimeRagRetrieve` 返 [])
 * → 文风 anchor 进不了 system prompt。本模块是兜底:按当前章**静态**选取文风 anchor,
 * 经 ragRetrieve 入口喂进 system「散文参考」段(复用现有的 RAG 片段拼装,不改 system prompt 结构)。
 *
 * ⚠️ 职责边界:本注入只管「文风(写得像不像)」= Layer 2 软材料;
 *   「一致性(不穿帮)」由 Layer 1 Canon Packet 承担,两者正交。
 *
 * 防跨章剧透:只选 chapter <= 当前章的 anchor(等价向量检索的 spoilerLevel 过滤)。
 * 提炼时已保证 anchor 不含当前章揭名句,故无需额外揭名过滤。
 */
import { ALL_STYLE_ANCHORS } from '../content/style-anchors'
import type { RetrievedChunk } from './types'

/**
 * 按当前章选文风 anchor:同章全取 + 更早章每章抽样(防跨章剧透 + 控 token)。
 * @param chapterIndex 当前章号(1-based 全局章号)
 * @param opts.earlierPerChapter 每个更早章最多取几条(默认 1)
 * @param opts.maxTotal 总条数上限(默认 6,控 token)
 */
export function selectStyleAnchorsForChapter(
  chapterIndex: number,
  opts?: { earlierPerChapter?: number; maxTotal?: number },
): RetrievedChunk[] {
  const earlierPerChapter = opts?.earlierPerChapter ?? 1
  const maxTotal = opts?.maxTotal ?? 6
  // 同章全取(当前章文风最相关)
  const sameChapter = ALL_STYLE_ANCHORS.filter((a) => a.chapter === chapterIndex)
  // 更早章:每章抽样最多 earlierPerChapter 条(文风延续性,不喂未来章 = 防剧透)
  const earlierByCh = new Map<number, RetrievedChunk[]>()
  for (const a of ALL_STYLE_ANCHORS) {
    if (a.chapter < chapterIndex) {
      const arr = earlierByCh.get(a.chapter) ?? []
      if (arr.length < earlierPerChapter) {
        arr.push(a)
        earlierByCh.set(a.chapter, arr)
      }
    }
  }
  const earlier = [...earlierByCh.values()].flat()
  // 同章在前(优先级最高),更早章补足;总量截到 maxTotal
  return [...sameChapter, ...earlier].slice(0, maxTotal)
}
