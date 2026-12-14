/**
 * 内容总 barrel — 汇总各 Arc 章节集合 + 派系入门章 + 类型。
 * 本仓库只带第一卷(Arc 1,c1-c5)。后续四卷属于原作品,不随仓库公开。
 */
export type {
  Chapter,
  ChapterSection,
  SkeletonSlot,
  NpcDirective,
} from './types'

export { ARC1_CHAPTERS } from './arc1'
// 线性通读不走 5 派分支:门派入门章(sects)不随本仓库提供,总 barrel 不导出 sects。
