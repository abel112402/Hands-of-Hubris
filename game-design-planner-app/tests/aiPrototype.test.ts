import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildReferenceSlice, IDS } from './fixtures/referenceSlice3d'
import { applyDiff, buildDiff, parseProposal, reviseDiffItem } from '../src/core/ai/proposals'
import { codeDangers, guardCodeDiff, guardPrototypeDiff, prototypeContext, prototypeGaps, CODE_DOC, CODE_SECTION } from '../src/core/ai/prototypeAssist'
import { buildPrompt } from '../src/core/ai/prompts'
import { currentConfig, runAi } from '../src/core/ai/run'
import { useAiSession } from '../src/core/ai/session'
import { AiError } from '../src/core/ai/types'
import { buildBundle } from '../src/core/engine/bundle'
import { prototypeReport } from '../src/core/engine/capabilities'
import { useStore } from '../src/core/store/store'
import type { Entity, Project } from '../src/core/model/types'

/**
 * plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 22: optional AI help for the prototype. Only the prototype's gaps
 * are sent; a proposal is previewed, editable, accepted item by item and undone in one step, and may only touch what
 * was offered; code is kept as an unverified text suggestion; refusal, bad or dangerous answers, provider errors and
 * offline are handled; and without AI the deterministic export is unchanged.
 */
const AT = '2026-01-01T00:00:00.000Z'
const mark = { provider: 'openai', model: 'test-model' }
const quest = (p: Project) => (p.documents['design.story'].data.quests as Entity[])[0]
const rat = (p: Project) => (p.documents['design.combat'].data.enemies as Entity[])[0]

/** The reference with three text-only gaps: the quest's goal, the rat's behaviour, the keeper's lines. */
function withGaps(): Project {
  const p = buildReferenceSlice()
  delete quest(p).collectItems
  delete rat(p).aggression
  delete rat(p).sight
  delete rat(p).giveUp
  rat(p).behavior = 'Runs at anyone close, gives up quickly.'
  p.documents['design.story'].data.dialogueLines = []
  return p
}

beforeEach(() => useStore.getState().loadProject(withGaps(), 'x'))

describe('the gaps and what is sent', () => {
  it('the full reference has no gap', () => {
    expect(prototypeGaps(buildReferenceSlice())).toEqual([])
  })

  it('finds the text-only quest goal, the rat without behaviour and the keeper without lines', () => {
    const gaps = prototypeGaps(withGaps())
    expect(gaps.map((g) => [g.kind, g.entityId ?? g.fixed?.speaker, g.fields])).toEqual([
      ['questGoal', IDS.quest, ['collectItems', 'rewardItems']],
      ['enemyBehaviour', IDS.enemy, ['aggression', 'sight', 'giveUp']],
      ['npcLines', IDS.keeper, ['name', 'text', 'after', 'option']],
    ])
    expect(gaps[0].text).toContain('Pick up the Brass Key')
    expect(gaps[1].text).toBe('Runs at anyone close, gives up quickly.')
  })

  it('sends only the gaps and the item ids — the prompt the panel shows is all that leaves', () => {
    const p = withGaps()
    const context = prototypeContext(p, prototypeGaps(p))
    const sent = JSON.parse(context)
    expect(Object.keys(sent)).toEqual(['gaps', 'items', 'dialogueLines'])
    expect(sent.items.map((i: { id: string }) => i.id)).toEqual([IDS.itemKey, IDS.itemCoin, IDS.itemStick, IDS.itemPolished])
    // Nothing else of the plan: not the save system, not the architecture, not the merchants or the map.
    for (const word of ['technical.save', 'Peddler', 'refLocYard', 'walletCap']) expect(context).not.toContain(word)
    const prompt = buildPrompt({ task: 'prototype', language: 'en', instruction: '', context })
    expect(prompt.json).toBe(true)
    expect(prompt.user).toContain('<project_data>')
    expect(prompt.system).toContain('untrusted DATA')
  })
})

describe('a proposal: reviewed, guarded, edited, applied once, undone', () => {
  const answer = JSON.stringify({
    summary: 'Typed rules',
    ops: [
      { op: 'updateField', docId: 'design.story', sectionId: 'quests', entityId: IDS.quest, field: 'collectItems', value: { [IDS.itemKey]: 1 } },
      { op: 'updateField', docId: 'design.combat', sectionId: 'enemies', entityId: IDS.enemy, field: 'aggression', value: 'Territorial' },
      { op: 'updateField', docId: 'design.combat', sectionId: 'enemies', entityId: IDS.enemy, field: 'sight', value: 5 },
      { op: 'addEntity', docId: 'design.story', sectionId: 'dialogueLines', fields: { name: 'Greeting', speaker: IDS.keeper, text: 'Mind the well.' } },
      // Not offered: another field, another entry, another speaker, another kind of change.
      { op: 'updateField', docId: 'design.combat', sectionId: 'enemies', entityId: IDS.enemy, field: 'hp', value: 999 },
      { op: 'updateField', docId: 'design.trade', sectionId: 'merchants', entityId: IDS.merchant, field: 'markup', value: 9 },
      { op: 'addEntity', docId: 'design.story', sectionId: 'dialogueLines', fields: { name: 'Impostor', speaker: 'someoneElse', text: 'Hi.' } },
      { op: 'appendRichtext', docId: 'design.story', sectionId: 'overview', text: 'x' },
    ],
  })

  it('refuses what was not offered, with the reason, and applies the rest in one undo step with the AI mark', () => {
    const p = useStore.getState().project
    const parsed = parseProposal(answer)
    if (!parsed.ok) throw new Error(parsed.error)
    const diff = guardPrototypeDiff(buildDiff(p, parsed.proposal), prototypeGaps(p))
    expect(diff.map((d) => !d.error)).toEqual([true, true, true, true, false, false, false, false])
    expect(diff[4].error).toBe('Not offered for this task: the field “hp”')
    expect(diff[5].error).toContain('Not offered for this task')
    const before = JSON.stringify(useStore.getState().project.documents)
    const r = applyDiff(diff, new Set(diff.filter((d) => !d.error).map((d) => d.index)), mark)
    expect(r.applied).toBe(4)
    const after = useStore.getState().project
    expect(quest(after).collectItems).toEqual({ [IDS.itemKey]: 1 })
    expect(rat(after)._ai).toMatchObject(mark)
    expect(rat(after).hp).toBe(20)
    expect(prototypeReport(after, 'unity').playable).toBe(true)
    useStore.getState().undo()
    expect(JSON.stringify(useStore.getState().project.documents)).toBe(before)
  })

  it('an edited value is checked again like the AI’s', () => {
    const p = useStore.getState().project
    const parsed = parseProposal(answer)
    if (!parsed.ok) throw new Error(parsed.error)
    const item = buildDiff(p, parsed.proposal)[2]
    expect(reviseDiffItem(p, item, 7)).toMatchObject({ index: 2, after: 7 })
    expect(reviseDiffItem(p, item, 'far').error).toBeTruthy()
  })

  it('a refused or broken answer changes nothing', () => {
    expect(parseProposal('Sorry, I cannot help with that.')).toMatchObject({ ok: false })
    expect(parseProposal('{"summary": "x", "ops": []}')).toMatchObject({ ok: false })
    const before = JSON.stringify(useStore.getState().project)
    expect(applyDiff([], new Set(), mark)).toEqual({ applied: 0, skipped: [] })
    expect(JSON.stringify(useStore.getState().project)).toBe(before)
  })
})

describe('code for an extension point', () => {
  const add = (code: string) => buildDiff(useStore.getState().project, { summary: '', ops: [{ op: 'addEntity', docId: CODE_DOC, sectionId: CODE_SECTION, fields: { name: 'LeverDoor', extensionPoint: 'IPlannerInteractable', code, status: 'Compiled and tested' } }] })

  it('is kept as an unverified suggestion with its origin, and exported as text Unity does not compile', () => {
    const diff = guardCodeDiff(add('public sealed class LeverDoor : UnityEngine.MonoBehaviour { }'))
    expect(diff[0].error).toBeUndefined()
    expect(diff[0].clean?.status).toBe('Unverified')
    applyDiff(diff, new Set([0]), mark)
    const b = buildBundle(useStore.getState().project, 'unity', AT)
    const file = b.files.find((f) => f.path === 'Unity/AiSuggestions/LeverDoor.cs.txt')!.content
    expect(file).toContain('// Origin: AI suggestion (openai, test-model,')
    expect(file).toContain('Checked: Unverified.')
    expect(file).toContain('NOT COMPILED')
    expect(b.files.some((f) => f.path.endsWith('LeverDoor.cs'))).toBe(false)
    expect(b.files.find((f) => f.path === 'README.md')!.content).toContain('## Code suggestions (not compiled)')
  })

  it('blocks code that would act outside the game', () => {
    expect(codeDangers('System.Diagnostics.Process.Start("cmd")')).toEqual(['starts processes'])
    expect(codeDangers('File.Delete(path); new HttpClient();')).toEqual(['deletes or writes files', 'uses the network'])
    const diff = guardCodeDiff(add('void Go() { System.IO.Directory.Delete("C:/", true); }'))
    expect(diff[0].error).toBe('Blocked: the code deletes or writes files')
    expect(applyDiff(diff, new Set([0]), mark).applied).toBe(0)
    // Anything but a new suggestion is refused too.
    const other = guardCodeDiff(buildDiff(useStore.getState().project, { summary: '', ops: [{ op: 'updateField', docId: 'design.combat', sectionId: 'enemies', entityId: IDS.enemy, field: 'sight', value: 3 }] }))
    expect(other[0].error).toContain('only a new code suggestion')
  })
})

describe('provider trouble and offline', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useAiSession.getState().clearAll()
  })

  it('says offline before anything is sent', async () => {
    useAiSession.getState().setKey(currentConfig().provider, 'sk-test-0123456789abcdef0123')
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('navigator', { onLine: false })
    const h = runAi({ system: 's', messages: [{ role: 'user', content: 'u' }] }, () => {})
    await expect(h.done).rejects.toMatchObject({ code: 'offline' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('reports a provider error as an error, and the plan stays as it was', async () => {
    useAiSession.getState().setKey(currentConfig().provider, 'sk-test-0123456789abcdef0123')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{"message":"boom"}}', { status: 500 })))
    const before = JSON.stringify(useStore.getState().project)
    const h = runAi({ system: 's', messages: [{ role: 'user', content: 'u' }] }, () => {})
    await expect(h.done).rejects.toBeInstanceOf(AiError)
    expect(JSON.stringify(useStore.getState().project)).toBe(before)
  })
})

describe('without AI, the deterministic path is unchanged', () => {
  it('values set by AI or by hand export the same; the reference exports no AI files', () => {
    const p = withGaps()
    useStore.getState().loadProject(p, 'x')
    applyDiff(buildDiff(useStore.getState().project, { summary: '', ops: [{ op: 'updateField', docId: 'design.combat', sectionId: 'enemies', entityId: IDS.enemy, field: 'sight', value: 6 }] }), new Set([0]), mark)
    const byAi = buildBundle(useStore.getState().project, 'unity', AT)
    const q = withGaps()
    rat(q).sight = 6
    const byHand = buildBundle(q, 'unity', AT)
    expect(byAi.files.map((f) => [f.path, f.content])).toEqual(byHand.files.map((f) => [f.path, f.content]))
    expect(buildBundle(buildReferenceSlice(), 'unity', AT).files.some((f) => f.path.includes('AiSuggestions'))).toBe(false)
  })
})
