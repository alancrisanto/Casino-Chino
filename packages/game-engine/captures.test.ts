import { describe, expect, it } from 'vitest'
import type { Card } from '../contracts/index'
import { captureSolutions } from './captures'

function card(id: string, rank: number, suit: Card['suit'] = '♥'): Card {
  return { id, rank, suit }
}

// Independent oracle for small tables. Enumerate physical subsets, then close
// the set of legal groups under disjoint union. No rank compression or sorting.
function bruteForce(cards: Card[], target: number): string[][] {
  const groups: number[] = []
  const subset = (mask: number) => cards.filter((_, i) => mask & (1 << i))
  for (let mask = 1; mask < 1 << cards.length; mask++) {
    const chosen = subset(mask)
    const sum = chosen.reduce((n, c) => n + (c.rank === 14 ? 1 : c.rank), 0)
    if (chosen.length === 1 ? chosen[0].rank === target : sum === target) groups.push(mask)
  }

  const unions = new Set([0])
  for (const group of groups) {
    for (const prev of [...unions]) if (!(prev & group)) unions.add(prev | group)
  }
  let best = 0
  const solutions: string[][] = []
  for (const mask of unions) {
    if (!mask) continue
    const chosen = subset(mask)
    const points = chosen.filter(c => c.rank === 14).length
      + chosen.filter(c => c.rank === 2 && c.suit === '♠').length
      + 2 * chosen.filter(c => c.rank === 10 && c.suit === '♦').length
    const spades = chosen.filter(c => c.suit === '♠').length
    const base = cards.length + 1
    const score = (points * base + spades) * base + chosen.length
    if (score > best) {
      best = score
      solutions.length = 0
    }
    if (score === best) solutions.push(chosen.map(c => c.id).sort())
  }
  return solutions
}

describe('captureSolutions', () => {
  it('returns no options when there are no legal groups', () => {
    expect(captureSolutions([], 7)).toEqual([])
    expect(captureSolutions([card('a', 14), card('k', 13)], 2)).toEqual([])
  })

  it('takes all disjoint groups and equal ranks, without duplicate groupings', () => {
    const table = [card('a', 3), card('b', 4), card('c', 3), card('d', 4), card('e', 7)]
    expect(captureSolutions(table, 7)).toEqual([['a', 'b', 'c', 'd', 'e']])
  })

  it('beats the greedy A+2+7 with the complete solution A+9 and 2+8', () => {
    const table = [card('a', 14, '♣'), card('b', 2, '♠'), card('c', 7), card('d', 9), card('e', 8)]
    expect(captureSolutions(table, 10)).toEqual([['a', 'b', 'd', 'e']])
  })

  it('allows an ace to be captured alone or used as one, never both', () => {
    const aces = [card('a', 14), card('b', 14, '♣')]
    expect(captureSolutions(aces, 2)).toEqual([['a', 'b']])
    expect(captureSolutions(aces, 14)).toEqual([['a', 'b']])
    expect(captureSolutions([...aces, card('k', 13)], 14)).toEqual([['a', 'b', 'k']])
    expect(captureSolutions([card('a', 14), card('k', 13), card('q', 12)], 13))
      .toEqual([['a', 'k', 'q']])
  })

  it('prioritizes points over spades and spades over card count', () => {
    const points = [card('a', 2), card('b', 10, '♦'), card('c', 4, '♠'), card('d', 6, '♠')]
    expect(captureSolutions(points, 12)).toEqual([['a', 'b']])
    const spades = [card('a', 14), card('b', 9, '♠'), card('c', 4), card('d', 5)]
    expect(captureSolutions(spades, 10)).toEqual([['a', 'b']])
  })

  it('preserves equally ranked solutions with different sums for player choice', () => {
    const table = [card('a', 14), card('b', 2), card('c', 7), card('d', 3), card('e', 6)]
    expect(captureSolutions(table, 10).sort()).toEqual([['a', 'b', 'c'], ['a', 'd', 'e']])
  })

  it('distinguishes tied physical copies while requiring better copies of the same rank', () => {
    const table = [card('a', 10, '♦'), card('b', 10, '♠'), card('c', 10), card('d', 10),
      card('e', 2), card('f', 2), card('g', 2)]
    expect(captureSolutions(table, 12).sort()).toEqual([
      ['a', 'b', 'c', 'e', 'f', 'g'], ['a', 'b', 'd', 'e', 'f', 'g'],
    ])
  })

  it('handles more than 32 cards without enumerating permutations of matching pairs', () => {
    const table = Array.from({ length: 40 }, (_, i) => card(String(i), i % 2 ? 6 : 4))
    expect(captureSolutions(table, 10)).toEqual([table.map(c => c.id).sort()])
  })

  it('matches the exhaustive oracle for all targets on reproducible small tables', () => {
    let seed = 11
    function draw(n: number) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return Math.floor(seed * n / 2 ** 32)
    }
    const suits = ['♥', '♦', '♣', '♠'] as const
    for (let i = 0; i < 60; i++) {
      const table = Array.from({ length: 8 }, (_, j) => card(String(j), 2 + draw(13), suits[draw(4)]))
      for (let target = 2; target <= 14; target++) {
        expect(captureSolutions(table, target).sort(), JSON.stringify({ table, target }))
          .toEqual(bruteForce(table, target).sort())
      }
    }
  })
})
