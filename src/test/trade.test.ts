import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../game/initial-state'
import type { GameState, TradeOffer } from '../game/model'
import { gameReducer } from '../game/reducer'
import { executeTradeOffer, validateTradeOffer } from '../game/trade'

function createState(): GameState {
  const state = createInitialGameState(
    {
      playerCount: 2,
      playerNames: ['Alice', 'Bob'],
      playerColors: ['red', 'blue'],
    },
    () => 0.5,
  )

  return {
    ...state,
    ownership: {
      ...state.ownership,
      'mediterranean-avenue': 'player-1',
      boardwalk: 'player-2',
    },
    heldJailFreeCards: [
      { deck: 'chance', cardId: 'chance-jail-free', playerId: 'player-1' },
      {
        deck: 'community-chest',
        cardId: 'community-chest-jail-free',
        playerId: 'player-2',
      },
    ],
    players: state.players.map((player) => ({ ...player, getOutOfJailFreeCardCount: 1 })),
  }
}

function createOffer(): TradeOffer {
  return {
    proposerId: 'player-1',
    recipientId: 'player-2',
    offered: {
      cash: 100,
      propertyIds: ['mediterranean-avenue'],
      jailFreeCards: [{ deck: 'chance', cardId: 'chance-jail-free' }],
    },
    requested: {
      cash: 50,
      propertyIds: ['boardwalk'],
      jailFreeCards: [{ deck: 'community-chest', cardId: 'community-chest-jail-free' }],
    },
  }
}

describe('validateTradeOffer', () => {
  it('accepts a trade of available cash, deeds, and held jail-free cards', () => {
    expect(validateTradeOffer(createState(), createOffer())).toEqual({ isValid: true, errors: [] })
  })

  it('rejects the same player, unknown players, bankrupt players, and completed games', () => {
    const state = createState()
    const offer = createOffer()

    expect(validateTradeOffer(state, { ...offer, recipientId: 'player-1' }).errors).toContain(
      'same-counterparty',
    )
    expect(validateTradeOffer(state, { ...offer, proposerId: 'player-3' }).errors).toContain(
      'unknown-counterparty',
    )
    expect(
      validateTradeOffer({ ...state, bankruptPlayerIds: ['player-2'] }, offer).errors,
    ).toContain('bankrupt-counterparty')
    expect(validateTradeOffer({ ...state, phase: 'game-over' }, offer).errors).toContain(
      'game-over',
    )
    expect(
      validateTradeOffer(
        {
          ...state,
          debtResolution: {
            debtorId: 'player-1',
            creditorId: null,
            amount: 50,
            reason: 'jail-bail',
            resumeJailMovement: false,
          },
        },
        offer,
      ).errors,
    ).toContain('debt-resolution')
  })

  it('rejects invalid and unaffordable cash amounts on either side', () => {
    const state = createState()
    const offer = createOffer()

    for (const cash of [-1, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        validateTradeOffer(state, { ...offer, offered: { ...offer.offered, cash } }).errors,
      ).toContain('invalid-cash')
    }
    expect(
      validateTradeOffer(state, { ...offer, offered: { ...offer.offered, cash: 2000 } }).errors,
    ).toContain('insufficient-cash')
    expect(
      validateTradeOffer(state, { ...offer, requested: { ...offer.requested, cash: 2000 } }).errors,
    ).toContain('insufficient-cash')
  })

  it('rejects missing, unowned, and duplicate deeds', () => {
    const state = createState()
    const offer = createOffer()

    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: { ...offer.offered, propertyIds: ['not-a-deed'] },
      }).errors,
    ).toContain('property-unavailable')
    expect(
      validateTradeOffer(
        { ...state, ownership: { ...state.ownership, 'mediterranean-avenue': null } },
        offer,
      ).errors,
    ).toContain('property-unavailable')
    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: {
          ...offer.offered,
          propertyIds: ['mediterranean-avenue', 'mediterranean-avenue'],
        },
      }).errors,
    ).toContain('duplicate-property')
  })

  it('rejects properties in color groups that still have buildings', () => {
    const state = createState()
    const offer = createOffer()
    const developedState: GameState = {
      ...state,
      propertyBuildings: {
        ...state.propertyBuildings,
        'baltic-avenue': { houses: 1, hotels: 0 },
      },
    }

    expect(validateTradeOffer(developedState, offer).errors).toContain('property-improved')
  })

  it('rejects invalid, unheld, and duplicate jail-free cards', () => {
    const state = createState()
    const offer = createOffer()

    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: {
          ...offer.offered,
          jailFreeCards: [{ deck: 'chance', cardId: 'chance-back-three' }],
        },
      }).errors,
    ).toContain('jail-free-card-unavailable')
    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: {
          ...offer.offered,
          jailFreeCards: [{ deck: 'community-chest', cardId: 'community-chest-jail-free' }],
        },
      }).errors,
    ).toContain('jail-free-card-unavailable')
    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: {
          ...offer.offered,
          jailFreeCards: [
            { deck: 'chance', cardId: 'chance-jail-free' },
            { deck: 'chance', cardId: 'chance-jail-free' },
          ],
        },
      }).errors,
    ).toContain('duplicate-jail-free-card')
  })

  it('rejects a no-op offer but permits a one-sided gift', () => {
    const state = createState()
    const offer = createOffer()
    const emptyBundle = { cash: 0, propertyIds: [], jailFreeCards: [] }

    expect(
      validateTradeOffer(state, { ...offer, offered: emptyBundle, requested: emptyBundle }).errors,
    ).toContain('empty-offer')
    expect(
      validateTradeOffer(state, {
        ...offer,
        offered: { cash: 25, propertyIds: [], jailFreeCards: [] },
        requested: emptyBundle,
      }).isValid,
    ).toBe(true)
  })

  it('allows a mortgaged deed to be offered for later acceptance handling', () => {
    const state = createState()

    expect(
      validateTradeOffer({ ...state, mortgagedProperties: ['mediterranean-avenue'] }, createOffer())
        .isValid,
    ).toBe(true)
  })
})

describe('executeTradeOffer', () => {
  it('transfers cash, deeds, and jail-free cards in one immutable transaction', () => {
    const state = createState()
    const offer = createOffer()
    const result = executeTradeOffer(state, offer)

    expect(result).not.toBe(state)
    expect(result.players.find((player) => player.id === 'player-1')).toMatchObject({
      cash: 1450,
      getOutOfJailFreeCardCount: 1,
    })
    expect(result.players.find((player) => player.id === 'player-2')).toMatchObject({
      cash: 1550,
      getOutOfJailFreeCardCount: 1,
    })
    expect(result.ownership['mediterranean-avenue']).toBe('player-2')
    expect(result.ownership.boardwalk).toBe('player-1')
    expect(result.heldJailFreeCards).toEqual([
      { deck: 'chance', cardId: 'chance-jail-free', playerId: 'player-2' },
      {
        deck: 'community-chest',
        cardId: 'community-chest-jail-free',
        playerId: 'player-1',
      },
    ])
    expect(gameReducer(state, { type: 'execute-trade', offer })).toEqual(result)
    expect(state.players.map((player) => player.cash)).toEqual([1500, 1500])
    expect(state.ownership['mediterranean-avenue']).toBe('player-1')
    expect(state.ownership.boardwalk).toBe('player-2')
  })

  it('leaves every asset untouched if the offer becomes invalid before execution', () => {
    const state = createState()
    const invalidState: GameState = {
      ...state,
      ownership: { ...state.ownership, boardwalk: 'player-1' },
    }

    expect(executeTradeOffer(invalidState, createOffer())).toBe(invalidState)
    expect(gameReducer(invalidState, { type: 'execute-trade', offer: createOffer() })).toBe(
      invalidState,
    )
    expect(invalidState.players.map((player) => player.cash)).toEqual([1500, 1500])
    expect(invalidState.heldJailFreeCards.map((card) => card.playerId)).toEqual([
      'player-1',
      'player-2',
    ])
  })

  it('rejects a transfer that would exceed safe whole-dollar balances', () => {
    const state = createState()
    const overflowState: GameState = {
      ...state,
      players: state.players.map((player) =>
        player.id === 'player-2' ? { ...player, cash: Number.MAX_SAFE_INTEGER } : player,
      ),
    }

    expect(validateTradeOffer(overflowState, createOffer()).errors).toContain('cash-overflow')
    expect(executeTradeOffer(overflowState, createOffer())).toBe(overflowState)
  })
})
