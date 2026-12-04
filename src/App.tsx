import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactElement,
} from 'react'
import AuctionPrompt from './components/AuctionPrompt'
import BoardPerimeter from './components/BoardPerimeter'
import DiceDisplay from './components/DiceDisplay'
import PurchasePrompt from './components/PurchasePrompt'
import TaxPrompt from './components/TaxPrompt'
import PropertyDetailCard from './components/PropertyDetailCard'
import type { PropertyDeed } from './components/PropertyDetailCard'
import PlayerCountSelector from './components/PlayerCountSelector'
import type { PlayerCount } from './components/PlayerCountSelector'
import PlayerNameFields, { normalizePlayerNames } from './components/PlayerNameFields'
import PlayerColorSelector, { PLAYER_TOKEN_COLORS } from './components/PlayerColorSelector'
import type { PlayerColor } from './components/PlayerColorSelector'
import PlayerPanel from './components/PlayerPanel'
import PropertyManagementPanel from './components/PropertyManagementPanel'
import TradeProposalPanel from './components/TradeProposalPanel'
import TurnSummary from './components/TurnSummary'
import GameResultScreen from './components/GameResultScreen'
import { validateSetup } from './setup/validation'
import { createInitialGameState, type InitialGameState } from './game/initial-state'
import { rollDice } from './game/dice'
import { gameReducer } from './game/reducer'
import type { GameAction } from './game/actions'
import type { TaxPaymentChoice, TradeOffer } from './game/model'
import type { CardDeck } from './game/cards'
import {
  clearSavedGame,
  getSaveStorageAvailability,
  loadSavedGame,
  saveGameState,
  subscribeToSaveStorageAvailability,
} from './game/save'

export default function App(): ReactElement {
  const setupHeadingRef = useRef<HTMLHeadingElement>(null)
  const gameHeadingRef = useRef<HTMLHeadingElement>(null)
  const pendingFocus = useRef<'setup' | 'game' | null>(null)
  const [selectedDeed, setSelectedDeed] = useState<PropertyDeed | null>(null)
  const [playerCount, setPlayerCount] = useState<PlayerCount>(2)
  const [playerNames, setPlayerNames] = useState(['Player 1', 'Player 2', 'Player 3', 'Player 4'])
  const [playerColors, setPlayerColors] = useState<PlayerColor[]>([
    'red',
    'blue',
    'green',
    'purple',
  ])
  const [savedGameLoad] = useState(() => loadSavedGame())
  const [gameState, setGameState] = useState<InitialGameState | null>(savedGameLoad.state)
  const [hasRolledThisSession, setHasRolledThisSession] = useState(false)
  const [saveNotice, setSaveNotice] = useState<'restored' | 'malformed' | 'incompatible' | null>(
    savedGameLoad.issue === 'malformed' || savedGameLoad.issue === 'incompatible'
      ? savedGameLoad.issue
      : savedGameLoad.state
        ? 'restored'
        : null,
  )
  const storageAvailability = useSyncExternalStore(
    subscribeToSaveStorageAvailability,
    getSaveStorageAvailability,
    getSaveStorageAvailability,
  )

  useEffect(() => {
    if (pendingFocus.current === 'game' && gameState && gameState.phase !== 'game-over') {
      gameHeadingRef.current?.focus()
      pendingFocus.current = null
    } else if (pendingFocus.current === 'setup' && !gameState) {
      setupHeadingRef.current?.focus()
      pendingFocus.current = null
    }
  }, [gameState])

  useEffect(() => {
    if (!gameState) return
    saveGameState(gameState)
  }, [gameState])

  function handlePlayerNameChange(index: number, name: string) {
    setPlayerNames((currentNames) =>
      currentNames.map((currentName, currentIndex) =>
        currentIndex === index ? name : currentName,
      ),
    )
  }

  function handleNormalizeNames() {
    setPlayerNames((currentNames) => [
      ...normalizePlayerNames(currentNames, playerCount),
      ...currentNames.slice(playerCount),
    ])
  }

  function handlePlayerColorChange(index: number, color: PlayerColor) {
    setPlayerColors((currentColors) =>
      currentColors.map((currentColor, currentIndex) =>
        currentIndex === index ? color : currentColor,
      ),
    )
  }

  function handleStartGame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!setupValidation.isValid) {
      return
    }

    pendingFocus.current = 'game'
    setSaveNotice(null)
    setHasRolledThisSession(false)
    setGameState(createInitialGameState({ playerCount, playerNames, playerColors }))
    setSelectedDeed(null)
  }

  function handleNewGame() {
    pendingFocus.current = 'setup'
    clearSavedGame()
    setSaveNotice(null)
    setHasRolledThisSession(false)
    setGameState(null)
    setSelectedDeed(null)
  }

  function handleRollDice() {
    if (!gameState) {
      return
    }

    const dice = rollDice()
    setHasRolledThisSession(true)
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'roll-dice', dice }) : currentState,
    )
  }

  function handleRollJailAttempt() {
    const dice = rollDice()
    setHasRolledThisSession(true)
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'roll-jail-attempt', dice }) : currentState,
    )
  }

  function handlePayJailBail() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'pay-jail-bail' }) : currentState,
    )
  }

  function handlePayDebt() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'pay-debt' }) : currentState,
    )
  }

  function handleUseJailFreeCard() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'use-jail-free-card' }) : currentState,
    )
  }

  function handleMovePlayer() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'move-player' }) : currentState,
    )
  }

  function handleEndTurn() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'end-turn' }) : currentState,
    )
  }

  function handleBuyProperty(propertyId: string) {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'buy-property', propertyId }) : currentState,
    )
  }

  function handlePropertyAction(action: GameAction) {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, action) : currentState,
    )
  }

  function handleTradeAccepted(offer: TradeOffer): boolean {
    if (!gameState) {
      return false
    }

    const nextState = gameReducer(gameState, { type: 'execute-trade', offer })
    if (nextState === gameState) {
      return false
    }

    setGameState(nextState)
    return true
  }

  function handleDeclinePurchase(propertyId: string) {
    setGameState((currentState) =>
      currentState
        ? gameReducer(currentState, { type: 'decline-purchase', propertyId })
        : currentState,
    )
  }

  function handleAuctionBid(amount: number) {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'auction-bid', amount }) : currentState,
    )
  }

  function handleAuctionPass() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'auction-pass' }) : currentState,
    )
  }

  function handlePayTax(choice: TaxPaymentChoice) {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'pay-tax', choice }) : currentState,
    )
  }

  function handleDrawCard(deck: CardDeck) {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'draw-card', deck }) : currentState,
    )
  }

  function handleCompleteCard() {
    setGameState((currentState) =>
      currentState ? gameReducer(currentState, { type: 'complete-card' }) : currentState,
    )
  }

  const setupValidation = validateSetup({
    playerCount,
    playerNames,
    playerColors,
    availableColorIds: PLAYER_TOKEN_COLORS.map((color) => color.id),
  })
  const selectedDeedOwnerId = selectedDeed ? gameState?.ownership[selectedDeed.id] : null
  const selectedDeedOwner = selectedDeedOwnerId
    ? (gameState?.players.find((player) => player.id === selectedDeedOwnerId) ?? null)
    : null
  const diceRollCount = gameState?.log.filter((entry) => entry.event.type === 'roll').length ?? 0
  const saveNoticeText =
    storageAvailability === 'unavailable'
      ? 'Autosave is unavailable in this browser. Current progress may not be saved.'
      : saveNotice === 'restored'
        ? 'Saved game restored from this device.'
        : saveNotice === 'malformed'
          ? 'The saved game was malformed and has been cleared. Start a new game to continue.'
          : saveNotice === 'incompatible'
            ? 'The saved game uses an unsupported version and has been cleared. Start a new game to continue.'
            : null

  return (
    <div className="app-shell">
      <header className="app-header">
        <p className="app-eyebrow">A classic game of chance and strategy</p>
        <h1 className="app-title">Monopoly</h1>
        <p className="app-subtitle">Local pass-and-play for 2–4 players</p>
      </header>
      {saveNoticeText && (
        <p className="save-notice" role={saveNotice === 'restored' ? 'status' : 'alert'}>
          {saveNoticeText}
        </p>
      )}
      <main className="app-main">
        {gameState ? (
          gameState.phase === 'game-over' ? (
            <GameResultScreen gameState={gameState} onNewGame={handleNewGame} />
          ) : (
            <section className="game-screen" aria-labelledby="game-screen-heading">
              <h2 id="game-screen-heading" ref={gameHeadingRef} tabIndex={-1}>
                Game board
              </h2>
              <PlayerPanel gameState={gameState} />
              <TradeProposalPanel
                key={gameState.players[gameState.currentPlayerIndex]?.id ?? 'no-active-player'}
                gameState={gameState}
                onOfferAccepted={handleTradeAccepted}
              />
              <PropertyManagementPanel gameState={gameState} onAction={handlePropertyAction} />
              <TurnSummary
                gameState={gameState}
                onRollDice={handleRollDice}
                onRollJailAttempt={handleRollJailAttempt}
                onPayJailBail={handlePayJailBail}
                onPayDebt={handlePayDebt}
                onDeclareBankruptcy={() => handlePropertyAction({ type: 'declare-bankruptcy' })}
                onUseJailFreeCard={handleUseJailFreeCard}
                onMovePlayer={handleMovePlayer}
                onEndTurn={handleEndTurn}
                onDrawCard={handleDrawCard}
                onCompleteCard={handleCompleteCard}
              />
              <PurchasePrompt
                gameState={gameState}
                onBuyProperty={handleBuyProperty}
                onDeclinePurchase={handleDeclinePurchase}
              />
              <AuctionPrompt
                gameState={gameState}
                onBid={handleAuctionBid}
                onPass={handleAuctionPass}
              />
              {gameState.debtResolution === null && (
                <TaxPrompt gameState={gameState} onPayTax={handlePayTax} />
              )}
              <DiceDisplay
                animateRoll={hasRolledThisSession}
                dice={gameState.dice}
                rollCount={diceRollCount}
              />
              <p className="visually-hidden" id="board-scroll-help">
                On narrow screens, scroll this region horizontally to view all board spaces.
              </p>
              <div
                aria-describedby="board-scroll-help"
                aria-label="Scrollable Monopoly board"
                className="board-scroll-region"
                role="region"
                tabIndex={0}
              >
                <BoardPerimeter
                  onSelectDeed={setSelectedDeed}
                  ownership={gameState.ownership}
                  players={gameState.players}
                  bankruptPlayerIds={gameState.bankruptPlayerIds}
                  selectedDeedId={selectedDeed?.id ?? null}
                />
              </div>
              <PropertyDetailCard property={selectedDeed} owner={selectedDeedOwner} />
            </section>
          )
        ) : (
          <form className="setup-panel" aria-labelledby="setup-heading" onSubmit={handleStartGame}>
            <h2 id="setup-heading" ref={setupHeadingRef} tabIndex={-1}>
              Game setup
            </h2>
            <PlayerCountSelector
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
              errorMessage={setupValidation.playerCountError}
            />
            <PlayerNameFields
              playerCount={playerCount}
              playerNames={playerNames}
              onPlayerNameChange={handlePlayerNameChange}
              onNormalizeNames={handleNormalizeNames}
              fieldErrors={setupValidation.playerNameErrors}
            />
            <PlayerColorSelector
              playerCount={playerCount}
              playerColors={playerColors}
              onPlayerColorChange={handlePlayerColorChange}
              fieldErrors={setupValidation.playerColorErrors}
            />
            {setupValidation.isValid ? (
              <p className="setup-validation-success" role="status">
                Setup is valid.
              </p>
            ) : (
              <p className="setup-validation-error" role="alert">
                Resolve the highlighted setup fields before starting.
              </p>
            )}
            <button className="start-game-button" disabled={!setupValidation.isValid} type="submit">
              Start game
            </button>
          </form>
        )}
      </main>
    </div>
  )
}
