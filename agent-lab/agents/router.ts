import type { BeatType, ExpertRole } from './types'

/**
 * beat 类型 → 专家角色。当前为同名映射;独立成函数是路由策略的扩展点
 * (未来若"对话+动作合并派给戏剧专家",只改这里)。未知类型防御兜底到通用的描写专家。
 */
export function routeBeat(type: BeatType): ExpertRole {
  switch (type) {
    case 'dialogue':
      return 'dialogue'
    case 'action':
      return 'action'
    case 'description':
      return 'description'
    default:
      return 'description'
  }
}
