import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import type { Card } from '../../packages/contracts'
import { cardLabel, Face } from './PlayingCard'

const suits = ['♠', '♥', '♦', '♣'] satisfies Card['suit'][]
const cards = suits.flatMap(suit => Array.from({ length: 13 }, (_, index) => ({ suit, rank: index + 2 })))

test('La baraja conserva los 52 rangos y palos y cuenta cada símbolo numérico', () => {
  const labels = cards.map(cardLabel)
  expect(new Set(labels).size).toBe(52)
  for (const card of cards.filter(({ rank }) => rank <= 10)) {
    const html = renderToStaticMarkup(<Face card={card} />)
    // The first and last suit marks are the two corner indices.
    expect(html.match(/<i[ >]/g), cardLabel(card)).toHaveLength(card.rank + 2)
  }
})

test('J, Q y K tienen doce diseños y cada As conserva su palo', () => {
  const boxes = cards.filter(({ rank }) => rank >= 11 && rank <= 13)
    .map(card => renderToStaticMarkup(<Face card={card} />))
  expect(boxes.every(html => html.includes('class="court'))).toBe(true)
  expect(new Set(boxes.map(html => html.match(/title="([^"]+)"/)?.[1])).size).toBe(12)
  for (const suit of suits) {
    const html = renderToStaticMarkup(<Face card={{ rank: 14, suit }} />)
    expect(html).toContain('class="ace"')
    expect(html).toContain('<i>' + suit + '</i>')
  }
})
