import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import TradeProposalPanel from '../components/TradeProposalPanel'
import { createInitialGameState } from '../game/initial-state'
import type { GameState, TradeOffer } from '../game/model'
import { validateTradeOffer } from '../game/trade'

function createState(playerCount: 2 | 3 = 2): GameState {
  const names = playerCount === 2 ? ['Alice', 'Bob'] : ['Alice', 'Bob', 'Charlie']
  const colors =
    playerCount === 2 ? (['red', 'blue'] as const) : (['red', 'blue', 'green'] as const)
  return createInitialGameState(
    {
      playerCount,
      playerNames: names,
      playerColors: colors,
    },
    () => 0.5,
  )
}

function stateWithTradeAssets(): GameState {
  const state = createState()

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

describe('TradeProposalPanel', () => {
  it('lets the active player select only another non-bankrupt player', () => {
    const state = { ...createState(3), bankruptPlayerIds: ['player-3'] }
    render(<TradeProposalPanel gameState={state} />)

    const selector = screen.getByRole('combobox', { name: 'Player to trade with' })
    expect(within(selector).getByRole('option', { name: 'Bob' })).toBeInTheDocument()
    expect(within(selector).queryByRole('option', { name: 'Alice' })).not.toBeInTheDocument()
    expect(within(selector).queryByRole('option', { name: 'Charlie' })).not.toBeInTheDocument()
  })

  it('shows each party only the deeds and jail-free cards they own', () => {
    render(<TradeProposalPanel gameState={stateWithTradeAssets()} />)

    const offered = screen.getByRole('group', { name: 'Alice offers' })
    const requested = screen.getByRole('group', { name: 'Bob requests' })
    expect(
      within(offered).getByRole('checkbox', { name: 'Mediterranean Avenue' }),
    ).toBeInTheDocument()
    expect(within(offered).queryByRole('checkbox', { name: 'Boardwalk' })).not.toBeInTheDocument()
    expect(within(requested).getByRole('checkbox', { name: 'Boardwalk' })).toBeInTheDocument()
    expect(
      within(offered).getByRole('checkbox', { name: 'Chance Get Out of Jail Free card' }),
    ).toBeInTheDocument()
    expect(
      within(requested).getByRole('checkbox', {
        name: 'Community Chest Get Out of Jail Free card',
      }),
    ).toBeInTheDocument()
  })

  it('disables owned streets while any property in their color groups is developed', () => {
    const state = stateWithTradeAssets()
    const developedState: GameState = {
      ...state,
      ownership: {
        ...state.ownership,
        'baltic-avenue': 'player-2',
        'park-place': 'player-1',
      },
      propertyBuildings: {
        ...state.propertyBuildings,
        'baltic-avenue': { houses: 1, hotels: 0 },
        'park-place': { houses: 0, hotels: 1 },
      },
    }
    render(<TradeProposalPanel gameState={developedState} />)

    const offered = screen.getByRole('group', { name: 'Alice offers' })
    const requested = screen.getByRole('group', { name: 'Bob requests' })
    expect(within(offered).getByRole('checkbox', { name: /Mediterranean Avenue/ })).toBeDisabled()
    expect(within(requested).getByRole('checkbox', { name: /Boardwalk/ })).toBeDisabled()
    expect(
      within(offered).queryByRole('checkbox', { name: 'Reading Railroad' }),
    ).not.toBeInTheDocument()
  })

  it('composes a valid offer from both parties’ cash, deeds, and jail-free cards', () => {
    const state = stateWithTradeAssets()
    const onOfferComposed = vi.fn<(offer: TradeOffer) => void>()
    const onOfferAccepted = vi.fn<(offer: TradeOffer) => boolean>().mockReturnValue(false)
    render(
      <TradeProposalPanel
        gameState={state}
        onOfferAccepted={onOfferAccepted}
        onOfferComposed={onOfferComposed}
      />,
    )

    const offered = screen.getByRole('group', { name: 'Alice offers' })
    const requested = screen.getByRole('group', { name: 'Bob requests' })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cash offered by Alice' }), {
      target: { value: '100' },
    })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cash requested from Bob' }), {
      target: { value: '50' },
    })
    fireEvent.click(within(offered).getByRole('checkbox', { name: 'Mediterranean Avenue' }))
    fireEvent.click(within(requested).getByRole('checkbox', { name: 'Boardwalk' }))
    fireEvent.click(
      within(offered).getByRole('checkbox', { name: 'Chance Get Out of Jail Free card' }),
    )
    fireEvent.click(
      within(requested).getByRole('checkbox', {
        name: 'Community Chest Get Out of Jail Free card',
      }),
    )

    const expectedOffer: TradeOffer = {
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
    expect(validateTradeOffer(state, expectedOffer).isValid).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Compose trade offer' }))

    expect(onOfferComposed).toHaveBeenCalledWith(expectedOffer)
    const preview = screen.getByRole('region', { name: 'Composed trade offer' })
    expect(preview).toHaveTextContent('Alice offers: $100, Mediterranean Avenue')
    expect(preview).toHaveTextContent('Bob is asked for: $50, Boardwalk')
    expect(preview).toHaveTextContent('Review these exact terms before deciding.')

    fireEvent.click(screen.getByRole('button', { name: 'Accept trade offer' }))

    expect(onOfferAccepted).toHaveBeenCalledWith(expectedOffer)
    expect(screen.getByRole('status', { name: 'Trade offer decision' })).toHaveTextContent(
      'Bob accepted the offer. No game assets have moved yet.',
    )
  })

  it('lets the recipient reject a pending offer', () => {
    render(<TradeProposalPanel gameState={stateWithTradeAssets()} />)

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cash offered by Alice' }), {
      target: { value: '100' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Compose trade offer' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject trade offer' }))

    expect(screen.getByRole('status', { name: 'Trade offer decision' })).toHaveTextContent(
      'Bob rejected the offer.',
    )
    expect(screen.queryByRole('button', { name: 'Accept trade offer' })).not.toBeInTheDocument()
  })

  it('lets the proposer cancel a pending offer', () => {
    render(<TradeProposalPanel gameState={stateWithTradeAssets()} />)

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cash offered by Alice' }), {
      target: { value: '100' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Compose trade offer' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel trade offer' }))

    expect(screen.getByRole('status', { name: 'Trade offer decision' })).toHaveTextContent(
      'Alice cancelled the offer.',
    )
    expect(screen.queryByRole('button', { name: 'Reject trade offer' })).not.toBeInTheDocument()
  })

  it('blocks acceptance when an offer becomes invalid before the recipient responds', () => {
    const state = stateWithTradeAssets()
    const onOfferAccepted = vi.fn<(offer: TradeOffer) => boolean>()
    const { rerender } = render(
      <TradeProposalPanel gameState={state} onOfferAccepted={onOfferAccepted} />,
    )

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cash offered by Alice' }), {
      target: { value: '100' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Compose trade offer' }))

    const changedState: GameState = {
      ...state,
      players: state.players.map((player) =>
        player.id === 'player-1' ? { ...player, cash: 50 } : player,
      ),
    }
    rerender(<TradeProposalPanel gameState={changedState} onOfferAccepted={onOfferAccepted} />)

    expect(screen.getByRole('alert')).toHaveTextContent('This offer is no longer valid.')
    expect(screen.getByRole('button', { name: 'Accept trade offer' })).toBeDisabled()
    expect(onOfferAccepted).not.toHaveBeenCalled()
  })

  it('keeps a no-op draft disabled until an asset is selected', () => {
    render(<TradeProposalPanel gameState={createState()} />)

    expect(screen.getByRole('button', { name: 'Compose trade offer' })).toBeDisabled()
    expect(screen.getByText('Select at least one asset to offer or request.')).toBeInTheDocument()
  })

  it('explains when no active opponent is available', () => {
    const state: GameState = { ...createState(), bankruptPlayerIds: ['player-2'] }
    render(<TradeProposalPanel gameState={state} />)

    expect(screen.getByRole('status')).toHaveTextContent('No active opponent is available')
    expect(screen.queryByRole('button', { name: 'Compose trade offer' })).not.toBeInTheDocument()
  })
})
