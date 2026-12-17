import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io, type Socket } from 'socket.io-client'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { defaultSettings, type Action, type ClientEvents, type RoomView, type ServerEvents } from '../../packages/contracts/index'
import { createApp } from './app'
import { iceServers, reachable } from './rooms'

type Client = Socket<ServerEvents, ClientEvents>
const clients: Client[] = []
let folder: string
let app: ReturnType<typeof createApp>
let address: string

async function start() {
  app = createApp(folder)
  address = await app.listen({ host: '127.0.0.1', port: 0 })
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'friendlycas-test-'))
  await start()
})

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.disconnect()
  await app.close()
  rmSync(folder, { recursive: true, force: true })
})

function connect() {
  const socket: Client = io(address, { transports: ['websocket'], reconnection: false, forceNew: true })
  clients.push(socket)
  let view: RoomView
  socket.on('state', state => { view = state })
  return {
    socket,
    get state() { return view },
    async send(action: Action, ok = true) {
      const reply = await socket.timeout(3000).emitWithAck('action', action)
      expect(reply.ok).toBe(ok)
      return reply
    },
    async next(action: Action) {
      const updated = new Promise<RoomView>(resolve => socket.once('state', resolve))
      const reply = await this.send(action)
      await updated
      return reply
    },
  }
}

async function lobby() {
  const a = connect()
  const b = connect()
  const credentials = await a.next({ type: 'create', name: 'Ana' })
  if (!credentials.ok || !credentials.code || !credentials.token) throw new Error('Falta acceso')
  const { code, token } = credentials
  expect(code).toMatch(/^[A-Z2-9]{6}$/)
  await b.next({ type: 'join', code: code.toLowerCase(), name: 'Pedro' })
  await expect.poll(() => a.state.players.length, { interval: 5 }).toBe(2)
  return { a, b, code, token }
}

const startGame = { type: 'start', settings: defaultSettings } as const
const seatOf = (view: RoomView, id: string) => view.players.find(p => p.id === id)?.seat

test('protects seats, private cards and tokens, and rejects invalid or repeated moves', async () => {
  const { a, b, code, token } = await lobby()
  const c = connect()
  await c.send({ type: 'resume', code, token: a.state.me }, false)
  await c.send({ type: 'join', code, name: ' aNA ' }, false)
  await b.send(startGame, false)
  await a.send({ type: 'start', settings: { ...defaultSettings, decks: 7 } }, false)
  await a.next(startGame)
  const { revision } = a.state
  await c.next({ type: 'join', code, name: 'Extra' })
  expect(c.state.players.find(p => p.id === c.state.me)).toMatchObject({ seat: null, playing: false })
  expect(c.state.game).toMatchObject({ hand: [], moves: [] })
  await c.send({ type: 'sit', seat: 5 }, false)
  await expect.poll(() => a.state.players.length, { interval: 5 }).toBe(3)
  expect(a.state.revision).toBe(revision)
  expect(a.state.game?.moves.length).toBeGreaterThan(0)
  expect(b.state.game?.moves).toHaveLength(0)
  expect(b.state.game?.hand).toHaveLength(4)
  expect(b.state.game).not.toHaveProperty('deck')
  expect(b.state.game).not.toHaveProperty('reserved')
  expect(b.state.players[0]).not.toHaveProperty('tokenHash')
  expect(JSON.stringify(b.state)).not.toContain(token)
  expect(readFileSync(join(folder, code + '.room.json'), 'utf8')).not.toContain(token)
  for (const card of a.state.game!.hand) {
    expect(JSON.stringify(b.state)).not.toContain(JSON.stringify(card.id))
    expect(JSON.stringify(c.state)).not.toContain(JSON.stringify(card.id))
  }
  const move = a.state.game!.moves[0]
  const play = { type: 'play', revision: a.state.revision, move } as const
  await b.send(play, false)
  await c.send(play, false)
  await a.send({ ...play, move: { ...move, cardId: b.state.game!.hand[0].id } }, false)
  await a.next(play)
  await a.send(play, false)
  expect(a.state.revision).toBe(play.revision + 1)
  expect(a.state.game?.current).toBe(b.state.me)
})

test('restores the private hand across disconnect and server restart, and releases seats on leave', async () => {
  const { a, b, code, token } = await lobby()
  await a.next(startGame)
  const original = a.state
  a.socket.disconnect()
  const resumed = connect()
  await resumed.next({ type: 'resume', code, token })
  expect(resumed.state.game).toEqual(original.game)
  await app.close()
  await start()
  const restored = connect()
  await restored.next({ type: 'resume', code, token })
  expect(restored.state.game).toEqual(original.game)
  expect(restored.state.players.find(p => p.id === b.state.me)?.online).toBe(false)
  await restored.send({ type: 'leave' })
  await restored.send({ type: 'resume', code, token }, false)
})

test('returns the remaining players to the lobby and passes the host role on explicit leave', async () => {
  const { a, b, code } = await lobby()
  await a.next(startGame)
  await a.send({ type: 'leave' })
  await expect.poll(() => b.state.host).toBe(b.state.me)
  expect(b.state.game).toBeUndefined()
  expect(b.state.players).toHaveLength(1)
  await b.send(startGame, false)
  await b.send({ type: 'leave' })
  await a.send({ type: 'join', code, name: 'Ana' }, false)
})

test('isolates rooms, enforces capacity and starts only with connected seats', async () => {
  const { a, b, code } = await lobby()
  const other = connect()
  await other.next({ type: 'create', name: 'Ana' })
  for (let i = 3; i <= 8; i++) {
    await connect().next({ type: 'join', code, name: 'Asiento ' + i })
  }
  await expect.poll(() => new Set(a.state.players.map(p => p.seat)).size, { interval: 5 }).toBe(8)
  const extra = connect()
  await extra.next({ type: 'join', code, name: 'Extra' })
  expect(seatOf(extra.state, extra.state.me)).toBeNull()
  for (let i = 10; i <= 16; i++) {
    await connect().next({ type: 'join', code, name: 'Espera ' + i })
  }
  await connect().send({ type: 'join', code, name: 'Sobra' }, false)
  b.socket.disconnect()
  await expect.poll(() => a.state.players.find(p => p.id === b.state.me)?.online).toBe(false)
  const settings = { ...defaultSettings, decks: 2, dealMode: 'ALL_AT_ONCE', timing: 'END' } as const
  await a.next({ type: 'start', settings })
  await expect.poll(() => a.state.players.filter(p => p.playing).length, { interval: 5 }).toBe(7)
  expect(a.state.players).toHaveLength(15)
  // 104 cards, 4 for the table and 2 more that seven hands cannot share.
  expect(a.state.game!.hand).toHaveLength(14)
  expect(a.state.game!.loose).toHaveLength(6)
  expect(a.state.game!.remaining).toBe(0)
  expect(other.state.players).toHaveLength(1)
  expect(other.state.game).toBeUndefined()
})

test('lets everyone pick a free seat and deals turns clockwise from the lowest one', async () => {
  const { a, b } = await lobby()
  expect([seatOf(a.state, a.state.me), seatOf(a.state, b.state.me)]).toEqual([0, 4])
  await b.send({ type: 'sit', seat: 0 }, false)
  await b.send({ type: 'sit', seat: 8 }, false)
  await b.send({ type: 'sit', seat: 1.5 }, false)
  await a.next({ type: 'sit', seat: 7 })
  await b.next({ type: 'sit', seat: null })
  await a.send(startGame, false)
  await b.next({ type: 'sit', seat: 1 })
  await expect.poll(() => seatOf(a.state, b.state.me), { interval: 5 }).toBe(1)
  await a.next(startGame)
  expect(a.state.game!.current).toBe(b.state.me)
  await b.send({ type: 'sit', seat: 2 }, false)
})

test('applies the host settings within the room limits', async () => {
  const { a } = await lobby()
  for (const bad of [{ decks: 7 }, { batchSize: 0 }, { tableCards: 9 }, { sweepScoring: 'yes' }]) {
    await a.send({ type: 'start', settings: { ...defaultSettings, ...bad } as never }, false)
  }
  const settings = { ...defaultSettings, decks: 3, batchSize: 6, tableCards: 2, sweepScoring: true }
  await a.next({ type: 'start', settings })
  expect(a.state.game).toMatchObject({ settings, remaining: 142 })
  expect(a.state.game!.hand).toHaveLength(6)
  expect(a.state.game!.loose).toHaveLength(2)
})

test('relays voice and video signals inside the room and forgets them on disconnect', async () => {
  const { a, b } = await lobby()
  const outsider = connect()
  await outsider.next({ type: 'create', name: 'Otro' })
  const stranger = connect()
  const received: unknown[] = []
  const leaked: unknown[] = []
  b.socket.on('signal', (from, data) => received.push([from, data]))
  for (const { socket } of [a, outsider, stranger]) socket.on('signal', (...args) => leaked.push(args))
  const candidate = { candidate: 'candidate:1 1 udp 1 192.168.1.5 9 typ host' }
  stranger.socket.emit('signal', b.state.me, { candidate })
  outsider.socket.emit('signal', b.state.me, { candidate })
  a.socket.emit('signal', outsider.state.me, { candidate })
  a.socket.emit('signal', a.state.me, { candidate })
  a.socket.emit('signal', b.state.me, { candidate })
  await expect.poll(() => received, { interval: 5 }).toEqual([[a.state.me, { candidate }]])
  const { revision } = a.state
  await a.next({ type: 'media', mic: true, cam: 'yes' } as never)
  await expect.poll(() => b.state.players.find(p => p.id === a.state.me), { interval: 5 })
    .toMatchObject({ mic: true, cam: false })
  expect(b.state.players.find(p => p.id === b.state.me)).toMatchObject({ mic: false, cam: false })
  expect(b.state.revision).toBe(revision)
  a.socket.disconnect()
  await expect.poll(() => b.state.players.find(p => p.id === a.state.me), { interval: 5 })
    .toMatchObject({ online: false, mic: false })
  expect(leaked).toEqual([])
})

test('tells the room when someone comes back on a new connection while the old one lingers', async () => {
  const { a, b, code, token } = await lobby()
  const arrival = () => b.state.players.find(p => p.id === a.state.me)!.arrival
  const first = arrival()
  expect(first).toBeGreaterThan(0)
  expect(b.state.players.find(p => p.id === b.state.me)!.arrival).toBeGreaterThan(first)
  // The page lost its network and returns before the server notices that the old socket is gone.
  const again = connect()
  await again.next({ type: 'resume', code, token })
  await expect.poll(arrival, { interval: 5 }).toBeGreaterThan(first)
  expect(b.state.players.find(p => p.id === a.state.me)!.online).toBe(true)
  again.socket.disconnect()
  await expect.poll(arrival, { interval: 5 }).toBe(first)
  a.socket.disconnect()
  await expect.poll(arrival, { interval: 5 }).toBe(0)
})

test('keeps the names of each call when it adds a reachable address', () => {
  const candidate = { candidate: 'candidate:1 1 udp 2113937151 5f1c7f3e-2f0a-4c57.local 50185 typ host generation 0' }
  expect(reachable({ candidate, session: 'una', peer: 'otra' }, '192.168.1.23')).toMatchObject({ session: 'una', peer: 'otra' })
})

test('offers hidden addresses again with the real one, only inside a private network', () => {
  const hidden = { candidate: 'candidate:1 1 udp 2113937151 5f1c7f3e-2f0a-4c57.local 50185 typ host generation 0', sdpMid: '0' }
  const open = 'candidate:1 1 udp 2113937151 192.168.1.9 50185 typ host generation 0'
  expect(reachable({ candidate: hidden }, '::ffff:192.168.1.23')).toEqual({
    candidate: { ...hidden, candidate: 'candidate:1 1 udp 2113937151 192.168.1.23 50185 typ host generation 0' },
  })
  expect(reachable({ candidate: hidden }, '10.0.0.7')?.candidate?.candidate).toContain(' 10.0.0.7 50185 ')
  for (const address of ['127.0.0.1', '::1', '203.0.113.5', '::ffff:8.8.8.8']) {
    expect(reachable({ candidate: hidden }, address)).toBeUndefined()
  }
  expect(reachable({ candidate: { candidate: open } }, '192.168.1.23')).toBeUndefined()
  expect(reachable({ description: { type: 'offer', sdp: '' } }, '192.168.1.23')).toBeUndefined()
})

test('names the call servers to each browser only when the host sets them', async () => {
  const stun = { urls: ['stun:stun.example.org:3478', 'stun:other.example.org:19302'] }
  const turn = { urls: 'turn:turn.example.org:3478?transport=udp', username: 'mesa', credential: 'clave' }
  expect(iceServers(JSON.stringify([stun, turn]))).toEqual([stun, turn])
  expect(iceServers(' ')).toEqual([])
  const complaints: unknown[] = []
  const { error } = console
  console.error = (...args) => complaints.push(args)
  try {
    for (const wrong of ['stun:stun.example.org', '{}', '[{"urls":"https://example.org"}]', '[{"urls":[]}]', '[7]',
      '[{"urls":"turn:turn.example.org","credential":7}]']) {
      expect(iceServers(wrong)).toEqual([])
    }
  } finally {
    console.error = error
  }
  expect(complaints).toHaveLength(6)

  const quiet = connect()
  const told: unknown[] = []
  quiet.socket.on('ice', servers => told.push(servers))
  await quiet.next({ type: 'create', name: 'Ana' })
  expect(told).toEqual([])

  await app.close()
  process.env.ICE_SERVERS = JSON.stringify([stun])
  try {
    await start()
  } finally {
    delete process.env.ICE_SERVERS
  }
  const hosted = connect()
  hosted.socket.on('ice', servers => told.push(servers))
  await expect.poll(() => told, { interval: 5 }).toEqual([[stun]])
})

test('relays the table chat to everyone without touching the game revision', async () => {
  const { a, b, code } = await lobby()
  await a.next(startGame)
  const { revision } = a.state
  const late = connect()
  await late.next({ type: 'join', code, name: 'Clara' })
  await b.send({ type: 'chat', text: ' \n ' }, false)
  await b.send({ type: 'chat', text: 7 } as never, false)
  await b.next({ type: 'chat', text: '  Buena\u0007\n mano  ' })
  await late.next({ type: 'chat', text: 'x'.repeat(300) })
  await expect.poll(() => a.state.chat.length, { interval: 5 }).toBe(2)
  expect(a.state.chat[0]).toMatchObject({ id: 1, from: b.state.me, name: 'Pedro', text: 'Buena mano' })
  expect(a.state.chat[1]).toMatchObject({ id: 2, name: 'Clara', text: 'x'.repeat(200) })
  for (let i = 0; i < 40; i++) await a.send({ type: 'chat', text: 'Mensaje ' + i })
  await expect.poll(() => late.state.chat.at(-1)?.text, { interval: 5 }).toBe('Mensaje 39')
  expect(late.state.chat).toHaveLength(40)
  expect(late.state.chat[0].id).toBe(3)
  expect(a.state.revision).toBe(revision)
  // Writing does not disturb whoever is choosing a card.
  await a.next({ type: 'play', revision, move: a.state.game!.moves[0] })
})

test('finishes 48 turns, keeps latecomers waiting and seats them for the rematch', async () => {
  const { a, b, code } = await lobby()
  await a.next(startGame)
  const late = connect()
  await late.next({ type: 'join', code, name: 'Clara' })
  const passerby = connect()
  await passerby.next({ type: 'join', code, name: 'Dana' })
  await passerby.send({ type: 'leave' })
  for (let i = 0; i < 48; i++) {
    const current = i % 2 === 0 ? a : b
    await expect.poll(() => current.state.revision, { interval: 5 }).toBe(i + 1)
    const { game, revision } = current.state
    expect(game!.current).toBe(current.state.me)
    await current.next({ type: 'play', revision, move: game!.moves[0] })
  }
  expect(b.state.game!.result!.scores.reduce((n, s) => n + s.cards, 0)).toBe(52)
  await expect.poll(() => late.state.game?.result, { interval: 5 }).toBeTruthy()
  expect(late.state.players.find(p => p.id === late.state.me)).toMatchObject({ seat: null, playing: false })
  await late.next({ type: 'sit', seat: 5 })
  await expect.poll(() => seatOf(a.state, late.state.me), { interval: 5 }).toBe(5)
  await b.send({ type: 'rematch' }, false)
  await a.next({ type: 'rematch' })
  await expect.poll(() => a.state.game, { interval: 5 }).toBeUndefined()
  expect(a.state.players).toHaveLength(3)
  await a.next(startGame)
  await expect.poll(() => late.state.game?.hand.length, { interval: 5 }).toBe(4)
  expect(a.state.revision).toBe(52)
}, 15_000)
