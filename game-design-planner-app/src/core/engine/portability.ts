import type { PrototypeSystem } from '../../modules/technical'

/**
 * 2D and other engines (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 25): what of the playable prototype is
 * neutral and what is bound to the Unity 3D profile — in the gameplay contract (the IR's gameplay part) and in the Unity
 * runtime — and what a 2D prototype or another engine would really need. Nothing here claims support: 2D and Godot /
 * Unreal prototypes stay unsupported until a runtime for them exists and runs in that engine. Data only (no imports
 * of the capability matrix), so capabilities.ts and the README can use it; tests/portability.test.ts keeps it honest
 * against the IR and the runtime's sources.
 */

/** How a part of the gameplay contract relates to the dimension. */
export type ContractKind = 'neutral' | 'neutral-units' | '3d-profile'

/**
 * Every part of the IR's gameplay contract (core/engine/irGameplay.ts IrGameplay), by path. `neutral`: rules, ids and
 * numbers any engine and dimension reads as they are. `neutral-units`: neutral, but measured in metres (a 2D engine
 * reads them as world units). `3d-profile`: a choice of the 3D profile; a 2D profile replaces it (`twoD`).
 */
export const CONTRACT: { path: string; kind: ContractKind; what: string; twoD?: string }[] = [
  { path: 'profile', kind: 'neutral', what: 'the profile choices (dimension, perspective, render pipeline, platform)' },
  { path: 'systems', kind: 'neutral', what: 'the chosen systems' },
  { path: 'quests', kind: 'neutral', what: 'typed quest rules: goal items, reward items, money, XP' },
  { path: 'placements', kind: 'neutral', what: 'placements in map units (x right, y down) with their role, record and patrol route' },
  { path: 'input', kind: 'neutral', what: 'the runtime actions and their planned keys' },
  { path: 'player.moveSpeed', kind: 'neutral-units', what: 'walk speed (m/s)' },
  { path: 'player.interactRange', kind: 'neutral-units', what: 'interaction range (m)' },
  { path: 'player.attackRange', kind: 'neutral-units', what: 'attack range (m)' },
  { path: 'player.cameraDistance', kind: '3d-profile', what: 'the third-person camera’s distance behind the player', twoD: 'an orthographic camera’s size (how much of the map is in view)' },
  { path: 'player.cameraHeight', kind: '3d-profile', what: 'the third-person camera’s height', twoD: 'none (a side-view camera may follow with a vertical offset)' },
  { path: 'scene', kind: 'neutral-units', what: 'the prototype scene, its start location and map, metres per map unit' },
  { path: 'world.locations[].offset', kind: '3d-profile', what: 'where each location lies in the one scene: metres east (x) and north (z) on the ground plane', twoD: 'an offset on the 2D plane (x, y), or one scene per location' },
  { path: 'world.locations[].size', kind: '3d-profile', what: 'each location’s width (w) and depth (d) on the ground plane', twoD: 'width and height on the 2D plane' },
  { path: 'world.passages', kind: 'neutral', what: 'passages between locations with their arrival, in map units' },
  { path: 'inventory', kind: 'neutral', what: 'slots, items and stack sizes, what the HUD shows' },
  { path: 'crafting', kind: 'neutral', what: 'typed recipes: item inputs, output, unlocking quests' },
  { path: 'combat', kind: 'neutral-units', what: 'health, weapon, damage formula, enemies with their numbers; sight, give-up and reach in metres' },
  { path: 'dialogue', kind: 'neutral', what: 'typed dialogue lines, options, choices and items given' },
  { path: 'progression', kind: 'neutral', what: 'XP per level, cap, points' },
  { path: 'trade', kind: 'neutral', what: 'wallet and merchant offers at planned prices' },
  { path: 'time', kind: 'neutral', what: 'day length, start hour, day phases with visibility (%) and monster strength' },
  { path: 'save', kind: 'neutral', what: 'saved parts and the runtime state each holds' },
]

/** How a part of the Unity runtime package relates to the dimension (evidence: the sources, tests/portability.test.ts). */
export type RuntimeKind = 'neutral' | 'ground-plane' | '3d'

/**
 * The Unity runtime's modules (engine-packages/unity/com.handsofhubris.planner-runtime/Runtime), by file. `neutral`: no
 * space at all — a 2D Unity prototype reuses it as it is. `ground-plane`: positions and distances on x/z (3D), small to
 * port to x/y. `3d`: built on 3D physics, navigation or camera; a 2D profile needs its own.
 */
export const RUNTIME: { file: string; kind: RuntimeKind; twoD?: string }[] = [
  { file: 'PlannerRuntime.cs', kind: 'neutral' },
  { file: 'PlannerRuntimeHost.cs', kind: 'neutral' },
  { file: 'PlannerEvents.cs', kind: 'neutral' },
  { file: 'PlannerEnvironment.cs', kind: 'neutral' },
  { file: 'PlannerRuntimeInfo.cs', kind: 'neutral' },
  { file: 'IPlannerService.cs', kind: 'neutral' },
  { file: 'World/PlannerPlacement.cs', kind: 'neutral' },
  { file: 'Interaction/PlannerInteractionPrompt.cs', kind: 'neutral' },
  { file: 'InputSystem/PlannerInputSystemSource.cs', kind: 'neutral' },
  { file: 'Interaction/PlannerPickup.cs', kind: 'ground-plane', twoD: 'a position on the 2D plane' },
  { file: 'Combat/PlannerLoot.cs', kind: 'ground-plane', twoD: 'a position on the 2D plane' },
  { file: 'Dialogue/PlannerNpc.cs', kind: 'ground-plane', twoD: 'a position on the 2D plane' },
  { file: 'Trade/PlannerMerchant.cs', kind: 'ground-plane', twoD: 'a position on the 2D plane' },
  { file: 'Inventory/PlannerInventory.cs', kind: 'neutral' },
  { file: 'Inventory/PlannerHudBinding.cs', kind: 'neutral' },
  { file: 'Quests/PlannerQuests.cs', kind: 'neutral' },
  { file: 'Crafting/PlannerCrafting.cs', kind: 'neutral' },
  { file: 'Crafting/PlannerCraftingPanel.cs', kind: 'neutral' },
  { file: 'Dialogue/PlannerDialogue.cs', kind: 'neutral' },
  { file: 'Dialogue/PlannerDialoguePanel.cs', kind: 'neutral' },
  { file: 'Progression/PlannerProgression.cs', kind: 'neutral' },
  { file: 'Trade/PlannerTrade.cs', kind: 'neutral' },
  { file: 'Combat/PlannerHealth.cs', kind: 'neutral' },
  { file: 'Save/PlannerQuickSave.cs', kind: 'neutral' },
  { file: 'Interaction/PlannerInteractor.cs', kind: 'ground-plane', twoD: 'measure the distance on x/y' },
  { file: 'Interaction/IPlannerInteractable.cs', kind: 'ground-plane', twoD: 'a position on the 2D plane' },
  { file: 'Combat/PlannerCombat.cs', kind: 'ground-plane', twoD: 'reach on x/y instead of x/z' },
  { file: 'World/PlannerLocation.cs', kind: 'ground-plane', twoD: 'bounds on x/y' },
  { file: 'World/PlannerPassage.cs', kind: 'ground-plane', twoD: 'arrival on the 2D plane; facing becomes left/right or none' },
  { file: 'Save/PlannerGameState.cs', kind: 'ground-plane', twoD: 'the saved position on x/y (a new save version with a migration)' },
  { file: 'Time/PlannerClock.cs', kind: 'ground-plane', twoD: 'a 2D light (URP 2D Renderer’s global light) instead of the sun' },
  { file: 'Player/PlannerMovement.cs', kind: '3d', twoD: 'top-down or side-view movement on Rigidbody2D (gravity and jumping for side view)' },
  { file: 'Player/PlannerPlayer.cs', kind: '3d', twoD: 'a player with a sprite, a Collider2D and the 2D movement' },
  { file: 'Player/PlannerThirdPersonCamera.cs', kind: '3d', twoD: 'an orthographic follow camera' },
  { file: 'World/PlannerNavigation.cs', kind: '3d', twoD: 'paths on the map’s walkability grid (Unity’s NavMesh is 3D only)' },
  { file: 'Combat/PlannerEnemy.cs', kind: '3d', twoD: 'the same Guard / Patrol / Chase / Return states over 2D movement and grid paths; sight through 2D raycasts' },
]

/**
 * Per prototype system, what a 2D prototype would reuse and what it would need first. `reuse`: what already exists and
 * is dimension-neutral. `needs`: what has to be built — none of it exists, so 2D is not supported.
 */
export const TWO_D: Record<PrototypeSystem, { reuse: string; needs: string[] }> = {
  movement: { reuse: 'the planned controls and walk speed', needs: ['2D movement (top-down, or side view with gravity and jumping)', 'an orthographic follow camera', 'a 2D level from the location map (Tilemap or sprites with Collider2D)'] },
  interaction: { reuse: 'pickups, interactables and their planned range', needs: ['distances on the 2D plane', 'a 2D prompt position'] },
  inventory: { reuse: 'the inventory module and the HUD binding as they are', needs: [] },
  quests: { reuse: 'the quest rules and the quest graph as they are', needs: [] },
  saveLoad: { reuse: 'the save system and every saved part but the position', needs: ['the player position saved on x/y (a new save version with a migration)'] },
  crafting: { reuse: 'the crafting module and its panel as they are', needs: [] },
  combat: { reuse: 'health, the damage formula, loot, XP and the enemy states', needs: ['reach and sight on the 2D plane (2D raycasts)', 'enemy movement in 2D and paths on the walkability grid', 'side view: hits by facing'] },
  dialogue: { reuse: 'the dialogue module and its panel as they are', needs: [] },
  progression: { reuse: 'the progression module as it is', needs: [] },
  trade: { reuse: 'the wallet, merchants and their panel', needs: ['merchant positions on the 2D plane'] },
  time: { reuse: 'the clock and day phases', needs: ['a 2D global light for the phases’ visibility'] },
  settlement: { reuse: 'nothing yet (settlement is not supported in 3D either)', needs: ['everything (see the settlement note of the capability matrix)'] },
}

/** What has to exist before a 2D Unity prototype can be called supported, in order. */
export const TWO_D_PREREQUISITES = [
  'A 2D profile in the capability matrix (dimension 2D with Top-down or Side view, URP with the 2D Renderer), chosen explicitly in the plan.',
  'A 2D level builder in the bridge: the location map’s walkability as a Tilemap (or sprites) with 2D colliders, placements on x/y.',
  'The runtime’s 3D-only modules in 2D variants (movement, camera, navigation on the walkability grid, enemy movement), behind the same interfaces; the ground-plane modules measuring on x/y.',
  'The gameplay contract’s 3D-profile fields (camera distance and height, location offsets and sizes on x/z) given 2D counterparts, without changing the neutral parts.',
  'Generated PlayMode tests, the player self-test and the quality check for the 2D scene, and the Unity gate passing with a 2D reference plan.',
]

/** What another engine needs before it can have playable prototypes. The Unity runtime does not carry over. */
export const OTHER_ENGINES: Record<'godot' | 'unreal', { label: string; needs: string[] }> = {
  godot: {
    label: 'Godot',
    needs: [
      'A Godot runtime (GDScript or C#) with the same modules as the Unity runtime, read from the same gameplay contract (ir/engine-ir.json).',
      'A scene builder in the Godot addon (level from the map, placements, player, HUD), and Godot’s own Input Map from the plan’s controls.',
      'Tests that run inside Godot (e.g. GUT or GdUnit) and a gate that runs the editor headless and a built player.',
    ],
  },
  unreal: {
    label: 'Unreal Engine',
    needs: [
      'An Unreal runtime plugin (C++, game instance subsystems) with the same modules, read from the same gameplay contract.',
      'A level builder in the bridge plugin, Enhanced Input from the plan’s controls, UMG for the HUD.',
      'Automation tests that run in the editor and in a packaged build, and a gate that runs them.',
    ],
  },
}

export type Portability = {
  /** The plan asks for 2D. */
  twoD: boolean
  /** The target engine is not Unity. */
  otherEngine?: 'godot' | 'unreal'
  /** Per chosen system, for a 2D plan: what is reused and what is still needed. */
  systems: { id: PrototypeSystem; reuse: string; needs: string[] }[]
}

export function portability(dimension: string | undefined, systems: PrototypeSystem[], engine: string): Portability {
  const twoD = dimension === '2D'
  const otherEngine = engine === 'godot' || engine === 'unreal' ? engine : undefined
  return { twoD, ...(otherEngine && { otherEngine }), systems: twoD ? systems.map((id) => ({ id, ...TWO_D[id] })) : [] }
}

/** The README section for a plan that asks for 2D or targets another engine (empty otherwise). */
export function portabilityMarkdown(p: Portability, label: (id: PrototypeSystem) => string): string {
  if (!p.twoD && !p.otherEngine) return ''
  const parts: string[] = ['\n## What a playable prototype here would need\n']
  if (p.twoD) {
    parts.push(
      'The plan asks for **2D**. Playable prototypes are generated for the Unity 3D profile only; **2D is not supported yet**, and nothing of the export claims it. What of the 3D prototype carries over and what is missing, per chosen system:\n',
      ...p.systems.map((s) => `- **${label(s.id)}** — reused: ${s.reuse}.${s.needs.length ? ` Still needed: ${s.needs.join('; ')}.` : ' Nothing else.'}`),
      '\nBefore 2D can be supported:\n',
      ...TWO_D_PREREQUISITES.map((x, i) => `${i + 1}. ${x}`),
      '',
    )
  }
  if (p.otherEngine) {
    const e = OTHER_ENGINES[p.otherEngine]
    parts.push(
      `The target engine is **${e.label}**: its export has the data and code frames, but no playable prototype. The Unity runtime does not carry over; ${e.label} needs:\n`,
      ...e.needs.map((x) => `- ${x}`),
      '',
    )
  }
  return parts.join('\n')
}
