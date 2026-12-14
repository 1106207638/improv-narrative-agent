/**
 * 文风 anchor 语料聚合
 *
 * 本仓库只带第一卷。各 Arc 提炼后产出 `./arc{N}.ts`,导出 `STYLE_ARC{N}: RetrievedChunk[]`,在此聚合。
 * 消费者:RAG 向量检索可用时,将 ALL_STYLE_ANCHORS 灌入向量库;
 *         检索时按 spoilerLevel(= 该 chunk 所属章 chapterIndex)过滤,防跨章剧透。
 */
import type { RetrievedChunk } from '../../prompt-a/types'
import { STYLE_ARC1 } from './arc1'

export const ALL_STYLE_ANCHORS: RetrievedChunk[] = [
  ...STYLE_ARC1,
]
