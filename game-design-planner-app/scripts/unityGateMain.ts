import {
  BREAKS,
  EVIDENCE,
  GATE_USAGE,
  SYSTEM_IDS,
  coverageOf,
  exitCodeOf,
  exportPlan,
  gateManifest,
  overallOf,
  packagesOf,
  parseNUnit,
  readinessCheck,
  profileStep,
  qualityArgs,
  almostDoneOf,
  renderMarkdown,
  uncaret,
  unityOutcome,
  withBothInputs,
  withChangedValue,
  withArt,
  tinyPng,
  SPRITE_META,
  withoutSystems,
  type EditorRun,
  type GateReport,
  type Step,
  type StepStatus,
} from './unityGate'
import type { NodeFs } from './nodeFolder'

/** Entry of the Unity gate (built by vite.gate.config.ts into dist-gate/unity-gate.mjs). See scripts/unityGate.ts. */
declare const process: { argv: string[]; exitCode?: number; cwd(): string; platform: string; env: Record<string, string | undefined>; stdout: { write(s: string): void } }

type Child = { on(e: 'close', f: (code: number | null) => void): void; on(e: 'error', f: (e: Error) => void): void }
const cp = (await import('node:child_process' as string)) as { spawn(cmd: string, args: string[], o: { stdio: string }): Child }
const fs = (await import('node:fs' as string)) as NodeFs & { copyFileSync(a: string, b: string): void; appendFileSync(p: string, t: string): void }
const os = (await import('node:os' as string)) as { homedir(): string }
const zlib = (await import('node:zlib' as string)) as { deflateSync(b: Uint8Array): Uint8Array; gunzipSync(b: Uint8Array): Uint8Array }

const slash = (p: string) => p.replace(/\\/g, '/')
const say = (l: string) => process.stdout.write(l + '\n')
const read = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')
const run = (cmd: string, args: string[]) =>
  new Promise<number | null>((resolve) => {
    if (!fs.existsSync(cmd)) return resolve(null)
    const c = cp.spawn(cmd, args, { stdio: 'ignore' })
    c.on('error', () => resolve(null))
    c.on('close', (code) => resolve(code))
  })

// ---- arguments ----
const args = process.argv.slice(2)
const opt = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? uncaret(args[i + 1]) : undefined
}
const all = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] ? [uncaret(args[i + 1])] : []))
if (args.includes('--help')) {
  say(GATE_USAGE)
  process.exitCode = 0
} else {
  process.exitCode = await main()
}

async function main(): Promise<number> {
  const app = slash(process.cwd())
  const work = slash(opt('--work') ?? `${os.homedir()}/hoh-unity-gate`)
  const planFile = opt('--plan') ?? `${app}/tests/fixtures/reference-slice-3d.hohplan.json`
  const breaks = all('--break')
  for (const b of breaks) if (!BREAKS[b]) return bad(`Unknown --break ${b}; one of ${Object.keys(BREAKS).join(', ')}.`)
  const without = all('--without').flatMap((x) => x.split(',').map((y) => y.trim()).filter(Boolean))
  for (const w of without) if (!SYSTEM_IDS.includes(w)) return bad(`Unknown --without ${w}; one of ${SYSTEM_IDS.join(', ')}.`)
  const hub = 'C:/Program Files/Unity/Hub/Editor'
  const fromEnv = (v?: string) => (v ? v.split(';').map((x) => x.trim()).filter(Boolean) : [])
  const full = [...all('--editor'), ...fromEnv(process.env.HOH_GATE_EDITOR)]
  const compile = [...all('--compile'), ...fromEnv(process.env.HOH_GATE_COMPILE)]
  if (!full.length && !compile.length) {
    full.push(`${hub}/6000.0.40f1/Editor/Unity.exe`)
    compile.push(`${hub}/2022.3.21f1/Editor/Unity.exe`)
  }
  if (!fs.existsSync(planFile)) return bad(`No plan file ${planFile}.`)
  fs.mkdirSync(work, { recursive: true })
  const report: GateReport = { startedAt: new Date().toISOString(), plan: slash(planFile), breaks, ...(without.length ? { without } : {}), editors: [], overall: 'blocked' }
  const planText = read(planFile)
  const change = breaks.length || without.length ? (p: Parameters<(typeof BREAKS)[string]['apply']>[0]) => { withoutSystems(without)(p); breaks.forEach((b) => BREAKS[b].apply(p)) } : null
  if (without.length) say(`Without: ${without.join(', ')} — the other chosen systems must still pass.`)
  for (const b of breaks) say(`Broken on purpose: ${b} — ${BREAKS[b].what} Expected to fail: ${BREAKS[b].fails}.`)

  // The export, shared by every editor.
  const zip = `${work}/export.zip`
  const t0 = Date.now()
  const exported = await exportPlan(planText, change, zip, fs, `${work}/plan.hohplan.json`)
  const exportStep: Step = {
    id: 'export',
    title: 'Export (CLI, --strict)',
    status: exported.code === 0 ? 'passed' : 'failed',
    detail: exported.code === 0 ? exported.out.filter((l) => /files for unity|error\(s\)/.test(l)).join(' ') : exported.out.filter((l) => l.startsWith('error')).slice(0, 5).join(' | ') || `exit code ${exported.code}`,
    seconds: (Date.now() - t0) / 1000,
  }
  say(`[gate] ${exportStep.status}: ${exportStep.title} — ${exportStep.detail}`)
  report.systems = exported.systems
  report.handWork = exported.handWork

  for (const exe of [...full, ...compile]) {
    const mode = full.includes(exe) ? 'full' : 'compile'
    const version = /(\d{4}\.\d+\.\d+[abfp]\d+)/.exec(exe)?.[1] ?? 'unknown'
    const e: EditorRun = { editor: slash(exe), version, mode, project: `${work}/project-${version}`, packages: {}, steps: [{ ...exportStep }] }
    report.editors.push(e)
    if (!fs.existsSync(exe)) say(`[gate] No Unity editor at ${exe}: its steps are blocked.`)
    await gateEditor(e, { exe, app, work, zip, planText, change, systems: exported.systems })
    const cov = e.steps.find((s) => s.id === 'coverage')
    if (cov?.status === 'passed' || cov?.status === 'failed') report.coverage = coverageFromLogs(`${work}/logs-${version}`, exported.systems)
    e.packages = packagesOf(read(`${e.project}/Packages/packages-lock.json`), (path) => { try { return (JSON.parse(read(`${path}/package.json`)) as { version?: string }).version } catch { return undefined } })
  }
  report.overall = overallOf(report.editors)
  report.almostDone = almostDoneOf(report, read(`${work}/plan.hohplan.json`))
  fs.writeFileSync(`${work}/gate-report.json`, JSON.stringify(report, null, 2) + '\n')
  const md = renderMarkdown(report)
  fs.writeFileSync(`${work}/gate-report.md`, md)
  say('')
  say(md)
  say(`Report: ${work}/gate-report.md`)
  return exitCodeOf(report.overall)
}

function bad(message: string): number {
  say(message)
  say(GATE_USAGE)
  return 2
}

/** The version a save file says it has (gzip or plain JSON), or undefined. The same folder holds other plans' saves. */
function saveVersionOf(bytes: Uint8Array): number | undefined {
  try {
    const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : bytes
    const v = (JSON.parse(new TextDecoder().decode(raw)) as { version?: unknown }).version
    return typeof v === 'number' ? v : undefined
  } catch {
    return undefined
  }
}
function saveVersionOfFile(path: string) {
  return saveVersionOf((fs as unknown as { readFileSync(p: string): Uint8Array }).readFileSync(path))
}

type Ctx = { exe: string; app: string; work: string; zip: string; planText: string; change: ((p: never) => void) | null; systems: string[] }

/** The evidence per chosen system from a full editor's PlayMode results and the player's self-test report. */
function coverageFromLogs(logs: string, systems: string[]) {
  const self = read(`${logs}/selftest.json`)
  return coverageOf(systems, parseNUnit(read(`${logs}/PlayMode.xml`)), self ? (JSON.parse(self) as { checks: { name: string; passed: boolean }[] }).checks : null)
}

async function gateEditor(e: EditorRun, c: Ctx) {
  const P = e.project
  const logs = `${c.work}/logs-${e.version}`
  fs.mkdirSync(logs, { recursive: true })
  const has = (id: string) => e.steps.find((s) => s.id === id)?.status === 'passed'
  const step = async (id: string, title: string, needs: string[], body: () => Promise<{ status: StepStatus; detail: string; log?: string }>) => {
    const t = Date.now()
    let s: Step
    const missing = needs.filter((n) => !has(n))
    if (missing.length) {
      const blocked = missing.some((n) => e.steps.find((x) => x.id === n)?.status === 'blocked')
      s = { id, title, status: blocked ? 'blocked' : 'skipped', detail: `needs ${missing.join(', ')}`, seconds: 0 }
    } else {
      try {
        s = { id, title, ...(await body()), seconds: (Date.now() - t) / 1000 }
      } catch (err) {
        s = { id, title, status: 'failed', detail: String(err), seconds: (Date.now() - t) / 1000 }
      }
    }
    e.steps.push(s)
    say(`[gate ${e.version}] ${s.status}: ${title} — ${s.detail}`)
    return s
  }
  const unity = async (name: string, extra: string[], graphics = false) => {
    const log = `${logs}/${name}.log`
    if (fs.existsSync(log)) fs.rmSync(log, { force: true })
    const code = await run(c.exe, ['-batchmode', ...(graphics ? [] : ['-nographics']), '-projectPath', P, ...extra, '-logFile', log])
    const text = read(log)
    return { code, text, log, ...unityOutcome(code, text) }
  }
  const method = async (name: string, m: string, extra: string[] = []) => {
    const r = await unity(name, ['-executeMethod', m, ...extra])
    const said = r.text.split(/\r?\n/).filter((l) => /\[Planner (bridge|runtime)\]/.test(l)).map((l) => l.trim())
    return { status: r.status, detail: r.status === 'passed' ? said.slice(-2).join(' ') || r.detail : r.detail, log: r.log, text: r.text }
  }
  const tests = async (platform: 'EditMode' | 'PlayMode') => {
    const xml = `${logs}/${platform}.xml`
    if (fs.existsSync(xml)) fs.rmSync(xml, { force: true })
    const r = await unity(platform, ['-runTests', '-testPlatform', platform, '-testResults', xml], platform === 'PlayMode')
    const n = parseNUnit(read(xml))
    if (r.status === 'blocked') return { status: r.status, detail: r.detail, log: r.log }
    if (!n) return { status: 'failed' as const, detail: `no test results (${r.detail})`, log: r.log }
    const ok = n.failed === 0 && n.total > 0
    return { status: ok ? ('passed' as const) : ('failed' as const), detail: `${n.passed}/${n.total} passed, ${n.failed} failed, ${n.skipped} skipped${n.failedNames.length ? ': ' + n.failedNames.slice(0, 5).join(', ') : ''}`, log: r.log }
  }

  // 1. The project: created once (or with --fresh), with the planner's packages and the Input System active.
  await step('project', 'Unity project', [], async () => {
    if (args.includes('--fresh') && fs.existsSync(P)) fs.rmSync(P, { recursive: true, force: true })
    if (!fs.existsSync(`${P}/ProjectSettings/ProjectSettings.asset`)) {
      const code = await run(c.exe, ['-batchmode', '-nographics', '-quit', '-createProject', P, '-logFile', `${logs}/create.log`])
      const o = unityOutcome(code, read(`${logs}/create.log`))
      if (o.status !== 'passed') return o
    }
    const major = e.version.startsWith('6000') ? 6 : 2022
    fs.writeFileSync(`${P}/Packages/manifest.json`, gateManifest(read(`${P}/Packages/manifest.json`) || null, `${c.app}/engine-packages/unity/com.handsofhubris.planner-bridge`, `${c.app}/engine-packages/unity/com.handsofhubris.planner-runtime`, major))
    fs.writeFileSync(`${P}/ProjectSettings/ProjectSettings.asset`, withBothInputs(read(`${P}/ProjectSettings/ProjectSettings.asset`)))
    return { status: 'passed', detail: `${P} (packages for Unity ${major === 6 ? 6 : '2022.3'})` }
  })
  // 2–4. Prepare (URP), import (-ignorecompilererrors: the previous export's code may not match the runtime), validate (compiles).
  await step('prepare', 'Prepare (URP asset, input handling)', ['project'], () => method('prepare', 'HoHPlanner.Bridge.Editor.PlannerCIProject.Prepare', ['-ignorecompilererrors']))
  await step('import', 'Import the export', ['export', 'prepare'], () => method('import', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', c.zip, '-ignorecompilererrors']))
  await step('validate', 'Compile and validate', ['import'], () => method('validate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate'))
  // Phase 24: the editor and its packages against the support profile.
  await step('profile', 'Support profile: Unity version and packages', ['validate'], async () =>
    profileStep(e.version, packagesOf(read(`${P}/Packages/packages-lock.json`), (path) => { try { return (JSON.parse(read(`${path}/package.json`)) as { version?: string }).version } catch { return undefined } })),
  )
  if (e.mode === 'compile') {
    await step('editmode', 'EditMode tests', ['validate'], () => tests('EditMode'))
    return
  }
  // 5–9. The prototype scene, Build Settings, tests.
  await step('scene', 'Build the prototype scene', ['validate'], () => method('scene', 'HoHPlanner.Bridge.Editor.PlannerPrototypeScene.CI'))
  // A plan with roadmap phases names the phase: the one called Prototype (else the first). Planned scenes that have no
  // scene asset yet are a note, not a failure, once the prototype scene is in the Build Settings.
  await step('buildScenes', 'Build Settings scenes', ['scene'], async () => {
    let r = await method('buildScenes', 'HoHPlanner.Bridge.Editor.PlannerCI.BuildScenes')
    const phases = /is not one of (.*)\.\s*$/m.exec(r.text ?? '')?.[1]?.split(', ')
    if (phases?.length) r = await method('buildScenes', 'HoHPlanner.Bridge.Editor.PlannerCI.BuildScenes', ['-plannerPhase', phases.find((x) => /prototype/i.test(x)) ?? phases[0]])
    const settings = /Build Settings[^:]*: (.*)\./.exec(r.text ?? '')?.[1] ?? ''
    const missing = /No scene asset yet for: (.*)\./.exec(r.text ?? '')?.[1]
    if (r.status === 'failed' && missing && settings.includes('/Prototype/')) return { status: 'passed', detail: `${settings}; planned, no scene asset yet: ${missing}`, log: r.log }
    return r
  })
  await step('editmode', 'EditMode tests', ['validate'], () => tests('EditMode'))
  await step('playmode', 'PlayMode tests (generated scene tests included)', ['scene'], () => tests('PlayMode'))
  // 10–11. A player for the plan's platform, and its self-test.
  const platform = /"platform":\s*"(\w+)"/.exec(c.planText)?.[1] ?? 'Windows'
  const target = ({ Windows: ['StandaloneWindows64', 'Game.exe'], macOS: ['StandaloneOSX', 'Game.app'], Linux: ['StandaloneLinux64', 'Game.x86_64'] } as Record<string, [string, string]>)[platform]
  const exePath = target ? `${c.work}/build-${e.version}/${target[1]}` : ''
  await step('player', `Player build (${target?.[0] ?? platform})`, ['buildScenes'], async () =>
    target ? method('player', 'HoHPlanner.Bridge.Editor.PlannerCIProject.BuildPlayer', ['-hohBuildPath', exePath, '-hohBuildTarget', target[0]]) : { status: 'skipped', detail: `no standalone build target for ${platform}` },
  )
  const selfReport = `${logs}/selftest.json`
  // A report from an earlier run must never count as this run's evidence.
  if (fs.existsSync(selfReport)) fs.rmSync(selfReport, { force: true })
  await step('selftest', 'Player self-test (play, pick up, quest, save, fresh game, load)', ['player'], async () => {
    if (!(platform === 'Windows' && process.platform === 'win32')) return { status: 'skipped', detail: `a ${platform} player does not run on this machine` }
    if (fs.existsSync(selfReport)) fs.rmSync(selfReport, { force: true })
    const code = await run(exePath, ['-batchmode', '-nographics', '-hohSelfTest', '-hohSelfTestReport', selfReport, '-logFile', `${logs}/selftest.log`])
    const r = read(selfReport)
    if (!r) return { status: 'failed', detail: `no self-test report (exit code ${code})`, log: `${logs}/selftest.log` }
    const j = JSON.parse(r) as { passed: boolean; checks: { name: string; passed: boolean; detail: string }[] }
    return { status: j.passed && code === 0 ? 'passed' : 'failed', detail: j.checks.map((x) => `${x.passed ? '✓' : '✗'} ${x.name}`).join('; '), log: `${logs}/selftest.log` }
  })
  // 11b. Phase 24: the player's quality check — frame time and memory against the plan's budgets, input, the HUD on
  // screen, and saves of earlier builds (kept per save version under <work>/golden-saves) loading in this one.
  await step('quality', 'Player quality check (frame time, memory, input, HUD, earlier saves)', ['player'], async () => {
    if (!(platform === 'Windows' && process.platform === 'win32')) return { status: 'skipped', detail: `a ${platform} player does not run on this machine` }
    const settings = read(`${P}/ProjectSettings/ProjectSettings.asset`)
    const company = /\bcompanyName: (.*)/.exec(settings)?.[1].trim() || 'DefaultCompany'
    const product = /\bproductName: (.*)/.exec(settings)?.[1].trim() || P.split('/').pop()!
    const saves = `${slash(os.homedir())}/AppData/LocalLow/${company}/${product}/saves`
    const saveVersion = Number(/"version":\s*(\d+),\s*"manualSlots"/.exec(c.planText)?.[1] ?? 1)
    const golden = `${c.work}/golden-saves/save-v${saveVersion}`
    fs.mkdirSync(golden, { recursive: true })
    fs.mkdirSync(saves, { recursive: true })
    const notes: string[] = []
    const sav = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sav')).sort() : [])
    if (!sav(golden).length) {
      // The first time: a save an earlier build of this project left (not one of the gate's own).
      for (const f of sav(saves).filter((f) => !f.startsWith('hoh-') && saveVersionOfFile(`${saves}/${f}`) === saveVersion)) {
        fs.copyFileSync(`${saves}/${f}`, `${golden}/earlier-${f}`)
        notes.push(`kept ${f} of ${(fs.statSync(`${saves}/${f}`) as unknown as { mtime: Date }).mtime.toISOString().slice(0, 10)} as an earlier build's save`)
      }
    }
    const earlier = sav(golden)
    const slots = earlier.map((f, i) => {
      fs.copyFileSync(`${golden}/${f}`, `${saves}/hoh-golden-${i + 1}.sav`)
      return `hoh-golden-${i + 1}`
    })
    const q = qualityArgs(c.planText)
    const file = `${logs}/quality.json`
    if (fs.existsSync(file)) fs.rmSync(file, { force: true })
    const code = await run(exePath, ['-screen-fullscreen', '0', '-screen-width', '1280', '-screen-height', '720', '-hohQualityTest', '-hohQualityReport', file, '-hohSaveSlot', 'hoh-quality', ...(slots.length ? ['-hohLoadSlot', slots.join(',')] : []), ...q.args, '-logFile', `${logs}/quality.log`])
    if (!earlier.length && fs.existsSync(`${saves}/hoh-quality.sav`)) {
      fs.copyFileSync(`${saves}/hoh-quality.sav`, `${golden}/build-${new Date().toISOString().slice(0, 10)}.sav`)
      notes.push('no earlier save yet: this build\'s save is kept for the next runs')
    }
    for (const f of sav(saves).filter((f) => f.startsWith('hoh-golden-') || f === 'hoh-quality.sav')) fs.rmSync(`${saves}/${f}`, { force: true })
    const r = read(file)
    if (!r) return { status: 'failed', detail: `no quality report (exit code ${code})`, log: `${logs}/quality.log` }
    const j = JSON.parse(r) as { passed: boolean; checks: { name: string; passed: boolean; detail: string }[] }
    const detail = [...j.checks.map((x) => `${x.passed ? '✓' : '✗'} ${x.name}: ${x.detail}`), ...(q.budgets.length ? [`budgets: ${q.budgets.join(', ')}`] : ['the plan has no frame time or memory budget']), ...notes].join('; ')
    return { status: j.passed && code === 0 && earlier.length > 0 ? 'passed' : 'failed', detail: earlier.length ? detail : `${detail}; no earlier save was loaded`, log: `${logs}/quality.log` }
  })
  // 12. Save/load: the generated PlayMode test and the player self-test.
  await step('saveload', 'Save and load into a fresh game', ['playmode'], async () => {
    if (!c.systems.includes('saveLoad')) return { status: 'skipped', detail: 'Save and load is not chosen' }
    const n = parseNUnit(read(`${logs}/PlayMode.xml`))
    const inEditor = n?.passedNames.find((x) => EVIDENCE.saveLoad.tests.some((t) => x.endsWith('.' + t)))
    const self = read(selfReport) ? (JSON.parse(read(selfReport)) as { checks: { name: string; passed: boolean }[] }).checks.find((x) => x.name.startsWith('save and load')) : undefined
    const ok = !!inEditor && (self ? self.passed : true)
    return { status: ok ? 'passed' : 'failed', detail: `PlayMode ${inEditor ? 'passed' : 'not passed'}; player ${self ? (self.passed ? 'passed' : 'failed') : 'not run'}` }
  })
  // 12b. The extended gate (phase 17): every chosen system has passing evidence of its own.
  await step('coverage', 'Extended gate: evidence per chosen system', ['playmode'], async () => {
    const cov = coverageFromLogs(logs, c.systems)
    return { status: cov.every((x) => x.ok) ? 'passed' : 'failed', detail: cov.map((x) => `${x.ok ? '✓' : '✗'} ${x.system}${x.ok ? '' : ` (${x.why})`}`).join('; ') || 'no system chosen' }
  })
  // 12c. Readiness (phase 23): the bridge's report after the tests, read by the planner.
  await step('readiness', 'Readiness from the engine report (generated, wired, compiled, tested)', ['playmode', 'coverage'], async () => {
    const rep = await method('report', 'HoHPlanner.Bridge.Editor.PlannerCI.Report')
    if (rep.status !== 'passed') return { status: rep.status, detail: rep.detail, log: rep.log }
    const text = read(`${P}/Assets/HoHPlanner/hoh-engine-report.json`)
    if (!text) return { status: 'failed', detail: 'no hoh-engine-report.json', log: rep.log }
    fs.copyFileSync(`${P}/Assets/HoHPlanner/hoh-engine-report.json`, `${logs}/hoh-engine-report.json`)
    const r = readinessCheck(read(`${c.work}/plan.hohplan.json`), text)
    return { status: r.ok ? 'passed' : 'failed', detail: r.detail, log: rep.log }
  })
  // 13. Unchanged re-import: nothing written, the scene up to date.
  await step('reimport', 'Unchanged re-import (no writes, scene up to date)', ['scene'], async () => {
    const imp = await method('reimport', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', c.zip, '-ignorecompilererrors'])
    const sc = await method('reimport-scene', 'HoHPlanner.Bridge.Editor.PlannerPrototypeScene.CI')
    const zero = /Files: 0 written/.test(imp.text)
    const upToDate = /is up to date/.test(sc.text)
    return { status: imp.status === 'passed' && sc.status === 'passed' && zero && upToDate ? 'passed' : 'failed', detail: `${zero ? '0 files written' : 'files were written'}; scene ${upToDate ? 'up to date' : 'rebuilt'}` }
  })
  // 13b. Real art (phase 21): a real sprite the plan names replaces a placeholder and stays through a re-import; an asset
  // of the wrong type is reported as incompatible, and the other records' art is still a placeholder.
  await step('art', 'Real art replaces a placeholder and stays; wrong-typed art is reported', ['scene'], async () => {
    const art = `${P}/Assets/GateArt`
    fs.mkdirSync(art, { recursive: true })
    fs.writeFileSync(`${art}/RealIcon.png`, tinyPng(zlib))
    fs.writeFileSync(`${art}/RealIcon.png.meta`, SPRITE_META('6a5e0f0c2b1d4c3e8f7a6b5c4d3e2f10'))
    fs.writeFileSync(`${art}/Notes.txt`, 'Not a sprite.\n')
    const zip3 = `${c.work}/export-art.zip`
    let keys = { real: '', wrong: '', placeholder: '' }
    const ex = await exportPlan(c.planText, (p) => {
      c.change?.(p as never)
      keys = withArt(p, 'Assets/GateArt/RealIcon.png', 'Assets/GateArt/Notes.txt')
    }, zip3, fs, `${c.work}/plan-art.hohplan.json`)
    if (ex.code !== 0) return { status: 'failed', detail: 'the plan with art did not export' }
    const report = () => {
      try {
        return (JSON.parse(read(`${P}/Assets/HoHPlanner/hoh-engine-report.json`)) as { records: { key: string; status: string; issues?: string[] }[] }).records
      } catch {
        return []
      }
    }
    const said = (key: string) => (report().find((r) => r.key === key)?.issues ?? []).join(' ')
    const imp = await method('art-import', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', zip3, '-ignorecompilererrors'])
    const val = await method('art-validate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate')
    const first = { real: said(keys.real), wrong: said(keys.wrong), placeholder: said(keys.placeholder) }
    const again = await method('art-reimport', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', zip3, '-ignorecompilererrors'])
    const val2 = await method('art-revalidate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate')
    const kept = said(keys.real)
    const checks: [string, boolean][] = [
      ['import and validate', imp.status === 'passed' && val.status === 'passed' && again.status === 'passed' && val2.status === 'passed'],
      [`${keys.real}: real art, no placeholder`, !/placeholder|missing|incompatible|empty/.test(first.real)],
      [`${keys.wrong}: incompatible reported`, /incompatible/.test(first.wrong)],
      [`${keys.placeholder}: still a placeholder`, /placeholder/.test(first.placeholder)],
      ['the real art stays on re-import', !/placeholder|missing|incompatible|empty/.test(kept)],
    ]
    // Back to the plan without the art: the folder goes, and the import fills the gaps with placeholders again.
    fs.rmSync(art, { recursive: true, force: true })
    fs.rmSync(`${art}.meta`, { force: true })
    const back = await method('art-back', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', c.zip, '-ignorecompilererrors'])
    const backVal = await method('art-back-validate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate')
    checks.push(['back to the plan', back.status === 'passed' && backVal.status === 'passed'])
    return { status: checks.every(([, ok]) => ok) ? 'passed' : 'failed', detail: checks.map(([n, ok]) => `${ok ? '✓' : '✗'} ${n}`).join('; ') + (checks.every(([, ok]) => ok) ? '' : ` — ${keys.wrong}: ${first.wrong.slice(0, 160)}`) }
  })
  // 14. A value changed in the plan reaches the code and the scene; your files and the GUIDs stay; then back.
  await step('change', 'Value change in the plan; your files and GUIDs kept', ['scene'], async () => {
    const own = `${P}/Assets/HoHPlanner/Unity/Scripts/Classes/GateOwnFile.cs`
    const ownText = '// Written by the Unity gate: a file of yours. Imports must keep it as it is.\n'
    fs.mkdirSync(`${P}/Assets/HoHPlanner/Unity/Scripts/Classes`, { recursive: true })
    fs.writeFileSync(own, ownText)
    const root = `${P}/Assets/HoHPlanner`
    const guid = (f: string) => /guid: (\w+)/.exec(read(`${f}.meta`))?.[1] ?? '?'
    const scene = fs.readdirSync(`${root}/Prototype`).find((f) => f.endsWith('.unity'))
    const watch = [`${root}/Prototype/${scene}`, `${root}/Prototype/Player.prefab`]
    const before = watch.map(guid)
    const prefab = read(`${root}/Prototype/Player.prefab`)
    // A scene of yours (a copy of the generated one, elsewhere): imports and scene builds must leave it as it is.
    const ownScene = `${P}/Assets/GateOwn/OwnScene.unity`
    fs.mkdirSync(`${P}/Assets/GateOwn`, { recursive: true })
    fs.copyFileSync(watch[0], ownScene)
    const ownSceneText = read(ownScene)
    const zip2 = `${c.work}/export-changed.zip`
    let expect = ''
    const ex = await exportPlan(c.planText, (p) => {
      c.change?.(p as never)
      expect = withChangedValue(p).expect
    }, zip2, fs, `${c.work}/plan-changed.hohplan.json`)
    if (ex.code !== 0) return { status: 'failed', detail: 'the changed plan did not export' }
    const imp = await method('change-import', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', zip2, '-ignorecompilererrors'])
    const val = await method('change-validate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate')
    const sc = await method('change-scene', 'HoHPlanner.Bridge.Editor.PlannerPrototypeScene.CI')
    const code = read(`${root}/Unity/Scripts/Generated/Gameplay/PlannerGameplay.cs`)
    const speed = /MoveSpeed = ([\d.]+)f;/.exec(expect)?.[1] ?? '?'
    const sceneText = read(watch[0])
    const checks: [string, boolean][] = [
      ['import, compile, scene', imp.status === 'passed' && val.status === 'passed' && sc.status === 'passed' && /built/.test(sc.text)],
      [`code has ${expect}`, code.includes(expect)],
      [`scene has walk speed ${speed}`, new RegExp(`propertyPath: MoveSpeed\\s+value: ${speed.replace('.', '\\.')}`).test(sceneText) || new RegExp(`MoveSpeed: ${speed.replace('.', '\\.')}`).test(sceneText)],
      ['your file kept', read(own) === ownText],
      ['your scene kept', read(ownScene) === ownSceneText],
      ['Player.prefab (yours) unchanged', read(`${root}/Prototype/Player.prefab`) === prefab],
      ['scene and prefab GUIDs kept', watch.map(guid).join() === before.join()],
    ]
    // Back to the plan as it was.
    const back = await method('change-back', 'HoHPlanner.Bridge.Editor.PlannerCI.Import', ['-hohBundle', c.zip, '-ignorecompilererrors'])
    const backVal = await method('change-back-validate', 'HoHPlanner.Bridge.Editor.PlannerCI.Validate')
    const backScene = await method('change-back-scene', 'HoHPlanner.Bridge.Editor.PlannerPrototypeScene.CI')
    checks.push(['back to the plan', back.status === 'passed' && backVal.status === 'passed' && backScene.status === 'passed' && !read(`${root}/Unity/Scripts/Generated/Gameplay/PlannerGameplay.cs`).includes(expect)])
    fs.rmSync(own, { force: true })
    fs.rmSync(`${P}/Assets/GateOwn`, { recursive: true, force: true })
    fs.rmSync(`${P}/Assets/GateOwn.meta`, { force: true })
    fs.rmSync(`${own}.meta`, { force: true })
    return { status: checks.every(([, ok]) => ok) ? 'passed' : 'failed', detail: checks.map(([n, ok]) => `${ok ? '✓' : '✗'} ${n}`).join('; ') }
  })
}
