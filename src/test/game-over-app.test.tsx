import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { GameState } from '../game/model'

vi.mock('../game/reducer', () => ({
  gameReducer: (state: GameState) => ({
    ...state,
    phase: 'game-over',
    winnerId: state.players[0]?.id ?? null,
  }),
}))

describe('game over flow', () => {
  it('returns to setup when New Game is selected', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }))
    fireEvent.click(screen.getByRole('button', { name: 'Roll dice' }))

    expect(screen.getByRole('heading', { level: 2, name: 'Game over' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'New game' }))

    expect(screen.getByRole('heading', { level: 2, name: 'Game setup' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Game board' })).not.toBeInTheDocument()
  })
})
