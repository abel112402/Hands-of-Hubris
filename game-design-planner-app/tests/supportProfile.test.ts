import { describe, expect, it } from 'vitest'
import { buildReferenceSlice } from './fixtures/referenceSlice3d'
import { checkPackages, KNOWN_ISSUES, playerBudgets, profileFit, SUPPORT_PROFILE, versionAtLeast } from '../src/core/engine/supportProfile'
import { almostDoneOf, profileStep, qualityArgs, renderMarkdown, type EditorRun, type GateReport } from '../scripts/unityGate'
import { buildBundle } from '../src/core/engine/bundle'
import { serializeProject } from '../src/core/persistence/serialize'
import type { Entity } from '../src/core/model/types'

/**
 * plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 24: the support profile (versions, packages, what modules need),
 * the player's budgets from the plan, the “almost done base” of chapter 4 from the gate's steps, and the known issues
 * shown in the export README and the gate report.
 */
const U6 = { 'com.unity.inputsystem': '1.13.0', 'com.unity.nuget.newtonsoft-json': '3.2.1', 'com.unity.render-pipelines.universal': '17.0.4', 'com.unity.test-framework': '1.4.6' }
const LTS = { 'com.unity.inputsystem': '1.7.0', 'com.unity.nuget.newtonsoft-json': '3.2.1', 'com.unity.render-pipelines.universal': '14.0.11', 'com.unity.test-framework': '1.1.33' }

describe('versions and packages', () => {
  it('compares dotted versions, ignoring suffixes', () => {
    expect(versionAtLeast('17.0.4', '17.0.0')).toBe(true)
    expect(versionAtLeast('1.1.33', '1.1.0')).toBe(true)
    expect(versionAtLeast('1.6.3', '1.7.0')).toBe(false)
    expect(versionAtLeast('0.16.0 (local)', '0.15.0')).toBe(true)
    expect(versionAtLeast('6000.0.40f1', '6000.0')).toBe(true)
  })

  it('holds both supported editors to their packages, and says what is missing or too old', () => {
    expect(profileStep('6000.0.40f1', U6)).toMatchObject({ status: 'passed' })
    expect(profileStep('2022.3.21f1', LTS)).toMatchObject({ status: 'passed' })
    expect(profileStep('2022.3.21f1', LTS).detail).toContain('✓ URP 14.0.11 (≥ 14.0.0)')
    const old = profileStep('2022.3.21f1', { ...LTS, 'com.unity.inputsystem': '1.6.3' })
    expect(old.status).toBe('failed')
    expect(old.detail).toContain('✗ Input System 1.6.3 (≥ 1.7.0)')
    const noUrp: Record<string, string> = { ...U6 }
    delete noUrp['com.unity.render-pipelines.universal']
    expect(profileStep('6000.0.40f1', noUrp).detail).toContain('✗ URP missing')
    expect(profileStep('2021.3.1f1', LTS)).toMatchObject({ status: 'failed', detail: expect.stringContaining('is not in the profile') })
    // The 2022.3 floor is part of the profile: it is not dropped quietly.
    expect(SUPPORT_PROFILE.editors.map((e) => e.label)).toEqual(['2022.3 LTS', 'Unity 6'])
    expect(checkPackages('2022.3.0f1', LTS).line).toBe('2022')
  })
})

describe('the plan and its budgets', () => {
  it('the reference is the profile; another platform is not', () => {
    expect(profileFit(buildReferenceSlice())).toEqual({ fits: true, differences: [] })
    const p = buildReferenceSlice()
    ;(p.documents['technical.architecture'].data.prototype as Record<string, unknown>).platform = 'macOS'
    expect(profileFit(p).differences).toEqual(['platform: macOS (the profile is Windows)'])
  })

  it('takes the frame time and memory budgets of the platform (fps and GB converted), and the gate passes them to the player', () => {
    const p = buildReferenceSlice()
    expect(playerBudgets(p, 'Windows')).toEqual({ frameMs: 16.7, memoryMb: 2048, used: ['Frame time: 16.7 ms', 'Memory: 2048 MB'] })
    expect(playerBudgets(p, 'Android')).toEqual({ used: [] })
    p.documents['technical.performance'].data.budgets = [
      { id: 'a', name: 'Frame rate', platform: '', metric: 'FPS', target: 30, unit: 'fps' },
      { id: 'b', name: 'RAM', platform: 'Windows', metric: 'Memory', target: 1.5, unit: 'GB' },
      { id: 'c', name: 'Draw calls', platform: 'Windows', metric: 'Draw calls', target: 500, unit: '' },
    ] as Entity[]
    const b = playerBudgets(p, 'Windows')
    expect(b.frameMs).toBeCloseTo(33.333, 2)
    expect(b.memoryMb).toBe(1536)
    expect(qualityArgs(serializeProject(buildReferenceSlice())).args).toEqual(['-hohFrameBudgetMs', '16.7', '-hohMemoryBudgetMb', '2048'])
  })
})

describe('the almost done base', () => {
  const run = (version: string, mode: 'full' | 'compile', ids: string[], failed: string[] = []): EditorRun => ({
    editor: '', version, mode, project: '', packages: {},
    steps: [...ids, ...failed].map((id) => ({ id, title: id, status: failed.includes(id) ? 'failed' : 'passed', detail: '', seconds: 0 })),
  })
  const FULL = ['export', 'project', 'prepare', 'import', 'validate', 'profile', 'scene', 'buildScenes', 'editmode', 'playmode', 'player', 'quality', 'selftest', 'saveload', 'coverage', 'readiness', 'reimport', 'art', 'change']
  const FLOOR = ['export', 'project', 'prepare', 'import', 'validate', 'profile', 'editmode']
  const report = (editors: EditorRun[], extra: Partial<GateReport> = {}): GateReport => ({ startedAt: '', plan: '', breaks: [], editors, overall: 'passed', ...extra })
  const plan = serializeProject(buildReferenceSlice())

  it('is met when every criterion’s steps passed on Unity 6 and on 2022.3, for a plan of the profile', () => {
    const a = almostDoneOf(report([run('6000.0.40f1', 'full', FULL), run('2022.3.21f1', 'compile', FLOOR)]), plan)
    expect(a.met).toBe(true)
    expect(a.criteria.map((c) => c.ok)).toEqual([true, true, true, true, true, true])
    expect(a.notes).toEqual([])
  })

  it('is not met when a check failed, when 2022.3 did not run, or when the plan was changed on purpose', () => {
    const quality = almostDoneOf(report([run('6000.0.40f1', 'full', FULL.filter((x) => x !== 'quality'), ['quality']), run('2022.3.21f1', 'compile', FLOOR)]), plan)
    expect(quality.met).toBe(false)
    expect(quality.criteria.find((c) => !c.ok)).toMatchObject({ evidence: 'not shown: quality (Unity 6)' })
    const noFloor = almostDoneOf(report([run('6000.0.40f1', 'full', FULL)]), plan)
    expect(noFloor.met).toBe(false)
    expect(noFloor.notes[0]).toContain('2022.3 LTS')
    expect(noFloor.criteria.find((c) => c.text.startsWith('The supported Unity versions'))!.evidence).toBe('not shown: profile (2022.3)')
    expect(almostDoneOf(report([run('6000.0.40f1', 'full', FULL), run('2022.3.21f1', 'compile', FLOOR)], { breaks: ['no-interact'] }), plan).met).toBe(false)
  })

  it('the gate report shows the verdict, the criteria and the known issues', () => {
    const r = report([run('6000.0.40f1', 'full', FULL), run('2022.3.21f1', 'compile', FLOOR)])
    r.almostDone = almostDoneOf(r, plan)
    const md = renderMarkdown(r)
    expect(md).toContain(`## Almost done base: MET for ${SUPPORT_PROFILE.label}`)
    expect(md).toContain('| The test build meets the plan’s budgets; its input and UI work; saves of earlier builds load. | ✅ | quality |')
    expect(md).toContain('## Support profile and known issues')
    for (const k of KNOWN_ISSUES) expect(md).toContain(k.text)
  })
})

describe('the export README', () => {
  it('states the profile, the versions and packages, what is outside it and the known issues — only for a Unity prototype', () => {
    const readme = (p = buildReferenceSlice(), engine: 'unity' | 'godot' = 'unity') => buildBundle(p, engine, '2026-01-01T00:00:00.000Z').files.find((f) => f.path === 'README.md')!.content
    const text = readme()
    expect(text).toContain('## Support profile and known issues')
    expect(text).toContain('**2022.3 LTS** (the lowest supported version): import, compile, validate, EditMode tests.')
    expect(text).toContain('URP (`com.unity.render-pipelines.universal`) ≥ 14.0.0 on 2022.3, ≥ 17.0.0 on Unity 6')
    expect(text).toContain('**Known issues:**')
    expect(text.indexOf('## Placeholders and manual work')).toBeLessThan(text.indexOf('## Support profile and known issues'))
    expect(readme(buildReferenceSlice(), 'godot')).not.toContain('Support profile')
    const none = buildReferenceSlice()
    none.documents['technical.architecture'].data.prototype = {}
    expect(readme(none)).not.toContain('Support profile')
  })
})
