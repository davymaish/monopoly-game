import { describe, expect, it } from 'vitest'
import type { GameAction } from '../game/actions'
import { createInitialGameState } from '../game/initial-state'
import type { GameState } from '../game/model'
import { gameReducer } from '../game/reducer'

const setup = {
  playerCount: 2 as const,
  playerNames: ['Alex', 'Jordan'],
  playerColors: ['red', 'blue'] as const,
}

describe('game over', () => {
  it('ignores every gameplay action after the winner is decided', () => {
    const initialState = createInitialGameState(setup)
    const gameOverState: GameState = {
      ...initialState,
      phase: 'game-over',
      winnerId: 'player-1',
    }
    const actions: GameAction[] = [
      { type: 'roll-dice', dice: [1, 2] },
      { type: 'roll-jail-attempt', dice: [1, 2] },
      { type: 'pay-jail-bail' },
      { type: 'pay-debt' },
      { type: 'declare-bankruptcy' },
      { type: 'use-jail-free-card' },
      { type: 'move-player' },
      { type: 'end-turn' },
      { type: 'buy-property', propertyId: 'mediterranean-avenue' },
      { type: 'mortgage-property', propertyId: 'mediterranean-avenue' },
      { type: 'unmortgage-property', propertyId: 'mediterranean-avenue' },
      { type: 'build-house', propertyId: 'mediterranean-avenue' },
      { type: 'build-hotel', propertyId: 'mediterranean-avenue' },
      { type: 'sell-building', propertyId: 'mediterranean-avenue' },
      { type: 'decline-purchase', propertyId: 'mediterranean-avenue' },
      { type: 'auction-bid', amount: 10 },
      { type: 'auction-pass' },
      { type: 'pay-tax', choice: 'fixed' },
      { type: 'draw-card', deck: 'chance' },
      { type: 'complete-card' },
    ]

    for (const action of actions) {
      expect(gameReducer(gameOverState, action)).toBe(gameOverState)
    }
  })
})
