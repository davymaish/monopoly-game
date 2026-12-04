import type { ReactElement } from 'react'
import type { DieValue, DiceRoll } from '../game/model'

interface DiceDisplayProps {
  dice: DiceRoll | null
  rollCount?: number
  animateRoll?: boolean
}

interface DieProps {
  animateRoll: boolean
  label: string
  value: DieValue
}

type CubeSide = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom'

const DIE_FACES: readonly { value: DieValue; side: CubeSide }[] = [
  { value: 1, side: 'front' },
  { value: 6, side: 'back' },
  { value: 3, side: 'right' },
  { value: 4, side: 'left' },
  { value: 2, side: 'top' },
  { value: 5, side: 'bottom' },
]

const PIP_POSITIONS: Record<DieValue, readonly (readonly [number, number])[]> = {
  1: [[2, 2]],
  2: [
    [1, 1],
    [3, 3],
  ],
  3: [
    [1, 1],
    [2, 2],
    [3, 3],
  ],
  4: [
    [1, 1],
    [1, 3],
    [3, 1],
    [3, 3],
  ],
  5: [
    [1, 1],
    [1, 3],
    [2, 2],
    [3, 1],
    [3, 3],
  ],
  6: [
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 3],
    [2, 3],
    [3, 3],
  ],
}

function Die({ animateRoll, label, value }: DieProps): ReactElement {
  return (
    <span
      aria-label={label}
      className={`die-cube die-cube--${value}${animateRoll ? ' die-cube--rolling' : ''}`}
      data-value={value}
      role="img"
    >
      {DIE_FACES.map(({ value: faceValue, side }) => (
        <span
          aria-hidden="true"
          className={`die-cube-face die-cube-face--${side}`}
          data-cube-side={side}
          data-face-value={faceValue}
          key={faceValue}
        >
          {PIP_POSITIONS[faceValue].map(([row, column]) => (
            <span
              className="die-pip"
              key={`${row}-${column}`}
              style={{ gridArea: `${row} / ${column}` }}
            />
          ))}
        </span>
      ))}
    </span>
  )
}

export default function DiceDisplay({
  dice,
  rollCount = 0,
  animateRoll = false,
}: DiceDisplayProps): ReactElement {
  return (
    <section className="dice-display" aria-label="Dice result">
      <h3>Dice</h3>
      {dice ? (
        <div className="dice-roll-results" aria-atomic="true" aria-live="polite" key={rollCount}>
          <Die animateRoll={animateRoll} label={`First die shows ${dice[0]}`} value={dice[0]} />
          <Die animateRoll={animateRoll} label={`Second die shows ${dice[1]}`} value={dice[1]} />
          <p className="dice-total">
            <span>Total</span>
            <strong>{dice[0] + dice[1]}</strong>
          </p>
        </div>
      ) : (
        <p className="dice-empty" role="status">
          Roll the dice to see your result.
        </p>
      )}
    </section>
  )
}
