import { useEffect, useRef, type ReactElement } from 'react'
import type { GameState } from '../game/model'

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

interface GameResultScreenProps {
  gameState: GameState
  onNewGame: () => void
}

export default function GameResultScreen({
  gameState,
  onNewGame,
}: GameResultScreenProps): ReactElement {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const winner = gameState.winnerId
    ? gameState.players.find((player) => player.id === gameState.winnerId)
    : undefined

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <section className="game-results" aria-labelledby="game-results-heading">
      <h2 id="game-results-heading" ref={headingRef} tabIndex={-1}>
        Game over
      </h2>
      {winner ? (
        <p className="game-results-winner" role="status">
          <strong>{winner.name} wins!</strong>
        </p>
      ) : (
        <p className="game-results-winner" role="status">
          The game ended without a winner.
        </p>
      )}
      <h3>Final results</h3>
      <ol className="game-results-list" aria-label="Final results">
        {gameState.players.map((player) => {
          const isBankrupt = gameState.bankruptPlayerIds.includes(player.id)
          const result = isBankrupt ? 'Bankrupt' : player.id === winner?.id ? 'Winner' : 'Survivor'

          return (
            <li className="game-results-row" key={player.id}>
              <span>
                <strong>{player.name}</strong>
                <span className="game-results-status">{result}</span>
              </span>
              <span>{currencyFormatter.format(player.cash)}</span>
            </li>
          )
        })}
      </ol>
      <button className="start-game-button" onClick={onNewGame} type="button">
        New game
      </button>
    </section>
  )
}
