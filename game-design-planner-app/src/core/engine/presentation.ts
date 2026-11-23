import type { Entity, Project } from '../model/types'
import type { EngineId } from './adapter'
import type { EngineIR, EngineIssue } from './ir'
import type { PrototypeReport } from './capabilities'

/**
 * The asset and presentation pipeline (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 21), read from the plan:
 * where the assets come from and under which licence (Art & Audio › Asset Pipeline › Assets), which packages the
 * chosen prototype needs, and — for UI, audio, localization and accessibility — what is bound and works now, apart from
 * the final quality that stays to be made. Nothing is guessed: what the plan does not say is said to be missing.
 */
export const ASSETS_DOC = 'artAudio.assets'
/** Statuses that mean the asset is (about to be) in the game, so its source and licence must be known. */
const SHIPPING = new Set(['Approved', 'Integrated'])

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const list = (p: Project, doc: string, section: string): Entity[] => {
  const v = p.documents[doc]?.data[section]
  return Array.isArray(v) ? (v as Entity[]) : []
}
const form = (p: Project, doc: string, section: string): Record<string, unknown> => {
  const v = p.documents[doc]?.data[section]
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

export type AssetCredit = { asset: string; name: string; type: string; owner: string; status: string; license: string; link: string }

/** The plan's asset list with source and licence; an approved or integrated asset without a licence is a warning. */
export function assetCredits(p: Project): { credits: AssetCredit[]; issues: EngineIssue[] } {
  const issues: EngineIssue[] = []
  const credits = list(p, ASSETS_DOC, 'assets').map((a) => ({ asset: String(a.id), name: str(a.name) || String(a.id), type: str(a.type), owner: str(a.owner), status: str(a.status), license: str(a.license), link: str(a.link) }))
  for (const c of credits)
    if (SHIPPING.has(c.status) && !c.license)
      issues.push({ level: 'warning', code: 'asset.noLicense', message: `Asset “${c.name}” is ${c.status.toLowerCase()} but has no licence or source (Art & Audio › Asset Pipeline › Assets); a shipped asset needs one.`, where: { doc: ASSETS_DOC, section: 'assets', id: c.asset, field: 'license' } })
  return { credits, issues }
}

/** CREDITS.md for the export: one row per planned asset; empty when the plan lists none. */
export function creditsMarkdown(credits: AssetCredit[], project: string): string {
  if (!credits.length) return ''
  const cell = (s: string) => (s || '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  return [
    `# ${project || 'Project'} — asset credits`,
    '',
    'From the plan (Art & Audio › Asset Pipeline › Assets). Generated: change the plan, not this file.',
    '',
    '| Asset | Type | Status | Owner | Licence / source | Link |',
    '|---|---|---|---|---|---|',
    ...credits.map((c) => `| ${cell(c.name)} | ${cell(c.type)} | ${cell(c.status)} | ${cell(c.owner)} | ${c.license ? cell(c.license) : SHIPPING.has(c.status) ? '**missing**' : '—'} | ${cell(c.link)} |`),
    '',
  ].join('\n')
}

/** Unity packages the chosen prototype needs (name, lowest version, why); Unity 2022.3 LTS or later. */
export function unityPackages(report: PrototypeReport): { name: string; version: string; why: string }[] {
  if (!report.wanted) return []
  const chosen = new Set(report.profile.systems)
  return [
    { name: 'com.handsofhubris.planner-bridge', version: '(this repository)', why: 'imports the export, builds the prototype scene' },
    { name: 'com.handsofhubris.planner-runtime', version: '(the version in hoh-engine.json)', why: 'the gameplay modules' },
    ...(chosen.has('movement') ? [{ name: 'com.unity.inputsystem', version: '1.7.0', why: 'the planned controls (Active Input Handling: Both or Input System)' }] : []),
    ...(report.profile.renderPipeline === 'URP' ? [{ name: 'com.unity.render-pipelines.universal', version: '14.0.0', why: 'the planned render pipeline; the stand-in materials are URP Lit' }] : []),
    ...(chosen.has('combat') ? [{ name: 'com.unity.modules.ai', version: 'built in', why: 'the enemies’ navigation mesh (without it they walk straight)' }] : []),
    { name: 'com.unity.test-framework', version: '1.1.33', why: 'the generated EditMode and PlayMode tests' },
  ]
}

export type Presentation = { area: string; bound: string; finalWork: string }

/** For UI, audio, localization and accessibility: what works now, and what is still the final quality to make. */
export function presentation(p: Project, ir: EngineIR, report: PrototypeReport, engine: EngineId): Presentation[] {
  if (!report.wanted || engine !== 'unity') return []
  const out: Presentation[] = []
  const screens = ir.ui.screens
  const hud = screens.find((s) => s.kind === 'HUD')
  out.push({
    area: 'UI',
    bound: screens.length ? `${screens.length} planned screen${screens.length === 1 ? '' : 's'} as UXML (UI Toolkit) with the planned flow${hud ? `; the HUD shows the inventory, item counters, the quest tracker and health where the plan binds them` : ''}.` : 'No planned screens; the prototype shows only its built-in labels and panels.',
    finalWork: 'Layout, style sheets, fonts, art and animation of the screens: the UXML is a functional wireframe of the plan.',
  })
  const sounds = ir.audio.events.length
  out.push({
    area: 'Audio',
    bound: sounds ? `${sounds} planned sound${sounds === 1 ? '' : 's'} as PlannerAudioEvent assets (volume, pitch, loop, spatial).` : 'No planned sounds.',
    finalWork: 'The audio clips (assigned in Unity; until then silent) and playing them from gameplay events: the prototype plays no sound yet.',
  })
  const a11y = form(p, 'design.ui', 'accessibility')
  const languages = Array.isArray(a11y.languages) ? (a11y.languages as unknown[]).map(String).filter(Boolean) : []
  out.push({
    area: 'Localization',
    bound: `${ir.strings.length} localized text${ir.strings.length === 1 ? '' : 's'} by key (Localization/strings.csv) and the pseudo-locale for testing.`,
    finalWork: languages.length > 1 ? `Translations into ${languages.slice(1).join(', ')} (the plan lists ${languages.join(', ')}); the prototype's own labels and panels are English only.` : 'Translations; the prototype’s own labels and panels are English only.',
  })
  const wanted = [
    ...(a11y.textScaleMin || a11y.textScaleMax ? [`text scale ${a11y.textScaleMin ?? 100}–${a11y.textScaleMax ?? 100} %`] : []),
    ...(Array.isArray(a11y.colorblind) && a11y.colorblind.length ? [`colour-blind modes (${(a11y.colorblind as unknown[]).join(', ')})`] : []),
    ...(a11y.subtitles ? ['subtitles'] : []),
    ...(a11y.reduceMotion ? ['reduce motion'] : []),
  ]
  out.push({
    area: 'Accessibility',
    bound: 'Controls are rebindable in the generated input asset; nothing else is run.',
    finalWork: wanted.length ? `The planned ${wanted.join(', ')}: not run by the prototype.` : 'The plan names no accessibility options yet (UI / UX › Accessibility and localization).',
  })
  return out
}

/** The pipeline sections of the export README: packages, assets and licences, presentation. */
export function pipelineMarkdown(p: Project, ir: EngineIR, report: PrototypeReport, engine: EngineId, credits: AssetCredit[]): string {
  if (!report.wanted || engine !== 'unity') return ''
  const parts: string[] = []
  const pk = unityPackages(report)
  parts.push(`**Packages** (Unity 2022.3 LTS or later; verified on Unity 6) — the bridge's Validate checks them:\n\n${pk.map((x) => `- \`${x.name}\` ${x.version} — ${x.why}`).join('\n')}`)
  const unlicensed = credits.filter((c) => SHIPPING.has(c.status) && !c.license).length
  parts.push(
    credits.length
      ? `**Assets and licences:** ${credits.length} planned asset${credits.length === 1 ? '' : 's'} in \`CREDITS.md\`${unlicensed ? `; ${unlicensed} approved or integrated without a licence or source` : ''}. A record's art is matched by the path the plan names or the asset assigned in Unity; the bridge's report says per record whether it is real, still a placeholder, missing or of the wrong type.`
      : '**Assets and licences:** the plan lists no assets (Art & Audio › Asset Pipeline › Assets), so their sources and licences are not recorded. A record’s art is matched by the path the plan names or the asset assigned in Unity; the bridge’s report says per record whether it is real, still a placeholder, missing or of the wrong type.',
  )
  const pres = presentation(p, ir, report, engine)
  if (pres.length) parts.push(`**Presentation: what works now, and the final quality still to make**\n\n| Area | Works now | Still to make |\n|---|---|---|\n${pres.map((x) => `| ${x.area} | ${x.bound} | ${x.finalWork} |`).join('\n')}`)
  return `\n## Pipeline, assets and presentation\n\n${parts.join('\n\n')}\n`
}
