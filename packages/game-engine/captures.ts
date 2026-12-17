import type { Card } from '../contracts/index'

export function sumValue(card: Card): number {
  return card.rank === 14 ? 1 : card.rank
}

export function pointValue(card: Card): number {
  if (card.rank === 10 && card.suit === '♦') return 2
  return card.rank === 14 || (card.rank === 2 && card.suit === '♠') ? 1 : 0
}

function compareCards(a: Card, b: Card): number {
  return pointValue(a) - pointValue(b) || Number(a.suit === '♠') - Number(b.suit === '♠')
}

// Enumerate each partition once, independently of the suits and deck copies.
// A direct ace and an ace used in a sum consume the same physical resource.
function groupsByLargestValue(available: number[], target: number): number[][][] {
  const groups: number[][][] = available.map(() => [])
  const group: number[] = []
  function visit(sum: number, ceiling: number) {
    if (sum === 0) {
      groups[group[0]].push([...group])
      return
    }
    for (let value = Math.min(sum, ceiling); value >= 1; value--) {
      if (!available[value]) continue
      available[value]--
      group.push(value)
      visit(sum - value, value)
      group.pop()
      available[value]++
    }
  }
  visit(target, 13)
  if (target === 14) groups[1].push([1])
  return groups
}

type Remainders = { points: number; spades: number; size: number; counts: number[][] }

function compareRemainders(a: Remainders, b: Remainders): number {
  return a.points - b.points || a.spades - b.spades || a.size - b.size
}

// Minimizing what stays on the table is equivalent to maximizing what is taken.
// For a given value the cheapest copies must be left behind first. This keeps
// the search over counts, deferring physical choices until the optimum is known.
function optimalRemainders(buckets: Card[][], target: number): number[][] {
  const initial = buckets.map(cards => cards.length)
  const groups = groupsByLargestValue([...initial], target)
  const memo = new Map<string, Remainders>()

  function solve(remaining: number[]): Remainders {
    const key = remaining.join(',')
    const known = memo.get(key)
    if (known) return known

    let largest = 13
    while (largest > 0 && !remaining[largest]) largest--
    if (!largest) return { points: 0, spades: 0, size: 0, counts: [remaining] }

    // Either use a group containing the largest value, or leave all its
    // remaining copies. Any solution can be ordered this way.
    const candidates: Remainders[] = []
    for (const group of groups[largest]) {
      const next = [...remaining]
      if (!group.every(value => --next[value] >= 0)) continue
      const result = solve(next)
      if (!result.size) {
        memo.set(key, result)
        return result
      }
      candidates.push(result)
    }

    const next = [...remaining]
    const unused = remaining[largest]
    next[largest] = 0
    const smaller = solve(next)
    const skipped = buckets[largest].slice(0, unused)
    candidates.push({
      points: smaller.points + skipped.reduce((n, card) => n + pointValue(card), 0),
      spades: smaller.spades + skipped.filter(card => card.suit === '♠').length,
      size: smaller.size + unused,
      counts: smaller.counts.map(counts => {
        const copy = [...counts]
        copy[largest] = unused
        return copy
      }),
    })

    const best = candidates.sort(compareRemainders)[0]
    const distinct = new Map<string, number[]>()
    for (const candidate of candidates) {
      if (compareRemainders(candidate, best)) break
      for (const counts of candidate.counts) distinct.set(counts.join(','), counts)
    }
    const result = { ...best, counts: [...distinct.values()] }
    memo.set(key, result)
    return result
  }

  return solve(initial).counts
}

// Only copies tied at the cut between kept and captured cards can vary.
function physicalChoices(cards: Card[], unused: number): string[][] {
  if (!unused) return [cards.map(card => card.id)]
  if (unused === cards.length) return [[]]
  const cutoff = cards[unused]
  const fixed = cards.filter(card => compareCards(card, cutoff) > 0).map(card => card.id)
  const tied = cards.filter(card => compareCards(card, cutoff) === 0)
  const options: string[][] = []
  function choose(start: number, needed: number) {
    if (!needed) {
      options.push([...fixed])
      return
    }
    for (let i = start; i <= tied.length - needed; i++) {
      fixed.push(tied[i].id)
      choose(i + 1, needed - 1)
      fixed.pop()
    }
  }
  choose(0, cards.length - unused - fixed.length)
  return options
}

/** Each result contains only loose card IDs, regardless of how they were grouped. */
export function captureSolutions(loose: Card[], target: number): string[][] {
  if (!loose.length || !Number.isInteger(target) || target < 2 || target > 14) return []
  const buckets = Array.from({ length: 14 }, (): Card[] => [])
  for (const card of loose) buckets[sumValue(card)].push(card)
  for (const cards of buckets) cards.sort(compareCards)

  const solutions: string[][] = []
  for (const unused of optimalRemainders(buckets, target)) {
    let sets: string[][] = [[]]
    for (const [value, cards] of buckets.entries()) {
      if (unused[value] === cards.length) continue
      const choices = physicalChoices(cards, unused[value])
      sets = sets.flatMap(ids => choices.map(choice => ids.concat(choice)))
    }
    for (const ids of sets) if (ids.length) solutions.push(ids.sort())
  }
  return solutions
}
