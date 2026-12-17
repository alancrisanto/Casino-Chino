import type { Build, Card, Game, Move } from '../contracts/index'
import { validateMove } from './moves'
import { scoreGame } from './score'
import { assertInvariants, dealHands } from './state'

export { legalMoves } from './moves'
export { scoreGame } from './score'
export { assertInvariants, createGame, validateSettings } from './state'

function releaseCards(build: Build): Card[] {
  return build.units.flat().map(({ id, rank, suit }) => ({ id, rank, suit }))
}

function finishGame(game: Game): void {
  const recipient = game.players.find(p => p.id === (game.lastCapture ?? game.lastTurn))!
  recipient.captured = recipient.captured.concat(game.loose, game.builds.flatMap(releaseCards))
  game.loose = []
  game.builds = []
  game.result = scoreGame(game.players, game.settings.decks, game.settings.sweepScoring)
}

export function applyMove(game: Game, submitted: Move): Game {
  const move = validateMove(game, submitted)
  const next = structuredClone(game)
  const index = next.players.findIndex(p => p.id === next.current)
  const player = next.players[index]
  const [card] = player.hand.splice(player.hand.findIndex(c => c.id === move.cardId), 1)
  const looseIds = new Set(move.looseIds)
  const selected = next.loose.filter(c => looseIds.has(c.id))
  next.loose = next.loose.filter(c => !looseIds.has(c.id))
  let taken = 0

  if (move.kind === 'capture') {
    const buildIds = new Set(move.buildIds)
    const built = next.builds.filter(b => buildIds.has(b.id)).flatMap(releaseCards)
    next.builds = next.builds.filter(b => !buildIds.has(b.id))
    player.captured = player.captured.concat(card, selected, built)
    taken = selected.length + built.length
    next.lastCapture = player.id
  } else if (move.kind === 'discard') {
    next.loose.push(card)
  } else {
    const unit = [card, ...selected].map(c =>
      c.rank === 14 ? { ...c, declared: move.aceValue! } : c)
    if (move.kind === 'create') {
      next.builds.push({ id: 'b-' + card.id, target: move.target, units: [unit], owner: player.id })
    } else {
      // Whoever builds last takes over the commitment to that armada (§19).
      const build = next.builds.find(b => b.id === move.buildIds[0])!
      build.units.push(unit)
      build.owner = player.id
    }
  }

  // A sweep belongs to the play, before revealing a new deal or assigning leftovers.
  const sweep = move.kind === 'capture' && !next.loose.length && !next.builds.length
  next.lastTurn = player.id
  player.last = { card, kind: move.kind, sweep, target: move.target, taken }
  // Games saved before sweeps were counted have no tally yet.
  if (sweep) player.sweeps = (player.sweeps ?? 0) + 1
  next.lastMove = { playerId: player.id, ...player.last }
  if (next.players.every(p => !p.hand.length)) {
    if (next.deck.length) dealHands(next)
    else finishGame(next)
  }
  if (!next.result) next.current = next.players[(index + 1) % next.players.length].id
  assertInvariants(next)
  return next
}
