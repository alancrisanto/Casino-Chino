import type { Card, Game, Move } from '../contracts/index'
import { captureSolutions, sumValue } from './captures'

// All cards have a positive sum value. Every unit of two or more cards
// therefore uses 1 for each ace, since the highest possible target is 14.
function buildMoves(game: Game, card: Card, backing: Set<number>): Move[] {
  const moves: Move[] = []
  const selected: string[] = []
  const limit = Math.max(...backing)

  function visit(start: number, sum: number, hasAce: boolean): void {
    if (selected.length && backing.has(sum)) {
      const create: Move = {
        kind: 'create', cardId: card.id, target: sum,
        looseIds: [...selected], buildIds: [],
        ...(hasAce ? { aceValue: 1 } : {}),
      }
      moves.push(create)
      if (game.settings.multipleBuilds) {
        for (const build of game.builds) {
          if (build.target === sum) {
            moves.push({ ...create, kind: 'extend', buildIds: [build.id] })
          }
        }
      }
    }
    if (sum >= limit) return
    for (let i = start; i < game.loose.length; i++) {
      const loose = game.loose[i]
      const next = sum + sumValue(loose)
      if (next > limit) continue
      selected.push(loose.id)
      visit(i + 1, next, hasAce || loose.rank === 14)
      selected.pop()
    }
  }
  visit(0, sumValue(card), card.rank === 14)
  return moves
}

// applyMove narrows the same generator to the selected physical card.
export function legalMoves(game: Game, cardId?: string): Move[] {
  if (game.result) return []
  const player = game.players.find(p => p.id === game.current)
  if (!player) throw new Error('No se encontró al jugador del turno.')
  const solutionsByRank = new Map<number, string[][]>()
  const handCounts = new Map<number, number>()
  for (const { rank } of player.hand) {
    handCounts.set(rank, (handCounts.get(rank) ?? 0) + 1)
  }

  // §19: armadas this player built last and can still take. Until they are gone, each turn
  // must build again or take one of them.
  const owed = new Set(game.builds
    .filter(build => build.owner === player.id && handCounts.has(build.target)).map(build => build.target))

  const moves: Move[] = []
  for (const card of player.hand) {
    if (cardId !== undefined && card.id !== cardId) continue
    const target = card.rank
    const buildIds = game.builds.filter(b => b.target === target).map(b => b.id)
    const solutions = solutionsByRank.get(target) ?? captureSolutions(game.loose, target)
    solutionsByRank.set(target, solutions)
    // The last backing card of an owed armada stays free to take it.
    const canBuild = game.settings.builds && player.hand.length > 1 &&
      !(owed.has(target) && handCounts.get(target) === 1)
    const backing = new Set(handCounts.keys())
    if (handCounts.get(target) === 1) backing.delete(target)
    if (solutions.length || buildIds.length) {
      // With an armada owed, only the card that takes it may capture.
      for (const looseIds of !owed.size || owed.has(target) ? (solutions.length ? solutions : [[]]) : []) {
        moves.push({ kind: 'capture', cardId: card.id, target, looseIds, buildIds })
      }
      // §18: the card alone may join the single armada it would otherwise take.
      if (buildIds.length === 1 && !solutions.length && game.settings.builds &&
          game.settings.multipleBuilds && handCounts.get(target)! > 1) {
        moves.push({
          kind: 'extend', cardId: card.id, target, buildIds, looseIds: [],
          ...(target === 14 ? { aceValue: 14 } : {}),
        })
      }
    }
    // Added to loose cards, the card may start or join an armada instead of taking (§15 and §18).
    if (canBuild) moves.push(...buildMoves(game, card, backing))
    // A card that can take is never thrown on the table. Neither is any card while an armada is owed.
    if (!solutions.length && !buildIds.length && !owed.size) {
      moves.push({ kind: 'discard', cardId: card.id, target, looseIds: [], buildIds: [] })
    }
  }
  return moves
}

function sameIds(expected: string[], submitted: string[]): boolean {
  if (!Array.isArray(submitted) || expected.length !== submitted.length) return false
  const ids = new Set(submitted)
  return expected.every(id => ids.has(id))
}

export function validateMove(game: Game, submitted: Move): Move {
  if (typeof submitted?.cardId !== 'string') throw new Error('Falta la carta de la jugada.')
  const move = legalMoves(game, submitted.cardId).find(candidate =>
    candidate.kind === submitted.kind &&
    candidate.target === submitted.target &&
    candidate.aceValue === submitted.aceValue &&
    sameIds(candidate.looseIds, submitted.looseIds) &&
    sameIds(candidate.buildIds, submitted.buildIds))
  if (!move) throw new Error('La jugada no es válida para este turno.')
  return move
}
