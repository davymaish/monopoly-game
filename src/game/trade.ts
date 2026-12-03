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
  | 'debt-resolution'
  | 'invalid-cash'
  | 'cash-overflow'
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

function getJailFreeCardKey(reference: TradeJailFreeCardReference): string {
  return `${reference.deck}:${reference.cardId}`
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
    const key = getJailFreeCardKey(reference)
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
  if (state.debtResolution !== null) {
    addError(errors, 'debt-resolution')
  }

  if (!proposer || !recipient || errors.length > 0) {
    return { isValid: false, errors }
  }

  if (!hasAssets(offer.offered) && !hasAssets(offer.requested)) {
    addError(errors, 'empty-offer')
  }

  validateAssets(state, offer.offered, proposer.id, proposer.cash, errors)
  validateAssets(state, offer.requested, recipient.id, recipient.cash, errors)

  const cashAmountsAreValid =
    Number.isSafeInteger(offer.offered.cash) &&
    offer.offered.cash >= 0 &&
    Number.isSafeInteger(offer.requested.cash) &&
    offer.requested.cash >= 0
  if (cashAmountsAreValid) {
    const proposerCashAfter = proposer.cash - offer.offered.cash + offer.requested.cash
    const recipientCashAfter = recipient.cash + offer.offered.cash - offer.requested.cash
    if (
      !Number.isSafeInteger(proposerCashAfter) ||
      proposerCashAfter < 0 ||
      !Number.isSafeInteger(recipientCashAfter) ||
      recipientCashAfter < 0
    ) {
      addError(errors, 'cash-overflow')
    }
  }

  return { isValid: errors.length === 0, errors }
}

export function executeTradeOffer(state: GameState, offer: TradeOffer): GameState {
  if (!validateTradeOffer(state, offer).isValid) {
    return state
  }

  const proposer = state.players.find((player) => player.id === offer.proposerId)
  const recipient = state.players.find((player) => player.id === offer.recipientId)
  if (!proposer || !recipient) {
    return state
  }

  const proposerCash = proposer.cash - offer.offered.cash + offer.requested.cash
  const recipientCash = recipient.cash + offer.offered.cash - offer.requested.cash
  const proposerCardCount =
    proposer.getOutOfJailFreeCardCount -
    offer.offered.jailFreeCards.length +
    offer.requested.jailFreeCards.length
  const recipientCardCount =
    recipient.getOutOfJailFreeCardCount +
    offer.offered.jailFreeCards.length -
    offer.requested.jailFreeCards.length

  if (
    !Number.isSafeInteger(proposerCardCount) ||
    proposerCardCount < 0 ||
    !Number.isSafeInteger(recipientCardCount) ||
    recipientCardCount < 0
  ) {
    return state
  }

  const ownership = { ...state.ownership }
  for (const propertyId of offer.offered.propertyIds) {
    ownership[propertyId] = recipient.id
  }
  for (const propertyId of offer.requested.propertyIds) {
    ownership[propertyId] = proposer.id
  }

  const newOwnerByCard = new Map<string, string>()
  for (const card of offer.offered.jailFreeCards) {
    newOwnerByCard.set(getJailFreeCardKey(card), recipient.id)
  }
  for (const card of offer.requested.jailFreeCards) {
    newOwnerByCard.set(getJailFreeCardKey(card), proposer.id)
  }

  return {
    ...state,
    players: state.players.map((player) =>
      player.id === proposer.id
        ? {
            ...player,
            cash: proposerCash,
            getOutOfJailFreeCardCount: proposerCardCount,
          }
        : player.id === recipient.id
          ? {
              ...player,
              cash: recipientCash,
              getOutOfJailFreeCardCount: recipientCardCount,
            }
          : player,
    ),
    ownership,
    heldJailFreeCards: state.heldJailFreeCards.map((card) => {
      const playerId = newOwnerByCard.get(getJailFreeCardKey(card))
      return playerId === undefined ? card : { ...card, playerId }
    }),
  }
}
