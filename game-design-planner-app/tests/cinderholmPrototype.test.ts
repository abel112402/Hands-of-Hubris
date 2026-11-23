import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject } from '../src/core/persistence/serialize'
import { prototypeReport, wantsPrototype } from '../src/core/engine/capabilities'
import { buildBundle } from '../src/core/engine/bundle'
import { profileFit } from '../src/core/engine/supportProfile'
import { placements } from '../src/core/gameplay'
import { buildCinderholmPrototype, CINDERHOLM_PROTOTYPE_FILE, CPT } from './fixtures/cinderholmPrototype'
import type { Entity } from '../src/core/model/types'

/**
 * examples/cinderholm-prototype.hohplan.json: Cinderholm with the data a playable Unity prototype needs, made from its
 * own content by tests/fixtures/cinderholmPrototype.ts. Run with UPDATE_REFERENCE_FIXTURES=1 to rewrite the file.
 */
const fs: { readFileSync: (p: string, e: string) => string; writeFileSync: (p: string, t: string) => void; existsSync: (p: string) => boolean } = await import('node:fs' as string)
const env: Record<string, string | undefined> = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env) ?? {}
const text = serializeProject(buildCinderholmPrototype()) + '\n'
if (env.UPDATE_REFERENCE_FIXTURES) fs.writeFileSync(CINDERHOLM_PROTOTYPE_FILE, text)
const loaded = () => deserializeProject(fs.readFileSync(CINDERHOLM_PROTOTYPE_FILE, 'utf8'))

describe('Cinderholm as a playable prototype', () => {
  it('the example file is current and loads without warnings', () => {
    expect(fs.existsSync(CINDERHOLM_PROTOTYPE_FILE), `${CINDERHOLM_PROTOTYPE_FILE} is missing; run the tests with UPDATE_REFERENCE_FIXTURES=1`).toBe(true)
    expect(fs.readFileSync(CINDERHOLM_PROTOTYPE_FILE, 'utf8').replace(/\r\n/g, '\n'), `${CINDERHOLM_PROTOTYPE_FILE} is out of date; run the tests with UPDATE_REFERENCE_FIXTURES=1`).toBe(text)
    expect(loaded().warnings).toEqual([])
  })

  it('is playable in Unity with every system but settlement, and is the supported profile', () => {
    const p = loaded().project
    const r = prototypeReport(p, 'unity')
    expect(r.playable).toBe(true)
    expect(r.systems.map((s) => s.id)).toEqual(['movement', 'interaction', 'inventory', 'quests', 'saveLoad', 'crafting', 'combat', 'dialogue', 'progression', 'trade', 'time'])
    expect(r.systems.every((s) => s.missing.length === 0)).toBe(true)
    expect(profileFit(p).fits).toBe(true)
  })

  it('exports with no errors (what --strict needs), with the prototype scene World and the README’s profile section', () => {
    const b = buildBundle(loaded().project, 'unity', '2026-01-01T00:00:00.000Z')
    expect(b.issues.filter((i) => i.level === 'error')).toEqual([])
    // The data schemas match Cinderholm's content: nothing required is left empty, so the engine's validation passes.
    expect(b.issues.filter((i) => i.code.startsWith('record.') && i.level !== 'info').map((i) => i.message)).toEqual([])
    const readme = b.files.find((f) => f.path === 'README.md')!.content
    expect(readme).toContain('## Support profile and known issues')
    expect(b.ir.gameplay?.scene).toMatchObject({ location: CPT.oakham })
  })

  it('places the player, the ingots, the crystal, Old Maren, the peddler and the swarmling on Oakham', () => {
    const roles = placements(loaded().project).placements.map((x) => x.role).sort()
    expect(roles).toEqual(['enemy', 'item', 'item', 'merchant', 'npc', 'player'])
  })

  it('the quest is crafted: two ingots and the crystal make a Steam lantern (Brass gear in between)', () => {
    const p = loaded().project
    const recipes = p.documents['design.items'].data.recipes as Entity[]
    const gear = recipes.find((r) => r.result === CPT.gear)!
    const lantern = recipes.find((r) => r.result === CPT.lantern)!
    expect(gear).toMatchObject({ ingredients: { [CPT.ingot]: 1 }, outputQty: 2 })
    expect(lantern.ingredients).toEqual({ [CPT.gear]: 2, [CPT.ingot]: 1, [CPT.crystal]: 1 })
    const quest = (p.documents['design.story'].data.quests as Entity[]).find((q) => q.id === CPT.quest)!
    expect(quest.collectItems).toEqual({ [CPT.lantern]: 1 })
  })

  it('leaves examples/cinderholm.hohplan.json as it was: no prototype asked for there', () => {
    expect(wantsPrototype(deserializeProject(fs.readFileSync('examples/cinderholm.hohplan.json', 'utf8')).project)).toBe(false)
  })
})
