import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { seatCount, type ChatMessage, type Game } from '../../packages/contracts/index'

export type Member = {
  id: string
  name: string
  tokenHash: string
  /** Chair number, clockwise. Null while waiting for a free one. */
  seat: number | null
}

export type Room = {
  code: string
  revision: number
  host: string
  players: Member[]
  game?: Game
  chat?: ChatMessage[]
  updatedAt: number
}

const lifetime = 24 * 60 * 60 * 1000
const snapshot = /^([A-Z2-9]{6})\.room\.json$/

/** Local, single-process storage. Snapshots must stay outside Vite's public tree. */
export class RoomStore {
  private readonly rooms = new Map<string, Room>()

  constructor(private readonly directory = process.env.FRIENDLYCAS_DATA_DIR || join(homedir(), '.friendlycas', 'rooms')) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    for (const file of readdirSync(directory)) {
      const match = snapshot.exec(file)
      if (!match) continue
      const data = JSON.parse(readFileSync(join(directory, file), 'utf8'))
      if (data.version !== 1 || data.room?.code !== match[1]) {
        throw new Error(`Formato de sala incompatible en ${file}`)
      }
      // Rooms saved before seats existed keep their join order.
      data.room.players.forEach((p: Member, i: number) => { p.seat ??= i < seatCount ? i : null })
      this.rooms.set(match[1], data.room)
    }
    this.expire(() => false)
  }

  get(code: string) {
    return this.rooms.get(code)
  }

  save(room: Room) {
    const file = join(this.directory, room.code + '.room.json')
    if (!room.players.length) {
      rmSync(file, { force: true })
      this.rooms.delete(room.code)
      return
    }
    const saved = { ...room, updatedAt: Date.now() }
    // Commit the new state before acknowledging a command or broadcasting it.
    writeFileSync(file + '.tmp', JSON.stringify({ version: 1, room: saved }), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    this.rooms.set(saved.code, saved)
  }

  expire(connected: (code: string) => boolean) {
    const cutoff = Date.now() - lifetime
    for (const room of this.rooms.values()) {
      if (room.updatedAt < cutoff && !connected(room.code)) this.save({ ...room, players: [] })
    }
  }
}
