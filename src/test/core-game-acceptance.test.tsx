import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BOARD_SPACES } from '../game/board'
import type { GameAction } from '../game/actions'
import { canDeclareBankruptcyToBank, canDeclareBankruptcyToPlayer } from '../game/bankruptcy'
import {
  getBuildingSaleEligibility,
  getHouseBuildingEligibility,
  TOTAL_HOUSE_SUPPLY,
} from '../game/building-eligibility'
import { createInitialGameState } from '../game/initial-state'
import type { DiceRoll, GameState, Player } from '../game/model'
import { getPurchasableDeedById } from '../game/purchasable'
import { gameReducer } from '../game/reducer'
import { STREET_PROPERTIES } from '../game/street-data'
import GameResultScreen from '../components/GameResultScreen'

const setup = {
  playerCount: 2 as const,
  playerNames: ['Alex', 'Jordan'],
  playerColors: ['red', 'blue'] as const,
}

function createRandomSource(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (1664525 * value + 1013904223) >>> 0
    return value / 0x1_0000_0000
  }
}

function getPlayer(state: GameState, playerId: string): Player {
  const player = state.players.find(({ id }) => id === playerId)
  if (!player) throw new Error(`Expected player ${playerId} to remain in game state.`)
  return player
}

function rollDice(random: () => number): DiceRoll {
  const die = () => (Math.floor(random() * 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6
  return [die(), die()]
}

function getBankruptcyAction(state: GameState, debtorId: string): GameAction | null {
  if (canDeclareBankruptcyToBank(state, debtorId)) return { type: 'declare-bankruptcy' }
  if (canDeclareBankruptcyToPlayer(state, debtorId)) return { type: 'declare-bankruptcy' }
  return null
}

function getDebtRemedy(state: GameState, debtor: Player): GameAction {
  const housesInUse = Object.values(state.propertyBuildings).reduce(
    (total, buildings) => total + buildings.houses,
    0,
  )
  const eligibleBuilding = STREET_PROPERTIES.find(({ id }) => {
    const buildings = state.propertyBuildings[id]
    return (
      state.ownership[id] === debtor.id &&
      Boolean(buildings) &&
      (buildings?.hotels === 0 || housesInUse + 4 <= TOTAL_HOUSE_SUPPLY) &&
      getBuildingSaleEligibility({
        playerId: debtor.id,
        propertyId: id,
        ownership: state.ownership,
        mortgagedProperties: state.mortgagedProperties,
        propertyBuildings: state.propertyBuildings,
      }).eligible
    )
  })
  if (eligibleBuilding) return { type: 'sell-building', propertyId: eligibleBuilding.id }

  const mortgageable = BOARD_SPACES.find((space) => {
    if (
      (space.kind !== 'property' && space.kind !== 'railroad' && space.kind !== 'utility') ||
      state.ownership[space.id] !== debtor.id ||
      state.mortgagedProperties.includes(space.id)
    ) {
      return false
    }
    return (
      space.kind !== 'property' ||
      !STREET_PROPERTIES.some(
        (property) =>
          property.group === space.group &&
          state.ownership[property.id] === debtor.id &&
          (state.propertyBuildings[property.id]?.houses ?? 0) +
            (state.propertyBuildings[property.id]?.hotels ?? 0) >
            0,
      )
    )
  })
  if (mortgageable) return { type: 'mortgage-property', propertyId: mortgageable.id }

  const bankruptcy = getBankruptcyAction(state, debtor.id)
  if (bankruptcy) return bankruptcy

  throw new Error(`No legal debt remedy is available for ${debtor.name}.`)
}

function getNextAction(state: GameState, random: () => number): GameAction {
  if (state.phase === 'auction') return { type: 'auction-pass' }
  if (state.phase === 'resolving-turn') return { type: 'move-player' }

  const currentPlayer = state.players[state.currentPlayerIndex]
  if (!currentPlayer) throw new Error('A current player is required before the game ends.')

  if (state.debtResolution) {
    const debtor = getPlayer(state, state.debtResolution.debtorId)
    if (debtor.cash >= state.debtResolution.amount) return { type: 'pay-debt' }
    if (state.debtResolution.reason === 'jail-bail' && debtor.getOutOfJailFreeCardCount > 0) {
      return { type: 'use-jail-free-card' }
    }
    return getDebtRemedy(state, debtor)
  }

  if (state.phase === 'awaiting-roll') {
    if (currentPlayer.isInJail) {
      if (currentPlayer.getOutOfJailFreeCardCount > 0) return { type: 'use-jail-free-card' }
      if (currentPlayer.cash >= 50) return { type: 'pay-jail-bail' }
      return { type: 'roll-jail-attempt', dice: rollDice(random) }
    }
    return { type: 'roll-dice', dice: rollDice(random) }
  }

  if (state.pendingCard) return { type: 'complete-card' }
  if (state.landingResolution?.type === 'card') {
    return { type: 'draw-card', deck: state.landingResolution.deck }
  }
  if (state.landingResolution?.type === 'tax') return { type: 'pay-tax', choice: 'fixed' }
  if (state.landingResolution?.type === 'unowned-property') {
    const propertyId = state.landingResolution.spaceId
    const deed = getPurchasableDeedById(propertyId)
    return deed && currentPlayer.cash >= deed.purchasePrice
      ? { type: 'buy-property', propertyId }
      : { type: 'decline-purchase', propertyId }
  }
  if (state.landingResolution) return { type: 'end-turn' }

  const housesInUse = Object.values(state.propertyBuildings).reduce(
    (total, buildings) => total + buildings.houses,
    0,
  )
  const buildable =
    housesInUse < TOTAL_HOUSE_SUPPLY
      ? STREET_PROPERTIES.find(({ id, houseCost }) => {
          const buildings = state.propertyBuildings[id]
          return (
            state.ownership[id] === currentPlayer.id &&
            buildings !== undefined &&
            buildings.houses < 4 &&
            buildings.hotels === 0 &&
            currentPlayer.cash >= houseCost &&
            getHouseBuildingEligibility({
              playerId: currentPlayer.id,
              propertyId: id,
              ownership: state.ownership,
              mortgagedProperties: state.mortgagedProperties,
              propertyBuildings: state.propertyBuildings,
            }).eligible
          )
        })
      : undefined
  if (buildable) return { type: 'build-house', propertyId: buildable.id }

  return { type: 'end-turn' }
}

describe('core game acceptance', () => {
  it('plays from validated setup through core rules to a declared winner', () => {
    const random = createRandomSource(93)
    let state = createInitialGameState(setup, random)
    let transitions = 0

    while (state.phase !== 'game-over' && transitions < 20_000) {
      const action = getNextAction(state, random)
      const nextState = gameReducer(state, action)
      if (nextState === state) {
        const propertyId = action.type === 'build-house' ? action.propertyId : null
        const currentPlayer = state.players[state.currentPlayerIndex]
        throw new Error(
          `Reducer ignored ${action.type} during ${state.phase} for ${currentPlayer?.name ?? 'no player'} (cash ${currentPlayer?.cash ?? 'n/a'}, position ${currentPlayer?.position ?? 'n/a'}); property=${propertyId}, buildings=${JSON.stringify(propertyId ? state.propertyBuildings[propertyId] : null)}, landing=${state.landingResolution?.type ?? 'none'}, debt=${state.debtResolution?.reason ?? 'none'}.`,
        )
      }
      state = nextState
      transitions += 1
    }

    expect(state.phase).toBe('game-over')
    expect(state.winnerId).toBeTruthy()
    expect(state.bankruptPlayerIds).not.toContain(state.winnerId)
    expect(state.bankruptPlayerIds).toHaveLength(1)
    expect(state.log.some(({ event }) => event.type === 'movement')).toBe(true)
    expect(state.log.some(({ event }) => event.type === 'card-drawn')).toBe(true)
    expect(state.log.some(({ event }) => event.type === 'sent-to-jail')).toBe(true)
    expect(state.log.some(({ event }) => event.type === 'released-from-jail')).toBe(true)
    expect(
      state.log.some(
        ({ event }) => event.type === 'payment' && event.reason === 'property-purchase',
      ),
    ).toBe(true)
    expect(
      state.log.some(({ event }) => event.type === 'payment' && event.reason === 'house-purchase'),
    ).toBe(true)
    expect(
      state.log.some(({ event }) => event.type === 'income' && event.reason === 'mortgage'),
    ).toBe(true)
    expect(state.log.some(({ event }) => event.type === 'bankruptcy')).toBe(true)

    const winner = state.players.find(({ id }) => id === state.winnerId)
    expect(winner).toBeDefined()
    render(<GameResultScreen gameState={state} onNewGame={() => {}} />)

    expect(screen.getByRole('status')).toHaveTextContent(`${winner?.name} wins!`)
    const results = screen.getByRole('list', { name: 'Final results' })
    expect(within(results).getByText('Winner')).toBeInTheDocument()
    expect(within(results).getByText('Bankrupt')).toBeInTheDocument()
  })
})
