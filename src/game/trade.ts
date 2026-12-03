import { getCardDefinition } from './cards'
import { getPurchasableDeedById } from './purchasable'
import { STREET_PROPERTIES } from './street-data'
import type {
  GameState,
  PlayerId,
  TradeAssetBundle,
  TradeJailFreeCardReference,
  TradeOffer,
} from './model'

export type TradeOfferValidationError =
  | 'empty-offer'
  | 'same-counterparty'
  | 'unknown-counterparty'
  | 'bankrupt-counterparty'
  | 'game-over'
  | 'invalid-cash'
  | 'insufficient-cash'
  | 'duplicate-property'
  | 'property-unavailable'
  | 'property-improved'
  | 'duplicate-jail-free-card'
  | 'jail-free-card-unavailable'

export interface TradeOfferValidationResult {
  isValid: boolean
  errors: TradeOfferValidationError[]
}

function addError(errors: TradeOfferValidationError[], error: TradeOfferValidationError): void {
  if (!errors.includes(error)) {
    errors.push(error)
  }
}

function hasAssets(bundle: TradeAssetBundle): boolean {
  return bundle.cash > 0 || bundle.propertyIds.length > 0 || bundle.jailFreeCards.length > 0
}

export function hasImprovedColorGroup(state: GameState, propertyId: string): boolean {
  const street = STREET_PROPERTIES.find((candidate) => candidate.id === propertyId)

  if (!street) {
    return false
  }

  return STREET_PROPERTIES.some((candidate) => {
    if (candidate.group !== street.group) {
      return false
    }

    const buildings = state.propertyBuildings[candidate.id]
    return !buildings || buildings.houses !== 0 || buildings.hotels !== 0
  })
}

function isHeldJailFreeCard(
  state: GameState,
  playerId: PlayerId,
  reference: TradeJailFreeCardReference,
): boolean {
  if (reference.deck !== 'chance' && reference.deck !== 'community-chest') {
    return false
  }

  const definition = getCardDefinition(reference.deck, reference.cardId)
  return (
    definition?.effect.type === 'get-out-of-jail-free' &&
    state.heldJailFreeCards.some(
      (heldCard) =>
        heldCard.deck === reference.deck &&
        heldCard.cardId === reference.cardId &&
        heldCard.playerId === playerId,
    )
  )
}

function validateAssets(
  state: GameState,
  bundle: TradeAssetBundle,
  ownerId: PlayerId,
  ownerCash: number,
  errors: TradeOfferValidationError[],
): void {
  if (!Number.isSafeInteger(bundle.cash) || bundle.cash < 0) {
    addError(errors, 'invalid-cash')
  } else if (!Number.isSafeInteger(ownerCash) || bundle.cash > ownerCash) {
    addError(errors, 'insufficient-cash')
  }

  const propertyIds = new Set<string>()

  for (const propertyId of bundle.propertyIds) {
    if (propertyIds.has(propertyId)) {
      addError(errors, 'duplicate-property')
    }
    propertyIds.add(propertyId)

    if (!getPurchasableDeedById(propertyId) || state.ownership[propertyId] !== ownerId) {
      addError(errors, 'property-unavailable')
      continue
    }

    if (hasImprovedColorGroup(state, propertyId)) {
      addError(errors, 'property-improved')
    }
  }

  const jailFreeCardIds = new Set<string>()

  for (const reference of bundle.jailFreeCards) {
    const key = `${reference.deck}:${reference.cardId}`
    if (jailFreeCardIds.has(key)) {
      addError(errors, 'duplicate-jail-free-card')
    }
    jailFreeCardIds.add(key)

    if (!isHeldJailFreeCard(state, ownerId, reference)) {
      addError(errors, 'jail-free-card-unavailable')
    }
  }
}

export function validateTradeOffer(
  state: GameState,
  offer: TradeOffer,
): TradeOfferValidationResult {
  const errors: TradeOfferValidationError[] = []
  const proposer = state.players.find((player) => player.id === offer.proposerId)
  const recipient = state.players.find((player) => player.id === offer.recipientId)

  if (offer.proposerId === offer.recipientId) {
    addError(errors, 'same-counterparty')
  }
  if (!proposer || !recipient) {
    addError(errors, 'unknown-counterparty')
  }
  if (
    state.bankruptPlayerIds.includes(offer.proposerId) ||
    state.bankruptPlayerIds.includes(offer.recipientId)
  ) {
    addError(errors, 'bankrupt-counterparty')
  }
  if (state.phase === 'game-over' || state.winnerId !== null) {
    addError(errors, 'game-over')
  }

  if (!proposer || !recipient || errors.length > 0) {
    return { isValid: false, errors }
  }

  if (!hasAssets(offer.offered) && !hasAssets(offer.requested)) {
    addError(errors, 'empty-offer')
  }

  validateAssets(state, offer.offered, proposer.id, proposer.cash, errors)
  validateAssets(state, offer.requested, recipient.id, recipient.cash, errors)

  return { isValid: errors.length === 0, errors }
}
