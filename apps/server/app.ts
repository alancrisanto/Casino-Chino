import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { Server } from 'socket.io'
import type { ClientEvents, ServerEvents } from '../../packages/contracts/index'
import { bindRooms } from './rooms'
import { RoomStore } from './store'

export function createApp(dataDirectory?: string, tls?: { key: string; cert: string }) {
  const store = new RoomStore(dataDirectory)
  const app = Fastify({ https: tls ?? null })
  app.get('/health', () => ({ ok: true }))
  const root = resolve('dist')
  if (existsSync(root)) app.register(fastifyStatic, { root })

  const io = new Server<ClientEvents, ServerEvents>(app.server, {
    serveClient: false,
    // Room for a WebRTC session description, which carries every audio and video codec.
    maxHttpBufferSize: 65_536,
    allowRequest(request, done) {
      const { origin, host } = request.headers
      if (!origin) return done(null, true)
      try {
        done(null, new URL(origin).host === host)
      } catch {
        done(null, false)
      }
    },
  })
  const dispose = bindRooms(io, store)
  app.addHook('preClose', async () => {
    io.disconnectSockets(true)
    io.engine.close()
    dispose()
  })
  return app
}
