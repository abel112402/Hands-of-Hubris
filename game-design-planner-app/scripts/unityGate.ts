import type { Project } from '../src/core/model/types'
import { deserializeProject, serializeProject } from '../src/core/persistence/serialize'
import { runCli } from './engineCli'
import { buildBundle } from '../src/core/engine/bundle'
import { prototypeProfile } from '../src/core/engine/capabilities'
import { PROTOTYPE_SYSTEMS, type PrototypeSystem } from '../src/modules/technical'
import { EVIDENCE, SCENE_TESTS } from '../src/core/engine/evidence'
import { applyReport, parseReport } from '../src/core/engine/report'
import { readiness, STAGES } from '../src/core/engine/readiness'
import { ALMOST_DONE, checkPackages, playerBudgets, profileFit, SUPPORT_PROFILE, supportMarkdown } from '../src/core/engine/supportProfile'
import type { NodeFs } from './nodeFolder'

/**
 * The Unity gate (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 13): the reference slice exported with the CLI,
 * imported into a Unity project per editor, compiled, validated, its prototype scene built, EditMode and PlayMode tests
 * run, a player built and self-tested, and the re-import, value-change, asset-keeping and save/load checks done — with a
 * report of every step, the Unity version and the packages. A step that cannot run because Unity or its licence is
 * missing is “blocked”, never “passed”. Breaks (--break) change the plan on purpose, to show the gate fails.
 *
 * Phase 17, the extended prototype gate: every chosen system must have passing evidence of its own — a generated scene
 * test in PlayMode and a check of the built player's self-test (see EVIDENCE) — and --without <system,…> turns systems
 * off before the export, to show the modules still work when chosen separately. The report ends with the export's
 * “Placeholders and manual work”.
 *
 *   npm run gate:unity -- [--work <dir>] [--editor <Unity.exe>]… [--only full|compile] [--break <kind>] [--plan <file>]
 *
 * Exit code: 0 passed, 1 a check failed, 2 blocked (no Unity, no licence) or bad arguments.
 */

export const GATE_USAGE = `Usage: npm run gate:unity -- [options]

  --work <dir>           where the Unity projects, exports, builds and reports go (default: ~/hoh-unity-gate)
  --editor <Unity.exe>   a Unity editor to run; repeat for more (or HOH_GATE_EDITOR, ; between paths). Default: the Hub's ${'6000.0.40f1'} (full) and 2022.3.21f1 (compile)
  --compile <Unity.exe>  an editor that only imports, compiles and runs EditMode tests (the LTS floor; or HOH_GATE_COMPILE)
  --plan <file>          the plan (default: tests/fixtures/reference-slice-3d.hohplan.json)
  --break <kind>         change the plan on purpose: ${'quest-unreachable | no-interact | missing-scene | ranged-enemy | choice-locked'}
  --without <systems>    turn chosen systems off before the export (comma-separated, e.g. combat,dialogue): the rest must still pass
  --fresh                make the Unity projects again`

export type StepStatus = 'passed' | 'failed' | 'blocked' | 'skipped'
export type Step = { id: string; title: string; status: StepStatus; detail: string; seconds: number; log?: string }
export type EditorRun = { editor: string; version: string; mode: 'full' | 'compile'; project: string; packages: Record<string, string>; steps: Step[] }
export type Coverage = { system: string; ok: boolean; tests: string[]; self: string[]; why?: string }
export type AlmostDone = { profile: string; met: boolean; criteria: { text: string; ok: boolean; evidence: string }[]; notes: string[] }
export type GateReport = { startedAt: string; plan: string; breaks: string[]; without?: string[]; systems?: string[]; editors: EditorRun[]; coverage?: Coverage[]; handWork?: string; almostDone?: AlmostDone; overall: 'passed' | 'failed' | 'blocked' }

// ---- pure parts (tested in tests/unityGate.test.ts) ----

export type NUnitResult = { total: number; passed: number; failed: number; skipped: number; failedNames: string[]; passedNames: string[] }

/** The counts and failed test names of an NUnit 3 result file (Unity's -testResults). */
export function parseNUnit(xml: string): NUnitResult | null {
  const run = /<test-run\b[^>]*>/.exec(xml)?.[0]
  if (!run) return null
  const attr = (tag: string, name: string) => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(tag)?.[1] ?? 0)
  const cases = [...xml.matchAll(/<test-case\b[^>]*>/g)].map((m) => m[0])
  const names = (result: string) => cases.filter((c) => new RegExp(`\\bresult="${result}"`).test(c)).map((c) => /\bfullname="([^"]*)"/.exec(c)?.[1] ?? '?')
  return { total: attr(run, 'total'), passed: attr(run, 'passed'), failed: attr(run, 'failed'), skipped: attr(run, 'skipped'), failedNames: names('Failed'), passedNames: names('Passed') }
}

const LICENSE = /No valid Unity Editor license|License is not active|Failed to activate|com\.unity\.editor\.headless|Unity has not been activated|license.*(expired|invalid)/i
const COMPILE = /Scripts have compiler errors|error CS\d{4}/

/** An argument as cmd.exe passed it (npm runs scripts through cmd on Windows, which may add ^ escapes): without them. */
export const uncaret = (arg: string) => arg.replace(/\^(.)/g, '$1').replace(/\^$/, '')

/** What a Unity batch run means for the gate: a licence problem blocks, compile errors and a non-zero exit fail. */
export function unityOutcome(code: number | null, log: string): { status: StepStatus; detail: string } {
  if (code === null) return { status: 'blocked', detail: 'Unity could not be started (no editor at the given path?).' }
  if (LICENSE.test(log)) return { status: 'blocked', detail: 'Unity has no valid licence on this machine (activate it; the gate does not pass without Unity).' }
  if (code !== 0) {
    const errors = [...new Set(log.split(/\r?\n/).filter((l) => COMPILE.test(l) || /\[Planner (bridge|runtime|self-test)\].*(error|FAIL|stopped|cannot)/i.test(l)).map((l) => l.trim()))].slice(0, 6)
    return { status: 'failed', detail: `exit code ${code}${errors.length ? ': ' + errors.join(' | ') : ''}` }
  }
  return { status: 'passed', detail: 'exit code 0' }
}

/** The versions of the packages a project resolved (Packages/packages-lock.json), the planner's and Unity's own; a local (file:) package by its package.json version. */
export function packagesOf(lockJson: string, localVersion: (path: string) => string | undefined = () => undefined): Record<string, string> {
  try {
    const deps = (JSON.parse(lockJson) as { dependencies?: Record<string, { version?: string }> }).dependencies ?? {}
    const keep = (n: string) => n.startsWith('com.handsofhubris.') || ['com.unity.inputsystem', 'com.unity.render-pipelines.universal', 'com.unity.test-framework', 'com.unity.nuget.newtonsoft-json'].includes(n)
    return Object.fromEntries(Object.entries(deps).filter(([n]) => keep(n)).map(([n, d]) => { const v = String(d.version ?? '?'); return [n, v.startsWith('file:') ? `${localVersion(v.slice(5)) ?? '?'} (local)` : v] }).sort(([a], [b]) => a.localeCompare(b)))
  } catch {
    return {}
  }
}

/** Overall: any blocked step blocks the gate (it never passes without Unity); else any failure fails it. */
export function overallOf(editors: EditorRun[]): GateReport['overall'] {
  const steps = editors.flatMap((e) => e.steps)
  if (!steps.length || steps.some((s) => s.status === 'blocked')) return 'blocked'
  return steps.some((s) => s.status === 'failed') ? 'failed' : 'passed'
}

export const exitCodeOf = (overall: GateReport['overall']) => (overall === 'passed' ? 0 : overall === 'failed' ? 1 : 2)

/** Changes that break the reference on purpose: each must fail the check it concerns. */
export const BREAKS: Record<string, { what: string; fails: string; apply: (p: Project) => void }> = {
  'quest-unreachable': {
    what: 'The quest wants 2 Brass Keys, but only 1 lies on the map.',
    fails: 'PlayMode (the quest cannot complete by playing)',
    apply: (p) => {
      const quests = p.documents['design.story'].data.quests as Record<string, unknown>[]
      const q = quests.find((x) => x.collectItems && typeof x.collectItems === 'object')!
      q.collectItems = Object.fromEntries(Object.keys(q.collectItems as object).map((k) => [k, 2]))
    },
  },
  'no-interact': {
    what: 'No control has the Runtime action Interact.',
    fails: 'export (--strict: interaction needs an Interact control)',
    apply: (p) => {
      for (const c of p.documents['design.ui'].data.controls as Record<string, unknown>[]) if (c.drives === 'Interact') delete c.drives
    },
  },
  'ranged-enemy': {
    what: 'The placed enemy is a Ranged enemy, which the first combat model does not run.',
    fails: 'export (--strict: unsupported attack mode)',
    apply: (p) => {
      for (const e of (p.documents['design.combat']?.data.enemies ?? []) as Record<string, unknown>[]) e.role = 'Ranged'
    },
  },
  'choice-locked': {
    what: 'The keeper’s choices are made only after the quest, so no option can be picked when the player first talks.',
    fails: 'PlayMode (the planned dialogue option cannot be picked)',
    apply: (p) => {
      const quest = String(((p.documents['design.story'].data.quests ?? []) as Record<string, unknown>[])[0]?.id)
      for (const c of (p.documents['design.story'].data.choices ?? []) as Record<string, unknown>[]) c.quest = quest
    },
  },
  'missing-scene': {
    what: 'The Prototype scene points at a scene that is not planned.',
    fails: 'export (--strict: the prototype scene is unknown)',
    apply: (p) => {
      ;(p.documents['technical.architecture'].data.prototype as Record<string, unknown>).scene = 'noSuchScene'
    },
  },
}

/** The evidence per system (core/engine/evidence): shared with the planner's readiness. */
export { EVIDENCE }

export function coverageOf(systems: string[], playmode: NUnitResult | null, self: { name: string; passed: boolean }[] | null): Coverage[] {
  return systems.map((system) => {
    const ev = EVIDENCE[system as PrototypeSystem]
    if (!ev) return { system, ok: false, tests: [], self: [], why: 'no evidence is defined for this system' }
    const mine = (names: string[]) => names.filter((n) => n.includes(SCENE_TESTS) && ev.tests.some((t) => n.endsWith('.' + t)))
    const passed = mine(playmode?.passedNames ?? []).map((n) => n.slice(n.lastIndexOf('.') + 1))
    const failed = mine(playmode?.failedNames ?? []).map((n) => n.slice(n.lastIndexOf('.') + 1))
    const checks = (self ?? []).filter((c) => ev.self.some((p) => c.name.startsWith(p)))
    const why = [
      !passed.length && 'no generated scene test of it passed',
      failed.length && `failed: ${failed.join(', ')}`,
      self && !checks.some((c) => c.passed) && 'no player self-test check of it passed',
      checks.some((c) => !c.passed) && `self-test failed: ${checks.filter((c) => !c.passed).map((c) => c.name).join(', ')}`,
    ].filter(Boolean) as string[]
    return { system, ok: why.length === 0, tests: passed, self: checks.filter((c) => c.passed).map((c) => c.name), ...(why.length ? { why: why.join('; ') } : {}) }
  })
}

/** The plan with the given systems turned off (Technical Architecture › Playable prototype). */
export function withoutSystems(systems: string[]): (p: Project) => void {
  return (p) => {
    const proto = p.documents['technical.architecture'].data.prototype as Record<string, unknown>
    for (const s of systems) proto[s] = false
  }
}

/** Valid --without values: the prototype systems' ids. */
export const SYSTEM_IDS: string[] = PROTOTYPE_SYSTEMS.map((x) => x.key)

/**
 * Phase 21, real art: the plan names a real sprite for the first item's icon (it replaces the placeholder) and a text
 * file for the second's (an asset of the wrong type). Returns the record keys to look for in the bridge's report.
 */
export function withArt(p: Project, sprite: string, wrong: string): { real: string; wrong: string; placeholder: string } {
  const items = p.documents['design.items'].data.items as Record<string, unknown>[]
  items[0].icon = sprite
  items[1].icon = wrong
  const key = (i: number) => `item.${String(items[i].name).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
  return { real: key(0), wrong: key(1), placeholder: key(2) }
}

/** A tiny valid PNG (4×4, one colour), to stand in for real art. */
export function tinyPng(zlib: { deflateSync(b: Uint8Array): Uint8Array }): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const chunk = (type: string, data: number[]) => {
    const td = new Uint8Array([...type].map((ch) => ch.charCodeAt(0)).concat(data))
    return [...u32(data.length), ...td, ...u32(crc(td))]
  }
  const raw: number[] = []
  for (let y = 0; y < 4; y++) raw.push(0, ...Array.from({ length: 4 }, () => [242, 166, 90, 255]).flat())
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...u32(4), ...u32(4), 8, 6, 0, 0, 0]), ...chunk('IDAT', [...zlib.deflateSync(new Uint8Array(raw))]), ...chunk('IEND', [])])
}

/** Import settings that make Unity import a PNG as a sprite (Texture Type: Sprite (2D and UI)). */
export const SPRITE_META = (guid: string) => `fileFormatVersion: 2
guid: ${guid}
TextureImporter:
  serializedVersion: 12
  textureType: 8
  spriteMode: 1
  alphaIsTransparency: 1
  mipmaps:
    enableMipMap: 0
`

/** The plan with a planner-side value changed, for the value-change check (player walk speed + 1 m/s). */
export function withChangedValue(p: Project): { project: Project; expect: string } {
  const controls = p.documents['design.player'].data.controls as Record<string, unknown>
  const speed = (typeof controls.moveSpeed === 'number' ? controls.moveSpeed : 4) + 1
  controls.moveSpeed = speed
  return { project: p, expect: `MoveSpeed = ${Number.isInteger(speed) ? speed.toFixed(1) : String(speed)}f;` }
}

/**
 * Phase 23: the planner's readiness from the engine's own report (written after the tests): every chosen system must
 * be generated, wired, compiled and tested on this export (“playable”; checked by hand is a person's step). It also
 * checks that the same report with one failing test is not playable, and that a changed plan makes it out of date.
 */
export function readinessCheck(planText: string, reportText: string): { ok: boolean; detail: string } {
  const load = (change?: (p: Project) => void) => {
    const { project } = deserializeProject(planText)
    change?.(project)
    return project
  }
  const judge = (p: Project, text: string) => {
    applyReport(p, parseReport(text, p).report, '2026-01-01T00:00:00.000Z')
    return readiness(p, 'unity')
  }
  const r = judge(load(), reportText)
  const stagesOk = r.systems.every((s) => STAGES.filter((x) => x !== 'verified').every((x) => s.stages[x].state === 'yes'))
  const json = JSON.parse(reportText) as { tests?: { name: string; result: string }[] }
  const one = json.tests?.find((t) => t.result === 'passed' && t.name.includes(SCENE_TESTS))
  if (one) one.result = 'failed'
  const failing = one ? judge(load(), JSON.stringify(json)).verdict : 'no test to fail'
  const stale = judge(load((p) => void withChangedValue(p)), reportText).verdict
  const notReady = r.systems.filter((s) => STAGES.some((x) => x !== 'verified' && s.stages[x].state !== 'yes')).map((s) => `${s.id} (${STAGES.filter((x) => s.stages[x].state !== 'yes' && x !== 'verified').map((x) => `${x}: ${s.stages[x].why ?? s.stages[x].state}`).join(', ')})`)
  const ok = r.verdict === 'playable' && stagesOk && failing === 'failing' && stale === 'stale'
  return {
    ok,
    detail: [`verdict ${r.verdict}`, notReady.length ? `not shown: ${notReady.join('; ')}` : `${r.systems.length} systems wired, compiled and tested`, `one failing test → ${failing}`, `changed plan → ${stale}`, `${r.todo.length} to-do (${r.todo.filter((t) => t.kind === 'unverified').length} to check by hand, ${r.placeholders.length} placeholders)`].join('; '),
  }
}

/** Phase 24: an editor and its installed packages against the support profile. */
export function profileStep(editorVersion: string, packages: Record<string, string>): { status: StepStatus; detail: string } {
  const c = checkPackages(editorVersion, packages)
  if (!c.line) return { status: 'failed', detail: `Unity ${editorVersion} is not in the profile (${SUPPORT_PROFILE.editors.map((e) => e.label).join(', ')})` }
  const bad = c.packages.filter((x) => !x.ok)
  const detail = [`Unity ${editorVersion}${c.editorOk ? '' : ' (too old)'}`, ...c.packages.map((x) => `${x.ok ? '✓' : '✗'} ${x.label} ${x.have ?? 'missing'} (${x.need})`)].join('; ')
  return { status: c.editorOk && !bad.length ? 'passed' : 'failed', detail }
}

/** Phase 24: the quality check's arguments from the plan: its frame time and memory budgets for the platform. */
export function qualityArgs(planText: string): { args: string[]; budgets: string[] } {
  const { project } = deserializeProject(planText)
  const platform = prototypeProfile(project).platform ?? 'Windows'
  const b = playerBudgets(project, platform)
  return {
    args: [...(b.frameMs !== undefined ? ['-hohFrameBudgetMs', String(Math.round(b.frameMs * 1000) / 1000)] : []), ...(b.memoryMb !== undefined ? ['-hohMemoryBudgetMb', String(Math.round(b.memoryMb))] : [])],
    budgets: b.used,
  }
}

/**
 * Phase 24: whether the run shows the “almost done base” of chapter 4 for the support profile: every criterion's steps
 * passed in the reference editor (Unity 6, full) and the floor (2022.3 LTS), and the plan is the profile.
 */
export function almostDoneOf(r: GateReport, planText?: string): AlmostDone {
  const reference = r.editors.find((e) => e.mode === 'full' && e.version.startsWith('6000'))
  const floor = r.editors.find((e) => e.version.startsWith('2022.3'))
  const notes: string[] = []
  if (!reference) notes.push('Unity 6 (the reference) did not run all of the gate.')
  if (!floor) notes.push('Unity 2022.3 LTS (the lowest supported version) did not run: the profile is not shown to hold there.')
  if (r.breaks.length) notes.push(`The plan was broken on purpose (${r.breaks.join(', ')}).`)
  if (r.without?.length) notes.push(`Systems were turned off (${r.without.join(', ')}).`)
  if (planText) {
    const fit = profileFit(deserializeProject(planText).project)
    if (!fit.fits) notes.push(`The plan is not the profile: ${fit.differences.join('; ')}.`)
  }
  const passed = (e: EditorRun | undefined, ids: string[]) => ids.map((id) => ({ id, ok: !!e && e.steps.some((s) => s.id === id && s.status === 'passed') }))
  const criteria = ALMOST_DONE.map((c) => {
    const ref = passed(reference, c.reference)
    const low = passed(floor, c.floor)
    const all = [...ref, ...low]
    const missing = [...ref.filter((x) => !x.ok).map((x) => `${x.id} (Unity 6)`), ...low.filter((x) => !x.ok).map((x) => `${x.id} (2022.3)`)]
    return { text: c.text, ok: all.every((x) => x.ok), evidence: missing.length ? `not shown: ${missing.join(', ')}` : [...new Set(all.map((x) => x.id))].join(', ') }
  })
  return { profile: SUPPORT_PROFILE.label, met: notes.length === 0 && criteria.every((c) => c.ok), criteria, notes }
}

/** The report as Markdown, for a CI summary or a pull request. */
export function renderMarkdown(r: GateReport): string {
  const icon = (s: StepStatus) => ({ passed: '✅', failed: '❌', blocked: '⛔', skipped: '➖' })[s]
  const lines = [`# Unity gate: ${r.overall.toUpperCase()}`, '', `Plan: \`${r.plan}\` · started ${r.startedAt}${r.breaks.length ? ` · **broken on purpose:** ${r.breaks.join(', ')}` : ''}${r.without?.length ? ` · **without:** ${r.without.join(', ')}` : ''}`, '']
  if (r.systems) lines.push(`Chosen systems: ${r.systems.join(', ') || 'none'}`, '')
  for (const e of r.editors) {
    lines.push(`## Unity ${e.version} (${e.mode})`, '', `Project: \`${e.project}\``, '')
    const pk = Object.entries(e.packages)
    if (pk.length) lines.push('Packages: ' + pk.map(([n, v]) => `${n} ${v}`).join(', '), '')
    lines.push('| Step | Result | Detail | s |', '|---|---|---|---|')
    for (const s of e.steps) lines.push(`| ${s.title} | ${icon(s.status)} ${s.status} | ${s.detail.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')} | ${s.seconds.toFixed(0)} |`)
    lines.push('')
  }
  if (r.coverage?.length) {
    lines.push('## Extended gate: evidence per chosen system', '', '| System | Covered | Scene tests passed | Player self-test |', '|---|---|---|---|')
    for (const c of r.coverage) lines.push(`| ${c.system} | ${c.ok ? '✅' : '❌ ' + (c.why ?? '')} | ${c.tests.join(', ') || '—'} | ${c.self.join(', ') || '—'} |`)
    lines.push('')
  }
  if (r.almostDone) {
    const a = r.almostDone
    lines.push(`## Almost done base: ${a.met ? 'MET' : 'NOT MET'} for ${a.profile}`, '', '| Criterion (chapter 4) | Shown | Evidence |', '|---|---|---|')
    for (const c of a.criteria) lines.push(`| ${c.text} | ${c.ok ? '✅' : '❌'} | ${c.evidence} |`)
    lines.push('')
    if (a.notes.length) lines.push(...a.notes.map((n) => `- ${n}`), '')
  }
  if (r.handWork) lines.push(r.handWork.replace(/^\n?## /, '## ').trim(), '')
  lines.push(supportMarkdown('##').trim(), '')
  return lines.join('\n')
}

/** Packages/manifest.json for a gate project: the planner's bridge and runtime from this repository, and the profile's packages. */
export function gateManifest(existing: string | null, bridge: string, runtime: string, major: 6 | 2022): string {
  const m = existing ? (JSON.parse(existing) as { dependencies?: Record<string, string>; testables?: string[] }) : {}
  const deps = { ...(m.dependencies ?? {}) }
  const versions = major === 6 ? { input: '1.13.0', urp: '17.0.4', tests: '1.4.6' } : { input: '1.7.0', urp: '14.0.11', tests: '1.1.33' }
  deps['com.handsofhubris.planner-bridge'] = `file:${bridge.replace(/\\/g, '/')}`
  deps['com.handsofhubris.planner-runtime'] = `file:${runtime.replace(/\\/g, '/')}`
  deps['com.unity.inputsystem'] = versions.input
  deps['com.unity.render-pipelines.universal'] = versions.urp
  deps['com.unity.test-framework'] = versions.tests
  const testables = [...new Set([...(m.testables ?? []), 'com.handsofhubris.planner-bridge', 'com.handsofhubris.planner-runtime'])]
  return JSON.stringify({ ...m, dependencies: deps, testables }, null, 2) + '\n'
}

/** Active Input Handling “Both” in ProjectSettings.asset (the Input System needs it; Unity reads it at start). */
export const withBothInputs = (projectSettings: string) => projectSettings.replace(/activeInputHandler: \d/, 'activeInputHandler: 2')

/** Exports the plan (optionally changed) with the planner's CLI into a zip; returns the CLI's exit code and output. */
export async function exportPlan(planText: string, change: ((p: Project) => void) | null, zip: string, fs: NodeFs, file: string): Promise<{ code: number; out: string[]; systems: string[]; handWork: string }> {
  const { project } = deserializeProject(planText)
  if (change) change(project)
  fs.writeFileSync(file, serializeProject(project))
  const out: string[] = []
  const code = await runCli([file, zip, '--engine', 'unity', '--strict', '--exported-at', '2026-01-01T00:00:00.000Z'], { fs, log: (l) => out.push(l), error: (l) => out.push(l) })
  const readme = buildBundle(project, 'unity', '2026-01-01T00:00:00.000Z').files.find((f) => f.path === 'README.md')?.content ?? ''
  const at = readme.indexOf('## Placeholders and manual work')
  return { code, out, systems: prototypeProfile(project).systems, handWork: at >= 0 ? readme.slice(at) : '' }
}
