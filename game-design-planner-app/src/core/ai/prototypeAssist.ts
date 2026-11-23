import type { Entity, Project } from '../model/types'
import { dialogueRules, placements, questRules, tradeRules } from '../gameplay'
import type { DiffItem } from './proposals'

/**
 * Optional AI help for the playable prototype (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 22). Nothing here
 * runs without the user: the gaps are worked out deterministically, the prompt carries only the fields of those gaps
 * (the AI panel shows it before anything is sent), and every proposed change goes through the usual reviewed,
 * editable, one-undo-step diff — restricted to exactly the targets offered here. Code for an extension point is stored
 * as an unverified suggestion and exported as text that the engine never compiles. Without AI, the deterministic path
 * of the earlier phases is unchanged: nothing in the export reads these modules.
 */

/** A gap the prototype has: a text-only or empty part of a placed thing that a typed rule would make playable. */
export type PrototypeGap = {
  kind: 'questGoal' | 'enemyBehaviour' | 'npcLines' | 'merchantGoods'
  docId: string
  sectionId: string
  /** The entry to change; absent for a gap that is filled by adding entries (NPC lines). */
  entityId?: string
  name: string
  /** What the plan says in words (objectives, notes, description) — sent as data. */
  text: string
  /** The fields the AI may set on that entry; for an added entry, the fields it may fill. */
  fields: string[]
  /** For added entries: values the added entry must have (e.g. the speaker). */
  fixed?: Record<string, string>
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const list = (p: Project, doc: string, section: string): Entity[] => {
  const v = p.documents[doc]?.data[section]
  return Array.isArray(v) ? (v as Entity[]) : []
}
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length)

/** The prototype's gaps a typed rule would fill, worked out from the plan (no AI involved). */
export function prototypeGaps(p: Project): PrototypeGap[] {
  const gaps: PrototypeGap[] = []
  for (const q of questRules(p).rules.filter((r) => !r.completeWhen)) {
    const e = list(p, 'design.story', 'quests').find((x) => String(x.id) === q.quest)
    const objectives = Array.isArray(e?.objectives) ? (e!.objectives as { text?: string }[]).map((o) => str(o.text)).filter(Boolean) : []
    gaps.push({ kind: 'questGoal', docId: 'design.story', sectionId: 'quests', entityId: q.quest, name: q.name, text: [str(e?.description), ...objectives, str(e?.rewards)].filter(Boolean).join(' · '), fields: ['collectItems', 'rewardItems'] })
  }
  const placedEnemies = new Set(placements(p).placements.filter((x) => x.role === 'enemy').map((x) => x.enemy))
  for (const e of list(p, 'design.combat', 'enemies').filter((x) => placedEnemies.has(String(x.id)))) {
    const fields = ['aggression', 'sight', 'giveUp'].filter((f) => empty(e[f]))
    if (fields.length) gaps.push({ kind: 'enemyBehaviour', docId: 'design.combat', sectionId: 'enemies', entityId: String(e.id), name: str(e.name) || String(e.id), text: [str(e.behavior), str(e.pattern)].filter(Boolean).join(' · '), fields })
  }
  const starts = new Set(dialogueRules(p).lines.filter((l) => !l.after).map((l) => l.speaker))
  const characters = list(p, 'design.story', 'characters')
  for (const id of new Set(placements(p).placements.filter((x) => x.role === 'npc' && x.character && !starts.has(x.character)).map((x) => x.character!))) {
    const c = characters.find((x) => String(x.id) === id)
    gaps.push({ kind: 'npcLines', docId: 'design.story', sectionId: 'dialogueLines', name: str(c?.name) || id, text: [str(c?.role), str(c?.voice), str(c?.description)].filter(Boolean).join(' · '), fields: ['name', 'text', 'after', 'option'], fixed: { speaker: id } })
  }
  const trading = new Set(tradeRules(p).rules.merchants.filter((m) => m.sells.length + m.buys.length > 0).map((m) => m.merchant))
  for (const id of new Set(placements(p).placements.filter((x) => x.role === 'merchant' && x.merchant && !trading.has(x.merchant)).map((x) => x.merchant!))) {
    const m = list(p, 'design.trade', 'merchants').find((x) => String(x.id) === id)
    if (m) gaps.push({ kind: 'merchantGoods', docId: 'design.trade', sectionId: 'merchants', entityId: id, name: str(m.name) || id, text: str(m.notes), fields: ['goods', 'buys', 'markup', 'buyback'] })
  }
  return gaps
}

/** The data sent for the prototype task: the gaps and the IDs their values may name — nothing else of the plan. */
export function prototypeContext(p: Project, gaps: PrototypeGap[]): string {
  const ids = (doc: string, section: string) => list(p, doc, section).map((x) => ({ id: String(x.id), name: str(x.name) }))
  return JSON.stringify(
    {
      gaps: gaps.map((g) => ({ kind: g.kind, docId: g.docId, sectionId: g.sectionId, ...(g.entityId ? { entityId: g.entityId } : {}), name: g.name, plan: g.text, fields: g.fields, ...(g.fixed ? { fixed: g.fixed } : {}) })),
      items: ids('design.items', 'items'),
      ...(gaps.some((g) => g.kind === 'npcLines') ? { dialogueLines: list(p, 'design.story', 'dialogueLines').map((l) => ({ id: String(l.id), speaker: str(l.speaker), name: str(l.name) })) } : {}),
    },
    null,
    1,
  )
}

/**
 * Keeps a diff to the offered targets: an item that changes anything else, adds an entry that breaks a fixed value, or
 * sets a field that was not offered becomes an error that cannot be applied, with the reason shown.
 */
export function guardPrototypeDiff(diff: DiffItem[], gaps: PrototypeGap[]): DiffItem[] {
  return diff.map((d) => {
    if (d.error) return d
    const op = d.op
    const refuse = (why: string): DiffItem => ({ ...d, error: `Not offered for this task: ${why}`, clean: undefined })
    if (op.op === 'updateField') {
      const g = gaps.find((x) => x.docId === op.docId && x.sectionId === op.sectionId && x.entityId === op.entityId)
      if (!g) return refuse('this entry has no gap the prototype task is about')
      if (!g.fields.includes(op.field)) return refuse(`the field “${op.field}”`)
      return d
    }
    if (op.op === 'addEntity') {
      const g = gaps.find((x) => !x.entityId && x.docId === op.docId && x.sectionId === op.sectionId && Object.entries(x.fixed ?? {}).every(([k, v]) => op.fields[k] === v))
      if (!g) return refuse('adding entries here')
      const extra = Object.keys(op.fields).filter((k) => !g.fields.includes(k) && !(g.fixed && k in g.fixed))
      if (extra.length) return refuse(`the field${extra.length === 1 ? '' : 's'} ${extra.map((k) => `“${k}”`).join(', ')}`)
      return d
    }
    return refuse(`a ${op.op}`)
  })
}

/** Extension points of the runtime that code may implement (runtime README): what each is for. */
export const EXTENSION_POINTS = [
  { id: 'IPlannerInteractable', what: 'something the player can use with the Interact action (Position, Prompt, CanInteract, Interact)' },
  { id: 'IPlannerDamageFormula', what: 'a damage formula (float Damage(attack, armor, resist, crit))' },
  { id: 'IPlannerService', what: 'a runtime module with an Id, DependsOn, Initialize(PlannerRuntime) and Shutdown()' },
  { id: 'PlannerDialogueLineShown handler', what: 'a MonoBehaviour that subscribes to PlannerDialogueLineShown on the runtime’s event bus (animation, voice)' },
] as const
export const EXTENSION_POINT_IDS = EXTENSION_POINTS.map((x) => x.id)
export const CODE_STATUSES = ['Unverified', 'Reviewed', 'Compiled and tested'] as const
export const CODE_DOC = 'technical.ai'
export const CODE_SECTION = 'codeSuggestions'

/** APIs a suggestion must not use: it would act outside the game (files, processes, network, native or loaded code). */
const DANGERS: [RegExp, string][] = [
  [/\bSystem\.Diagnostics\.Process\b|\bProcess\.Start\b/, 'starts processes'],
  [/\bFile\.(Delete|WriteAll|Move|Replace)|\bDirectory\.(Delete|Move)\b|\bFileUtil\.Delete/, 'deletes or writes files'],
  [/\bHttpClient\b|\bWebClient\b|\bUnityWebRequest\b|\bSocket\b|\bTcpClient\b/, 'uses the network'],
  [/\bDllImport\b|\bextern\s+static\b|\bunsafe\b/, 'calls native code'],
  [/\bAssembly\.Load|\bActivator\.CreateInstance\b|\bAppDomain\b/, 'loads code at run time'],
  [/\bRegistry\b|\bEnvironment\.Exit\b|\bApplication\.Quit\b/, 'reaches outside the game'],
  [/\bPlayerPrefs\.DeleteAll\b|\bEditorPrefs\b/, 'clears settings'],
]

export function codeDangers(code: string): string[] {
  return DANGERS.filter(([re]) => re.test(code)).map(([, why]) => why)
}

/** A code-suggestion diff: only added suggestions, never anything that is dangerous, and always stored as Unverified. */
export function guardCodeDiff(diff: DiffItem[]): DiffItem[] {
  return diff.map((d) => {
    if (d.error) return d
    const op = d.op
    if (op.op !== 'addEntity' || op.docId !== CODE_DOC || op.sectionId !== CODE_SECTION) return { ...d, error: 'Not offered for this task: only a new code suggestion', clean: undefined }
    const clean = { ...(d.clean ?? {}) }
    const code = typeof clean.code === 'string' ? clean.code : ''
    if (!code.trim()) return { ...d, error: 'The suggestion has no code', clean: undefined }
    const dangers = codeDangers(code)
    if (dangers.length) return { ...d, error: `Blocked: the code ${dangers.join(', ')}`, clean: undefined }
    // Stored as Unverified whatever the AI says: on the operation itself, which applying rebuilds from.
    clean.status = 'Unverified'
    return { ...d, op: { ...op, fields: { ...op.fields, status: 'Unverified' } }, clean, after: clean }
  })
}

/** The data sent for the code task: the chosen extension point and the plan's names around it — no other plan data. */
export function codeContext(extensionPoint: string): string {
  const ep = EXTENSION_POINTS.find((x) => x.id === extensionPoint)
  return JSON.stringify({ extensionPoint: ep?.id ?? extensionPoint, what: ep?.what ?? '', namespace: 'HoHPlanner.Runtime', unity: '2022.3 or later' }, null, 1)
}
