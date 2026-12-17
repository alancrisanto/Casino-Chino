import { useState, type CSSProperties, type ReactNode } from 'react'
import { Crown, Hand, Layers, RotateCcw, WifiOff } from 'lucide-react'
import { seatCount, type Build, type Card, type Move, type Play, type RoomView } from '../../packages/contracts'
import { Avatar, MediaIcons } from './media'
import type { Send } from './session'
import './table.css'

type TableProps = { room: RoomView; send: Send; busy: boolean; chat: ReactNode }
type GameView = NonNullable<RoomView['game']>
const ranks: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }
const suits = { '♦': 'diamantes', '♠': 'espadas', '♥': 'corazones', '♣': 'tréboles' }
const rankOf = (card: Card) => ranks[card.rank] ?? String(card.rank)
const titleOf = (card: Card) => rankOf(card) + ' de ' + suits[card.suit]
const short = (card: Card) => rankOf(card) + card.suit
const verbs = { capture: 'llevó con', discard: 'lanzó', create: 'armó con', extend: 'extendió con' }

function Pips({ rank, suit }: Card) {
  if (rank === 14) return <span className="ace">{suit}</span>
  if (rank > 10) return <span className="court" style={{ backgroundPositionX: (rank - 11) * 50 + '%' }} />
  const sides = rank <= 3 ? 0 : rank < 6 ? 2 : rank < 9 ? 3 : 4
  const middle = rank - sides * 2
  const column = (n: number) => <span>{Array.from({ length: n }, (_, i) =>
    <i key={i} className={i + 0.5 > n / 2 ? 'inverted' : ''}>{suit}</i>)}</span>
  return <span className={'pips n' + rank}>
    {column(sides)}{column(middle)}{column(sides)}
  </span>
}

function Face({ card }: { card: Card }) {
  const corner = <span className="corner">{rankOf(card)}<i>{card.suit}</i></span>
  return <span className={'face ' + ('♥♦'.includes(card.suit) ? 'red' : '')} aria-hidden="true">
    {corner}<Pips {...card} />{corner}
  </span>
}

/** The cards of an armada, fanned as a pile, with what each unit adds up to underneath. */
function Armada({ build, index, owner }: { build: Build; index: number; owner?: string }) {
  const cards = build.units.flat()
  // A long armada overlaps more, so it stays about as wide as two cards.
  const fan = { '--step': Math.min(.42, 1.6 / cards.length) } as CSSProperties
  return <div className="armada">
    <div className="stack" style={fan}>
      {cards.map((card, i) => <span key={card.id}
        style={{ '--tilt': (i - (cards.length - 1) / 2) * 5 + 'deg' } as CSSProperties}><Face card={card} /></span>)}
      {build.units.length > 1 && <b className="badge" title={build.units.length + ' unidades'}>×{build.units.length}</b>}
    </div>
    <div className="armada-label">
      <strong>Armada {build.target} · #{index + 1}</strong>
      {build.units.map((unit, i) => <span key={i}>{unit.map(c =>
        short(c) + (c.declared ? '(' + c.declared + ')' : '')).join(' + ')}</span>)}
      {owner && <small>{owner}</small>}
    </div>
  </div>
}

function actionLabel(move: Move, game: GameView) {
  const cards = game.loose.filter(c => move.looseIds.includes(c.id)).map(short)
  const builds = game.builds.flatMap((b, i) =>
    move.buildIds.includes(b.id) ? ['armada ' + b.target + ' (#' + (i + 1) + ')'] : [])
  const ace = move.aceValue ? ' · As como ' + move.aceValue : ''
  switch (move.kind) {
    case 'discard': return 'Lanzar a la mesa'
    case 'capture': return 'Llevar ' + [...builds, ...cards].join(', ')
    case 'extend': return 'Extender ' + builds[0] + (cards.length ? ' con ' + cards.join(' + ') : '') + ace
    case 'create': return 'Armar ' + move.target + ' con ' + cards.join(' + ') + ace
  }
}

const deeds = {
  theirs: { took: 'Llevó', threw: 'Lanzó', built: 'Armó', extended: 'Extendió', swept: 'Barrió', none: 'Aún no juega' },
  mine: { took: 'Llevaste', threw: 'Lanzaste', built: 'Armaste', extended: 'Extendiste', swept: 'Barriste', none: 'Aún no juegas' },
}

/** The latest play of one seat, short enough for a seat card. */
function lastPlay(last: Play | undefined, words: typeof deeds.mine) {
  if (!last) return words.none
  const card = short(last.card)
  switch (last.kind) {
    case 'discard': return words.threw + ' ' + card
    case 'create': return words.built + ' ' + last.target + ' con ' + card
    case 'extend': return words.extended + ' ' + last.target + ' con ' + card
    case 'capture': return last.sweep ? words.swept + ' con ' + card
      : words.took + (last.taken ? ' ' + last.taken : '') + ' con ' + card
  }
}

/** `offset` is the distance clockwise from the local player. It orders the seats on narrow screens. */
function Seat({ offset, index, room }: { offset: number; index: number; room: RoomView }) {
  const style = { '--n': offset } as CSSProperties
  const player = room.players.find(p => p.playing && p.seat === index)
  if (!player) return <div style={style} className="seat is-empty"><b>Libre</b><span>Asiento {index + 1}</span></div>
  const current = player.id === room.game?.current
  return <article style={style} className={'seat' + (current ? ' is-current' : '') + (player.online ? '' : ' is-offline')}>
    <Avatar player={player}>
      {player.id === room.host && <i className="badge" title="Anfitrión"><Crown size={12} /></i>}
    </Avatar>
    <div className="seat-body">
      <div><h3>{player.name}</h3>
        {player.online ? <MediaIcons player={player} /> : <WifiOff size={16} aria-label="Sin conexión" />}
      </div>
      <div>
        <p className="mono gold">{player.handCount} {player.handCount === 1 ? 'carta' : 'cartas'}</p>
        <span className="mono">{player.capturedCount} {player.capturedCount === 1 ? 'llevada' : 'llevadas'}</span>
      </div>
      <p className="mono deed">{current ? 'Su turno' : player.online ? lastPlay(player.last, deeds.theirs) : 'Sin conexión'}</p>
    </div>
    <div className="backs" aria-hidden="true">
      {Array.from({ length: Math.min(4, player.handCount) }, (_, i) => <span key={i} />)}
    </div>
  </article>
}

export function Table({ room, send, busy, chat }: TableProps) {
  const game = room.game!
  // A choice belongs to one revision. Any play clears it without remounting the table,
  // which would also wipe the chat next to the hand.
  const [pick, setPick] = useState<{ revision: number; card: string; focus?: number }>({ revision: -1, card: '' })
  const chosen = pick.revision === room.revision ? pick.card : ''
  const focus = pick.revision === room.revision ? pick.focus : undefined
  const choose = (card: string) => setPick({ revision: room.revision, card })
  const setFocus = (index?: number) => setPick({ revision: room.revision, card: chosen, focus: index })
  const moves = game.moves.filter(m => m.cardId === chosen)
  const preview = moves[focus ?? 0]
  const turn = game.current === room.me
  const name = (id: string) => room.players.find(p => p.id === id)?.name
  const last = game.lastMove
  const player = room.players.find(p => p.id === game.current)!
  const longHand = game.hand.length > 6
  const dense = game.loose.length + game.builds.length > 6
  const captures = moves.filter(m => m.kind === 'capture')
  // While an armada of yours waits on the table, only cards that build again or take it can be played.
  const playable = new Set(game.moves.map(m => m.cardId))
  const owing = turn && playable.size < game.hand.length
  const choice = captures.length > 0 && moves.length > captures.length
  const me = room.players.find(p => p.id === room.me)!
  // The local player sits at the bottom. The other chairs follow clockwise from the left.
  const chair = (offset: number) => <Seat key={offset} offset={offset} index={(me.seat! + offset) % seatCount} room={room} />
  return <main className="table">
    <div className="arena">
      <section aria-label="Rivales" className="top-seats">
        {[3, 4, 5].map(chair)}
      </section>
      <div className="side-seats">{[2, 1].map(chair)}</div>
      <section aria-label="Mesa" className="rail">
        <div className="felt">
          <div className="pot"><Layers size={18} /><span>Reparto {game.deal}</span><b>{game.remaining} por repartir</b></div>
          <div className={'cards community' + (dense ? ' dense' : '')}>
            {game.builds.map((b, i) => <div className={preview?.buildIds.includes(b.id) ? 'lit' : ''} key={b.id}>
              <Armada build={b} index={i} owner={b.owner === room.me ? 'tuya' : b.owner && 'de ' + name(b.owner)} />
            </div>)}
            {game.loose.map(c => <div key={c.id} className={preview?.looseIds.includes(c.id) ? 'lit' : ''}
              aria-label={titleOf(c)} role="img"><Face card={c} /></div>)}
            {!game.loose.length && !game.builds.length && <span className="empty">Mesa vacía</span>}
          </div>
          <p className="last">{last
            ? <>{name(last.playerId)} {verbs[last.kind]} {short(last.card)}{last.sweep && ' · ¡Barrida!'}</>
            : 'Empieza ' + player.name}</p>
        </div>
      </section>
      <div className="side-seats">{[6, 7].map(chair)}</div>
    </div>
    <footer className="dock">
      <article className={'panel seat is-me' + (turn ? ' is-current' : '')}>
        <div className="seat-head">
          <Avatar player={me} mine>
            {me.id === room.host && <i className="badge" title="Anfitrión"><Crown size={12} /></i>}
          </Avatar>
          <div className="seat-body">
            <div><h3>{me.name} (Tú)</h3><MediaIcons player={me} /></div>
            <div>
              <p className="mono gold">{me.handCount} {me.handCount === 1 ? 'carta' : 'cartas'}</p>
              <span className="mono">{me.capturedCount} {me.capturedCount === 1 ? 'llevada' : 'llevadas'}</span>
            </div>
            <p className="mono deed">{lastPlay(me.last, deeds.mine)}</p>
          </div>
        </div>
        <div aria-live="polite" className="turn">
          <h1>{turn ? 'Tu turno' : 'Turno de ' + player.name}</h1>
          {!player.online ? 'Esperando a que vuelva a conectarse…'
            : !turn ? 'Espera a que juegue su carta'
            : !chosen ? (owing ? 'Tu armada sigue en la mesa. Arma de nuevo o llévala con tu respaldo.' : 'Elige una carta de tu mano')
            : choice ? 'Tienes respaldo. Puedes llevar o armar.'
            : captures.length > 1 ? 'Elige entre las opciones empatadas'
            : 'Confirma tu jugada o elige otra carta'}
        </div>
        {moves.length > 0 && <div className="actions" onMouseLeave={() => setFocus(undefined)}>
          {moves.map((move, i) => <button key={i} disabled={busy} className="action"
            onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)}
            onClick={() => send({ type: 'play', revision: room.revision, move })}>
            {actionLabel(move, game)}
          </button>)}
        </div>}
      </article>
      <section className="panel my-play" aria-label="Tu mano">
        <h2><Hand size={18} /> Tu mano <span className="count">{game.hand.length}</span></h2>
        <div className={'cards hand' + (longHand ? ' dense' : '')}
          style={{ '--cards': Math.max(4, game.hand.length) } as CSSProperties}>
          {game.hand.map(card => <button key={card.id} aria-label={titleOf(card)}
            className={'play-card' + (turn && !playable.has(card.id) ? ' is-blocked' : '')}
            title={turn && !playable.has(card.id) ? 'Primero arma de nuevo o lleva tu armada' : undefined}
            disabled={busy || !playable.has(card.id)} aria-pressed={chosen === card.id}
            onClick={() => choose(chosen === card.id ? '' : card.id)}>
            <Face card={card} />
          </button>)}
        </div>
      </section>
      {chat}
    </footer>
  </main>
}

export function Results({ room, busy, send, chat }: TableProps) {
  const result = room.game!.result!
  const name = (id: string) => room.players.find(p => p.id === id)?.name
  return <main className="center">
    <section className="paper results">
      <Crown size={44} />
      <h1>{result.winners.length > 1 ? 'Victoria compartida' : '¡Ganó ' + name(result.winners[0]) + '!'}</h1>
      {result.winners.length > 1 && <p>{result.winners.map(name).join(' · ')}</p>}
      <p>Gana quien termine con menos puntos.</p>
      <div className="names">
        {[...result.scores].sort((a, b) => a.total - b.total).map(s => <details key={s.id}>
          <summary><strong>{name(s.id)}{s.id === room.me && ' (tú)'}</strong>
            <b>{s.total} {s.total === 1 ? 'punto' : 'puntos'}</b></summary>
          <p>Ases +{s.aces}　·　10♦ +{s.tens * 2}　·　2♠ +{s.twos}{room.game!.settings.sweepScoring && '　·　Barridas +' + s.sweeps}</p>
          <p>{s.spades} espadas {s.majority && '(+1 por mayoría)'} · {s.cards} cartas {s.mostCards && '(+1 por máximo)'}</p>
        </details>)}
      </div>
      {room.me === room.host
        ? <button className="primary" disabled={busy} onClick={() => send({ type: 'rematch' })}>
            <RotateCcw /> Volver a la sala
          </button>
        : <p>El anfitrión puede iniciar otra partida.</p>}
    </section>
    {chat}
  </main>
}
