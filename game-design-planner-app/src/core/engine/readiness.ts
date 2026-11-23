import { nameOf } from '../architecture'
import { classList } from '../classes'
import { dataList, sourceOf } from '../dataDriven'
import type { Project } from '../model/types'
import type { EngineId } from './adapter'
import { prototypeReport, type FixPlace, type PrototypeReport } from './capabilities'
import { EVIDENCE, isEvidenceOf, shortTestName } from './evidence'
import { buildIR } from './ir'
import { currentIrHash, reportProblems, storedReport, type StoredReport } from './report'
import type { PrototypeSystem } from '../../modules/technical'

/**
 * Readiness of a playable prototype (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 23): per chosen system,
 * whether it is generated from the plan, wired into the prototype scene, compiled, tested automatically and checked by
 * a person — each on which export — and the to-do list that follows from it. Read from the plan and the stored engine
 * report only; the only thing a person sets is “checked by hand” (meta.engine.verified), never plan content.
 */
export const STAGES = ['generated', 'wired', 'compiled', 'tested', 'verified'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_LABEL: Record<Stage, string> = {
  generated: 'Generated',
  wired: 'Wired into the scene',
  compiled: 'Compiled',
  tested: 'Tested automatically',
  verified: 'Checked by a person',
}

/** yes; no; stale = yes, but on an older export; unknown = the report does not say. */
export type StageState = 'yes' | 'no' | 'stale' | 'unknown'
export type StageResult = { state: StageState; why?: string }

export type SystemReadiness = {
  id: PrototypeSystem
  label: string
  stages: Record<Stage, StageResult>
  failedTests: { name: string; message?: string; at: string }[]
  /** The newest export on which all its tests passed, and when. */
  lastPassed?: { at: string; irHash: string }
  verified?: { at: string; irHash: string }
}

/**
 * notWanted: no prototype asked for. notPlayable: the plan blocks it. unchecked: playable in the plan, the engine has
 * not shown it yet. stale: the engine report is from another export. failing: the scripts do not compile or a test
 * fails. playable: every chosen system wired, compiled and tested on this export. ready: and checked by a person.
 */
export type Verdict = 'notWanted' | 'notPlayable' | 'unchecked' | 'stale' | 'failing' | 'playable' | 'ready'

export type TodoKind = 'missing' | 'frame' | 'placeholder' | 'failedTest' | 'stale' | 'notCompiled' | 'notWired' | 'notTested' | 'unverified'
export type Todo = {
  kind: TodoKind
  /** What it is about: a system, a record, a class, a test, the report. */
  source: string
  where?: FixPlace
  reason: string
  fix: string
  /** The last version on which it was checked (“2026-11-23, export 1a2b3c4d”), when there is one. */
  lastChecked?: string
}

export type Readiness = {
  engine: EngineId
  verdict: Verdict
  /** One line for the verdict. */
  summary: string
  plan: PrototypeReport
  report?: { at: string; engine: string; irHash?: string; stale: boolean; current: string }
  systems: SystemReadiness[]
  /** The four lists kept apart: placeholders, frames, what is missing, failed tests. */
  placeholders: Todo[]
  frames: Todo[]
  missing: Todo[]
  failedTests: Todo[]
  /** Everything to do, worst first. */
  todo: Todo[]
}

export type Verification = { at: string; irHash: string }

/** The systems a person marked as checked by hand, and on which export. */
export function verifications(p: Project): Record<string, Verification> {
  const raw = (p.meta.engine as { verified?: unknown } | undefined)?.verified
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, Verification> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const x = v as { at?: unknown; irHash?: unknown } | null
    if (x && typeof x.at === 'string' && typeof x.irHash === 'string') out[k] = { at: x.at, irHash: x.irHash }
  }
  return out
}

/** Marks (or clears) a system as checked by hand on the current export. Call inside `useStore.mutate`; changes meta only. */
export function setVerified(p: Project, system: string, on: boolean, now = new Date().toISOString()) {
  const verified = { ...verifications(p) }
  if (on) verified[system] = { at: now, irHash: currentIrHash(p) }
  else delete verified[system]
  p.meta.engine = { ...p.meta.engine, verified }
}

export const versionText = (v: { at: string; irHash: string }) => `${v.at.slice(0, 10)}, export ${v.irHash.slice(0, 8)}`

const TEST_FIX = 'Run the tests in Unity (Window ▸ General ▸ Test Runner, PlayMode), fix the cause, then write a new report for the planner (Tools ▸ Game Design Planner ▸ Write report for the planner) and import it.'
const REPORT_FIX = 'Export the plan, import it in the engine project, run the tests and import the new hoh-engine-report.json.'

export function readiness(p: Project, engine: EngineId): Readiness {
  const plan = prototypeReport(p, engine)
  const r = storedReport(p)
  const current = currentIrHash(p)
  const stale = !!r && (!r.irHash || r.irHash !== current)
  const verified = verifications(p)
  const tests = Object.entries(r?.tests ?? {})

  const systems: SystemReadiness[] = plan.systems.map((s) => {
    const generated: StageResult =
      s.level === 'frame' ? { state: 'no', why: 'only a frame: you write the behaviour' }
      : s.level === 'unsupported' ? { state: 'no', why: 'not supported for this engine' }
      : s.missing.length ? { state: 'no', why: `${s.missing.length} missing in the plan` }
      : !plan.playable ? { state: 'no', why: 'the plan blocks the prototype' }
      : { state: 'yes' }
    const wired: StageResult =
      !r ? { state: 'unknown', why: 'no engine report' }
      : !r.prototype ? { state: 'unknown', why: 'the report has no prototype scene part' }
      : !r.prototype.upToDate ? { state: 'no', why: r.prototype.note ?? 'the prototype scene is not built from this export' }
      : r.prototype.wired.includes(s.id) ? { state: stale ? 'stale' : 'yes' }
      : { state: 'no', why: 'its components are not in the prototype scene' }
    const compiled: StageResult =
      !r || r.compiled === undefined ? { state: 'unknown', why: r ? 'the report does not say' : 'no engine report' }
      : !r.compiled ? { state: 'no', why: 'the scripts have compile errors' }
      : { state: stale ? 'stale' : 'yes' }
    const mine = tests.filter(([name]) => isEvidenceOf(s.id, name))
    const failed = mine.filter(([, t]) => t.r === 'failed')
    const ran = mine.filter(([, t]) => t.r !== 'skipped')
    const tested: StageResult =
      !(EVIDENCE[s.id]?.tests.length) ? { state: 'unknown', why: 'no generated test for it' }
      : !r ? { state: 'unknown', why: 'no engine report' }
      : failed.length ? { state: 'no', why: `failed: ${failed.map(([n]) => shortTestName(n)).join(', ')}` }
      : !ran.length ? { state: 'no', why: 'none of its tests ran' }
      : ran.some(([, t]) => t.h !== current) ? { state: 'stale', why: 'its tests ran on another export' }
      : { state: 'yes' }
    const v = verified[s.id]
    const human: StageResult = !v ? { state: 'no', why: 'not checked by hand yet' } : v.irHash !== current ? { state: 'stale', why: `checked on ${versionText(v)}` } : { state: 'yes' }
    return {
      id: s.id,
      label: s.label,
      stages: { generated, wired, compiled, tested, verified: human },
      failedTests: failed.map(([name, t]) => ({ name, at: t.at, ...(t.m && { message: t.m }) })),
      ...(r?.lastPassed?.[s.id] && { lastPassed: r.lastPassed[s.id] }),
      ...(v && { verified: v }),
    }
  })

  // ---- the lists ----
  const last = (sys: SystemReadiness) => (sys.lastPassed ? versionText(sys.lastPassed) : undefined)
  const missing: Todo[] = plan.issues
    .filter((i) => i.level === 'error')
    .map((i) => ({ kind: 'missing', source: 'Plan', ...(i.where && { where: i.where }), reason: i.message.replace(/^Playable prototype: /, ''), fix: 'Fill it in the plan where the link points.' }))
  for (const x of reportProblems(p)) {
    const src = x.schema ? sourceOf(x.schema) : undefined
    missing.push({
      kind: 'missing',
      source: `${nameOf(x.entity)}${x.schema ? ` (${nameOf(x.schema)})` : ''}`,
      ...(src && { where: { doc: src.doc, section: src.section, id: String(x.entity.id) } }),
      reason: x.issues.join('; ') || (x.status === 'missing' ? 'no asset in the engine project' : 'incomplete in the engine project'),
      fix: x.status === 'missing' ? 'Import the export again in the engine (the record is made then).' : 'Fill the reported fields in the plan or in the engine asset.',
      ...(r && { lastChecked: `report of ${r.generatedAt.slice(0, 10)}` }),
    })
  }
  const frames: Todo[] = plan.issues
    .filter((i) => i.code === 'proto.frameOnly')
    .map((i) => ({ kind: 'frame', source: 'Plan', ...(i.where && { where: i.where }), reason: i.message.replace(/^Playable prototype: /, ''), fix: 'Write the behaviour in your own code, or drop the system.' }))
  if (r)
    for (const c of classList(p)) {
      const st = r.classes[String(c.id)]
      if (!st || st.s === 'implemented') continue
      frames.push({
        kind: 'frame',
        source: `Class ${nameOf(c)}`,
        where: { doc: 'technical.architecture', section: 'classes', id: String(c.id) },
        reason: st.s === 'missing' ? 'no file in the engine project' : `${st.todo} of ${st.m} method bodies are still TODO`,
        fix: 'Write the method bodies in your class file in the engine project.',
        lastChecked: `report of ${r.generatedAt.slice(0, 10)}`,
      })
    }
  const placeholders: Todo[] = []
  if (plan.wanted) {
    const ir = buildIR(p).ir
    const assetFields = new Map(ir.schemas.map((s) => [s.id, s.fields.filter((f) => f.type.k === 'asset').map((f) => f.name)]))
    const schemas = new Map(dataList(p, 'schemas').map((s) => [String(s.id), s]))
    for (const rec of ir.records) {
      const empty = (assetFields.get(rec.schema) ?? []).filter((f) => rec.values[f] === null || rec.values[f] === undefined || rec.values[f] === '')
      if (!empty.length) continue
      const schema = schemas.get(rec.schema)
      const src = schema ? sourceOf(schema) : undefined
      placeholders.push({
        kind: 'placeholder',
        source: `${rec.name} (${rec.key})`,
        ...(src && { where: { doc: src.doc, section: src.section, id: rec.plannerId } }),
        reason: `no art in the plan: ${empty.join(', ')}; the engine shows a stand-in`,
        fix: 'Give the record its art in the plan, or assign it to the asset in the engine.',
      })
    }
  }
  const failedTests: Todo[] = []
  if (r)
    for (const [name, t] of tests.filter(([, t]) => t.r === 'failed')) {
      const of = systems.filter((s) => isEvidenceOf(s.id, name))
      const lp = of.map(last).find(Boolean)
      failedTests.push({
        kind: 'failedTest',
        source: `Test ${shortTestName(name)}${of.length ? ` (${of.map((s) => s.label).join(', ')})` : ''}`,
        reason: `failed ${t.at.slice(0, 10)}${t.m ? `: ${t.m}` : ''}`,
        fix: TEST_FIX,
        ...(lp && { lastChecked: `last passed ${lp}` }),
      })
    }

  // ---- the verdict ----
  const all = (stage: Stage) => systems.every((s) => s.stages[stage].state === 'yes')
  const compileFailed = r?.compiled === false
  const verdict: Verdict =
    !plan.wanted ? 'notWanted'
    : !plan.playable ? 'notPlayable'
    : compileFailed || failedTests.length > 0 ? 'failing'
    : !r ? 'unchecked'
    : stale ? 'stale'
    : !(all('wired') && all('compiled') && all('tested')) ? 'unchecked'
    : all('verified') ? 'ready'
    : 'playable'

  // ---- the to-do list ----
  const todo: Todo[] = [...missing]
  if (compileFailed) todo.push({ kind: 'notCompiled', source: 'Engine project', reason: 'the scripts have compile errors', fix: 'Fix the errors in the Unity Console, then write a new report.', ...(r && { lastChecked: `report of ${r.generatedAt.slice(0, 10)}` }) })
  todo.push(...failedTests)
  if (r && stale && plan.wanted)
    todo.push({ kind: 'stale', source: 'Engine report', reason: r.irHash ? 'the engine project was imported from an older export of this plan' : 'the report does not say which export it came from', fix: REPORT_FIX, lastChecked: r.irHash ? `report of ${r.generatedAt.slice(0, 10)}, export ${r.irHash.slice(0, 8)}` : `report of ${r.generatedAt.slice(0, 10)}` })
  todo.push(...frames)
  if (plan.playable) {
    if (!r) todo.push({ kind: 'notTested', source: 'Engine report', reason: 'no engine report yet: nothing shows the prototype runs', fix: REPORT_FIX })
    else
      for (const s of systems) {
        if (s.stages.wired.state === 'no' || (s.stages.wired.state === 'unknown' && r)) todo.push({ kind: 'notWired', source: s.label, reason: s.stages.wired.why ?? 'not wired', fix: 'Build the prototype scene (Tools ▸ Game Design Planner ▸ Build prototype scene), then write a new report.' })
        if (s.stages.tested.state === 'no' && !s.failedTests.length) todo.push({ kind: 'notTested', source: s.label, reason: s.stages.tested.why ?? 'not tested', fix: TEST_FIX, ...(last(s) && { lastChecked: `last passed ${last(s)}` }) })
      }
    for (const s of systems)
      if (s.stages.verified.state !== 'yes')
        todo.push({ kind: 'unverified', source: s.label, reason: s.stages.verified.why ?? 'not checked by hand', fix: 'Play it in the engine (the bridge README’s “Manual playtest”), then mark it as checked by hand here.', ...(s.verified && { lastChecked: `checked by hand ${versionText(s.verified)}` }) })
  }
  todo.push(...placeholders)

  const failing = failedTests.length
  const summary: Record<Verdict, string> = {
    notWanted: 'The plan asks for no playable prototype.',
    notPlayable: 'Not playable yet: the plan blocks it.',
    unchecked: r ? 'Playable in the plan — not yet shown in the engine: not every system is wired, compiled and tested.' : 'Playable in the plan — not checked in the engine yet (no engine report).',
    stale: 'Playable in the plan — the engine report is out of date, so it shows nothing about this version.',
    failing: compileFailed ? 'Not playable: the engine project does not compile.' : `Not playable: ${failing} test${failing === 1 ? '' : 's'} fail${failing === 1 ? 's' : ''} in the engine.`,
    playable: 'Playable — every chosen system is wired, compiled and tested on this version; not all checked by a person yet.',
    ready: 'Ready — every chosen system is wired, compiled, tested and checked by a person on this version.',
  }
  return {
    engine,
    verdict,
    summary: summary[verdict],
    plan,
    ...(r && { report: { at: r.generatedAt, engine: r.engine, ...(r.irHash && { irHash: r.irHash }), stale, current } }),
    systems,
    placeholders,
    frames,
    missing,
    failedTests,
    todo,
  }
}

/** Whether a stored report says anything about readiness (newer bridges); older ones have no tests or scene part. */
export const reportHasReadiness = (r: StoredReport | undefined) => !!r && (r.compiled !== undefined || !!r.tests || !!r.prototype)
