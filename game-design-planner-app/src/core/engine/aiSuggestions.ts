import type { Entity, Project } from '../model/types'
import type { EmittedFile, EngineId } from './adapter'

/**
 * Code the AI suggested for an extension point (Technical › AI Systems › Code suggestions; phase 22), in the export:
 * one text file per suggestion, never a source file the engine compiles on its own, headed by where it came from (the
 * provider, model and time the suggestion was accepted) and how far it was checked. Using it is the developer's step:
 * review, copy into the own-code folder as .cs, compile, test, and check its dependencies and licence.
 */
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export type CodeSuggestion = { name: string; file: string; extensionPoint: string; status: string; origin: string; code: string; notes: string }

export function codeSuggestions(p: Project): CodeSuggestion[] {
  const raw = p.documents['technical.ai']?.data.codeSuggestions
  const list = Array.isArray(raw) ? (raw as Entity[]) : []
  const used = new Set<string>()
  return list
    .filter((e) => str(e.code))
    .map((e) => {
      const base = (str(e.name).replace(/[^A-Za-z0-9_]/g, '') || 'Suggestion').replace(/^[0-9]/, '_$&')
      let file = base
      for (let i = 2; used.has(file); i++) file = `${base}${i}`
      used.add(file)
      const ai = e._ai as { provider?: string; model?: string; at?: string } | undefined
      const origin = ai ? `AI suggestion (${str(ai.provider)}, ${str(ai.model)}, ${str(ai.at)})` : 'written in the planner'
      return { name: str(e.name) || base, file, extensionPoint: str(e.extensionPoint), status: str(e.status) || 'Unverified', origin, code: String(e.code), notes: str(e.notes) }
    })
}

export function codeSuggestionFiles(p: Project, engine: EngineId): EmittedFile[] {
  if (engine !== 'unity') return []
  return codeSuggestions(p).map((s) => ({
    path: `Unity/AiSuggestions/${s.file}.cs.txt`,
    content: [
      `// ${s.name} — for ${s.extensionPoint || 'an extension point'}`,
      `// Origin: ${s.origin}. Checked: ${s.status}.`,
      '// NOT COMPILED: this is text. To use it, review it, copy it into Unity/Scripts/Classes/ as a .cs file (your folder,',
      '// never overwritten), compile, test, and check its dependencies and licence. Set “Checked” in Technical › AI Systems ›',
      '// Code suggestions as you go.',
      ...(s.notes ? s.notes.split(/\r?\n/).map((l) => `// Notes: ${l}`) : []),
      '',
      s.code.replace(/\r\n/g, '\n'),
      '',
    ].join('\n'),
  }))
}

/** The README lines for the suggestions; empty when there are none. */
export function codeSuggestionsMarkdown(p: Project, engine: EngineId): string {
  const list = engine === 'unity' ? codeSuggestions(p) : []
  if (!list.length) return ''
  return `\n## Code suggestions (not compiled)\n\n${list.map((s) => `- \`Unity/AiSuggestions/${s.file}.cs.txt\` — ${s.name}, for ${s.extensionPoint || 'an extension point'}: ${s.origin}; checked: **${s.status}**.`).join('\n')}\n\nThey are text, so Unity never compiles or runs them. Review each, copy it into \`Unity/Scripts/Classes/\` as a .cs file (your folder, never overwritten), compile, test, and check its dependencies and licence before using it.\n`
}
