import type { Card } from '../../packages/contracts'
import './deck.css'

const rankLabels: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }
const suits = {
  '♠': { name: 'espadas', art: 'spades', courts: ['Gambito', 'Psíquica de amatista', 'Guardián de las garras'] },
  '♥': { name: 'corazones', art: 'hearts', courts: ['Júbilo', 'Jean Grey', 'Cíclope'] },
  '♦': { name: 'diamantes', art: 'diamonds', courts: ['Hombre de Hielo', 'Emma Frost', 'Magneto'] },
  '♣': { name: 'tréboles', art: 'clubs', courts: ['Inventor de zafiro', 'Guardiana de la tormenta', 'Centinela de bronce'] },
} as const

type CardFace = Pick<Card, 'rank' | 'suit'>

const rankOf = ({ rank }: CardFace) => rankLabels[rank] ?? String(rank)
export const cardLabel = (card: CardFace) => rankOf(card) + ' de ' + suits[card.suit].name
export const cardSymbol = (card: CardFace) => rankOf(card) + card.suit

function Pips({ rank, suit }: CardFace) {
  const sideCount = rank <= 3 ? 0 : rank <= 5 ? 2 : rank <= 8 ? 3 : 4
  const centerCount = rank - sideCount * 2
  function column(count: number) {
    return <span>{Array.from({ length: count }, (_, index) =>
      <i key={index} className={index >= Math.ceil(count / 2) ? 'inverted' : undefined}>{suit}</i>)}</span>
  }
  return <span className={'pips pips-' + rank}>
    {column(sideCount)}{column(centerCount)}{column(sideCount)}
  </span>
}

function Court({ rank, suit }: CardFace) {
  const character = suits[suit].courts[rank - 11]
  if (suit === '♠' && rank === 11) return <span className="court gambit" title={character} />
  if (suit === '♥' && rank === 13) return <span className="court cyclops" title={character} />
  const offset = suit === '♠' ? (rank - 12) * 100 :
    suit === '♥' ? (rank - 11) * 100 :
    (rank - 11) * 50
  return <span className="court" style={{ backgroundPositionX: offset + '%' }} title={character} />
}

export function Face({ card }: { card: CardFace }) {
  const { rank, suit } = card
  const art = rank === 14 ? ' ace-face' : rank >= 11 ? ' court-face' : ' pip-face'
  const corner = <span className="corner">{rankOf(card)}<i>{suit}</i></span>
  return <span className={'face ' + suits[suit].art + art + (rank === 10 ? ' rank-ten' : '')} aria-hidden="true">
    {corner}
    {rank === 14 ? <span className="ace" /> : rank >= 11 ? <Court {...card} /> : <>
      <span className="pip-art"><span /></span>
      <Pips {...card} />
    </>}
    {corner}
  </span>
}

export function DeckFan() {
  return <div className="fan deck-fan" role="img"
    aria-label="Baraja temática X-Men con Cíclope, Gambito y el dorso dorado">
    <div className="fan-card fan-king"><Face card={{ rank: 13, suit: '♥' }} /></div>
    <div className="fan-card fan-back"><span className="card-back" /></div>
    <div className="fan-card fan-jack"><Face card={{ rank: 11, suit: '♠' }} /></div>
  </div>
}
