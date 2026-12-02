import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import GameResultScreen from '../components/GameResultScreen'
import { createInitialGameState } from '../game/initial-state'

const setup = {
  playerCount: 2 as const,
  playerNames: ['Alex', 'Jordan'],
  playerColors: ['red', 'blue'] as const,
}

describe('GameResultScreen', () => {
  it('names the winner and preserves final player results with a new-game action', () => {
    const initialState = createInitialGameState(setup)
    const gameState = {
      ...initialState,
      players: initialState.players.map((player, index) =>
        index === 0 ? { ...player, cash: 0 } : { ...player, cash: 1835 },
      ),
      bankruptPlayerIds: ['player-1'],
      winnerId: 'player-2',
      phase: 'game-over' as const,
    }
    const onNewGame = vi.fn()

    render(<GameResultScreen gameState={gameState} onNewGame={onNewGame} />)

    expect(screen.getByRole('heading', { level: 2, name: 'Game over' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Jordan wins!')
    const results = screen.getByRole('list', { name: 'Final results' })
    expect(within(results).getByText('Alex')).toBeInTheDocument()
    expect(within(results).getByText('Bankrupt')).toBeInTheDocument()
    expect(within(results).getByText('$0')).toBeInTheDocument()
    expect(within(results).getByText('Jordan')).toBeInTheDocument()
    expect(within(results).getByText('Winner')).toBeInTheDocument()
    expect(within(results).getByText('$1,835')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'New game' }))
    expect(onNewGame).toHaveBeenCalledTimes(1)
  })

  it('explains when no solvent player remains', () => {
    const initialState = createInitialGameState(setup)
    const gameState = {
      ...initialState,
      bankruptPlayerIds: ['player-1', 'player-2'],
      winnerId: null,
      phase: 'game-over' as const,
    }

    render(<GameResultScreen gameState={gameState} onNewGame={() => {}} />)

    expect(screen.getByRole('status')).toHaveTextContent('The game ended without a winner.')
    expect(screen.getAllByText('Bankrupt')).toHaveLength(2)
  })
})
