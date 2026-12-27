import type {BlockData} from './replace_data'

export interface Replacement {
  mode: 0 | 1
  source: BlockData
  target: BlockData
  global: boolean
  quantity: number
}

export function replacementId(input: string) {
  const value = input.trim().toLowerCase()
  const id = value.includes(':') ? value : `minecraft:${value}`
  return /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) ? id : ''
}

export function replacementProperties(text: string): Record<string, string> | null {
  const entries = new Map<string, string>()
  for (const row of text.split(/\r?\n/)) {
    if (!row.trim()) continue
    const pair = row.trim().match(/^([a-z0-9_.:-]+)\s*=\s*([^\s=,\[\]]+)$/i)
    if (!pair || entries.has(pair[1])) return null
    entries.set(pair[1], pair[2])
  }
  return Object.fromEntries(entries)
}

const details = ({id, properties}: BlockData) => ({id: {name:id}, properties})

export function nativeReplacementRules(id: number, rules: readonly Replacement[]) {
  return rules.map(rule => ({
    schematic_id: id, mode: rule.mode, quantity: rule.quantity, global: rule.global,
    original_id: rule.mode === 0 ? rule.source.id : null,
    replacement_id: rule.mode === 0 ? rule.target.id : null,
    original_details: rule.mode === 1 ? details(rule.source) : null,
    replacement_details: rule.mode === 1 ? details(rule.target) : null,
  }))
}
