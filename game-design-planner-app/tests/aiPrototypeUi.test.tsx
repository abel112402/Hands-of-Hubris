import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '../src/core/i18n'
import { AiPanel } from '../src/ui/ai/AiPanel'
import { useAiSession } from '../src/core/ai/session'
import { currentConfig } from '../src/core/ai/run'
import { useStore } from '../src/core/store/store'
import { buildReferenceSlice, IDS } from './fixtures/referenceSlice3d'
import type { Entity } from '../src/core/model/types'

/** plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 22: the two prototype tasks in the AI panel. */
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAiSession.getState().clearAll()
})

function open() {
  useAiSession.getState().setKey(currentConfig().provider, 'sk-test-0123456789abcdef0123')
  render(<MemoryRouter><AiPanel docId="design.story" sectionId="quests" /></MemoryRouter>)
  return screen.getByLabelText('Task') as HTMLSelectElement
}

describe('AI panel: typed rules for the prototype', () => {
  it('previews exactly the gaps it will send, and nothing goes out before Send', () => {
    const p = buildReferenceSlice()
    delete (p.documents['design.story'].data.quests as Entity[])[0].collectItems
    useStore.getState().loadProject(p, 'x')
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    fireEvent.change(open(), { target: { value: 'prototype' } })
    expect(screen.getByText(/Only the prototype’s gaps are sent/)).toBeTruthy()
    expect(screen.queryByText('Context')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show exact text to be sent' }))
    const payload = document.querySelector('.ai-payload')!.textContent!
    expect(payload).toContain(`"entityId": "${IDS.quest}"`)
    expect(payload).toContain('"collectItems"')
    expect(payload).not.toContain('Peddler')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('says so when the prototype has no gap', async () => {
    useStore.getState().loadProject(buildReferenceSlice(), 'x')
    fireEvent.change(open(), { target: { value: 'prototype' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(screen.getByText('The prototype has no gap a typed rule would fill.')).toBeTruthy())
  })
})

describe('AI panel: code for an extension point', () => {
  it('offers the extension points and says the code is stored unverified and never compiled', () => {
    useStore.getState().loadProject(buildReferenceSlice(), 'x')
    fireEvent.change(open(), { target: { value: 'code' } })
    const ep = screen.getByLabelText('Extension point') as HTMLSelectElement
    expect([...ep.options].map((o) => o.value)).toEqual(['IPlannerInteractable', 'IPlannerDamageFormula', 'IPlannerService', 'PlannerDialogueLineShown handler'])
    expect(screen.getByText(/exported as .cs.txt, which Unity does not compile/)).toBeTruthy()
    fireEvent.change(ep, { target: { value: 'IPlannerDamageFormula' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show exact text to be sent' }))
    expect(document.querySelector('.ai-payload')!.textContent).toContain('"extensionPoint": "IPlannerDamageFormula"')
  })
})
