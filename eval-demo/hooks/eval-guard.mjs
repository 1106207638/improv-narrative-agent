#!/usr/bin/env node
// eval-demo/hooks/eval-guard.mjs
//
// 项目级 Agent Eval 触发守卫(即兴生成专用)。设计:不自动烧钱跑,只在对的时机提醒。
//   - PostToolUse(Edit|Write):改了「影响即兴生成质量」的文件 → 静默登记到 .eval-pending
//   - Stop(会话收尾):若有 .eval-pending → 提醒跑一轮 --live 评测
// 纯 node 内置模块,无第三方依赖;由 .claude/settings.json 的 hook 调用。
//
// 为什么是「提醒」不是「自动跑」:即兴一轮真生成要烧 API、耗几分钟,迭代中每次编辑都自动跑
// 既慢又费钱。登记+收尾提醒 = 你不用记着跑,又不被偷烧钱。跑通后 run.mts 自动清标记。

import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..') // 仓库根
const MARKER = join(HERE, '..', '.eval-pending') // eval-demo/.eval-pending

// 「改了就该重评」的文件 = 被测系统(即兴生成),不含 eval 框架自身
const WATCH = [
  /agent-lab[\\/]improv[\\/]/i, // 引擎 / brief / 工具 / system prompt
  /agent-lab[\\/]eval[\\/](gate|judge)/i, // 终检 / 判官
  /utils[\\/]rag[\\/]canon-(packet|checker)/i, // canon 事实 / 真名检查
  /utils[\\/]prompt-a[\\/]/i, // 风格注入(影响语气)
  /utils[\\/]content[\\/]/i, // 章节设定、骨架、文风锚点
  /utils[\\/]prompt-m[\\/]/i, // 风险词库、未成年识别
  /web[\\/]server[\\/]risk\.ts/i, // 风险三层
  /web[\\/]shared[\\/]options([\\/]|\.ts$)/i, // 预设选项
]

let evt = {}
try {
  evt = JSON.parse(readFileSync(0, 'utf8'))
} catch {
  process.exit(0) // 读不到/非 JSON,静默退出
}
const event = evt.hook_event_name || ''

if (event === 'PostToolUse') {
  const fp = evt.tool_input?.file_path || ''
  if (fp && WATCH.some((re) => re.test(fp))) {
    // 统一正斜杠再剥项目根(ROOT 是反斜杠、fp 可能正斜杠,不归一会剥不掉 → 存成全路径)
    const rootFwd = ROOT.replace(/\\/g, '/')
    const rel = fp.replace(/\\/g, '/').replace(rootFwd, '').replace(/^\/+/, '')
    const prev = existsSync(MARKER) ? readFileSync(MARKER, 'utf8') : ''
    if (!prev.split('\n').includes(rel)) appendFileSync(MARKER, rel + '\n')
  }
  process.exit(0) // 登记是静默的,不打断你
}

if (event === 'Stop') {
  if (existsSync(MARKER)) {
    const files = readFileSync(MARKER, 'utf8').trim().split('\n').filter(Boolean)
    const shown = files.slice(0, 4).join('、') + (files.length > 4 ? ` 等 ${files.length} 个` : '')
    const reminder = [
      `⚠️ Agent Eval 待跑:本会话改动了即兴生成相关文件(${shown})。`,
      `这些改动可能影响生成质量——建议对真实生成跑一轮评测再收工:`,
      `  npx tsx --env-file=agent-lab/.env eval-demo/run.mts --live`,
      `(跑通后自动清除本提醒;确实无需评测可删 eval-demo/.eval-pending)`,
    ].join('\n')
    // systemMessage:收尾时显示给用户的非阻断提醒(不强制继续、不打断流程)
    process.stdout.write(JSON.stringify({ systemMessage: reminder }))
  }
  process.exit(0)
}

process.exit(0)
