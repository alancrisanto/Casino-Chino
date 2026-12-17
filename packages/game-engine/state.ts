import type { Card, Game, Settings } from '../contracts/index'

export function validateSettings(settings: Settings, playerCount: number): void {
  if (!Number.isSafeInteger(playerCount) || playerCount < 2) {
    throw new Error('Se necesitan al menos dos jugadores.')
  }
  if (!settings || !Number.isSafeInteger(settings.decks) || settings.decks < 1 ||
      !Number.isSafeInteger(settings.decks * 52)) {
    throw new Error('La cantidad de mazos debe ser un entero positivo.')
  }
  if (!Number.isSafeInteger(settings.tableCards) || settings.tableCards < 0 ||
      settings.decks * 52 - settings.tableCards < playerCount) {
    throw new Error('Reserva una cantidad de cartas que permita repartir al menos una por jugador.')
  }
  if (!Number.isSafeInteger(settings.batchSize) || settings.batchSize < 1) {
    throw new Error('Cada tanda debe entregar al menos una carta por jugador.')
  }
  if (!['ALL_AT_ONCE', 'BATCHED'].includes(settings.dealMode) ||
      !['START', 'END'].includes(settings.timing) ||
      typeof settings.builds !== 'boolean' || typeof settings.multipleBuilds !== 'boolean' ||
      typeof settings.sweepScoring !== 'boolean') {
    throw new Error('La configuración de la partida es inválida.')
  }
}

function shuffledDeck(decks: number, random: () => number): Card[] {
  const cards: Card[] = []
  for (let i = 0; i < decks; i++) {
    for (const suit of ['♠', '♥', '♦', '♣'] as const) {
      for (let rank = 2; rank <= 14; rank++) {
        cards.push({ id: 'c' + cards.length, rank, suit })
      }
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const sample = random()
    if (!(sample >= 0 && sample < 1)) throw new Error('Valor de barajado fuera de rango.')
    const j = Math.floor(sample * (i + 1))
    const tmp = cards[i]
    cards[i] = cards[j]
    cards[j] = tmp
  }
  return cards
}

// Only mutates a freshly created or cloned state.
export function dealHands(game: Game): void {
  const { players, deck, settings } = game
  const remaining = deck.length / players.length
  const count = settings.dealMode === 'BATCHED' ? Math.min(remaining, settings.batchSize) : remaining
  for (let i = 0; i < count; i++) {
    for (const player of players) player.hand.push(deck.pop()!)
  }
  game.deal++
  if (settings.timing === 'START' || deck.length === 0) {
    game.loose = game.loose.concat(game.reserved)
    game.reserved = []
  }
}

export function createGame(ids: string[], settings: Settings, random: () => number): Game {
  validateSettings(settings, ids.length)
  if (new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) {
    throw new Error('Cada jugador necesita un identificador único.')
  }
  const deck = shuffledDeck(settings.decks, random)
  const extras = (deck.length - settings.tableCards) % ids.length
  const game: Game = {
    settings: { ...settings },
    players: ids.map(id => ({ id, hand: [], captured: [], sweeps: 0 })),
    deck,
    reserved: deck.splice(0, settings.tableCards + extras),
    loose: [],
    builds: [],
    current: ids[0],
    deal: 0,
    lastCapture: null,
    lastTurn: null,
  }
  dealHands(game)
  assertInvariants(game)
  return game
}

export function assertInvariants(game: Game): void {
  const ids = new Set<string>()
  function register(cards: Card[]): void {
    for (const card of cards) {
      if (ids.has(card.id)) throw new Error('Una carta física aparece en dos ubicaciones.')
      ids.add(card.id)
    }
  }
  register(game.deck)
  register(game.reserved)
  register(game.loose)
  for (const player of game.players) {
    register(player.hand)
    register(player.captured)
  }
  const buildIds = new Set<string>()
  for (const build of game.builds) {
    if (buildIds.has(build.id) || !game.settings.builds || !build.units.length ||
        (!game.settings.multipleBuilds && build.units.length > 1) ||
        !Number.isInteger(build.target) || build.target < 2 || build.target > 14) {
      throw new Error('Armada inválida.')
    }
    buildIds.add(build.id)
    for (const unit of build.units) {
      register(unit)
      let sum = 0
      for (const card of unit) {
        if (card.rank === 14 && card.declared !== 1 && card.declared !== 14) {
          throw new Error('Falta declarar el valor del As.')
        }
        sum += card.rank === 14 ? card.declared! : card.rank
      }
      if (sum !== build.target) throw new Error('La unidad no suma el objetivo de la armada.')
    }
  }
  if (ids.size !== game.settings.decks * 52) throw new Error('Cantidad incorrecta de cartas físicas.')
  if (game.deck.length % game.players.length ||
      (!game.result && !game.players.find(p => p.id === game.current)?.hand.length)) {
    throw new Error('El reparto no permite continuar el turno.')
  }
}
