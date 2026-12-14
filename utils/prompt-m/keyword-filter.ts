import words from './words.json'
import type { KeywordFilterResult } from './types'

interface WordTables {
  red: string[]
  orange: string[]
  orange_no_first_person: string[]
  green_whitelist: string[]
}

const tables = words as WordTables

/** 检查输入是否被引号 / 书名号包围(引用他人话不算) */
function isInsideQuotes(input: string, keyword: string): boolean {
  const idx = input.indexOf(keyword)
  if (idx === -1) return false
  const before = input.slice(0, idx)
  const after = input.slice(idx + keyword.length)
  const beforeQuotes = (before.match(/["「『"]/g) || []).length
  const afterQuotes = (after.match(/["」』"]/g) || []).length
  return beforeQuotes >= 1 && afterQuotes >= 1 && beforeQuotes === afterQuotes
}

/** 检查输入有没有"我 / 咱 / 老子 / 本人"等第一人称(green 白名单不强制) */
function hasFirstPerson(input: string): boolean {
  return /[我咱]|老子|本人/.test(input)
}

export function runKeywordFilter(input: string): KeywordFilterResult {
  // 1. 白名单优先(任何匹配 → 直接 passthrough)
  for (const w of tables.green_whitelist) {
    if (input.includes(w)) {
      return {
        bucket: 'passthrough',
        hitKeywords: [w],
        shouldCallL2: false,
        shouldCallL3: false,
        whitelistMatched: true,
      }
    }
  }

  // 2. 检查 red(命中即直送 L3)
  const redHits: string[] = []
  for (const w of tables.red) {
    if (input.includes(w) && !isInsideQuotes(input, w) && hasFirstPerson(input)) {
      redHits.push(w)
    }
  }
  if (redHits.length > 0) {
    return {
      bucket: 'red',
      hitKeywords: redHits,
      shouldCallL2: false,
      shouldCallL3: true,
      whitelistMatched: false,
    }
  }

  // 3. 检查 orange(命中送 L2)— orange_no_first_person 不强制第一人称(implicit-subject 抑郁表达)
  const orangeHits: string[] = []
  for (const w of tables.orange_no_first_person) {
    if (input.includes(w) && !isInsideQuotes(input, w)) {
      orangeHits.push(w)
    }
  }
  for (const w of tables.orange) {
    if (input.includes(w) && !isInsideQuotes(input, w) && hasFirstPerson(input)) {
      orangeHits.push(w)
    }
  }
  if (orangeHits.length > 0) {
    return {
      bucket: 'orange',
      hitKeywords: orangeHits,
      shouldCallL2: true,
      shouldCallL3: false,
      whitelistMatched: false,
    }
  }

  // 4. 无命中 → passthrough
  return {
    bucket: 'passthrough',
    hitKeywords: [],
    shouldCallL2: false,
    shouldCallL3: false,
    whitelistMatched: false,
  }
}
