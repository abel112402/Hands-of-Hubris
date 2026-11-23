import { mapNav } from '../../src/core/location/analysis'
import { deserializeProject } from '../../src/core/persistence/serialize'
import type { Entity, Project } from '../../src/core/model/types'

/**
 * Cinderholm as a playable Unity prototype: the example plan (examples/cinderholm.hohplan.json, left as it is) with the
 * prototype choices and the typed gameplay data it lacks, all taken from its own content — Oakham, Tess, the Wandering
 * peddler, a Greenhollow swarmling, the Tinker's wrench, the first quest “Washed ashore” (salvage two Metal ingots) and
 * the crafting chain Metal ingot → Brass gear → Steam lantern for “The old lighthouse”, which follows it in the quest
 * graph. Old Maren is not placed: her lighthouse decision opens only at the fourth quest of the story. Every added value is explicit here;
 * nothing is guessed by the exporter. `tests/cinderholmPrototype.test.ts` writes it to
 * examples/cinderholm-prototype.hohplan.json (UPDATE_REFERENCE_FIXTURES=1).
 */
export const CINDERHOLM_PROTOTYPE_NAME = 'Cinderholm — playable prototype'
export const CINDERHOLM_PROTOTYPE_FILE = 'examples/cinderholm-prototype.hohplan.json'

/** Ids of Cinderholm's own entries the prototype uses, and of the entries it adds (prefix cpt). */
export const CPT = {
  oakham: 'qwk8gK9V',
  worldScene: 'Q4E1Cfja',
  tess: '_PW-1qPB',
  firstQuest: '1UImIJ2K',
  tea: '9PRlAwsE',
  longsword: 'eoaOZlpo',
  peddler: '_2vxGBs5',
  swarmling: 'EPNn63CF',
  quest: 'iQBA3cnJ',
  ingot: 'wSbjiFu4',
  crystal: 'PpPBNyOw',
  gear: '0x45uGkj',
  lantern: 'KD2ZNQQW',
  tonic: 'y0CBFtVA',
  wrench: 'ImLUI1dA',
  saveModule: 'mhthdp-g',
  hud: 'jWykWjSc',
  // Added:
  start: 'cptObjStart',
  ingots: 'cptObjIngot',
  crystalSpot: 'cptObjCryst',
  tessSpot: 'cptObjTess',
  tessGreet: 'cptLnTess1',
  tessMetal: 'cptLnTess2',
  tessNo: 'cptLnTess3',
  peddlerSpot: 'cptObjPeddl',
  swarmSpot: 'cptObjSwarm',
  swarmRun: 'cptObjSwRun',
} as const

const fs: { readFileSync: (p: string, e: string) => string } = await import('node:fs' as string)

const list = (p: Project, doc: string, section: string): Entity[] => {
  const v = p.documents[doc]?.data[section]
  if (!Array.isArray(v)) throw new Error(`Cinderholm has no ${doc} › ${section}`)
  return v as Entity[]
}
const byId = (p: Project, doc: string, section: string, id: string): Entity => {
  const e = list(p, doc, section).find((x) => x.id === id)
  if (!e) throw new Error(`Cinderholm has no ${doc} › ${section} entry ${id}`)
  return e
}

export function buildCinderholmPrototype(): Project {
  const p = deserializeProject(fs.readFileSync('examples/cinderholm.hohplan.json', 'utf8')).project
  p.meta.name = CINDERHOLM_PROTOTYPE_NAME

  // ---- Oakham: where things stand, on open ground found on its own map (deterministic: first fitting cell in row order) ----
  const oakham = byId(p, 'design.world', 'locations', CPT.oakham)
  const map = oakham.map as { w: number; h: number; layers: Record<string, { objects: Record<string, unknown>[] }> }
  const nav = mapNav(map as never)
  const objects = Object.values(map.layers).flatMap((l) => l.objects) as { kind: string; x: number; y: number }[]
  const well = objects.find((o) => o.kind === 'well')!
  const plaza = objects.find((o) => o.kind === 'plaza') ?? well
  const m = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) / nav.cell
  const open = (c: number, r: number) => c > 1 && r > 1 && c < nav.cols - 2 && r < nav.rows - 2 && [-2, -1, 0, 1, 2].every((dr) => [-2, -1, 0, 1, 2].every((dc) => nav.cost[(r + dr) * nav.cols + (c + dc)] > 0))
  const find = (ok: (at: { x: number; y: number }) => boolean, what: string) => {
    for (let r = 2; r < nav.rows - 2; r++)
      for (let c = 2; c < nav.cols - 2; c++) {
        const at = { x: (c + 0.5) * nav.cell, y: (r + 0.5) * nav.cell }
        if (open(c, r) && ok(at)) return at
      }
    throw new Error(`No open ground in Oakham for ${what}`)
  }
  // The player starts on the square by the well; the ingots lie by the well, the crystal farther off.
  const start = find((at) => m(at, plaza) <= 6 && m(at, well) >= 4, 'the player start')
  const ingots = find((at) => m(at, well) <= 5 && m(at, start) >= 4, 'the metal ingots')
  const tess = find((at) => m(at, start) >= 4 && m(at, start) <= 7 && m(at, ingots) >= 4, 'Tess')
  const peddler = find((at) => m(at, start) >= 6 && m(at, start) <= 10 && m(at, ingots) >= 4 && m(at, tess) >= 4, 'the peddler')
  const crystal = find((at) => m(at, start) >= 10 && m(at, start) <= 16 && [ingots, tess, peddler].every((q) => m(at, q) >= 5), 'the aether crystal')
  const swarm = find((at) => m(at, start) >= 18 && m(at, start) <= 28 && [ingots, tess, peddler, crystal].every((q) => m(at, q) >= 12), 'the swarmling')
  const run = [swarm, find((at) => m(at, swarm) >= 2.5 && m(at, swarm) <= 3.5 && m(at, start) >= 16, 'the swarmling’s run')]
  const marker = (id: string, at: { x: number; y: number }, label: string, spawn: Record<string, unknown>) => ({ id, kind: 'marker', x: at.x, y: at.y, w: 18, h: 18, label, props: { type: 'npc' }, pinned: true, spawn })
  const layer = Object.values(map.layers).at(-1)!
  layer.objects.push(
    marker(CPT.start, start, 'Player start', { role: 'player' }),
    marker(CPT.ingots, ingots, 'Metal ingots', { role: 'item', refId: CPT.ingot, count: 2 }),
    marker(CPT.crystalSpot, crystal, 'Aether crystal', { role: 'item', refId: CPT.crystal, count: 1 }),
    marker(CPT.tessSpot, tess, 'Tess', { role: 'npc', refId: CPT.tess }),
    marker(CPT.peddlerSpot, peddler, 'Wandering peddler', { role: 'merchant', refId: CPT.peddler }),
    { id: CPT.swarmRun, kind: 'road', x: swarm.x, y: swarm.y, rank: 'alley', label: 'Swarmling run', pinned: true, points: run.map((q) => [q.x, q.y]) },
    marker(CPT.swarmSpot, swarm, 'Greenhollow swarmling', { role: 'enemy', refId: CPT.swarmling, route: CPT.swarmRun }),
  )
  oakham.map = { ...map }

  // ---- Data schemas: say where each field's value is in Cinderholm's content, and make optional what its content does
  // not have, so the engine's validation passes (the original example leaves these to be filled). ----
  const schema = (name: string, change: Partial<Entity>) => {
    const s = list(p, 'technical.dataDriven', 'schemas').find((x) => x.name === name)
    if (!s) throw new Error(`Cinderholm has no data schema ${name}`)
    Object.assign(s, change)
  }
  // Buildings belong to settlement, which the prototype does not run; Cinderholm gives them no costs, workers or footprints.
  schema('Building', { required: ['name: string', 'prefab: Prefab'], optional: ['buildCost: Item[]', 'workers: int', 'footprint: Vector2', 'produces: Recipe[]'] })
  // Recipes: the item inputs and the result are Cinderholm's ingredients and result; recipes of raw resources have no item
  // inputs; craft time and stations are not run by the prototype (its stations are not Building records).
  schema('Recipe', { required: ['output: Item', 'outputQty: int'], optional: ['inputs: Item[]', 'seconds: float', 'station: string'], fieldMap: ['inputs ← ingredients', 'output ← result'] })
  // Quests: the title is the name; giver and steps are not typed in Cinderholm; the item reward is the typed reward.
  schema('Quest', { required: ['title: localizedString'], optional: ['giver: string', 'steps: string[]', 'rewards: Item[]', 'requires: Quest[]'], fieldMap: ['rewards ← rewardItems'] })
  // Items without a stack size are carried one per slot.
  for (const item of list(p, 'design.items', 'items')) if (typeof item.stack !== 'number') item.stack = 1
  // Recipes without an output quantity make one.
  for (const r of list(p, 'design.items', 'recipes')) if (typeof r.outputQty !== 'number') r.outputQty = 1

  // ---- Technical Architecture › Playable prototype: the supported profile and every system but settlement ----
  p.documents['technical.architecture'].data.prototype = {
    dimension: '3D',
    perspective: 'Third-person',
    renderPipeline: 'URP',
    platform: 'Windows',
    movement: true,
    interaction: true,
    inventory: true,
    quests: true,
    saveLoad: true,
    crafting: true,
    combat: true,
    dialogue: true,
    progression: true,
    trade: true,
    time: true,
    weapon: CPT.wrench,
    locations: [CPT.oakham],
    scene: CPT.worldScene,
  }

  // ---- Controls: what each key does in the prototype (Cinderholm's own keys; Attack, crafting and quick save/load added) ----
  const controls = list(p, 'design.ui', 'controls')
  const drive = (name: string, drives: string, key?: string) => {
    const c = controls.find((x) => x.name === name)
    if (!c) throw new Error(`Cinderholm has no control ${name}`)
    c.drives = drives
    if (key) c.key = key
  }
  drive('Move forward', 'Move forward')
  drive('Move back', 'Move back')
  drive('Move left', 'Move left')
  drive('Move right', 'Move right')
  drive('Interact', 'Interact')
  drive('Attack', 'Attack', 'F')
  controls.push(
    { id: 'cptCtlCraft', name: 'Crafting', category: 'Menus', rebindable: true, key: 'C', drives: 'Open crafting' },
    { id: 'cptCtlQSave', name: 'Quick save', category: 'System', rebindable: true, key: 'F5', drives: 'Quick save' },
    { id: 'cptCtlQLoad', name: 'Quick load', category: 'System', rebindable: true, key: 'F9', drives: 'Quick load' },
  )
  Object.assign(p.documents['design.player'].data.controls as Record<string, unknown>, { moveSpeed: 4.5, cameraDistance: 4.5, cameraHeight: 2, interactRange: 2, attackRange: 1.6 })

  // ---- The first quest: salvage the two ingots by the well (it is the start of Cinderholm's quest graph) ----
  Object.assign(byId(p, 'design.story', 'quests', CPT.firstQuest), {
    collectItems: { [CPT.ingot]: 2 },
    rewardItems: { [CPT.tea]: 1 },
    rewardXp: 40,
  })
  // ---- Tess: a conversation with an option that gives an ingot, once ----
  list(p, 'design.story', 'dialogueLines').push(
    { id: CPT.tessGreet, name: 'Tess greets', speaker: CPT.tess, text: 'The storm took half my stock. You look like someone who can use a wrench.' },
    { id: CPT.tessMetal, name: 'Metal to spare', speaker: CPT.tess, after: CPT.tessGreet, option: 'Any metal to spare?', text: 'One ingot. Bring the old lamp back to life.', giveItems: { [CPT.ingot]: 1 } },
    { id: CPT.tessNo, name: 'Not now', speaker: CPT.tess, after: CPT.tessGreet, option: 'Not now.', text: 'Suit yourself.' },
  )
  // ---- The Balance plan's data check says item values are 1–100; the Iron longsword's 1100 broke it ----
  byId(p, 'design.items', 'items', CPT.longsword).value = 100
  // ---- The next quest: craft a Steam lantern for the old lighthouse ----
  Object.assign(byId(p, 'design.story', 'quests', CPT.quest), {
    collectItems: { [CPT.lantern]: 1 },
    rewardItems: { [CPT.tonic]: 1 },
    rewardXp: 120,
    rewardMoney: 15,
  })
  // ---- The swarmling: when it notices the player and when it gives up ----
  Object.assign(byId(p, 'design.combat', 'enemies', CPT.swarmling), { speed: 2.5, sight: 7, giveUp: 14 })
  // ---- Money for the peddler ----
  p.documents['design.trade'].data.money = { startingMoney: 30, walletCap: 9999 }

  // ---- HUD: the inventory grid (the HUD has the quest tracker, health and the clock already) ----
  const hud = byId(p, 'design.ui', 'screens', CPT.hud) as Entity & { layout: { elements: Record<string, unknown>[] } }
  hud.layout.elements.push({ id: 'cptElBag', kind: 'grid', x: 96, y: 40, w: 512, h: 200, bind: { source: 'inventory' }, props: { rows: 2, cols: 4 } })

  // ---- Save: what each saved part holds at runtime ----
  const parts = list(p, 'technical.save', 'parts')
  const state = (name: string, s: string) => {
    const part = parts.find((x) => x.name === name)
    if (!part) throw new Error(`Cinderholm has no saved part ${name}`)
    part.state = s
  }
  state('Hero', 'Player position')
  state('Quest log', 'Quests')
  state('World clock', 'Time')
  parts.push(
    { id: 'cptSpInv', name: 'Inventory', module: CPT.saveModule, since: 3, notes: 'Item ids and amounts.', state: 'Inventory' },
    { id: 'cptSpCombat', name: 'Combat', module: CPT.saveModule, since: 3, notes: 'Health, defeated and looted enemies.', state: 'Combat' },
    { id: 'cptSpDialog', name: 'Dialogue', module: CPT.saveModule, since: 3, notes: 'Dialogue options already picked.', state: 'Dialogue' },
    { id: 'cptSpLevel', name: 'Progression', module: CPT.saveModule, since: 3, notes: 'XP, level, points.', state: 'Progression' },
    { id: 'cptSpTrade', name: 'Trade', module: CPT.saveModule, since: 3, notes: 'Money and the merchants’ purses.', state: 'Trade' },
  )
  return p
}
