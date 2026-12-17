import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { Server, Socket } from 'socket.io'
import {
  limits, seatCount, type Action, type ClientEvents, type IceServer, type Reply, type RoomView, type ServerEvents,
  type Settings, type Signal,
} from '../../packages/contracts/index'
import { applyMove, createGame, legalMoves, validateSettings } from '../../packages/game-engine/index'
import type { Member, Room, RoomStore } from './store'

type Peer = Socket<ClientEvents, ServerEvents>
type Connection = { room: string; player: string; arrival: number; mic?: boolean; cam?: boolean }
type Live = { mic: boolean; cam: boolean; arrival: number }
// Numbers each connection. Starting from the clock keeps them different after the server restarts.
let arrivals = Date.now()
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const random = () => randomInt(2 ** 32) / 2 ** 32
// Spreads the first arrivals around the table. Anyone can move to another free chair.
const seatOrder = [0, 4, 2, 6, 1, 5, 3, 7]
const capacity = seatCount * 2
const chatHistory = 40
const between = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

class Refusal extends Error {}

/**
 * Browsers hide their address behind a `.local` name that other devices often cannot resolve,
 * and then voice and video never connect. The server already knows where each device is on
 * the local network, so it offers the same candidate with that address as well.
 */
export function reachable(data: Signal, address: string): Signal | undefined {
  const line = data.candidate?.candidate
  const ip = address.replace(/^::ffff:/, '')
  if (typeof line !== 'string' || !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)\d+\.\d+(?:\.\d+)?$/.test(ip)) return
  const parts = line.split(' ')
  if (!parts[4]?.endsWith('.local')) return
  parts[4] = ip
  return { ...data, candidate: { ...data.candidate, candidate: parts.join(' ') } }
}

/**
 * Reads `ICE_SERVERS`, a JSON list such as `[{"urls":"stun:stun.example.org:3478"}]`.
 * Without it voice and video only connect devices on the same network.
 */
export function iceServers(text = process.env.ICE_SERVERS): IceServer[] {
  if (!text?.trim()) return []
  const address = (value: unknown) => typeof value === 'string' && /^(?:stun|turns?):\S+$/.test(value)
  const optional = (value: unknown) => value === undefined || typeof value === 'string'
  try {
    const list: unknown = JSON.parse(text)
    if (!Array.isArray(list)) throw new Error('No es una lista.')
    return list.map(entry => {
      const { urls, username, credential } = entry ?? {}
      const valid = Array.isArray(urls) ? urls.length > 0 && urls.every(address) : address(urls)
      if (!valid || !optional(username) || !optional(credential)) throw new Error('Servidor no válido.')
      return { urls, ...(username !== undefined && { username }), ...(credential !== undefined && { credential }) }
    })
  } catch {
    // A wrong setting must not keep people from playing.
    console.error('ICE_SERVERS no es una lista JSON de servidores STUN o TURN. La voz y el video solo conectarán en la misma red.')
    return []
  }
}

function newCode(store: RoomStore) {
  let code: string
  do {
    code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
  } while (store.get(code))
  return code
}

function newMember(input: string, players: Member[], seat: number | null) {
  const name = typeof input === 'string' ? input.normalize('NFC').trim().replace(/\s+/gu, ' ') : ''
  if (!name || [...name].length > 20 || /\p{Cc}/u.test(name)) {
    throw new Refusal('Elige un nombre de 1 a 20 caracteres.')
  }
  if (players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
    throw new Refusal('Ese nombre ya está en la sala. Prueba con otro.')
  }
  const token = randomBytes(32).toString('base64url')
  return { token, member: { id: randomUUID(), name, tokenHash: hash(token), seat } }
}

function webSettings(input: Settings, playerCount: number): Settings {
  if (!input || !between(input.decks, 1, limits.decks) || !between(input.tableCards, 0, limits.tableCards) ||
      !between(input.batchSize, 1, limits.batchSize) ||
      !['BATCHED', 'ALL_AT_ONCE'].includes(input.dealMode) || !['START', 'END'].includes(input.timing) ||
      typeof input.builds !== 'boolean' || typeof input.multipleBuilds !== 'boolean' ||
      typeof input.sweepScoring !== 'boolean') {
    throw new Refusal('Revisa los ajustes de la partida.')
  }
  const { decks, tableCards, batchSize, dealMode, timing, builds, multipleBuilds, sweepScoring } = input
  const settings = { decks, tableCards, batchSize, dealMode, timing, builds, multipleBuilds, sweepScoring }
  validateSettings(settings, playerCount)
  return settings
}

/** Only public game data and this seat's own hand cross the socket boundary. */
function project(room: Room, me: string, live: Map<string, Live>): RoomView {
  const game = room.game
  const view: RoomView = {
    code: room.code, revision: room.revision, host: room.host, me, chat: room.chat ?? [],
    players: room.players.map(({ id, name, seat }) => {
      const dealt = game?.players.find(p => p.id === id)
      return {
        id, name, seat, online: live.has(id), playing: Boolean(dealt),
        mic: live.get(id)?.mic ?? false, cam: live.get(id)?.cam ?? false, arrival: live.get(id)?.arrival ?? 0,
        handCount: dealt?.hand.length ?? 0, capturedCount: dealt?.captured.length ?? 0, last: dealt?.last,
      }
    }),
  }
  if (game) {
    const { settings, loose, builds, current, deal, lastMove, result } = game
    view.game = {
      settings, loose, builds, current, deal, lastMove, result, remaining: game.deck.length,
      hand: game.players.find(p => p.id === me)?.hand ?? [],
      moves: !result && current === me ? legalMoves(game) : [],
    }
  }
  return view
}

export function bindRooms(io: Server<ClientEvents, ServerEvents>, store: RoomStore, ice = iceServers()) {
  const sessions = new Map<Peer, Connection>()
  const handovers = new Map<string, NodeJS.Timeout>()

  function connections(code: string) {
    return [...sessions].filter(([, c]) => c.room === code)
  }

  function notify(code: string) {
    const room = store.get(code)
    const peers = connections(code)
    const online = new Set(peers.map(([, c]) => c.player))
    // A brief disconnect or page refresh should not give away the host role.
    if (!room || !peers.length || online.has(room.host) || (room.game && !room.game.result)) {
      clearTimeout(handovers.get(code))
      handovers.delete(code)
    } else if (!handovers.has(code)) {
      const timer = setTimeout(() => {
        handovers.delete(code)
        const latest = store.get(code)
        const here = connections(code).map(([, c]) => c.player)
        // Whoever already has a chair can start the next game without waiting for one.
        const next = latest?.players.find(p => p.seat !== null && here.includes(p.id))?.id ?? here[0]
        if (!latest || !next) return
        try {
          store.save({ ...latest, host: next })
          notify(code)
        } catch (error) {
          console.error('Error al transferir la sala.', error)
        }
      }, 30_000)
      handovers.set(code, timer.unref())
    }
    if (!room) return
    // Voice and video belong to a connection. They end with it and are never stored.
    const live = new Map<string, Live>()
    for (const [, { player, mic, cam, arrival }] of peers) {
      const known = live.get(player)
      // A page that lost its network can come back before its old connection is noticed as gone.
      // The newest connection tells the others that the page is a different one now.
      live.set(player, {
        mic: Boolean(known?.mic || mic), cam: Boolean(known?.cam || cam), arrival: Math.max(known?.arrival ?? 0, arrival),
      })
    }
    for (const [peer, { player }] of peers) peer.emit('state', project(room, player, live))
  }

  function execute(peer: Peer, action: Action): Reply {
    if (!action || typeof action !== 'object') throw new Refusal('Solicitud inválida.')
    const session = sessions.get(peer)
    if (action.type === 'create' || action.type === 'join' || action.type === 'resume') {
      if (session) throw new Refusal('Ya estás en una sala.')
      const code = action.type === 'create' ? newCode(store)
        : (typeof action.code === 'string' ? action.code.trim().toUpperCase() : '')
      const existing = store.get(code)
      if (action.type !== 'create' && !existing) throw new Refusal('No encontramos la sala. Revisa el código.')
      if (action.type === 'resume') {
        const digest = typeof action.token === 'string' && hash(action.token)
        const member = existing!.players.find(p => p.tokenHash === digest)
        if (!member) throw new Refusal('Tu acceso a esta sala caducó.')
        sessions.set(peer, { room: code, player: member.id, arrival: ++arrivals })
        return { ok: true, code, token: action.token }
      }
      const players = existing?.players ?? []
      if (players.length >= capacity) throw new Refusal('La sala está llena.')
      // Latecomers wait without a chair until the current game ends.
      const live = existing?.game && !existing.game.result
      const seat = live ? null : seatOrder.find(s => players.every(p => p.seat !== s)) ?? null
      const { member, token } = newMember(action.name, players, seat)
      const room = existing ?? { code, revision: 0, host: member.id, updatedAt: Date.now() }
      store.save({ ...room, players: [...players, member] })
      sessions.set(peer, { room: code, player: member.id, arrival: ++arrivals })
      return { ok: true, code, token }
    }

    const room = session && store.get(session.room)
    if (!session || !room) throw new Refusal('Primero entra en una sala.')
    const { player } = session
    const { game } = room
    const revision = room.revision + 1
    const online = new Set(connections(room.code).map(([, c]) => c.player))
    const present = room.players.filter(p => online.has(p.id))
    switch (action.type) {
      case 'leave': {
        const players = room.players.filter(p => p.id !== player)
        const here = players.filter(p => online.has(p.id))
        const host = room.host !== player ? room.host
          : (here.find(p => p.seat !== null) ?? here[0] ?? players[0])?.id ?? ''
        // Someone in the waiting room can walk away without interrupting the hand in progress.
        const dealt = game?.players.some(p => p.id === player)
        store.save(game && !dealt ? { ...room, players, host } : { ...room, revision, players, host, game: undefined })
        for (const [other, c] of connections(room.code)) {
          if (c.player !== player) continue
          sessions.delete(other)
          if (other !== peer) other.disconnect(true)
        }
        break
      }
      case 'sit': {
        if (game && !game.result) throw new Refusal('Podrás elegir asiento cuando termine la partida.')
        const { seat } = action
        if (seat !== null && !between(seat, 0, seatCount - 1)) throw new Refusal('Ese asiento no existe.')
        if (seat !== null && room.players.some(p => p.seat === seat && p.id !== player)) {
          throw new Refusal('Ese asiento ya está ocupado.')
        }
        store.save({ ...room, revision, players: room.players.map(p => p.id === player ? { ...p, seat } : p) })
        break
      }
      case 'start': {
        if (room.host !== player) throw new Refusal('Solo el anfitrión puede iniciar.')
        if (game && !game.result) throw new Refusal('La partida ya comenzó.')
        // Turns follow the chairs clockwise, starting from the lowest one.
        const seated = present.filter(p => p.seat !== null).sort((a, b) => a.seat! - b.seat!)
        if (seated.length < 2) throw new Refusal('Se necesitan al menos dos jugadores sentados y conectados.')
        const settings = webSettings(action.settings, seated.length)
        const started = createGame(seated.map(p => p.id), settings, random)
        store.save({ ...room, revision, players: present, game: started })
        break
      }
      case 'rematch':
        if (room.host !== player || !game?.result) throw new Refusal('El anfitrión puede volver a la sala al terminar.')
        store.save({ ...room, revision, game: undefined })
        break
      case 'play': {
        if (!game || game.result) throw new Refusal('No hay una partida en curso.')
        if (room.revision !== action.revision) throw new Refusal('La mesa cambió. Elige de nuevo.')
        if (game.current !== player) throw new Refusal('Espera tu turno.')
        let next
        try {
          next = applyMove(game, action.move)
        } catch {
          throw new Refusal('Esa jugada no está permitida.')
        }
        store.save({ ...room, revision, game: next })
        break
      }
      case 'media':
        session.mic = action.mic === true
        session.cam = action.cam === true
        break
      case 'chat': {
        const text = typeof action.text !== 'string' ? ''
          : [...action.text.normalize('NFC').replace(/[\p{Cc}\s]+/gu, ' ').trim()].slice(0, 200).join('')
        if (!text) throw new Refusal('Escribe un mensaje.')
        const chat = room.chat ?? []
        const { name } = room.players.find(p => p.id === player)!
        const message = { id: (chat.at(-1)?.id ?? 0) + 1, from: player, name, text, at: Date.now() }
        // The revision stays put: a message must not cancel the move someone is choosing.
        store.save({ ...room, chat: [...chat, message].slice(-chatHistory) })
        break
      }
      default:
        throw new Refusal('Acción desconocida.')
    }
    return { ok: true }
  }

  io.on('connection', peer => {
    if (ice.length) peer.emit('ice', ice)
    peer.on('action', (action, reply) => {
      if (typeof reply !== 'function') return
      const before = sessions.get(peer)
      try {
        const result = execute(peer, action)
        reply(result)
      } catch (error) {
        if (!(error instanceof Refusal)) console.error('No se pudo procesar la acción.', error)
        reply({ ok: false, error: error instanceof Refusal ? error.message : 'No se pudo guardar la acción.' })
        return
      }
      const code = sessions.get(peer)?.room ?? before?.room
      if (code) notify(code)
    })
    peer.on('signal', (to, data) => {
      const session = sessions.get(peer)
      if (!session || typeof to !== 'string' || !data || typeof data !== 'object') return
      // Behind a hosting proxy the socket address is the proxy, not the device.
      const direct = peer.handshake.headers['x-forwarded-for'] ? undefined : reachable(data, peer.handshake.address)
      for (const [other, { player }] of connections(session.room)) {
        if (player !== to || other === peer) continue
        other.emit('signal', session.player, data)
        if (direct) other.emit('signal', session.player, direct)
      }
    })
    peer.on('disconnect', () => {
      const session = sessions.get(peer)
      if (!session) return
      sessions.delete(peer)
      const room = store.get(session.room)
      if (room && connections(room.code).length === 0) {
        try {
          store.save(room)
        } catch (error) {
          console.error('No se pudo actualizar la fecha de la sala.', error)
        }
      }
      notify(session.room)
    })
  })
  const cleanup = setInterval(() => {
    try {
      store.expire(code => connections(code).length > 0)
    } catch (error) {
      console.error('No se pudieron retirar las salas inactivas.', error)
    }
  }, 60_000).unref()
  return () => {
    clearInterval(cleanup)
    for (const timer of handovers.values()) clearTimeout(timer)
  }
}
