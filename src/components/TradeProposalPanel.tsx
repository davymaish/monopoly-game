import { useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react'
import { BOARD_SPACES } from '../game/board'
import type { BoardSpace } from '../game/board-space'
import { getCardDefinition } from '../game/cards'
import type {
  GameState,
  Player,
  TradeAssetBundle,
  TradeJailFreeCardReference,
  TradeOffer,
} from '../game/model'
import { getPurchasableDeedById } from '../game/purchasable'
import {
  hasImprovedColorGroup,
  validateTradeOffer,
  type TradeOfferValidationError,
} from '../game/trade'

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

type PurchasableSpace = Extract<BoardSpace, { kind: 'property' | 'railroad' | 'utility' }>
type OfferSide = 'offered' | 'requested'
type TradeOfferReviewStatus = 'pending' | 'accepted' | 'executed' | 'rejected' | 'cancelled'

interface PropertyOption {
  id: string
  name: string
  hasImprovedGroup: boolean
  isMortgaged: boolean
}

interface JailFreeCardOption extends TradeJailFreeCardReference {
  key: string
  label: string
}

interface TradeSideFieldsProps {
  player: Player
  side: OfferSide
  cashValue: string
  cashInvalid: boolean
  propertyOptions: readonly PropertyOption[]
  selectedPropertyIds: readonly string[]
  jailFreeCardOptions: readonly JailFreeCardOption[]
  selectedJailFreeCardKeys: readonly string[]
  onCashChange: (value: string) => void
  onPropertyToggle: (propertyId: string, checked: boolean) => void
  onJailFreeCardToggle: (key: string, checked: boolean) => void
}

const validationMessages: Record<TradeOfferValidationError, string> = {
  'empty-offer': 'Select at least one asset to offer or request.',
  'same-counterparty': 'Choose a different player for the trade.',
  'unknown-counterparty': 'The selected player is no longer available.',
  'bankrupt-counterparty': 'Bankrupt players cannot participate in a trade.',
  'game-over': 'A trade cannot be composed after the game ends.',
  'debt-resolution': 'Resolve the current debt before making a trade.',
  'invalid-cash': 'Cash amounts must be non-negative whole dollars.',
  'cash-overflow': 'The trade would put a player’s balance outside the safe dollar range.',
  'insufficient-cash': 'A cash amount exceeds that player’s available balance.',
  'duplicate-property': 'A property can only be included once per side.',
  'property-unavailable': 'A selected property is not owned by the player offering it.',
  'property-improved': 'Sell all buildings in a color group before trading its streets.',
  'duplicate-jail-free-card': 'A jail-free card can only be included once per side.',
  'jail-free-card-unavailable': 'A selected jail-free card is not held by the player offering it.',
}

function isPurchasableSpace(space: BoardSpace): space is PurchasableSpace {
  return space.kind === 'property' || space.kind === 'railroad' || space.kind === 'utility'
}

function getOwnedProperties(state: GameState, playerId: string): PropertyOption[] {
  return BOARD_SPACES.filter(
    (space): space is PurchasableSpace =>
      isPurchasableSpace(space) && state.ownership[space.id] === playerId,
  ).map((space) => ({
    id: space.id,
    name: space.name,
    hasImprovedGroup: hasImprovedColorGroup(state, space.id),
    isMortgaged: state.mortgagedProperties.includes(space.id),
  }))
}

function getJailFreeCardLabel(reference: TradeJailFreeCardReference): string {
  const deckLabel = reference.deck === 'chance' ? 'Chance' : 'Community Chest'
  return `${deckLabel} Get Out of Jail Free card`
}

function getHeldJailFreeCards(state: GameState, playerId: string): JailFreeCardOption[] {
  return state.heldJailFreeCards
    .filter(
      (card) =>
        card.playerId === playerId &&
        getCardDefinition(card.deck, card.cardId)?.effect.type === 'get-out-of-jail-free',
    )
    .map((card) => ({
      deck: card.deck,
      cardId: card.cardId,
      key: `${card.deck}:${card.cardId}`,
      label: getJailFreeCardLabel(card),
    }))
}

function updateSelection(current: readonly string[], value: string, checked: boolean): string[] {
  if (checked) {
    return current.includes(value) ? [...current] : [...current, value]
  }
  return current.filter((currentValue) => currentValue !== value)
}

function createBundle(
  cashValue: string,
  propertyIds: readonly string[],
  cardOptions: readonly JailFreeCardOption[],
  selectedCardKeys: readonly string[],
): TradeAssetBundle {
  return {
    cash: cashValue.trim() === '' ? 0 : Number(cashValue),
    propertyIds,
    jailFreeCards: cardOptions
      .filter((card) => selectedCardKeys.includes(card.key))
      .map(({ deck, cardId }) => ({ deck, cardId })),
  }
}

function describeBundle(bundle: TradeAssetBundle): string {
  const descriptions = [
    ...(bundle.cash > 0 ? [currencyFormatter.format(bundle.cash)] : []),
    ...bundle.propertyIds.map(
      (propertyId) => getPurchasableDeedById(propertyId)?.name ?? propertyId,
    ),
    ...bundle.jailFreeCards.map(getJailFreeCardLabel),
  ]

  return descriptions.length > 0 ? descriptions.join(', ') : 'no assets'
}

function TradeSideFields({
  player,
  side,
  cashValue,
  cashInvalid,
  propertyOptions,
  selectedPropertyIds,
  jailFreeCardOptions,
  selectedJailFreeCardKeys,
  onCashChange,
  onPropertyToggle,
  onJailFreeCardToggle,
}: TradeSideFieldsProps): ReactElement {
  const cashDirection = side === 'offered' ? 'offered by' : 'requested from'

  return (
    <fieldset className="trade-proposal-side">
      <legend>{side === 'offered' ? `${player.name} offers` : `${player.name} requests`}</legend>
      <label className="trade-proposal-cash-field">
        <span>
          Cash {cashDirection} {player.name} (up to {currencyFormatter.format(player.cash)})
        </span>
        <input
          aria-invalid={cashInvalid ? 'true' : undefined}
          aria-label={`Cash ${cashDirection} ${player.name}`}
          max={player.cash}
          min={0}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            onCashChange(event.currentTarget.value)
          }
          step={1}
          type="number"
          value={cashValue}
        />
      </label>
      <fieldset className="trade-proposal-options">
        <legend>Properties</legend>
        {propertyOptions.length > 0 ? (
          <ul className="trade-proposal-option-list">
            {propertyOptions.map((property) => (
              <li key={property.id}>
                <label className="trade-proposal-option">
                  <input
                    checked={
                      !property.hasImprovedGroup && selectedPropertyIds.includes(property.id)
                    }
                    disabled={property.hasImprovedGroup}
                    onChange={(event: ChangeEvent<HTMLInputElement>) =>
                      onPropertyToggle(property.id, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    {property.name}
                    {property.isMortgaged ? ' (mortgaged)' : ''}
                  </span>
                  {property.hasImprovedGroup && (
                    <span className="trade-proposal-option-help">
                      Unavailable while this color group has buildings.
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="trade-proposal-empty-assets">No owned deeds.</p>
        )}
      </fieldset>
      <fieldset className="trade-proposal-options">
        <legend>Get Out of Jail Free cards</legend>
        {jailFreeCardOptions.length > 0 ? (
          <ul className="trade-proposal-option-list">
            {jailFreeCardOptions.map((card) => (
              <li key={card.key}>
                <label className="trade-proposal-option">
                  <input
                    checked={selectedJailFreeCardKeys.includes(card.key)}
                    onChange={(event: ChangeEvent<HTMLInputElement>) =>
                      onJailFreeCardToggle(card.key, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>{card.label}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="trade-proposal-empty-assets">No held jail-free cards.</p>
        )}
      </fieldset>
    </fieldset>
  )
}

interface TradeProposalPanelProps {
  gameState: GameState
  onOfferComposed?: (offer: TradeOffer) => void
  onOfferAccepted?: (offer: TradeOffer) => boolean
}

export default function TradeProposalPanel({
  gameState,
  onOfferComposed,
  onOfferAccepted,
}: TradeProposalPanelProps): ReactElement {
  const [recipientId, setRecipientId] = useState('')
  const [offeredCash, setOfferedCash] = useState('0')
  const [requestedCash, setRequestedCash] = useState('0')
  const [offeredPropertyIds, setOfferedPropertyIds] = useState<string[]>([])
  const [requestedPropertyIds, setRequestedPropertyIds] = useState<string[]>([])
  const [offeredJailFreeCardKeys, setOfferedJailFreeCardKeys] = useState<string[]>([])
  const [requestedJailFreeCardKeys, setRequestedJailFreeCardKeys] = useState<string[]>([])
  const [composedOffer, setComposedOffer] = useState<TradeOffer | null>(null)
  const [reviewStatus, setReviewStatus] = useState<TradeOfferReviewStatus | null>(null)
  const proposer = gameState.players[gameState.currentPlayerIndex]
  const isProposerBankrupt = proposer ? gameState.bankruptPlayerIds.includes(proposer.id) : true
  const recipients = proposer
    ? gameState.players.filter(
        (player) => player.id !== proposer.id && !gameState.bankruptPlayerIds.includes(player.id),
      )
    : []
  const recipient = recipients.find((player) => player.id === recipientId) ?? recipients[0]

  if (!proposer || isProposerBankrupt) {
    return (
      <section className="trade-proposal-panel" aria-labelledby="trade-proposal-heading">
        <h2 id="trade-proposal-heading">Trade proposal</h2>
        <p className="trade-proposal-empty-assets" role="status">
          There is no active player available to compose a trade.
        </p>
      </section>
    )
  }

  if (!recipient) {
    return (
      <section className="trade-proposal-panel" aria-labelledby="trade-proposal-heading">
        <h2 id="trade-proposal-heading">Trade proposal</h2>
        <p className="trade-proposal-empty-assets" role="status">
          No active opponent is available to trade with.
        </p>
      </section>
    )
  }

  const offeredPropertyOptions = getOwnedProperties(gameState, proposer.id)
  const requestedPropertyOptions = getOwnedProperties(gameState, recipient.id)
  const offeredCardOptions = getHeldJailFreeCards(gameState, proposer.id)
  const requestedCardOptions = getHeldJailFreeCards(gameState, recipient.id)
  const offer: TradeOffer = {
    proposerId: proposer.id,
    recipientId: recipient.id,
    offered: createBundle(
      offeredCash,
      offeredPropertyIds,
      offeredCardOptions,
      offeredJailFreeCardKeys,
    ),
    requested: createBundle(
      requestedCash,
      requestedPropertyIds,
      requestedCardOptions,
      requestedJailFreeCardKeys,
    ),
  }
  const validation = validateTradeOffer(gameState, offer)
  const composedOfferValidation = composedOffer
    ? validateTradeOffer(gameState, composedOffer)
    : null
  const offeredCashAmount = Number(offer.offered.cash)
  const requestedCashAmount = Number(offer.requested.cash)
  const offeredCashInvalid =
    !Number.isSafeInteger(offeredCashAmount) ||
    offeredCashAmount < 0 ||
    offeredCashAmount > proposer.cash
  const requestedCashInvalid =
    !Number.isSafeInteger(requestedCashAmount) ||
    requestedCashAmount < 0 ||
    requestedCashAmount > recipient.cash

  function handleRecipientChange(event: ChangeEvent<HTMLSelectElement>) {
    setRecipientId(event.currentTarget.value)
    setOfferedCash('0')
    setRequestedCash('0')
    setOfferedPropertyIds([])
    setRequestedPropertyIds([])
    setOfferedJailFreeCardKeys([])
    setRequestedJailFreeCardKeys([])
    setComposedOffer(null)
    setReviewStatus(null)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!validation.isValid) {
      return
    }

    setComposedOffer(offer)
    setReviewStatus('pending')
    onOfferComposed?.(offer)
  }

  function handleAcceptOffer() {
    if (!composedOffer || !validateTradeOffer(gameState, composedOffer).isValid) {
      return
    }

    const wasExecuted = onOfferAccepted?.(composedOffer) ?? false
    setReviewStatus(wasExecuted ? 'executed' : 'accepted')
  }

  function handleRejectOffer() {
    if (composedOffer && reviewStatus === 'pending') {
      setReviewStatus('rejected')
    }
  }

  function handleCancelOffer() {
    if (composedOffer && reviewStatus === 'pending') {
      setReviewStatus('cancelled')
    }
  }

  function handlePropertyToggle(side: OfferSide, propertyId: string, checked: boolean) {
    setComposedOffer(null)
    setReviewStatus(null)
    if (side === 'offered') {
      setOfferedPropertyIds((current) => updateSelection(current, propertyId, checked))
    } else {
      setRequestedPropertyIds((current) => updateSelection(current, propertyId, checked))
    }
  }

  function handleJailFreeCardToggle(side: OfferSide, key: string, checked: boolean) {
    setComposedOffer(null)
    setReviewStatus(null)
    if (side === 'offered') {
      setOfferedJailFreeCardKeys((current) => updateSelection(current, key, checked))
    } else {
      setRequestedJailFreeCardKeys((current) => updateSelection(current, key, checked))
    }
  }

  const errorMessage = validation.errors.map((error) => validationMessages[error]).join(' ')
  const reviewDescription =
    reviewStatus === 'executed'
      ? 'The reviewed terms were applied as one atomic transaction.'
      : reviewStatus === 'accepted'
        ? 'The offer was accepted, but no game assets have moved.'
        : reviewStatus === 'pending'
          ? 'Review these exact terms before deciding. Accepting executes this trade immediately.'
          : 'No game assets moved because the offer was not accepted.'

  return (
    <section className="trade-proposal-panel" aria-labelledby="trade-proposal-heading">
      <h2 id="trade-proposal-heading">Trade proposal</h2>
      <p className="trade-proposal-description">
        Compose a draft with another player. Nothing is transferred by composing an offer.
      </p>
      <form className="trade-proposal-form" onSubmit={handleSubmit}>
        <label className="trade-proposal-player-field">
          <span>Player to trade with</span>
          <select
            aria-label="Player to trade with"
            onChange={handleRecipientChange}
            value={recipient.id}
          >
            {recipients.map((player) => (
              <option key={player.id} value={player.id}>
                {player.name}
              </option>
            ))}
          </select>
        </label>
        <div className="trade-proposal-sides">
          <TradeSideFields
            cashInvalid={offeredCashInvalid}
            cashValue={offeredCash}
            jailFreeCardOptions={offeredCardOptions}
            onCashChange={(value) => {
              setOfferedCash(value)
              setComposedOffer(null)
              setReviewStatus(null)
            }}
            onJailFreeCardToggle={(key, checked) =>
              handleJailFreeCardToggle('offered', key, checked)
            }
            onPropertyToggle={(propertyId, checked) =>
              handlePropertyToggle('offered', propertyId, checked)
            }
            player={proposer}
            propertyOptions={offeredPropertyOptions}
            selectedJailFreeCardKeys={offeredJailFreeCardKeys}
            selectedPropertyIds={offeredPropertyIds}
            side="offered"
          />
          <TradeSideFields
            cashInvalid={requestedCashInvalid}
            cashValue={requestedCash}
            jailFreeCardOptions={requestedCardOptions}
            onCashChange={(value) => {
              setRequestedCash(value)
              setComposedOffer(null)
              setReviewStatus(null)
            }}
            onJailFreeCardToggle={(key, checked) =>
              handleJailFreeCardToggle('requested', key, checked)
            }
            onPropertyToggle={(propertyId, checked) =>
              handlePropertyToggle('requested', propertyId, checked)
            }
            player={recipient}
            propertyOptions={requestedPropertyOptions}
            selectedJailFreeCardKeys={requestedJailFreeCardKeys}
            selectedPropertyIds={requestedPropertyIds}
            side="requested"
          />
        </div>
        {!validation.isValid && (
          <p aria-live="polite" className="trade-proposal-validation">
            {errorMessage}
          </p>
        )}
        <button
          className="purchase-prompt-button trade-proposal-submit"
          disabled={!validation.isValid}
          type="submit"
        >
          Compose trade offer
        </button>
      </form>
      {composedOffer && (
        <section aria-label="Composed trade offer" className="trade-proposal-preview" role="region">
          <h3>Draft trade offer</h3>
          <p>
            <strong>{proposer.name} offers:</strong> {describeBundle(composedOffer.offered)}
          </p>
          <p>
            <strong>{recipient.name} is asked for:</strong>{' '}
            {describeBundle(composedOffer.requested)}
          </p>
          <p className="trade-proposal-description">{reviewDescription}</p>
          {reviewStatus === 'pending' &&
            composedOfferValidation &&
            !composedOfferValidation.isValid && (
              <p className="trade-proposal-validation" role="alert">
                This offer is no longer valid.{' '}
                {composedOfferValidation.errors.map((error) => validationMessages[error]).join(' ')}
              </p>
            )}
          {reviewStatus === 'pending' ? (
            <div className="trade-proposal-review-actions">
              <p className="trade-proposal-description">
                {recipient.name}, review the offer. {proposer.name} may cancel it.
              </p>
              <button
                className="purchase-prompt-button"
                disabled={!composedOfferValidation?.isValid}
                onClick={handleAcceptOffer}
                type="button"
              >
                Accept trade offer
              </button>
              <button
                className="trade-proposal-secondary-button"
                onClick={handleRejectOffer}
                type="button"
              >
                Reject trade offer
              </button>
              <button
                className="trade-proposal-secondary-button"
                onClick={handleCancelOffer}
                type="button"
              >
                Cancel trade offer
              </button>
            </div>
          ) : reviewStatus ? (
            <p aria-label="Trade offer decision" className="trade-proposal-status" role="status">
              {reviewStatus === 'accepted'
                ? `${recipient.name} accepted the offer. No game assets have moved yet.`
                : reviewStatus === 'executed'
                  ? `Trade executed: ${proposer.name} and ${recipient.name} exchanged the reviewed assets.`
                  : reviewStatus === 'rejected'
                    ? `${recipient.name} rejected the offer.`
                    : `${proposer.name} cancelled the offer.`}
            </p>
          ) : null}
        </section>
      )}
    </section>
  )
}
