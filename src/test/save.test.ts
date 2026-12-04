import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../game/initial-state'
import {
  GAME_SAVE_KEY,
  GAME_SAVE_VERSION,
  clearSavedGame,
  loadSavedGame,
  saveGameState,
} from '../game/save'

class MemoryStorage {
  values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }
}

function createGameState() {
  return createInitialGameState(
    { playerCount: 2, playerNames: ['Player One', 'Player Two'], playerColors: ['red', 'blue'] },
    () => 0.5,
  )
}

describe('versioned game saves', () => {
  it('round-trips the complete game state in the current save version', () => {
    const storage = new MemoryStorage()
    const state = createGameState()

    expect(saveGameState(state, storage)).toBe(true)
    expect(JSON.parse(storage.getItem(GAME_SAVE_KEY) ?? '{}')).toEqual({
      version: GAME_SAVE_VERSION,
      state,
    })
    expect(loadSavedGame(storage)).toEqual({ state, issue: null })
  })

  it('discards malformed JSON and malformed game-state data', () => {
    const storage = new MemoryStorage()
    storage.setItem(GAME_SAVE_KEY, '{not json')

    expect(loadSavedGame(storage)).toEqual({ state: null, issue: 'malformed' })
    expect(storage.getItem(GAME_SAVE_KEY)).toBeNull()

    storage.setItem(GAME_SAVE_KEY, JSON.stringify(42))
    expect(loadSavedGame(storage)).toEqual({ state: null, issue: 'malformed' })
    expect(storage.getItem(GAME_SAVE_KEY)).toBeNull()

    storage.setItem(
      GAME_SAVE_KEY,
      JSON.stringify({ version: GAME_SAVE_VERSION, state: { ...createGameState(), players: [] } }),
    )
    expect(loadSavedGame(storage)).toEqual({ state: null, issue: 'malformed' })
    expect(storage.getItem(GAME_SAVE_KEY)).toBeNull()
  })

  it('discards saves written by an unsupported version', () => {
    const storage = new MemoryStorage()
    storage.setItem(GAME_SAVE_KEY, JSON.stringify({ version: GAME_SAVE_VERSION + 1, state: {} }))

    expect(loadSavedGame(storage)).toEqual({ state: null, issue: 'incompatible' })
    expect(storage.getItem(GAME_SAVE_KEY)).toBeNull()
  })

  it('reports storage errors without breaking the game', () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }

    expect(loadSavedGame(brokenStorage)).toEqual({ state: null, issue: 'unavailable' })
    expect(saveGameState(createGameState(), brokenStorage)).toBe(false)
    expect(clearSavedGame(brokenStorage)).toBe(false)
  })
})
