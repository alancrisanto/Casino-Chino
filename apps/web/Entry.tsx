import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  Armchair, ArrowLeft, Check, Copy, Crown, Hash, Hourglass, Link2, LogIn, LogOut, Play, Plus,
  SlidersHorizontal, UserRound, WifiOff,
} from 'lucide-react'
import { defaultSettings, limits, seatCount, type RoomView } from '../../packages/contracts'
import { Avatar, MediaIcons } from './media'
import { invitation, type Send } from './session'
import './table.css'

export function Entry({ send, busy }: { send: Send; busy: boolean }) {
  const [joining, setJoining] = useState(Boolean(invitation))
  const [name, setName] = useState(() => localStorage.getItem('friendlycas.name') || '')
  const [code, setCode] = useState(invitation)

  function submit(event: FormEvent) {
    event.preventDefault()
    localStorage.setItem('friendlycas.name', name.trim())
    if (joining) send({ type: 'join', name: name.trim(), code })
    else send({ type: 'create', name: name.trim() })
  }

  return <main className="entry">
    <div className="fan"><img src="/abanico.webp" alt="" /></div>
    <form className="paper entry-form" onSubmit={submit}>
      <h1>Casino Chino</h1>
      <p>Gana quien termine con menos puntos.</p>
      <label>Tu nombre
        <span className="field"><UserRound />
          <input placeholder="Escribe tu nombre" autoComplete="nickname" required
            maxLength={20} pattern=".*\S.*" value={name} onChange={e => setName(e.target.value)} />
        </span>
      </label>
      {joining && <label>Código de sala
        <span className="field"><Hash />
          <input placeholder="6 caracteres" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            required minLength={6} maxLength={6} value={code}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        </span>
      </label>}
      <button className="primary" disabled={busy}>
        {joining ? <><LogIn /> Unirme a la sala</> : <><Plus /> Crear sala</>}
      </button>
      {!joining && <div className="divider">o</div>}
      <button className={joining ? 'plain' : 'secondary'} type="button" onClick={() => setJoining(!joining)}>
        {joining ? <><ArrowLeft /> Volver</> : <><LogIn /> Unirme con código</>}
      </button>
    </form>
  </main>
}

export function CopyCode({ code, large = false, link = false }: { code: string; large?: boolean; link?: boolean }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    const value = link ? location.origin + '/?sala=' + code : code
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      window.prompt(link ? 'Copia la invitación' : 'Copia el código de la sala', value)
    }
  }
  if (link) return <button className="invite" onClick={copy}>
    {copied ? <><Check size={17} /> Enlace copiado</> : <><Link2 size={17} /> Copiar enlace de invitación</>}
  </button>
  return <button className={large ? 'code' : 'nav-item'} onClick={copy} aria-label={'Copiar código ' + code}>
    {copied ? <><Check /><span>Copiado</span></> : <><Copy /><span>{!large && 'Sala '}{code}</span></>}
  </button>
}

/** The open table. Everyone picks a chair here, before a game and between games. */
export function Lobby({ room, send, busy, chat }: { room: RoomView; send: Send; busy: boolean; chat: ReactNode }) {
  const [settings, set] = useState(defaultSettings)
  const me = room.players.find(p => p.id === room.me)!
  const isHost = room.me === room.host
  const waiting = room.players.filter(p => p.seat === null)
  const free = seatCount - (room.players.length - waiting.length)
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const count = room.players.filter(p => p.seat !== null && p.online).length

  // Chair 1 sits at the bottom and the numbers grow clockwise, as turns do.
  function chair(index: number) {
    const style = { '--n': index } as CSSProperties
    const player = room.players.find(p => p.seat === index)
    if (!player) return <button key={index} style={style} className="seat is-empty" disabled={busy}
      onClick={() => send({ type: 'sit', seat: index })}>
      <b>Sentarse</b><span>Asiento {index + 1} libre</span>
    </button>
    const mine = player.id === room.me
    return <article key={index} style={style}
      className={'seat is-taken' + (mine ? ' is-mine' : '') + (player.online ? '' : ' is-offline')}>
      <Avatar player={player} mine={mine}>
        {player.id === room.host && <i className="badge" title="Anfitrión"><Crown size={12} /></i>}
      </Avatar>
      <div className="seat-body">
        <div><h3>{player.name}{mine && ' (Tú)'}</h3>
          {player.online ? <MediaIcons player={player} /> : <WifiOff size={16} aria-label="Sin conexión" />}
        </div>
        <div>
          <p className="mono gold">Asiento {index + 1}</p>
          <span className="mono">{player.online ? 'En línea' : 'Sin conexión'}</span>
        </div>
      </div>
    </article>
  }

  return <main className="table lobby">
    <div className="arena">
      <div className="top-seats">{[3, 4, 5].map(chair)}</div>
      <div className="side-seats">{[2, 1].map(chair)}</div>
      <section aria-label="Sala" className="rail">
        <div className="felt">
          <h1>Sala privada</h1>
          <p>Comparte el código con tus amigos y elige tu asiento.</p>
          <CopyCode code={room.code} large />
          {!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && <CopyCode code={room.code} link />}
        </div>
      </section>
      <div className="side-seats">{[6, 7].map(chair)}</div>
      <div className="bottom-seats">{chair(0)}</div>
    </div>
    <footer className="dock">
      <article className="panel" aria-live="polite">
        <h2><Armchair size={18} /> Tu lugar</h2>
        {room.game?.result && <p className="banner">La partida terminó. Elige un asiento libre para jugar la siguiente.</p>}
        <p>{me.seat !== null
          ? <>Estás en el <b>asiento {me.seat + 1}</b>. Toca otro asiento libre para cambiarte.</>
          : free ? 'Aún no tienes asiento. Toca uno libre en la mesa para sentarte.'
          : 'La mesa está llena. Podrás sentarte cuando alguien deje su asiento.'}</p>
        {waiting.length > 0 && <div className="chips">
          <small>En espera</small>
          {waiting.map(p => <span className="chip" key={p.id}>{p.name}{p.id === room.me && ' (tú)'}</span>)}
        </div>}
        {me.seat !== null && <button className="plain" disabled={busy} onClick={() => send({ type: 'sit', seat: null })}>
          <LogOut /> Dejar mi asiento
        </button>}
      </article>
      <article className="panel">
        <h2><Play size={18} /> Partida</h2>
        {isHost ? <>
          <details>
            <summary><SlidersHorizontal size={18} /> Ajustes de partida</summary>
            <div className="settings">
              <label>Mazos <select value={settings.decks} onChange={e => set({ ...settings, decks: Number(e.target.value) })}>
                {numbers(1, limits.decks).map(n => <option key={n} value={n}>{n === 1 ? '1 mazo' : n + ' mazos'}</option>)}
              </select></label>
              <label>Reparto <select value={settings.dealMode}
                onChange={e => set({ ...settings, dealMode: e.target.value === 'BATCHED' ? 'BATCHED' : 'ALL_AT_ONCE' })}>
                <option value="BATCHED">Por tandas</option><option value="ALL_AT_ONCE">Completo</option>
              </select></label>
              {settings.dealMode === 'BATCHED' && <label>Cartas por tanda <select value={settings.batchSize}
                onChange={e => set({ ...settings, batchSize: Number(e.target.value) })}>
                {numbers(1, limits.batchSize).map(n => <option key={n} value={n}>{n}</option>)}
              </select></label>}
              <label>Cartas de mesa <select value={settings.tableCards}
                onChange={e => set({ ...settings, tableCards: Number(e.target.value) })}>
                {numbers(0, limits.tableCards).map(n => <option key={n} value={n}>{n}</option>)}
              </select></label>
              <label>Revelar mesa <select value={settings.timing}
                onChange={e => set({ ...settings, timing: e.target.value === 'START' ? 'START' : 'END' })}>
                <option value="START">Al inicio</option><option value="END">En el último reparto</option>
              </select></label>
              <label>Armadas <select value={!settings.builds ? 'none' : settings.multipleBuilds ? 'multi' : 'single'}
                onChange={e => set({ ...settings, builds: e.target.value !== 'none', multipleBuilds: e.target.value === 'multi' })}>
                <option value="multi">Acumulables</option><option value="single">Una unidad</option><option value="none">Desactivadas</option>
              </select></label>
              <label>Barridas <select value={settings.sweepScoring ? 'score' : 'free'}
                onChange={e => set({ ...settings, sweepScoring: e.target.value === 'score' })}>
                <option value="free">No suman</option><option value="score">+1 punto cada una</option>
              </select></label>
            </div>
          </details>
          <button className="primary" disabled={busy || count < 2} onClick={() => send({ type: 'start', settings })}>
            <Play size={20} /> Iniciar partida
          </button>
          <p className="hint">{count < 2 ? 'Esperando a que se siente otro jugador…'
            : 'Jugarán las ' + count + ' personas sentadas. Empieza el asiento más bajo y el turno gira en sentido horario.'}</p>
        </> : <p className="hint">Esperando a que el anfitrión inicie la partida…</p>}
      </article>
      {chat}
    </footer>
  </main>
}

/** Shown to whoever arrives while a game is being played. */
export function Waiting({ room, chat }: { room: RoomView; chat: ReactNode }) {
  const game = room.game!
  const playing = room.players.filter(p => p.playing).sort((a, b) => a.seat! - b.seat!)
  const free = seatCount - playing.length
  return <main className="center">
    <section className="paper waiting" aria-live="polite">
      <Hourglass size={44} />
      <h1>Sala de espera</h1>
      <p>Hay una partida en curso. Te avisaremos cuando termine para que elijas tu asiento.</p>
      <p className="progress mono">Reparto {game.deal} · {game.remaining} por repartir</p>
      <div className="names">
        {playing.map(player => <div className={'name' + (player.id === game.current ? ' is-current' : '')} key={player.id}>
          <Avatar player={player} />
          <strong>{player.name}</strong>
          {player.id === room.host && <Crown size={20} aria-label="Anfitrión" />}
          <small>{player.id === game.current ? 'Juega ahora' : player.handCount + ' en mano'} · llevó {player.capturedCount}</small>
        </div>)}
      </div>
      <p className="hint">{!free ? 'La mesa está llena. Podrás sentarte cuando alguien deje su asiento.'
        : free === 1 ? 'Queda 1 asiento libre para la siguiente partida.'
        : 'Quedan ' + free + ' asientos libres para la siguiente partida.'}</p>
    </section>
    {chat}
  </main>
}
