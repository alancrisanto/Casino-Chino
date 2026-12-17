import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { Mic, MicOff, Video, VideoOff } from 'lucide-react'
import type { RoomView, Signal } from '../../packages/contracts'
import { socket } from './session'

type Player = RoomView['players'][number]
type Kind = 'mic' | 'cam'
type Link = {
  pc: RTCPeerConnection
  stream: MediaStream
  offering: boolean
  /** An answer is being applied, so the call is about to be free for the next offer. */
  answering: boolean
  ignoring: boolean
  polite: boolean
  /** Names this call. Starting over makes a new one. */
  session: string
  /** The call on the other side, once this one accepts something from it. */
  peer?: string
}
type Media = {
  supported: boolean
  mic: boolean
  cam: boolean
  toggle: (kind: Kind) => void
  local?: MediaStream
  streams: Map<string, MediaStream>
}

const MediaContext = createContext<Media>({ supported: false, mic: false, cam: false, toggle() {}, streams: new Map() })
export const MediaProvider = MediaContext.Provider

// A server reachable from other networks names the STUN and TURN servers as soon as the socket connects.
let iceServers: RTCIceServer[] = []
socket.on('ice', servers => { iceServers = servers })

/**
 * Voice and video travel straight between browsers. The server only relays the negotiation.
 * Two people are linked as soon as one of them turns something on.
 * On its own this works on the same network. The servers named by `ICE_SERVERS` carry it across the internet.
 */
export function useMedia(room: RoomView | undefined, ready: boolean, warn: (text: string) => void): Media {
  const [on, setOn] = useState({ mic: false, cam: false })
  const [epoch, renew] = useReducer((n: number) => n + 1, 0)
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const links = useRef(new Map<string, Link>())
  const local = useRef<MediaStream | undefined>(undefined)
  const asking = useRef(new Set<Kind>())
  const failures = useRef(new Map<string, number>())
  const arrivals = useRef(new Map<string, number>())
  // Socket and device callbacks outlive a render and need the latest values.
  const now = useRef({ room, on })
  now.current = { room, on }

  // Receiving only needs WebRTC. Sending also needs a page the browser trusts with the devices.
  const capable = typeof RTCPeerConnection === 'function'
  const supported = capable && Boolean(navigator.mediaDevices?.getUserMedia)
  const code = room?.code
  const me = room?.players.find(p => p.id === room.me)
  const others = room ? room.players.filter(p => p.online && p.id !== room.me).map(p => p.id + ':' + p.arrival).sort().join() : ''

  /** Every message says which call sends it and which one it is for, so a call that was replaced is never mixed with the new one. */
  function tell(id: string, link: Link, data: Signal) {
    socket.emit('signal', id, { ...data, session: link.session, peer: link.peer })
  }

  function hangUp(id: string) {
    links.current.get(id)?.pc.close()
    links.current.delete(id)
  }

  function connect(id: string) {
    const pc = new RTCPeerConnection({ iceServers })
    // When both sides offer at once, the polite one yields. Each pair agrees on who that is.
    const link: Link = {
      pc, stream: new MediaStream(), offering: false, answering: false, ignoring: false, polite: now.current.room!.me < id,
      session: Math.random().toString(36).slice(2),
    }
    links.current.set(id, link)
    for (const track of local.current?.getTracks() ?? []) pc.addTrack(track, local.current!)
    pc.onnegotiationneeded = async () => {
      try {
        link.offering = true
        await pc.setLocalDescription()
        tell(id, link, { description: pc.localDescription!.toJSON() })
      } catch {
        // The link was closed while the offer was being prepared.
      } finally {
        link.offering = false
      }
    }
    pc.onicecandidate = ({ candidate }) => { if (candidate) tell(id, link, { candidate: candidate.toJSON() }) }
    pc.ontrack = ({ track }) => {
      for (const old of link.stream.getTracks()) if (old.kind === track.kind && old !== track) link.stream.removeTrack(old)
      if (!link.stream.getTracks().includes(track)) link.stream.addTrack(track)
      // A track stays muted until its first packet arrives, and mutes again when the sender stops.
      track.onmute = track.onunmute = () => refresh()
      refresh()
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') failures.current.delete(id)
      if (pc.connectionState !== 'failed' || links.current.get(id) !== link) return
      // The other page was reloaded, or the network keeps both devices apart. Retry a few times with a clean link.
      pc.close()
      links.current.delete(id)
      const count = (failures.current.get(id) ?? 0) + 1
      failures.current.set(id, count)
      if (count === 1) {
        const name = now.current.room?.players.find(p => p.id === id)?.name ?? 'otra persona'
        warn('No se pudo conectar la voz o el video con ' + name + (iceServers.length
          ? '. La red de alguno de los dos puede estar bloqueando las llamadas.'
          : '. Comprueben que están en la misma red.'))
      }
      if (count < 3) renew()
    }
    return link
  }

  async function receive(from: string, { description, candidate, session, peer }: Signal) {
    if (!capable || !now.current.room?.players.some(p => p.id === from)) return
    const known = links.current.get(from)
    // Meant for a call this page already ended.
    if (peer && peer !== known?.session) return
    // A first offer from a call this one never talked to: the other page started over, so this side does too.
    const restarted = Boolean(known?.peer && description?.type === 'offer' && !peer && session && session !== known.peer)
    if (restarted) hangUp(from)
    // Only an offer starts a call. Anything else without one is left over from a call that ended.
    if ((restarted || !known) && description?.type !== 'offer') return
    let link = (!restarted && known) || connect(from)
    try {
      if (description) {
        // An answer that comes twice, or late, has nothing left to answer.
        if (description.type === 'answer' && link.pc.signalingState !== 'have-local-offer') return
        const free = !link.offering && (link.pc.signalingState === 'stable' || link.answering)
        const clash = description.type === 'offer' && !free
        link.ignoring = clash && !link.polite
        if (link.ignoring) return
        // Both sides called at once before the call had started. Taking back a first offer leaves some
        // browsers without a working call, so the polite side drops its own and answers with a clean one.
        if (clash && !link.peer) {
          hangUp(from)
          link = connect(from)
        }
        const current = link
        const { pc } = current
        // Set before waiting, so the addresses that follow are not taken for strangers.
        current.peer = session
        current.answering = description.type === 'answer'
        await pc.setRemoteDescription(description).finally(() => { current.answering = false })
        if (description.type === 'offer') {
          await pc.setLocalDescription()
          tell(from, current, { description: pc.localDescription!.toJSON() })
        }
      } else if (candidate && (!session || session === link.peer)) {
        const current = link
        await current.pc.addIceCandidate(candidate).catch(error => { if (!current.ignoring) throw error })
      }
    } catch (error) {
      console.warn('No se pudo negociar el audio o el video.', error)
    }
  }

  function drop(track: MediaStreamTrack) {
    track.onended = null
    track.stop()
    local.current?.removeTrack(track)
    for (const { pc } of links.current.values()) {
      for (const sender of pc.getSenders()) if (sender.track === track) pc.removeTrack(sender)
    }
  }

  async function toggle(kind: Kind) {
    if (asking.current.has(kind)) return
    const stream = local.current ??= new MediaStream()
    if (now.current.on[kind]) {
      // Stopping the track releases the device, so the camera light goes off.
      for (const track of kind === 'mic' ? stream.getAudioTracks() : stream.getVideoTracks()) drop(track)
      setOn(state => ({ ...state, [kind]: false }))
      return
    }
    asking.current.add(kind)
    failures.current.clear()
    try {
      const captured = await navigator.mediaDevices.getUserMedia(kind === 'mic'
        ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
        : { video: { width: { ideal: 320 }, height: { ideal: 320 }, frameRate: { ideal: 15 }, facingMode: 'user' } })
      const [track] = captured.getTracks()
      if (!now.current.room) return track.stop()
      // Unplugging the device or revoking the permission ends the track.
      track.onended = () => {
        drop(track)
        setOn(state => ({ ...state, [kind]: false }))
      }
      stream.addTrack(track)
      for (const { pc } of links.current.values()) pc.addTrack(track, stream)
      setOn(state => ({ ...state, [kind]: true }))
    } catch {
      warn(kind === 'mic' ? 'No se pudo usar el micrófono. Revisa el permiso del navegador.'
        : 'No se pudo usar la cámara. Revisa el permiso del navegador.')
    } finally {
      asking.current.delete(kind)
    }
  }

  useEffect(() => {
    const listen = (from: string, data: Signal) => { void receive(from, data) }
    // A page that connects again holds no calls, so the one kept with its old self ends here.
    // This runs in the order messages arrive, before any offer the new page sends next.
    const greet = (view: RoomView) => {
      for (const { id, arrival } of view.players) {
        if (arrivals.current.get(id) !== arrival) hangUp(id)
        arrivals.current.set(id, arrival)
      }
    }
    socket.on('signal', listen).on('state', greet)
    return () => { socket.off('signal', listen).off('state', greet) }
  }, [])

  // Keep one link per person present. Whoever left or dropped is hung up.
  useEffect(() => {
    const present = new Set(code && ready ? others.split(',').filter(Boolean).map(entry => entry.split(':')[0]) : [])
    for (const id of [...links.current.keys()]) if (!present.has(id)) hangUp(id)
    if (capable && (on.mic || on.cam)) for (const id of present) if (!links.current.has(id)) connect(id)
    refresh()
  }, [code, ready, others, on.mic, on.cam, epoch])

  // Leaving the room releases the microphone and the camera.
  useEffect(() => {
    if (code) return
    for (const track of local.current?.getTracks() ?? []) drop(track)
    setOn({ mic: false, cam: false })
  }, [code])

  // The room shows who is live. Repeating it after a reconnection restores what the server forgot.
  useEffect(() => {
    if (ready && me && (me.mic !== on.mic || me.cam !== on.cam)) socket.emit('action', { type: 'media', ...on }, () => {})
  }, [ready, me?.mic, me?.cam, on.mic, on.cam])

  const streams = new Map<string, MediaStream>()
  for (const [id, link] of links.current) if (link.stream.getTracks().length) streams.set(id, link.stream)
  return { supported, ...on, toggle: kind => { void toggle(kind) }, local: local.current, streams }
}

function Feed({ stream, mirrored }: { stream: MediaStream; mirrored: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const element = video.current!
    // Phones only start a video on their own when the element itself says it is silent.
    element.muted = true
    element.setAttribute('muted', '')
    element.srcObject = stream
    const start = () => { void element.play().catch(() => {}) }
    start()
    document.addEventListener('pointerdown', start)
    return () => document.removeEventListener('pointerdown', start)
  }, [stream])
  return <video ref={video} className={mirrored ? 'mirrored' : ''} autoPlay playsInline muted />
}

/** The initial of a person, or their camera while it is on. */
export function Avatar({ player, mine = false, children }: { player: Player; mine?: boolean; children?: ReactNode }) {
  const media = useContext(MediaContext)
  const stream = mine ? media.local : media.streams.get(player.id)
  // Show the camera only while pictures are really arriving. Otherwise the initial is more useful than a black disc.
  const live = (mine ? media.cam : player.cam) && Boolean(stream?.getVideoTracks().some(track => !track.muted))
  return <span className={'avatar' + (live ? ' has-video' : '')} tabIndex={live ? 0 : undefined}
    title={live ? 'Pasa el cursor o toca para ampliar' : undefined}>
    {live ? <Feed stream={stream!} mirrored={mine} /> : mine ? 'Tú' : player.name[0]}
    {children}
  </span>
}

/** Who is talking or on camera, shown next to each name. */
export function MediaIcons({ player }: { player: Player }) {
  return <span className="icons">
    {player.mic ? <Mic size={16} className="on" aria-label="Micrófono activo" /> : <MicOff size={16} aria-label="Micrófono apagado" />}
    {player.cam ? <Video size={16} className="on" aria-label="Cámara activa" /> : <VideoOff size={16} aria-label="Cámara apagada" />}
  </span>
}

export function MediaControls({ live }: { live: boolean }) {
  const media = useContext(MediaContext)
  const blocked = media.supported ? undefined : 'Disponible al entrar por HTTPS o desde la PC que sirve el juego'
  const mic = media.mic ? 'Silenciar micrófono' : 'Activar micrófono'
  const cam = media.cam ? 'Apagar cámara' : 'Activar cámara'
  return <>
    <button type="button" className="media-toggle" aria-pressed={media.mic} aria-label={mic} title={blocked ?? mic}
      disabled={!media.supported || !live} onClick={() => media.toggle('mic')}>
      {media.mic ? <Mic size={16} /> : <MicOff size={16} />}
    </button>
    <button type="button" className="media-toggle" aria-pressed={media.cam} aria-label={cam} title={blocked ?? cam}
      disabled={!media.supported || !live} onClick={() => media.toggle('cam')}>
      {media.cam ? <Video size={16} /> : <VideoOff size={16} />}
    </button>
  </>
}

function Voice({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const audio = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const element = audio.current!
    element.srcObject = stream
    const start = () => { void element.play().catch(() => {}) }
    start()
    // Some phones hold back remote audio until the next tap.
    document.addEventListener('pointerdown', start)
    return () => document.removeEventListener('pointerdown', start)
  }, [stream])
  return <audio ref={audio} autoPlay muted={muted} />
}

/** Plays everyone else's voice, whichever screen is showing. */
export function Voices({ muted }: { muted: boolean }) {
  const { streams } = useContext(MediaContext)
  return <>{[...streams].map(([id, stream]) => <Voice key={id} stream={stream} muted={muted} />)}</>
}
