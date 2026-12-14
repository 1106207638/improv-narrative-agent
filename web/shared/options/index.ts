// web/shared/options/index.ts
// 预设选项聚合层:按 arc 分文件,对外接口与 ../options.ts 一致。本仓库只带第一卷。
import { ARC1_OPTIONS } from './arc1'

export const PRESET_OPTIONS: Record<string, string[]> = {
  ...ARC1_OPTIONS,
}

export function isPresetChoice(nodeId: string, choice: string): boolean {
  return (PRESET_OPTIONS[nodeId] ?? []).includes(choice)
}
