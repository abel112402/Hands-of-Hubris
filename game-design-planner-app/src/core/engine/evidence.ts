import type { PrototypeSystem } from '../../modules/technical'

/**
 * The evidence each chosen system of a Unity prototype needs (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phases 17
 * and 23): generated scene tests (PlannerPrototypeSceneTests) and checks of the built player's self-test (by name
 * prefix). The Unity gate (scripts/unityGate.ts) and the planner's readiness (core/engine/readiness) read the same list.
 */
export const EVIDENCE: Record<PrototypeSystem, { tests: string[]; self: string[] }> = {
  movement: { tests: ['ThePlayerWalksWithThePlannedKeys', 'StartsWithNothingMissing', 'TravelsThroughEveryPassageAndBack'], self: ['runtime runs', 'passage to '] },
  interaction: { tests: ['PicksUpThePlannedItemOnceWithTheInteractKey'], self: ['pickup '] },
  inventory: { tests: ['PickingUpFillsTheInventoryAndTheHud'], self: ['pickup '] },
  quests: { tests: ['TheQuestCompletesOnlyByPlayingAndRewardsOnce'], self: ['quest '] },
  saveLoad: { tests: ['TheSliceIsTheSameAfterSavingAndLoadingIntoAFreshGame', 'TheQuickSaveAndLoadKeysWorkWhilePlaying', 'TheFightIsTheSameAfterSavingAndLoading', 'TheConversationIsTheSameAfterSavingAndLoading', 'SavingInAnotherLocationLoadsThere', 'TheEconomyIsTheSameAfterSavingAndLoading'], self: ['save and load'] },
  crafting: { tests: ['CraftsExactlyAndNeverConsumesInPart'], self: ['craft '] },
  combat: { tests: ['TheEncounterPlaysAsPlanned', 'ADefeatedPlayerIsBackAtTheStart', 'TheEnemyPatrolsSeesChasesAndGoesBack', 'TheLevelHasANavigationMesh'], self: ['fight ', 'behaviour ', 'navigation mesh'] },
  dialogue: { tests: ['TalkingToTheNpcMakesThePlannedChoiceOnce'], self: ['talk to '] },
  progression: { tests: ['XpFromPlayingRaisesTheLevel'], self: ['progression'] },
  trade: { tests: ['TheMerchantBuysAndSellsAtThePlannedPrices'], self: ['trade '] },
  time: { tests: ['TheClockRunsAtThePlannedDayLength'], self: ['day and night'] },
  // Not supported yet: a plan that chooses it does not export with --strict.
  settlement: { tests: [], self: [] },
}

export const SCENE_TESTS = 'PlannerPrototypeSceneTests.'

/** Whether a test's full name is one of a system's generated scene tests. */
export const isEvidenceOf = (system: string, fullName: string) =>
  fullName.includes(SCENE_TESTS) && (EVIDENCE[system as PrototypeSystem]?.tests ?? []).some((t) => fullName.endsWith('.' + t))

/** The short name of a test (after its last dot). */
export const shortTestName = (fullName: string) => fullName.slice(fullName.lastIndexOf('.') + 1)
