import { mkdtempSync, rmSync } from 'node:fs'
import { get } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { expect, test } from 'vitest'
import { createApp } from './app'
import { certificate, listenSecure } from './secure'

test('serves HTTPS with its own certificate and redirects plain HTTP on the same port', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'friendlycas-tls-'))
  const first = await certificate(join(folder, 'tls'), ['127.0.0.1'])
  expect(await certificate(join(folder, 'tls'), ['127.0.0.1'])).toEqual(first)
  // A new Wi-Fi address is not covered, so the certificate is issued again.
  const tls = await certificate(join(folder, 'tls'), ['127.0.0.1', '192.168.50.7'])
  expect(tls.cert).not.toBe(first.cert)

  const app = createApp(join(folder, 'rooms'), tls)
  await app.ready()
  const front = await listenSecure(app, '127.0.0.1', 0)
  try {
    const plain = await fetch(front.url.replace('https', 'http') + '/?sala=ABC234', { redirect: 'manual' })
    expect(plain.status).toBe(308)
    expect(plain.headers.get('location')).toBe(front.url + '/?sala=ABC234')

    // Trusting exactly this certificate proves it matches the address being served.
    const health = await new Promise<string>((resolve, reject) => {
      get(front.url + '/health', { ca: tls.cert }, response => {
        let body = ''
        response.on('data', chunk => { body += chunk }).on('end', () => resolve(response.statusCode + body))
      }).on('error', reject)
    })
    expect(health).toBe('200{"ok":true}')

    for (const transports of [['polling'], ['websocket']]) {
      const socket = io(front.url, { ca: tls.cert, transports, reconnection: false, forceNew: true })
      try {
        const reply = await socket.timeout(3000).emitWithAck('action', { type: 'create', name: 'Ana' })
        expect(reply.ok).toBe(true)
      } finally {
        socket.disconnect()
      }
    }
  } finally {
    await front.close()
    await app.close().catch(() => {})
    rmSync(folder, { recursive: true, force: true })
  }
}, 20_000)
