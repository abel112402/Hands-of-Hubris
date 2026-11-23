import type { Project, Entity } from '../model/types'
import { prototypeProfile } from './capabilities'
import { BUDGET_DOC, budgetProbe } from './irPolish'

/**
 * The support profile of a playable Unity prototype (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 24): what the
 * “almost done base” of chapter 4 is stated for — the profile choices, the Unity versions and what each is checked
 * with, the package versions, what modules need beyond them — and the known issues that remain. The Unity gate checks
 * an editor's installed packages against it; the export README, the gate report and the planner show it.
 */
export type EditorLine = '2022' | '6000'
export type PackageNeed = { name: string; label: string; min: Record<EditorLine, string>; why: string }

export const SUPPORT_PROFILE = {
  id: 'unity-3d-urp-third-person-windows',
  label: 'Unity · 3D · URP · third-person · Windows standalone',
  choices: { dimension: '3D', perspective: 'Third-person', renderPipeline: 'URP', platform: 'Windows' },
  editors: [
    { line: '2022' as EditorLine, label: '2022.3 LTS', min: '2022.3', role: 'floor' as const, checks: 'import, compile, validate, EditMode tests' },
    {
      line: '6000' as EditorLine,
      label: 'Unity 6',
      min: '6000.0',
      role: 'reference' as const,
      checks: 'everything: the prototype scene, EditMode and PlayMode tests, a Windows player, its self-test and quality check (frame time, memory, input, HUD, earlier saves), re-import, real art, a changed value',
    },
  ],
  packages: [
    { name: 'com.unity.render-pipelines.universal', label: 'URP', min: { '2022': '14.0.0', '6000': '17.0.0' }, why: 'the prototype scene, its light and placeholder materials' },
    { name: 'com.unity.inputsystem', label: 'Input System', min: { '2022': '1.7.0', '6000': '1.7.0' }, why: 'the player reads the plan’s .inputactions' },
    { name: 'com.unity.test-framework', label: 'Test Framework', min: { '2022': '1.1.0', '6000': '1.1.0' }, why: 'the generated tests and the test results in the report' },
    { name: 'com.unity.nuget.newtonsoft-json', label: 'Newtonsoft Json', min: { '2022': '3.2.1', '6000': '3.2.1' }, why: 'the bridge reads the export' },
  ] satisfies PackageNeed[],
  /** What chosen modules need beyond the packages; none needs a newer Unity or another pipeline yet. */
  modules: [
    { system: 'combat', need: 'Unity’s AI module (com.unity.modules.ai, built in on both versions) for the navigation mesh; without it enemies walk straight at the player and the build says so.' },
    { system: 'movement', need: 'Active Input Handling “Input System Package” or “Both” (Project Settings › Player).' },
  ],
  /** What moving outside the profile means. */
  migration: [
    'Another render pipeline (Built-in, HDRP) is not a profile yet: the planner reports it as unsupported; the runtime itself does not depend on URP, only the scene builder’s materials do.',
    'macOS and Linux players are built from the same scene but not run by the gate: treat them as unverified.',
    'A module that needs Unity 6 or another pipeline will get its own profile with a migration note here; Unity 6-only API is used only behind version defines, so 2022.3 keeps compiling.',
  ],
} as const

/**
 * Known issues of the profile: what is not done or not checked, and open bugs. Kept honest: an item goes when the
 * gate checks it or it is fixed.
 */
export const KNOWN_ISSUES: { kind: 'limit' | 'bug'; text: string }[] = [
  { kind: 'limit', text: 'Frame time and memory are measured on the gate machine (the reference editor’s Windows player in a 1280×720 window, vertical sync off), not on low-end hardware of the target platform.' },
  { kind: 'limit', text: 'The automatic tests drive the game from code (moving the player, interacting, saving); real key presses, feel and readability are checked only in the manual playtest.' },
  { kind: 'limit', text: 'The crafting, dialogue and trade panels are plain IMGUI: they need a mouse and are not gamepad navigable; a gamepad works only where the plan’s controls name gamepad buttons.' },
  { kind: 'limit', text: 'Unity 2022.3 LTS is checked by importing, compiling and EditMode tests only; PlayMode tests and players run on Unity 6.' },
  { kind: 'limit', text: 'Save compatibility is checked against saves of earlier builds of the same save version on the gate machine; a new save version needs the game’s own migration (PlannerSave.AddMigration).' },
  { kind: 'limit', text: 'Settlement and building are not supported; a plan that chooses them is not playable.' },
  { kind: 'bug', text: 'Two planner UI tests (v3CompanionUi, locationUi) can time out when the whole suite runs on a busy machine; they pass on their own.' },
]

/** Whether a plan's prototype is the supported profile, and how it differs. */
export function profileFit(p: Project): { fits: boolean; differences: string[] } {
  const chosen = prototypeProfile(p)
  const differences = (Object.keys(SUPPORT_PROFILE.choices) as (keyof typeof SUPPORT_PROFILE.choices)[]).flatMap((k) =>
    chosen[k] === SUPPORT_PROFILE.choices[k] ? [] : [`${k}: ${chosen[k] ?? 'not chosen'} (the profile is ${SUPPORT_PROFILE.choices[k]})`],
  )
  return { fits: differences.length === 0, differences }
}

/** Compares dotted versions (“17.0.4”, “1.1.33”); a suffix after the numbers (“-pre.1”, “ (local)”) is ignored. */
export function versionAtLeast(have: string, min: string): boolean {
  const n = (v: string) => (/^\d+(\.\d+)*/.exec(v.trim())?.[0] ?? '0').split('.').map(Number)
  const a = n(have)
  const b = n(min)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d > 0
  }
  return true
}

export type PackageCheck = { name: string; label: string; need: string; have?: string; ok: boolean }

/** The profile's packages for an editor (by its version, e.g. 6000.0.40f1) against the installed ones. */
export function checkPackages(editorVersion: string, installed: Record<string, string>): { line?: EditorLine; editorOk: boolean; packages: PackageCheck[] } {
  const line: EditorLine | undefined = editorVersion.startsWith('6000') ? '6000' : editorVersion.startsWith('2022.3') ? '2022' : undefined
  if (!line) return { editorOk: false, packages: [] }
  const editor = SUPPORT_PROFILE.editors.find((e) => e.line === line)!
  return {
    line,
    editorOk: versionAtLeast(editorVersion, editor.min),
    packages: SUPPORT_PROFILE.packages.map((pk) => {
      const have = installed[pk.name]
      return { name: pk.name, label: pk.label, need: `≥ ${pk.min[line]}`, ...(have && { have }), ok: !!have && versionAtLeast(have, pk.min[line]) }
    }),
  }
}

/**
 * The plan's frame time (ms) and memory (MB) budgets for a platform: budgets of that platform (or of no platform) whose
 * metric the player measures itself. Their targets are what the built player is measured against.
 */
export function playerBudgets(p: Project, platform: string): { frameMs?: number; memoryMb?: number; used: string[] } {
  const list = p.documents[BUDGET_DOC]?.data.budgets
  const rows = (Array.isArray(list) ? (list as Entity[]) : []).filter((b) => typeof b.target === 'number' && Number.isFinite(b.target) && b.target > 0)
  const mine = rows.filter((b) => !String(b.platform ?? '').trim() || String(b.platform).trim().toLowerCase() === platform.toLowerCase())
  const out: { frameMs?: number; memoryMb?: number; used: string[] } = { used: [] }
  for (const b of mine) {
    const unit = String(b.unit ?? '').trim()
    const probe = budgetProbe(String(b.metric ?? ''), unit, String(b.name ?? ''))
    const target = b.target as number
    if (probe === 'frameTime' && out.frameMs === undefined) {
      // A budget in fps is a frame time of 1000 / fps.
      out.frameMs = /fps/i.test(`${unit} ${b.metric ?? ''}`) ? 1000 / target : target
      out.used.push(`${b.name}: ${target} ${unit}`)
    } else if (probe === 'memory' && out.memoryMb === undefined) {
      const u = unit.toLowerCase()
      out.memoryMb = /^gi?b$/.test(u) ? target * 1024 : /^ki?b$/.test(u) ? target / 1024 : target
      out.used.push(`${b.name}: ${target} ${unit}`)
    }
  }
  return out
}

/**
 * The “almost done base” of chapter 4, as checks of the gate: each criterion and the steps that show it, in the
 * reference editor (Unity 6) or the floor (2022.3 LTS).
 */
export const ALMOST_DONE: { id: string; text: string; reference: string[]; floor: string[] }[] = [
  { id: 'works', text: 'The chosen systems and contents really work.', reference: ['playmode', 'coverage', 'selftest', 'readiness'], floor: [] },
  { id: 'visible', text: 'Missing assets and custom logic are visible.', reference: ['art'], floor: ['validate'] },
  { id: 'runs', text: 'The prototype runs in the editor and in a targeted test build.', reference: ['scene', 'playmode', 'player', 'selftest'], floor: [] },
  { id: 'quality', text: 'The test build meets the plan’s budgets; its input and UI work; saves of earlier builds load.', reference: ['quality'], floor: [] },
  { id: 'reliable', text: 'Re-import, saving and the automated tests are reliable.', reference: ['reimport', 'change', 'saveload', 'editmode', 'playmode'], floor: ['import', 'editmode'] },
  { id: 'versions', text: 'The supported Unity versions and package combinations hold.', reference: ['profile'], floor: ['profile'] },
]

/** The profile and the known issues as Markdown (export README, gate report). */
export function supportMarkdown(heading = '##', remaining: string[] = []): string {
  const lines = [
    `${heading} Support profile and known issues`,
    '',
    `The “almost done base” is stated for one profile: **${SUPPORT_PROFILE.label}**.`,
    '',
    ...SUPPORT_PROFILE.editors.map((e) => `- **${e.label}** (${e.role === 'floor' ? 'the lowest supported version' : 'the reference'}): ${e.checks}.`),
    `- Packages: ${SUPPORT_PROFILE.packages.map((pk) => `${pk.label} (\`${pk.name}\`) ≥ ${pk.min['2022']} on 2022.3, ≥ ${pk.min['6000']} on Unity 6 — ${pk.why}`).join('; ')}.`,
    ...SUPPORT_PROFILE.modules.map((m) => `- ${m.system}: ${m.need}`),
    '',
    '**Outside the profile:**',
    '',
    ...SUPPORT_PROFILE.migration.map((m) => `- ${m}`),
    '',
    '**Known issues:**',
    '',
    ...KNOWN_ISSUES.map((k) => `- ${k.kind === 'bug' ? 'Bug: ' : ''}${k.text}`),
  ]
  if (remaining.length) lines.push('', '**Left to do by hand:**', '', ...remaining.map((r) => `- ${r}`))
  return lines.join('\n') + '\n'
}
