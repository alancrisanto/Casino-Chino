import type { Game, Score } from '../contracts/index'
import { pointValue } from './captures'

export function scoreGame(players: Game['players'], decks: number, sweepScoring = false): NonNullable<Game['result']> {
  const maxCards = players.reduce((max, p) => Math.max(max, p.captured.length), 0)
  const scores: Score[] = players.map(({ id, captured, sweeps = 0 }) => {
    const aces = captured.filter(c => c.rank === 14).length
    const tens = captured.filter(c => c.rank === 10 && c.suit === '♦').length
    const twos = captured.filter(c => c.rank === 2 && c.suit === '♠').length
    const spades = captured.filter(c => c.suit === '♠').length
    const cards = captured.length
    const majority = spades > 13 * decks / 2
    const mostCards = cards === maxCards
    const points = captured.reduce((sum, card) => sum + pointValue(card), 0)
    const total = points + Number(majority) + Number(mostCards) + (sweepScoring ? sweeps : 0)
    return { id, aces, tens, twos, spades, cards, majority, mostCards, sweeps, total }
  })
  const min = scores.reduce((lowest, score) => Math.min(lowest, score.total), Infinity)
  return { scores, winners: scores.filter(score => score.total === min).map(score => score.id) }
}
