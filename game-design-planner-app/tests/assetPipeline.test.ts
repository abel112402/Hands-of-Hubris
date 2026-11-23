import { describe, expect, it } from 'vitest'
import { buildReferenceSlice } from './fixtures/referenceSlice3d'
import { buildBundle } from '../src/core/engine/bundle'
import { prototypeReport } from '../src/core/engine/capabilities'
import { assetCredits, presentation, unityPackages } from '../src/core/engine/presentation'
import { deserializeProject } from '../src/core/persistence/serialize'
import type { Project } from '../src/core/model/types'

/**
 * plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 21: the asset and presentation pipeline the export states — the
 * packages the prototype needs, the assets' sources and licences, and for UI, audio, localization and accessibility
 * what works now apart from the final quality still to make.
 */
const fs: { readFileSync: (path: string, enc: string) => string } = await import('node:fs' as string)
const AT = '2026-01-01T00:00:00.000Z'
const file = (p: Project, path: string) => buildBundle(p, 'unity', AT).files.find((f) => f.path === path)?.content
const withAssets = (p: Project, assets: Record<string, unknown>[]) => {
  p.documents['artAudio.assets'] = { ...(p.documents['artAudio.assets'] ?? {}), data: { ...(p.documents['artAudio.assets']?.data ?? {}), assets } } as Project['documents'][string]
  return p
}

describe('packages the prototype needs', () => {
  it('follow the profile and the chosen systems', () => {
    const p = buildReferenceSlice()
    expect(unityPackages(prototypeReport(p, 'unity')).map((x) => x.name)).toEqual(['com.handsofhubris.planner-bridge', 'com.handsofhubris.planner-runtime', 'com.unity.inputsystem', 'com.unity.render-pipelines.universal', 'com.unity.modules.ai', 'com.unity.test-framework'])
    const q = buildReferenceSlice()
    ;(q.documents['technical.architecture'].data.prototype as Record<string, unknown>).combat = false
    expect(unityPackages(prototypeReport(q, 'unity')).map((x) => x.name)).not.toContain('com.unity.modules.ai')
  })
})

describe('assets, sources and licences', () => {
  it('lists the planned assets in CREDITS.md and warns about a shipped asset without a licence', () => {
    const p = withAssets(buildReferenceSlice(), [
      { id: 'a1', name: 'T_Icon_Key', type: 'Texture', owner: 'Ann', status: 'Integrated', license: 'CC0 (kenney.nl)', link: 'https://kenney.nl' },
      { id: 'a2', name: 'SFX_Coin', type: 'Audio', status: 'Approved' },
      { id: 'a3', name: 'Ambience', type: 'Audio', status: 'Concept' },
    ])
    const { credits, issues } = assetCredits(p)
    expect(credits).toHaveLength(3)
    expect(issues).toEqual([expect.objectContaining({ level: 'warning', code: 'asset.noLicense', where: expect.objectContaining({ id: 'a2', field: 'license' }) })])
    const md = file(p, 'CREDITS.md')!
    expect(md).toContain('| T_Icon_Key | Texture | Integrated | Ann | CC0 (kenney.nl) | https://kenney.nl |')
    expect(md).toContain('| SFX_Coin | Audio | Approved | — | **missing** | — |')
    expect(md).toContain('| Ambience | Audio | Concept | — | — | — |')
    expect(file(p, 'README.md')).toContain('3 planned assets in `CREDITS.md`; 1 approved or integrated without a licence or source')
    expect(buildBundle(p, 'unity', AT).issues.some((i) => i.code === 'asset.noLicense')).toBe(true)
  })

  it('says when the plan lists no assets, and writes no CREDITS.md then', () => {
    const p = buildReferenceSlice()
    expect(file(p, 'CREDITS.md')).toBeUndefined()
    expect(file(p, 'README.md')).toContain('the plan lists no assets (Art & Audio › Asset Pipeline › Assets)')
  })

  it('the example plan gets its credits without warnings: its approved asset has a licence', () => {
    const p = deserializeProject(fs.readFileSync('examples/cinderholm.hohplan.json', 'utf8')).project
    expect(assetCredits(p).issues).toEqual([])
    expect(file(p, 'CREDITS.md')).toContain('| T_Icon_SteamLantern |')
  })
})

describe('presentation: what works now, and the final quality still to make', () => {
  it('covers UI, audio, localization and accessibility from the plan', () => {
    const p = buildReferenceSlice()
    p.documents['design.ui'].data.accessibility = { textScaleMin: 80, textScaleMax: 150, subtitles: true, languages: ['English', 'Hungarian'] }
    const b = buildBundle(p, 'unity', AT)
    const rows = presentation(p, b.ir, prototypeReport(p, 'unity'), 'unity')
    expect(rows.map((r) => r.area)).toEqual(['UI', 'Audio', 'Localization', 'Accessibility'])
    expect(rows[0].bound).toContain('1 planned screen as UXML')
    expect(rows[1].finalWork).toContain('the prototype plays no sound yet')
    expect(rows[2].finalWork).toContain('Translations into Hungarian')
    expect(rows[3].finalWork).toBe('The planned text scale 80–150 %, subtitles: not run by the prototype.')
    const readme = b.files.find((f) => f.path === 'README.md')!.content
    expect(readme).toContain('## Pipeline, assets and presentation')
    expect(readme).toContain('| Accessibility | Controls are rebindable in the generated input asset; nothing else is run. |')
  })

  it('a plan without a prototype gets no pipeline section', () => {
    const p = buildReferenceSlice()
    p.documents['technical.architecture'].data.prototype = {}
    expect(file(p, 'README.md')).not.toContain('## Pipeline, assets and presentation')
  })
})
