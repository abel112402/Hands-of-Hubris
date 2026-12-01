import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import '../src/core/i18n'
import { App } from '../src/App'
import { useStore } from '../src/core/store/store'
import { DATA_DOC } from '../src/core/dataDriven'
import { applyReport, currentIrHash, parseReport, type EngineReport } from '../src/core/engine/report'
import { prototypeProfile } from '../src/core/engine/capabilities'
import { EVIDENCE } from '../src/core/engine/evidence'
import { verifications } from '../src/core/engine/readiness'
import type { Project } from '../src/core/model/types'
import { buildReferenceSlice } from './fixtures/referenceSlice3d'

/** plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 23: the readiness panel and its to-do list in Engine export. */
afterEach(cleanup)

function withReport(p: Project, failed: string[] = []): Project {
  const systems = prototypeProfile(p).systems
  const tests = [...new Set(systems.flatMap((s) => EVIDENCE[s].tests))].map((t) => ({ name: `X.PlannerPrototypeSceneTests.${t}`, result: failed.includes(t) ? 'failed' : 'passed', at: '2026-11-23T10:00:00.000Z', irHash: currentIrHash(p) }))
  const text = JSON.stringify({ format: 'hoh-engine-report', v: 1, engine: 'unity', generatedAt: '2026-11-23T10:00:00.000Z', irHash: currentIrHash(p), compiled: true, tests, prototype: { scene: 'S.unity', upToDate: true, wired: systems } })
  applyReport(p, parseReport(text, p).report as EngineReport)
  return p
}

async function open(p: Project) {
  useStore.getState().loadProject(p, 'x')
  window.location.hash = `#/doc/${DATA_DOC}?s=schemas`
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Engine export' }))
  return screen.findByRole('region', { name: 'Readiness' })
}

describe('Readiness panel', () => {
  it('a failing test: the prototype panel does not say playable, and the to-do list opens on the failed test', async () => {
    const panel = await open(withReport(buildReferenceSlice(), ['TheQuestCompletesOnlyByPlayingAndRewardsOnce']))
    const proto = screen.getByRole('region', { name: 'Playable prototype' })
    expect(within(proto).getByRole('status').textContent).toMatch(/^✗ Not playable — 1 test fails in the engine\./)
    expect(within(panel).getByRole('status').textContent).toContain('Not playable: 1 test fails in the engine.')
    expect(within(panel).getByLabelText('Kinds of work left').textContent).toContain('Failed tests: 1')
    fireEvent.click(within(proto).getByRole('button', { name: 'Open the to-do list' }))
    expect((document.getElementById('readiness-todo') as HTMLDetailsElement).open).toBe(true)
    const first = within(within(panel).getByRole('list', { name: 'To-do' })).getAllByRole('listitem')[0]
    expect(first.textContent).toContain('Failed test')
    expect(first.textContent).toContain('TheQuestCompletesOnlyByPlayingAndRewardsOnce')
    expect(first.textContent).toContain('Fix: Run the tests in Unity')
  })

  it('all passing: playable; marking a system checked by hand is one undo step and changes no plan content', async () => {
    const panel = await open(withReport(buildReferenceSlice()))
    expect(within(screen.getByRole('region', { name: 'Playable prototype' })).getByRole('status').textContent).toMatch(/^✓ Playable — every chosen system/)
    const documents = JSON.stringify(useStore.getState().project.documents)
    const box = within(panel).getByRole('checkbox', { name: 'Checked by hand: Inventory' })
    fireEvent.click(box)
    expect(verifications(useStore.getState().project).inventory?.irHash).toBe(currentIrHash(useStore.getState().project))
    expect(JSON.stringify(useStore.getState().project.documents)).toBe(documents)
    useStore.getState().undo()
    expect(verifications(useStore.getState().project).inventory).toBeUndefined()
  })

  it('shows the support profile and the known issues (phase 24)', async () => {
    const panel = await open(withReport(buildReferenceSlice()))
    const d = within(panel).getByLabelText('Support profile and known issues')
    expect(d.textContent).toContain('this plan is the profile')
    expect(within(d).getAllByRole('listitem').length).toBeGreaterThan(5)
    expect(within(d).getByRole('list', { name: 'Known issues' }).textContent).toContain('Unity 2022.3 LTS is checked by importing')
  })
})
