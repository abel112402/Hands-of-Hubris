import { describe, expect, it } from 'vitest'
import { buildReferenceSlice } from './fixtures/referenceSlice3d'
import { buildCinderholmPrototype } from './fixtures/cinderholmPrototype'
import { buildIR } from '../src/core/engine/ir'
import { buildBundle } from '../src/core/engine/bundle'
import { prototypeReport } from '../src/core/engine/capabilities'
import { readiness } from '../src/core/engine/readiness'
import { CONTRACT, OTHER_ENGINES, RUNTIME, TWO_D, TWO_D_PREREQUISITES } from '../src/core/engine/portability'
import { PROTOTYPE_SYSTEMS } from '../src/modules/technical'
import type { Project } from '../src/core/model/types'

/**
 * plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 25: the gameplay contract stays engine- and dimension-neutral
 * apart from the listed 3D-profile fields; the runtime's split (neutral / ground plane / 3D) is what its sources say;
 * a 2D plan and another engine get a diagnosis, and nothing claims 2D or Godot/Unreal prototypes.
 */
const fs: { readFileSync: (p: string, e: string) => string; readdirSync: (p: string, o: { recursive: boolean }) => string[]; existsSync: (p: string) => boolean } = await import('node:fs' as string)
const RT = 'engine-packages/unity/com.handsofhubris.planner-runtime/Runtime'
const AT = '2026-01-01T00:00:00.000Z'
const proto = (p: Project) => p.documents['technical.architecture'].data.prototype as Record<string, unknown>
const readme = (p: Project, engine: 'unity' | 'godot' | 'unreal' = 'unity') => buildBundle(p, engine, AT).files.find((f) => f.path === 'README.md')!.content

describe('the gameplay contract', () => {
  it('every part of the IR’s gameplay is classified, and every listed part exists', () => {
    for (const p of [buildReferenceSlice(), buildCinderholmPrototype()]) {
      const g = buildIR(p).ir.gameplay as unknown as Record<string, unknown>
      const listed = new Set(CONTRACT.map((c) => c.path.split(/[.[]/)[0]))
      for (const key of Object.keys(g)) expect(listed.has(key), `IR gameplay.${key} is not in portability.ts CONTRACT`).toBe(true)
      for (const c of CONTRACT) {
        const top = c.path.split(/[.[]/)[0]
        expect(top in g, `CONTRACT lists ${c.path}, which the IR has not`).toBe(true)
      }
    }
    // Every 3D-profile part says what a 2D profile puts in its place.
    expect(CONTRACT.filter((c) => c.kind === '3d-profile').every((c) => c.twoD)).toBe(true)
  })

  it('has no engine vocabulary: no Unity types, prefabs, render pipelines or 3D physics names', () => {
    for (const p of [buildReferenceSlice(), buildCinderholmPrototype()]) {
      const text = JSON.stringify(buildIR(p).ir.gameplay)
      for (const word of ['Unity', 'MonoBehaviour', 'ScriptableObject', 'prefab', 'Prefab', 'NavMesh', 'CharacterController', 'Rigidbody', 'Collider', '.unity', 'URP Lit', 'GameObject'])
        expect(text, `gameplay contract mentions ${word}`).not.toContain(word)
    }
  })
})

describe('the Unity runtime, by its sources', () => {
  const sources = fs
    .readdirSync(RT, { recursive: true })
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => f.endsWith('.cs') && !f.startsWith('Testing/'))
  const read = (f: string) => fs.readFileSync(`${RT}/${f}`, 'utf8')
  const SPACE = /Vector3|\.position\b|\.z\b|CharacterController|Physics\.|NavMesh|Camera\b|\bLight\b|Collider\b|Rigidbody\b/
  const THREE_D = /CharacterController|NavMesh|Camera\b|Physics\./

  it('every runtime file is classified', () => {
    const listed = new Set(RUNTIME.map((r) => r.file))
    for (const f of sources) expect(listed.has(f), `${f} is not in portability.ts RUNTIME`).toBe(true)
    for (const r of RUNTIME) expect(fs.existsSync(`${RT}/${r.file}`), `${r.file} does not exist`).toBe(true)
  })

  it('neutral modules use no space at all; ground-plane ones use positions but no 3D physics; 3D ones are built on it', () => {
    for (const r of RUNTIME) {
      const text = read(r.file)
      if (r.kind === 'neutral') expect(SPACE.test(text), `${r.file} is listed as neutral but uses 3D space`).toBe(false)
      if (r.kind === 'ground-plane') {
        expect(SPACE.test(text), `${r.file} is listed as ground-plane but uses no position`).toBe(true)
        expect(THREE_D.test(text), `${r.file} is listed as ground-plane but uses 3D physics, navigation or a camera`).toBe(false)
      }
      if (r.kind === '3d') expect(/CharacterController|NavMesh|Camera\b|Vector3/.test(text), `${r.file} is listed as 3D but does not use it`).toBe(true)
      if (r.kind !== 'neutral') expect(r.twoD, `${r.file}: what replaces it in 2D`).toBeTruthy()
    }
  })

  it('half the systems carry over to 2D as they are; none is claimed done', () => {
    const asIs = PROTOTYPE_SYSTEMS.filter((s) => TWO_D[s.key].needs.length === 0).map((s) => s.key)
    expect(asIs).toEqual(['inventory', 'quests', 'crafting', 'dialogue', 'progression'])
    expect(TWO_D.movement.needs.length).toBeGreaterThan(0)
    expect(TWO_D_PREREQUISITES.length).toBe(5)
  })
})

describe('a 2D plan', () => {
  const twoD = () => {
    const p = buildReferenceSlice()
    Object.assign(proto(p), { dimension: '2D', perspective: 'Top-down' })
    return p
  }

  it('is not playable, and says why and what carries over', () => {
    const r = prototypeReport(twoD(), 'unity')
    expect(r.playable).toBe(false)
    expect(r.issues.find((i) => i.code === 'proto.profileUnsupported' && i.field === 'dimension')?.level).toBe('error')
    const d = r.issues.find((i) => i.code === 'proto.twoD')!
    expect(d.message).toBe('Playable prototype: 2D is not supported yet. Of the chosen systems, 5 carry over as they are and 6 need 2D work; the export README lists what is missing.')
    expect(readiness(twoD(), 'unity').verdict).toBe('notPlayable')
  })

  it('its export README diagnoses every chosen system and lists the prerequisites, and claims nothing', () => {
    const text = readme(twoD())
    expect(text).toContain('**Not playable yet.** Profile: 2D, Top-down')
    expect(text).toContain('## What a playable prototype here would need')
    expect(text).toContain('**2D is not supported yet**')
    expect(text).toContain('- **Player movement and camera** — reused: the planned controls and walk speed. Still needed: 2D movement (top-down, or side view with gravity and jumping); an orthographic follow camera; a 2D level from the location map (Tilemap or sprites with Collider2D).')
    expect(text).toContain('- **Inventory** — reused: the inventory module and the HUD binding as they are. Nothing else.')
    for (const x of TWO_D_PREREQUISITES) expect(text).toContain(x)
    expect(text).not.toContain('**Playable.**')
  })
})

describe('other engines', () => {
  it('Godot and Unreal get what they would need; the 3D Unity export gets no such section', () => {
    for (const engine of ['godot', 'unreal'] as const) {
      const r = prototypeReport(buildReferenceSlice(), engine)
      expect(r.playable).toBe(false)
      expect(r.issues.some((i) => i.code === 'proto.otherEngine')).toBe(true)
      const text = readme(buildReferenceSlice(), engine)
      expect(text).toContain(`The target engine is **${OTHER_ENGINES[engine].label}**`)
      for (const x of OTHER_ENGINES[engine].needs) expect(text).toContain(x)
    }
    expect(readme(buildReferenceSlice())).not.toContain('## What a playable prototype here would need')
    expect(prototypeReport(buildReferenceSlice(), 'unity').issues.some((i) => i.code === 'proto.twoD' || i.code === 'proto.otherEngine')).toBe(false)
  })
})
