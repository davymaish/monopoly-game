import { PLAYER_COLOR_IDS } from '../setup/config'
import { BOARD_SPACES } from './board'
import { CHANCE_CARDS, COMMUNITY_CHEST_CARDS, type CardDeck } from './cards'
import { RAILROADS } from './railroad-data'
import { STREET_PROPERTIES } from './street-data'
import { UTILITIES } from './utility-data'
import type { GameState, PlayerId } from './model'

export const GAME_SAVE_KEY = 'monopoly-game-save'
export const GAME_SAVE_VERSION = 1

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type SaveLoadResult = {
  state: GameState | null
  issue: 'unavailable' | 'malformed' | 'incompatible' | null
}

const spaceIds = new Set(BOARD_SPACES.map(({ id }) => id))
const streetIds = new Set(STREET_PROPERTIES.map(({ id }) => id))
const purchasableIds = new Set([
  ...STREET_PROPERTIES.map(({ id }) => id),
  ...RAILROADS.map(({ id }) => id),
  ...UTILITIES.map(({ id }) => id),
])
const cardIds: Record<CardDeck, Set<string>> = {
  chance: new Set(CHANCE_CARDS.map(({ id }) => id)),
  'community-chest': new Set(COMMUNITY_CHEST_CARDS.map(({ id }) => id)),
}
const phases = new Set([
  'awaiting-roll',
  'resolving-turn',
  'awaiting-player-action',
  'auction',
  'game-over',
])
const paymentReasons = new Set([
  'rent',
  'tax',
  'property-purchase',
  'unmortgage',
  'mortgage-interest',
  'house-purchase',
  'hotel-purchase',
  'card',
  'jail-bail',
  'bankruptcy',
])

let storageAvailability: 'available' | 'unavailable' = 'available'
const storageListeners = new Set<() => void>()

function updateStorageAvailability(availability: 'available' | 'unavailable') {
  if (storageAvailability === availability) return
  storageAvailability = availability
  storageListeners.forEach((listener) => listener())
}

export function getSaveStorageAvailability(): 'available' | 'unavailable' {
  return storageAvailability
}

export function subscribeToSaveStorageAvailability(listener: () => void): () => void {
  storageListeners.add(listener)
  return () => storageListeners.delete(listener)
}

function getStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isInteger(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
}

function isString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isUniqueStringArray(value: unknown, allowed?: Set<string>): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => isString(item) && (!allowed || allowed.has(item))) &&
    new Set(value).size === value.length
  )
}

function hasExactKeys(value: unknown, expected: Set<string>): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.keys(value).length === expected.size &&
    Object.keys(value).every((key) => expected.has(key))
  )
}

function isDice(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2 && value.every((die) => isInteger(die, 1, 6))
}

function isPlayerReference(value: unknown, playerIds: Set<string>): value is PlayerId {
  return typeof value === 'string' && playerIds.has(value)
}

function isPaymentObligation(value: unknown, playerIds: Set<string>): boolean {
  return (
    isRecord(value) &&
    isPlayerReference(value.debtorId, playerIds) &&
    (value.creditorId === null || isPlayerReference(value.creditorId, playerIds)) &&
    isInteger(value.amount, 0, Number.MAX_SAFE_INTEGER) &&
    typeof value.reason === 'string' &&
    paymentReasons.has(value.reason)
  )
}

function isLandingResolution(value: unknown, playerIds: Set<string>): boolean {
  if (value === null) return true
  if (!isRecord(value) || typeof value.type !== 'string') return false
  if (value.spaceId !== null && (!isString(value.spaceId) || !spaceIds.has(value.spaceId))) {
    if (value.type !== 'unsupported') return false
  }
  if (
    !Array.isArray(value.legalActions) ||
    !value.legalActions.every((action) => typeof action === 'string')
  ) {
    return false
  }
  if (value.type === 'unsupported') {
    return (
      (value.spaceId === null || isString(value.spaceId)) &&
      ['unknown-space', 'ownership-missing', 'invalid-owner'].includes(String(value.reason))
    )
  }
  if (!isString(value.spaceId) || !spaceIds.has(value.spaceId)) return false
  if (value.type === 'unowned-property') {
    return isString(value.spaceName) && purchasableIds.has(value.spaceId)
  }
  if (value.type === 'owned-property') {
    return (
      isString(value.spaceName) &&
      isPlayerReference(value.ownerId, playerIds) &&
      typeof value.ownedByCurrentPlayer === 'boolean'
    )
  }
  if (value.type === 'mortgaged-property') {
    return isString(value.spaceName) && isPlayerReference(value.ownerId, playerIds)
  }
  if (value.type === 'tax') return ['income', 'luxury'].includes(String(value.tax))
  if (value.type === 'card') return ['chance', 'community-chest'].includes(String(value.deck))
  return ['go', 'jail-visit', 'go-to-jail', 'parking'].includes(value.type)
}

function isAuction(value: unknown, playerIds: Set<string>): boolean {
  if (value === null) return true
  if (
    !isRecord(value) ||
    !isString(value.propertyId) ||
    !purchasableIds.has(value.propertyId) ||
    !isUniqueStringArray(value.biddingOrder, playerIds) ||
    value.biddingOrder.length < 1 ||
    !isPlayerReference(value.activeBidderId, playerIds) ||
    !value.biddingOrder.includes(value.activeBidderId) ||
    !isInteger(value.highBid, 0, Number.MAX_SAFE_INTEGER) ||
    (value.highBidderId !== null && !isPlayerReference(value.highBidderId, playerIds)) ||
    !isUniqueStringArray(value.passedPlayerIds, playerIds)
  ) {
    return false
  }
  if (value.bankruptcy === undefined) return true
  return (
    isRecord(value.bankruptcy) &&
    isPlayerReference(value.bankruptcy.debtorId, playerIds) &&
    Array.isArray(value.bankruptcy.remainingPropertyIds) &&
    value.bankruptcy.remainingPropertyIds.every((id) => isString(id) && purchasableIds.has(id)) &&
    (value.bankruptcy.resumeAfterPlayerId === undefined ||
      isPlayerReference(value.bankruptcy.resumeAfterPlayerId, playerIds))
  )
}

function isLogEvent(value: unknown, playerIds: Set<string>): boolean {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  switch (value.type) {
    case 'roll':
      return isPlayerReference(value.playerId, playerIds) && isDice(value.dice)
    case 'movement':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        isInteger(value.from, 0, 39) &&
        isInteger(value.to, 0, 39) &&
        isInteger(value.spacesMoved, 0, 39)
      )
    case 'sent-to-jail':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        ['board', 'card', 'third-double'].includes(String(value.source))
      )
    case 'released-from-jail':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        ['doubles', 'bail', 'jail-free-card'].includes(String(value.method))
      )
    case 'income':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        isInteger(value.amount, 0, Number.MAX_SAFE_INTEGER) &&
        ['go-salary', 'card', 'building-sale', 'mortgage'].includes(String(value.reason))
      )
    case 'payment':
      return (
        isPlayerReference(value.payerId, playerIds) &&
        (value.payeeId === null || isPlayerReference(value.payeeId, playerIds)) &&
        isInteger(value.amount, 0, Number.MAX_SAFE_INTEGER) &&
        typeof value.reason === 'string' &&
        paymentReasons.has(value.reason)
      )
    case 'rent-skipped':
      return (
        isPlayerReference(value.payerId, playerIds) &&
        isPlayerReference(value.ownerId, playerIds) &&
        isString(value.propertyId) &&
        purchasableIds.has(value.propertyId) &&
        value.reason === 'mortgaged'
      )
    case 'auction-ended':
      return (
        isString(value.propertyId) &&
        purchasableIds.has(value.propertyId) &&
        (value.winnerId === null || isPlayerReference(value.winnerId, playerIds)) &&
        isInteger(value.amount, 0, Number.MAX_SAFE_INTEGER)
      )
    case 'card-drawn':
    case 'card-returned':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        (value.deck === 'chance' || value.deck === 'community-chest') &&
        typeof value.cardId === 'string' &&
        cardIds[value.deck].has(value.cardId)
      )
    case 'card-transferred':
      return (
        isPlayerReference(value.fromPlayerId, playerIds) &&
        isPlayerReference(value.toPlayerId, playerIds) &&
        (value.deck === 'chance' || value.deck === 'community-chest') &&
        typeof value.cardId === 'string' &&
        cardIds[value.deck].has(value.cardId)
      )
    case 'turn-change':
      return (
        isPlayerReference(value.fromPlayerId, playerIds) &&
        isPlayerReference(value.toPlayerId, playerIds)
      )
    case 'bankruptcy':
      return (
        isPlayerReference(value.playerId, playerIds) &&
        (value.creditorId === undefined ||
          value.creditorId === null ||
          isPlayerReference(value.creditorId, playerIds))
      )
    default:
      return false
  }
}

function isValidGameState(value: unknown): value is GameState {
  if (
    !isRecord(value) ||
    !Array.isArray(value.players) ||
    value.players.length < 2 ||
    value.players.length > 4
  ) {
    return false
  }
  const playerIds = new Set<string>()
  for (const player of value.players) {
    if (
      !isRecord(player) ||
      !isString(player.id) ||
      playerIds.has(player.id) ||
      !isString(player.name) ||
      player.name.trim() !== player.name ||
      player.name.length > 20 ||
      typeof player.color !== 'string' ||
      !PLAYER_COLOR_IDS.includes(player.color as (typeof PLAYER_COLOR_IDS)[number]) ||
      !isInteger(player.cash, 0, Number.MAX_SAFE_INTEGER) ||
      !isInteger(player.position, 0, 39) ||
      typeof player.isInJail !== 'boolean' ||
      !isInteger(player.jailTurns, 0, 3) ||
      !isInteger(player.getOutOfJailFreeCardCount, 0, 2)
    ) {
      return false
    }
    playerIds.add(player.id)
  }
  const ownershipKeys = new Set(purchasableIds)
  if (
    !isInteger(value.currentPlayerIndex, 0, value.players.length - 1) ||
    !hasExactKeys(value.ownership, ownershipKeys) ||
    !Object.values(value.ownership).every(
      (ownerId) => ownerId === null || isPlayerReference(ownerId, playerIds),
    ) ||
    !hasExactKeys(value.propertyBuildings, streetIds) ||
    !Object.values(value.propertyBuildings).every(
      (counts) =>
        isRecord(counts) &&
        isInteger(counts.houses, 0, 4) &&
        isInteger(counts.hotels, 0, 1) &&
        !(counts.houses > 0 && counts.hotels > 0),
    ) ||
    !isUniqueStringArray(value.mortgagedProperties, purchasableIds) ||
    !isAuction(value.auction, playerIds) ||
    !isLandingResolution(value.landingResolution, playerIds) ||
    (value.dice !== null && !isDice(value.dice)) ||
    !isRecord(value.decks) ||
    !isUniqueStringArray(value.decks.chance, cardIds.chance) ||
    !isUniqueStringArray(value.decks.communityChest, cardIds['community-chest']) ||
    (value.pendingCard !== null &&
      (!isRecord(value.pendingCard) ||
        (value.pendingCard.deck !== 'chance' && value.pendingCard.deck !== 'community-chest') ||
        !cardIds[value.pendingCard.deck].has(String(value.pendingCard.cardId)) ||
        !isPlayerReference(value.pendingCard.playerId, playerIds))) ||
    !Array.isArray(value.heldJailFreeCards) ||
    !isUniqueStringArray(value.bankruptPlayerIds, playerIds) ||
    (value.winnerId !== null && !isPlayerReference(value.winnerId, playerIds)) ||
    !isInteger(value.doublesCount, 0, 2) ||
    typeof value.extraRollAvailable !== 'boolean' ||
    typeof value.jailAttemptInProgress !== 'boolean' ||
    (value.debtResolution !== null && !isRecord(value.debtResolution)) ||
    !Array.isArray(value.log) ||
    !value.log.every(
      (entry) => isRecord(entry) && isString(entry.id) && isLogEvent(entry.event, playerIds),
    ) ||
    typeof value.phase !== 'string' ||
    !phases.has(value.phase)
  ) {
    return false
  }

  const cardLocations: Record<CardDeck, string[]> = {
    chance: [...value.decks.chance],
    'community-chest': [...value.decks.communityChest],
  }
  if (value.pendingCard !== null) {
    cardLocations[value.pendingCard.deck as CardDeck].push(String(value.pendingCard.cardId))
  }
  for (const held of value.heldJailFreeCards) {
    if (
      !isRecord(held) ||
      (held.deck !== 'chance' && held.deck !== 'community-chest') ||
      !cardIds[held.deck].has(String(held.cardId)) ||
      !isPlayerReference(held.playerId, playerIds) ||
      !String(held.cardId).endsWith('jail-free')
    ) {
      return false
    }
    cardLocations[held.deck].push(String(held.cardId))
  }
  for (const deck of ['chance', 'community-chest'] as const) {
    const expected = cardIds[deck]
    const actual = cardLocations[deck]
    if (actual.length !== expected.size || new Set(actual).size !== expected.size) return false
    for (const id of expected) if (!actual.includes(id)) return false
  }
  for (const player of value.players) {
    const heldCount = value.heldJailFreeCards.filter((card) => card.playerId === player.id).length
    if (player.getOutOfJailFreeCardCount !== heldCount) return false
  }

  if (value.debtResolution !== null) {
    const debt = value.debtResolution
    if (
      !isPlayerReference(debt.debtorId, playerIds) ||
      (debt.creditorId !== null && !isPlayerReference(debt.creditorId, playerIds)) ||
      !isInteger(debt.amount, 0, Number.MAX_SAFE_INTEGER) ||
      typeof debt.reason !== 'string' ||
      !paymentReasons.has(debt.reason) ||
      typeof debt.resumeJailMovement !== 'boolean' ||
      (debt.resumeAfterPlayerId !== undefined &&
        !isPlayerReference(debt.resumeAfterPlayerId, playerIds)) ||
      (debt.remainingPayments !== undefined &&
        (!Array.isArray(debt.remainingPayments) ||
          !debt.remainingPayments.every((payment) => isPaymentObligation(payment, playerIds))))
    ) {
      return false
    }
  }
  return true
}

function discard(storage: StorageLike, issue: 'malformed' | 'incompatible'): SaveLoadResult {
  try {
    storage.removeItem(GAME_SAVE_KEY)
    updateStorageAvailability('available')
  } catch {
    updateStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
  return { state: null, issue }
}

export function loadSavedGame(storage: StorageLike | null = getStorage()): SaveLoadResult {
  if (!storage) {
    updateStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
  let serialized: string | null
  try {
    serialized = storage.getItem(GAME_SAVE_KEY)
  } catch {
    updateStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
  updateStorageAvailability('available')
  if (serialized === null) return { state: null, issue: null }

  let save: unknown
  try {
    save = JSON.parse(serialized)
  } catch {
    return discard(storage, 'malformed')
  }
  if (!isRecord(save) || save.version !== GAME_SAVE_VERSION) {
    return discard(storage, 'incompatible')
  }
  if (!isValidGameState(save.state)) return discard(storage, 'malformed')
  return { state: save.state, issue: null }
}

export function saveGameState(
  state: GameState,
  storage: StorageLike | null = getStorage(),
): boolean {
  if (!storage) {
    updateStorageAvailability('unavailable')
    return false
  }
  try {
    storage.setItem(GAME_SAVE_KEY, JSON.stringify({ version: GAME_SAVE_VERSION, state }))
    updateStorageAvailability('available')
    return true
  } catch {
    updateStorageAvailability('unavailable')
    return false
  }
}

export function clearSavedGame(storage: StorageLike | null = getStorage()): boolean {
  if (!storage) {
    updateStorageAvailability('unavailable')
    return false
  }
  try {
    storage.removeItem(GAME_SAVE_KEY)
    updateStorageAvailability('available')
    return true
  } catch {
    updateStorageAvailability('unavailable')
    return false
  }
}
