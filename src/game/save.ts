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

const stateKeys = new Set([
  'players',
  'currentPlayerIndex',
  'ownership',
  'propertyBuildings',
  'mortgagedProperties',
  'auction',
  'landingResolution',
  'dice',
  'decks',
  'pendingCard',
  'heldJailFreeCards',
  'bankruptPlayerIds',
  'winnerId',
  'doublesCount',
  'extraRollAvailable',
  'jailAttemptInProgress',
  'debtResolution',
  'log',
  'phase',
])
const playerKeys = new Set([
  'id',
  'name',
  'color',
  'cash',
  'position',
  'isInJail',
  'jailTurns',
  'getOutOfJailFreeCardCount',
])
const spaces = new Set(BOARD_SPACES.map(({ id }) => id))
const streets = new Set(STREET_PROPERTIES.map(({ id }) => id))
const purchasable = new Set([
  ...STREET_PROPERTIES.map(({ id }) => id),
  ...RAILROADS.map(({ id }) => id),
  ...UTILITIES.map(({ id }) => id),
])
const cards: Record<CardDeck, Set<string>> = {
  chance: new Set(CHANCE_CARDS.map(({ id }) => id)),
  'community-chest': new Set(COMMUNITY_CHEST_CARDS.map(({ id }) => id)),
}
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
const phases = new Set([
  'awaiting-roll',
  'resolving-turn',
  'awaiting-player-action',
  'auction',
  'game-over',
])

let storageAvailability: 'available' | 'unavailable' = 'available'
const storageListeners = new Set<() => void>()

function setStorageAvailability(value: 'available' | 'unavailable') {
  if (storageAvailability === value) return
  storageAvailability = value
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

function hasKeys(value: unknown, keys: Set<string>): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.keys(value).length === keys.size &&
    Object.keys(value).every((key) => keys.has(key))
  )
}

function isInt(
  value: unknown,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
}

function isString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isStrings(value: unknown, allowed?: Set<string>): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => isString(item) && (!allowed || allowed.has(item))) &&
    new Set(value).size === value.length
  )
}

function isRef(value: unknown, playerIds: Set<string>): value is PlayerId {
  return typeof value === 'string' && playerIds.has(value)
}

function isDice(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2 && value.every((die) => isInt(die, 1, 6))
}

function isCard(value: unknown, playerIds: Set<string>): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    (value.deck === 'chance' || value.deck === 'community-chest') &&
    typeof value.cardId === 'string' &&
    cards[value.deck].has(value.cardId) &&
    isRef(value.playerId, playerIds)
  )
}

function isAuction(value: unknown, playerIds: Set<string>): boolean {
  if (value === null) return true
  if (
    !isRecord(value) ||
    !isString(value.propertyId) ||
    !purchasable.has(value.propertyId) ||
    !isStrings(value.biddingOrder, playerIds) ||
    value.biddingOrder.length === 0 ||
    !isRef(value.activeBidderId, playerIds) ||
    !value.biddingOrder.includes(value.activeBidderId) ||
    !isInt(value.highBid, 0) ||
    (value.highBidderId !== null && !isRef(value.highBidderId, playerIds)) ||
    !isStrings(value.passedPlayerIds, playerIds)
  ) {
    return false
  }
  const bankruptcy = value.bankruptcy
  return (
    bankruptcy === undefined ||
    (isRecord(bankruptcy) &&
      isRef(bankruptcy.debtorId, playerIds) &&
      isStrings(bankruptcy.remainingPropertyIds, purchasable) &&
      (bankruptcy.resumeAfterPlayerId === undefined ||
        isRef(bankruptcy.resumeAfterPlayerId, playerIds)))
  )
}

function isLanding(value: unknown, playerIds: Set<string>): boolean {
  if (value === null) return true
  if (!isRecord(value) || typeof value.type !== 'string') return false
  if (!Array.isArray(value.legalActions) || !value.legalActions.every(isString)) return false
  if (value.type === 'unsupported') {
    return (
      (value.spaceId === null || isString(value.spaceId)) &&
      ['unknown-space', 'ownership-missing', 'invalid-owner'].includes(String(value.reason))
    )
  }
  if (!isString(value.spaceId) || !spaces.has(value.spaceId)) return false
  if (value.type === 'unowned-property') {
    return isString(value.spaceName) && purchasable.has(value.spaceId)
  }
  if (value.type === 'owned-property' || value.type === 'mortgaged-property') {
    return isString(value.spaceName) && isRef(value.ownerId, playerIds)
  }
  if (value.type === 'tax') return value.tax === 'income' || value.tax === 'luxury'
  if (value.type === 'card') return value.deck === 'chance' || value.deck === 'community-chest'
  return ['go', 'jail-visit', 'go-to-jail', 'parking'].includes(value.type)
}

function isPayment(value: unknown, playerIds: Set<string>): boolean {
  return (
    isRecord(value) &&
    isRef(value.debtorId, playerIds) &&
    (value.creditorId === null || isRef(value.creditorId, playerIds)) &&
    isInt(value.amount, 0) &&
    typeof value.reason === 'string' &&
    paymentReasons.has(value.reason)
  )
}

function isDebt(value: unknown, playerIds: Set<string>): boolean {
  return (
    isRecord(value) &&
    isPayment(value, playerIds) &&
    typeof value.resumeJailMovement === 'boolean' &&
    (value.resumeAfterPlayerId === undefined || isRef(value.resumeAfterPlayerId, playerIds)) &&
    (value.remainingPayments === undefined ||
      (Array.isArray(value.remainingPayments) &&
        value.remainingPayments.every((payment) => isPayment(payment, playerIds))))
  )
}

function isEvent(value: unknown, playerIds: Set<string>): boolean {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  const player = (key: string) => isRef(value[key], playerIds)
  const amount = (key: string) => isInt(value[key], 0)
  switch (value.type) {
    case 'roll':
      return player('playerId') && isDice(value.dice)
    case 'movement':
      return (
        player('playerId') &&
        isInt(value.from, 0, 39) &&
        isInt(value.to, 0, 39) &&
        isInt(value.spacesMoved, 0, 39)
      )
    case 'sent-to-jail':
      return player('playerId') && ['board', 'card', 'third-double'].includes(String(value.source))
    case 'released-from-jail':
      return (
        player('playerId') && ['doubles', 'bail', 'jail-free-card'].includes(String(value.method))
      )
    case 'income':
      return (
        player('playerId') &&
        amount('amount') &&
        ['go-salary', 'card', 'building-sale', 'mortgage'].includes(String(value.reason))
      )
    case 'payment':
      return (
        player('payerId') &&
        (value.payeeId === null || player('payeeId')) &&
        amount('amount') &&
        typeof value.reason === 'string' &&
        paymentReasons.has(value.reason)
      )
    case 'rent-skipped':
      return (
        player('payerId') &&
        player('ownerId') &&
        typeof value.propertyId === 'string' &&
        purchasable.has(value.propertyId) &&
        value.reason === 'mortgaged'
      )
    case 'auction-ended':
      return (
        typeof value.propertyId === 'string' &&
        purchasable.has(value.propertyId) &&
        (value.winnerId === null || player('winnerId')) &&
        amount('amount')
      )
    case 'card-drawn':
    case 'card-returned':
      return isCard(value, playerIds)
    case 'card-transferred':
      return (
        player('fromPlayerId') &&
        player('toPlayerId') &&
        (value.deck === 'chance' || value.deck === 'community-chest') &&
        typeof value.cardId === 'string' &&
        cards[value.deck].has(value.cardId)
      )
    case 'turn-change':
      return player('fromPlayerId') && player('toPlayerId')
    case 'bankruptcy':
      return (
        player('playerId') &&
        (value.creditorId === undefined || value.creditorId === null || player('creditorId'))
      )
    default:
      return false
  }
}

function isGameState(value: unknown): value is GameState {
  if (
    !hasKeys(value, stateKeys) ||
    !Array.isArray(value.players) ||
    value.players.length < 2 ||
    value.players.length > 4
  ) {
    return false
  }
  const playerIds = new Set<string>()
  for (const player of value.players) {
    if (
      !hasKeys(player, playerKeys) ||
      !isString(player.id) ||
      playerIds.has(player.id) ||
      !isString(player.name) ||
      player.name.trim() !== player.name ||
      player.name.length > 20 ||
      typeof player.color !== 'string' ||
      !PLAYER_COLOR_IDS.includes(player.color as (typeof PLAYER_COLOR_IDS)[number]) ||
      !isInt(player.cash, 0) ||
      !isInt(player.position, 0, 39) ||
      typeof player.isInJail !== 'boolean' ||
      !isInt(player.jailTurns, 0, 3) ||
      !isInt(player.getOutOfJailFreeCardCount, 0, 2)
    ) {
      return false
    }
    playerIds.add(player.id)
  }

  const ownership = value.ownership
  const buildings = value.propertyBuildings
  if (
    !hasKeys(ownership, purchasable) ||
    !Object.values(ownership).every((owner) => owner === null || isRef(owner, playerIds)) ||
    !hasKeys(buildings, streets) ||
    !Object.values(buildings).every(
      (counts) =>
        hasKeys(counts, new Set(['houses', 'hotels'])) &&
        isInt(counts.houses, 0, 4) &&
        isInt(counts.hotels, 0, 1) &&
        !(counts.houses > 0 && counts.hotels > 0),
    ) ||
    !isStrings(value.mortgagedProperties, purchasable) ||
    !isInt(value.currentPlayerIndex, 0, value.players.length - 1) ||
    !isAuction(value.auction, playerIds) ||
    !isLanding(value.landingResolution, playerIds) ||
    (value.dice !== null && !isDice(value.dice))
  ) {
    return false
  }

  const decks = value.decks
  if (
    !hasKeys(decks, new Set(['chance', 'communityChest'])) ||
    !isStrings(decks.chance, cards.chance) ||
    !isStrings(decks.communityChest, cards['community-chest']) ||
    (value.pendingCard !== null && !isCard(value.pendingCard, playerIds)) ||
    !Array.isArray(value.heldJailFreeCards) ||
    !value.heldJailFreeCards.every(
      (card) => isCard(card, playerIds) && String(card.cardId).endsWith('jail-free'),
    ) ||
    !isStrings(value.bankruptPlayerIds, playerIds) ||
    (value.winnerId !== null && !isRef(value.winnerId, playerIds)) ||
    !isInt(value.doublesCount, 0, 2) ||
    typeof value.extraRollAvailable !== 'boolean' ||
    typeof value.jailAttemptInProgress !== 'boolean' ||
    (value.debtResolution !== null && !isDebt(value.debtResolution, playerIds)) ||
    !Array.isArray(value.log) ||
    !value.log.every(
      (entry) => isRecord(entry) && isString(entry.id) && isEvent(entry.event, playerIds),
    ) ||
    typeof value.phase !== 'string' ||
    !phases.has(value.phase)
  ) {
    return false
  }

  const game = value as unknown as GameState
  const locatedCards: Record<CardDeck, string[]> = {
    chance: [...game.decks.chance],
    'community-chest': [...game.decks.communityChest],
  }
  if (game.pendingCard !== null) locatedCards[game.pendingCard.deck].push(game.pendingCard.cardId)
  for (const held of game.heldJailFreeCards) locatedCards[held.deck].push(held.cardId)
  for (const deck of ['chance', 'community-chest'] as const) {
    if (
      locatedCards[deck].length !== cards[deck].size ||
      new Set(locatedCards[deck]).size !== cards[deck].size
    ) {
      return false
    }
    for (const id of cards[deck]) if (!locatedCards[deck].includes(id)) return false
  }
  return game.players.every(
    (player) =>
      player.getOutOfJailFreeCardCount ===
      game.heldJailFreeCards.filter((card) => card.playerId === player.id).length,
  )
}

function discard(storage: StorageLike, issue: 'malformed' | 'incompatible'): SaveLoadResult {
  try {
    storage.removeItem(GAME_SAVE_KEY)
    setStorageAvailability('available')
    return { state: null, issue }
  } catch {
    setStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
}

export function loadSavedGame(storage: StorageLike | null = getStorage()): SaveLoadResult {
  if (!storage) {
    setStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
  let serialized: string | null
  try {
    serialized = storage.getItem(GAME_SAVE_KEY)
  } catch {
    setStorageAvailability('unavailable')
    return { state: null, issue: 'unavailable' }
  }
  setStorageAvailability('available')
  if (serialized === null) return { state: null, issue: null }

  let save: unknown
  try {
    save = JSON.parse(serialized)
  } catch {
    return discard(storage, 'malformed')
  }
  if (!isRecord(save) || !Number.isSafeInteger(save.version)) {
    return discard(storage, 'malformed')
  }
  if (save.version !== GAME_SAVE_VERSION) {
    return discard(storage, 'incompatible')
  }
  if (!isGameState(save.state)) return discard(storage, 'malformed')
  return { state: save.state, issue: null }
}

export function saveGameState(
  state: GameState,
  storage: StorageLike | null = getStorage(),
): boolean {
  if (!storage) {
    setStorageAvailability('unavailable')
    return false
  }
  try {
    storage.setItem(GAME_SAVE_KEY, JSON.stringify({ version: GAME_SAVE_VERSION, state }))
    setStorageAvailability('available')
    return true
  } catch {
    setStorageAvailability('unavailable')
    return false
  }
}

export function clearSavedGame(storage: StorageLike | null = getStorage()): boolean {
  if (!storage) {
    setStorageAvailability('unavailable')
    return false
  }
  try {
    storage.removeItem(GAME_SAVE_KEY)
    setStorageAvailability('available')
    return true
  } catch {
    setStorageAvailability('unavailable')
    return false
  }
}
