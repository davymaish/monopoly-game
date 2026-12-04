import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import DiceDisplay from '../components/DiceDisplay'

describe('DiceDisplay', () => {
  it('shows a status message before the first roll', () => {
    render(<DiceDisplay dice={null} />)

    expect(screen.getByRole('status')).toHaveTextContent('Roll the dice to see your result.')
  })

  it('shows both die values with accessible labels and the correct total', () => {
    render(<DiceDisplay dice={[2, 5]} />)

    const diceRegion = screen.getByRole('region', { name: 'Dice result' })
    const firstDie = within(diceRegion).getByRole('img', { name: 'First die shows 2' })
    const secondDie = within(diceRegion).getByRole('img', { name: 'Second die shows 5' })

    expect(firstDie).toHaveAttribute('data-value', '2')
    expect(firstDie).toHaveClass('die-cube--2')
    expect(secondDie).toHaveAttribute('data-value', '5')
    expect(secondDie).toHaveClass('die-cube--5')

    const expectedSides = { 1: 'front', 2: 'top', 3: 'right', 4: 'left', 5: 'bottom', 6: 'back' }
    Object.entries(expectedSides).forEach(([faceValue, side]) => {
      const face = firstDie.querySelector(`[data-face-value="${faceValue}"]`)

      expect(face).toHaveAttribute('data-cube-side', side)
      expect(face?.querySelectorAll('.die-pip')).toHaveLength(Number(faceValue))
    })
    expect(secondDie.querySelector('[data-face-value="5"]')).toHaveAttribute(
      'data-cube-side',
      'bottom',
    )
    expect(within(diceRegion).getByText('Total').parentElement).toHaveTextContent('7')
  })

  it('refreshes the live result region when consecutive rolls match', () => {
    const { rerender } = render(<DiceDisplay dice={[2, 5]} rollCount={1} />)
    const initialResults = screen
      .getByRole('region', { name: 'Dice result' })
      .querySelector('.dice-roll-results')

    rerender(<DiceDisplay dice={[2, 5]} rollCount={2} />)

    const nextResults = screen
      .getByRole('region', { name: 'Dice result' })
      .querySelector('.dice-roll-results')
    expect(nextResults).not.toBe(initialResults)
  })
})
