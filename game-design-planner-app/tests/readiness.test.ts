import { beforeEach, describe, expect, it } from 'vitest'
import { buildReferenceSlice, IDS } from './fixtures/referenceSlice3d'
import { applyReport, currentIrHash, parseReport, storedReport, type EngineReport } from '../src/core/engine/report'
import { readiness, setVerified, verifications } from '../src/core/engine/readiness'
import { EVIDENCE } from '../src/core/engine/evidence'
import { prototypeProfile } from '../src/core/engine/capabilities'
import { useStore } from '../src/core/store/store'
import type { Entity, Project } from '../src/core/model/types'

/**
 * plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 23: readiness keeps generated, wired, compiled, tested and checked
 * by hand apart; a deliberately incomplete plan and a plan whose test fails never read as playable or ready; an out of
 * date report is recognised; the to-do list says source, reason, fix and last checked version; and nothing of it
 * changes the plan.
 */
const T = (name: string) => `HoHPlanner.Generated.Tests.PlannerPrototypeSceneTests.${name}`

/** What the Unity bridge writes for `p` when everything chosen is wired, compiled and passes on its current export. */
function report(p: Project, over: Partial<{ failed: string[]; irHash: string; compiled: boolean; upToDate: boolean; at: string; unwired: string[] }> = {}): string {
  const systems = prototypeProfile(p).systems
  const hash = over.irHash ?? currentIrHash(p)
  const at = over.at ?? '2026-11-23T10:00:00.000Z'
  const tests = [...new Set(systems.flatMap((s) => EVIDENCE[s].tests))].map((t) => ({
    name: T(t),
    result: over.failed?.includes(t) ? 'failed' : 'passed',
    at,
    irHash: hash,
    ...(over.failed?.includes(t) && { message: 'Expected 1 but was 0' }),
  }))
  return JSON.stringify({
    format: 'hoh-engine-report',
    v: 1,
    engine: 'unity',
    engineVersion: '6000.0.40f1',
    generatedAt: at,
    project: { name: p.meta.name },
    irHash: hash,
    records: [],
    classes: [],
    metrics: [],
    compiled: over.compiled ?? true,
    tests,
    prototype: { scene: 'Assets/HoHPlanner/Prototype/Yard.unity', upToDate: over.upToDate ?? true, wired: systems.filter((s) => !over.unwired?.includes(s)) },
  } satisfies Record<string, unknown>)
}

function imported(p: Project, text: string, now = '2026-11-23T11:00:00.000Z') {
  const { report: r } = parseReport(text, p)
  useStore.getState().mutate((q) => void applyReport(q, r as EngineReport, now), undefined, 'Import engine report')
  return useStore.getState().project
}

beforeEach(() => useStore.getState().loadProject(buildReferenceSlice(), 'x'))

describe('the verdict', () => {
  it('a deliberately incomplete plan is not playable, whatever the engine says', () => {
    const p = buildReferenceSlice()
    delete (p.documents['technical.architecture'].data.prototype as Record<string, unknown>).perspective
    useStore.getState().loadProject(p, 'x')
    const q = imported(useStore.getState().project, report(useStore.getState().project))
    const r = readiness(q, 'unity')
    expect(r.verdict).toBe('notPlayable')
    expect(r.systems.every((s) => s.stages.generated.state === 'no')).toBe(true)
    expect(r.missing[0]).toMatchObject({ kind: 'missing', where: { doc: 'technical.architecture', field: 'perspective' } })
    expect(r.todo[0].kind).toBe('missing')
  })

  it('playable in the plan but no report: not checked, and the to-do says how to check', () => {
    const r = readiness(useStore.getState().project, 'unity')
    expect(r.verdict).toBe('unchecked')
    expect(r.summary).toContain('not checked in the engine yet')
    expect(r.systems[0].stages).toMatchObject({ generated: { state: 'yes' }, wired: { state: 'unknown' }, tested: { state: 'unknown' } })
    expect(r.todo.some((t) => t.kind === 'notTested' && t.source === 'Engine report')).toBe(true)
  })

  it('everything wired, compiled and passing on this export: playable; checked by hand as well: ready', () => {
    let p = imported(useStore.getState().project, report(useStore.getState().project))
    let r = readiness(p, 'unity')
    expect(r.verdict).toBe('playable')
    for (const s of r.systems) expect([s.stages.generated, s.stages.wired, s.stages.compiled, s.stages.tested].map((x) => x.state)).toEqual(['yes', 'yes', 'yes', 'yes'])
    expect(r.todo.filter((t) => t.kind === 'unverified')).toHaveLength(r.systems.length)
    const documents = JSON.stringify(p.documents)
    for (const s of r.systems) useStore.getState().mutate((q) => setVerified(q, s.id, true, '2026-11-23T12:00:00.000Z'))
    p = useStore.getState().project
    r = readiness(p, 'unity')
    expect(r.verdict).toBe('ready')
    expect(r.todo.filter((t) => t.kind !== 'placeholder')).toEqual([])
    // Only meta changed: the status and the marks never rewrite the plan.
    expect(JSON.stringify(p.documents)).toBe(documents)
    expect(Object.keys(verifications(p))).toHaveLength(r.systems.length)
  })

  it('one failing test: not playable, and the test is listed with its system, message and the last version it passed', () => {
    const before = imported(useStore.getState().project, report(useStore.getState().project, { at: '2026-11-22T09:00:00.000Z' }))
    for (const s of prototypeProfile(before).systems) useStore.getState().mutate((q) => setVerified(q, s, true))
    const p = imported(useStore.getState().project, report(useStore.getState().project, { failed: ['TheMerchantBuysAndSellsAtThePlannedPrices'] }))
    const r = readiness(p, 'unity')
    expect(r.verdict).toBe('failing')
    expect(r.summary).toBe('Not playable: 1 test fails in the engine.')
    const trade = r.systems.find((s) => s.id === 'trade')!
    expect(trade.stages.tested).toEqual({ state: 'no', why: 'failed: TheMerchantBuysAndSellsAtThePlannedPrices' })
    expect(trade.lastPassed).toEqual({ at: '2026-11-22T09:00:00.000Z', irHash: currentIrHash(p) })
    expect(r.failedTests).toEqual([
      expect.objectContaining({ kind: 'failedTest', source: 'Test TheMerchantBuysAndSellsAtThePlannedPrices (Trading (money, merchants))', reason: 'failed 2026-11-23: Expected 1 but was 0', lastChecked: `last passed 2026-11-22, export ${currentIrHash(p).slice(0, 8)}` }),
    ])
    expect(r.todo.findIndex((t) => t.kind === 'failedTest')).toBeLessThan(r.todo.findIndex((t) => t.kind === 'placeholder'))
  })

  it('scripts that do not compile: not playable', () => {
    const r = readiness(imported(useStore.getState().project, report(useStore.getState().project, { compiled: false })), 'unity')
    expect(r.verdict).toBe('failing')
    expect(r.summary).toBe('Not playable: the engine project does not compile.')
    expect(r.todo.some((t) => t.kind === 'notCompiled')).toBe(true)
  })

  it('a system not wired into the scene, or a scene built from an older export: not shown yet', () => {
    let r = readiness(imported(useStore.getState().project, report(useStore.getState().project, { unwired: ['time'] })), 'unity')
    expect(r.verdict).toBe('unchecked')
    expect(r.todo).toContainEqual(expect.objectContaining({ kind: 'notWired', source: r.systems.find((s) => s.id === 'time')!.label }))
    r = readiness(imported(useStore.getState().project, report(useStore.getState().project, { upToDate: false })), 'unity')
    expect(r.verdict).toBe('unchecked')
    expect(r.systems[0].stages.wired.state).toBe('no')
  })
})

describe('an out of date report', () => {
  it('is recognised once the plan changes, and nothing on the old version counts for the new one', () => {
    imported(useStore.getState().project, report(useStore.getState().project))
    useStore.getState().mutate((q) => setVerified(q, 'movement', true, '2026-11-23T12:00:00.000Z'))
    const old = currentIrHash(useStore.getState().project)
    useStore.getState().mutate((q) => {
      ;(q.documents['design.combat'].data.enemies as Entity[])[0].hp = 25
    })
    const p = useStore.getState().project
    expect(currentIrHash(p)).not.toBe(old)
    const r = readiness(p, 'unity')
    expect(r.verdict).toBe('stale')
    expect(r.report).toMatchObject({ irHash: old, stale: true })
    expect(r.systems[0].stages.tested.state).toBe('stale')
    expect(r.systems.find((s) => s.id === 'movement')!.stages.verified).toEqual({ state: 'stale', why: `checked on 2026-11-23, export ${old.slice(0, 8)}` })
    expect(r.todo).toContainEqual(expect.objectContaining({ kind: 'stale', source: 'Engine report', lastChecked: `report of 2026-11-23, export ${old.slice(0, 8)}` }))
  })

  it('a report that does not say which export it came from, or an older bridge’s report, never makes it playable', () => {
    const p0 = useStore.getState().project
    const text = JSON.parse(report(p0))
    delete text.irHash
    expect(readiness(imported(p0, JSON.stringify(text)), 'unity').verdict).toBe('stale')
    const older = JSON.parse(report(p0))
    delete older.compiled
    delete older.tests
    delete older.prototype
    const r = readiness(imported(p0, JSON.stringify(older)), 'unity')
    expect(r.verdict).toBe('unchecked')
    expect(r.systems[0].stages).toMatchObject({ wired: { state: 'unknown' }, compiled: { state: 'unknown' }, tested: { state: 'no' } })
  })
})

describe('the lists and the report file', () => {
  it('keeps placeholders, frames, missing pieces and failed tests apart, each with source, reason and fix', () => {
    const p = buildReferenceSlice()
    ;(p.documents['technical.architecture'].data.prototype as Record<string, unknown>).settlement = true
    useStore.getState().loadProject(p, 'x')
    const r = readiness(useStore.getState().project, 'unity')
    expect(r.placeholders.length).toBeGreaterThan(0)
    expect(r.placeholders.every((t) => t.kind === 'placeholder' && t.reason.startsWith('no art in the plan') && t.fix && t.source)).toBe(true)
    expect(r.placeholders.some((t) => t.where?.id === IDS.itemCoin)).toBe(true)
    expect(r.failedTests).toEqual([])
    expect([...r.missing, ...r.frames].length).toBeGreaterThan(0)
    expect(r.verdict).toBe('notPlayable')
  })

  it('reads the new report fields, keeps them through saving, and bounds them', () => {
    const p = imported(useStore.getState().project, report(useStore.getState().project, { failed: ['TheClockRunsAtThePlannedDayLength'] }))
    const s = storedReport(p)!
    expect(s.compiled).toBe(true)
    expect(s.prototype?.wired).toContain('time')
    expect(s.tests?.[T('TheClockRunsAtThePlannedDayLength')]).toMatchObject({ r: 'failed', m: 'Expected 1 but was 0' })
    const bad = JSON.parse(report(p))
    bad.tests[0].result = 'exploded'
    expect(() => parseReport(JSON.stringify(bad), p)).toThrow(/tests\.0\.result/)
  })
})

describe('the Unity gate’s readiness step', () => {
  it('passes a passing report, and sees a failing test and a changed plan', async () => {
    const { readinessCheck } = await import('../scripts/unityGate')
    const { serializeProject } = await import('../src/core/persistence/serialize')
    const p = buildReferenceSlice()
    const plan = serializeProject(p)
    const ok = readinessCheck(plan, report(p))
    expect(ok.ok).toBe(true)
    expect(ok.detail).toMatch(/^verdict playable; \d+ systems wired, compiled and tested; one failing test → failing; changed plan → stale/)
    const bad = readinessCheck(plan, report(p, { failed: ['TheClockRunsAtThePlannedDayLength'] }))
    expect(bad.ok).toBe(false)
    expect(bad.detail).toContain('verdict failing')
    expect(bad.detail).toContain('time (tested: failed: TheClockRunsAtThePlannedDayLength)')
  })
})
