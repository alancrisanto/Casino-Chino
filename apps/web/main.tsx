import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, DoorOpen, Menu, Moon, Spade, Sun, Volume2, VolumeX, X } from 'lucide-react'
import '@fontsource-variable/radio-canada-big'
import '@fontsource-variable/red-hat-text'
import '@fontsource-variable/fira-code'
import './style.css'
import { seatCount } from '../../packages/contracts'
import { Chat } from './Chat'
import { CopyCode, Entry, Lobby, Waiting } from './Entry'
import { MediaProvider, Voices, useMedia } from './media'
import { Results, Table } from './Table'
import { useSession } from './session'
import { useSounds } from './sound'

// Applied before the first render so a light table never flashes dark.
const savedTheme = localStorage.getItem('friendlycas.theme') === 'light' ? 'light' : 'dark'
document.documentElement.dataset.theme = savedTheme

function App() {
  const { room, send, say, ready, busy, notice, setNotice } = useSession()
  const [theme, setTheme] = useState(savedTheme)
  const [muted, setMuted] = useState(() => localStorage.getItem('friendlycas.muted') === '1')
  const [menu, setMenu] = useState(false)
  const [draft, setDraft] = useState('')
  const rules = useRef<HTMLDialogElement>(null)
  const game = room?.game
  const playing = room?.players.find(p => p.id === room.me)?.playing
  const live = game && !game.result
  const seated = room?.players.filter(p => p.seat !== null).length ?? 0
  const waiting = (room?.players.length ?? 0) - seated
  useSounds(room, muted)
  const media = useMedia(room, ready, setNotice)
  const chat = room && <Chat room={room} say={say} live={ready} draft={draft} setDraft={setDraft} />
  const screen = { send, busy: busy || !ready, chat }

  const leave = () => {
    if (live && playing &&
      !window.confirm('Si sales, la partida terminará para todos y los demás volverán a la sala. ¿Salir de la partida?')) return
    send({ type: 'leave' })
  }
  function switchTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('friendlycas.theme', next)
    setTheme(next)
  }
  function switchSound() {
    localStorage.setItem('friendlycas.muted', muted ? '0' : '1')
    setMuted(!muted)
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  return <MediaProvider value={media}><div className={'shell' + (room ? ' in-room' : '')}>
    <header>
      <div className="brand">
        <span className="brand-mark"><Spade fill="currentColor" /></span>
        <div>
          <div className="brand-line">
            <span className="brand-name">FriendlyCas</span>
            {room && <span className={'live' + (ready ? '' : ' off')} role="status"><i />{ready ? 'En vivo' : 'Reconectando'}</span>}
          </div>
          <p className="brand-sub">{room
            ? 'Sala privada · ' + seated + ' de ' + seatCount + ' asientos ocupados' + (waiting ? ' · ' + waiting + ' en espera' : '')
            : 'Casino Chino Peruano'}</p>
        </div>
      </div>
      <nav>
        {live && <div className="room-info">
          <span><small>Reparto</small><b className="mono">N.º {game.deal}</b></span>
          <i />
          <span><small>Por repartir</small><b className="mono gold">{game.remaining} cartas</b></span>
        </div>}
        <button className="nav-item menu-toggle" aria-label="Opciones de mesa" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          {menu ? <X /> : <Menu />}
        </button>
        {/* Inline on wide screens. A dropdown under the menu button on narrow ones. */}
        <div className={'nav-more' + (menu ? ' open' : '')} onClick={() => setMenu(false)}>
          {room && <CopyCode code={room.code} />}
          <button className="nav-item compact" aria-pressed={!muted} onClick={switchSound}
            aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'} title={muted ? 'Activar sonido' : 'Silenciar sonido'}>
            {muted ? <VolumeX /> : <Volume2 />}<span>{muted ? 'Sonido apagado' : 'Sonido activo'}</span>
          </button>
          <button className="nav-item compact" onClick={switchTheme}
            aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema oscuro'} title={theme === 'dark' ? 'Usar tema claro' : 'Usar tema oscuro'}>
            {theme === 'dark' ? <Sun /> : <Moon />}<span>{theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}</span>
          </button>
          <button className="nav-item" aria-label="Cómo jugar" onClick={() => rules.current?.showModal()}>
            <BookOpen /><span>Cómo jugar</span>
          </button>
          {room && <button className="nav-item" aria-label="Salir" disabled={busy || !ready} onClick={leave}>
            <DoorOpen /><span>Salir</span>
          </button>}
        </div>
      </nav>
    </header>
    {!room ? <Entry send={send} busy={busy || !ready} />
      : game && playing ? (game.result ? <Results room={room} {...screen} /> : <Table room={room} {...screen} />)
      : live ? <Waiting room={room} chat={chat} />
      : <Lobby room={room} {...screen} />}
    <dialog ref={rules} className="paper rules" aria-labelledby="rules-title">
      <button className="close" aria-label="Cerrar" onClick={() => rules.current?.close()}><X /></button>
      <h2 id="rules-title">Cómo jugar</h2>
      <p>Gana quien termine con menos puntos. Si hay empate, comparten la victoria.</p>
      <h3>Juega una carta</h3>
      <p>Elige cualquier carta de tu mano. Si puede llevar y no armas con ella, debes llevar todas las cartas iguales, sumas y armadas compatibles. Si hay varias opciones, se priorizan puntos, espadas y cantidad de cartas, en ese orden. Tú eliges en caso de empate.</p>
      <p>La J vale 11, la Q vale 12 y la K vale 13. El As jugado vale 14 y en una suma vale 1.</p>
      <h3>Arma o lanza</h3>
      <p>Si tu carta no lleva, puedes lanzarla a la mesa o formar una armada. Por ejemplo, juega un 8 con un 5 de la mesa si conservas un K como respaldo. Cualquiera podrá llevar la armada de 13 con un K.</p>
      <p>Aunque tu carta pueda llevar, puedes sumarla con una o más cartas de la mesa para armar, si conservas el respaldo. Puedes crear una armada nueva o extender una acumulable que ya existe. Con un 4 y una Q en la mano y un 7 y un As en la mesa, puedes armar 12 con 4 + 7 + As en vez de llevar un 4. Lo que no puedes es lanzar una carta que puede llevar.</p>
      <p>Si la única opción de llevar es una armada acumulable y te queda otra carta del mismo rango, también puedes extenderla con esa carta sola. Con dos ases y una armada de 14, puedes añadir un As de 14 y conservar el otro.</p>
      <p>Armar te compromete. Mientras tu armada siga en la mesa y conserves la carta de respaldo, en cada turno debes armar de nuevo o llevártela con esa carta. No puedes lanzar otras cartas ni llevar otra cosa, y tu última carta de respaldo no sirve para otra armada. El compromiso pasa a quien extienda tu armada.</p>
      <h3>Cuenta los puntos</h3>
      <p>Cada As y cada 2♠ suman un punto. Cada 10♦ suma dos. Tener más de la mitad de las espadas suma un punto y quienes tengan más cartas suman otro. Las barridas no suman, salvo que el anfitrión active su punto en los ajustes.</p>
      <p>Al final, la mesa restante se entrega a quien llevó por última vez. Si nadie llevó, la recibe quien hizo el último turno.</p>
      <h3>Voz y video</h3>
      <p>Junto al chat puedes activar tu micrófono y tu cámara. Empiezan apagados. La cámara aparece en tu asiento y se amplía al pasar el cursor o tocarla. El botón de sonido de la cabecera también silencia las voces.</p>
      <h3>Asientos y sala de espera</h3>
      <p>En la sala puedes tocar cualquier asiento libre para sentarte o cambiarte. Empieza el asiento con el número más bajo y el turno gira en sentido horario.</p>
      <p>Si entras con una partida en curso, esperas sin asiento. Cuando termine recibirás un aviso y podrás elegir uno libre.</p>
    </dialog>
    {(!ready || notice) && <div className="toast" role="status">{ready ? notice : 'Conectando con la sala…'}</div>}
    <Voices muted={muted} />
  </div></MediaProvider>
}

createRoot(document.getElementById('root')!).render(<App />)
