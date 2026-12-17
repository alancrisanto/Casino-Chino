import { X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, isIP, type AddressInfo, type Socket } from 'node:net'
import { join } from 'node:path'
import { generate } from 'selfsigned'

const day = 24 * 60 * 60 * 1000

/**
 * Browsers only hand over the microphone and camera on HTTPS pages.
 * The certificate is signed by this computer, so each browser warns once before entering.
 * It is kept between runs while it covers every address and has a week left.
 */
export async function certificate(directory: string, hosts: string[]) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const keyFile = join(directory, 'key.pem')
  const certFile = join(directory, 'cert.pem')
  const names = [...new Set(['localhost', '127.0.0.1', ...hosts])]
  if (existsSync(keyFile) && existsSync(certFile)) {
    const cert = readFileSync(certFile, 'utf8')
    const stored = new X509Certificate(cert)
    const covered = names.every(name => isIP(name) ? stored.checkIP(name) : stored.checkHost(name))
    if (covered && Date.parse(stored.validTo) - Date.now() > 7 * day) {
      return { key: readFileSync(keyFile, 'utf8'), cert }
    }
  }
  // Phones reject server certificates that last longer than 398 days.
  const pems = await generate([{ name: 'commonName', value: 'FriendlyCas' }], {
    keyType: 'ec',
    algorithm: 'sha256',
    notAfterDate: new Date(Date.now() + 397 * day),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true },
      { name: 'extKeyUsage', serverAuth: true },
      {
        name: 'subjectAltName',
        altNames: names.map(name => isIP(name) ? { type: 7 as const, ip: name } : { type: 2 as const, value: name }),
      },
    ],
  })
  writeFileSync(keyFile, pems.private, { mode: 0o600 })
  writeFileSync(certFile, pems.cert, { mode: 0o600 })
  return { key: pems.private, cert: pems.cert }
}

/**
 * Listens for both protocols on one port. TLS goes to the application.
 * Whoever types the address without https gets a redirect instead of a broken page.
 */
export function listenSecure(app: { server: NodeJS.EventEmitter }, host: string, port: number) {
  const open = new Set<Socket>()
  const front = createServer(socket => {
    open.add(socket)
    socket.on('close', () => open.delete(socket)).on('error', () => socket.destroy())
    socket.once('readable', () => {
      const first: Buffer | null = socket.read()
      if (!first) return socket.destroy()
      // A TLS handshake record starts with byte 22. Node replays the buffered bytes to the TLS layer.
      if (first[0] === 22) {
        socket.unshift(first)
        app.server.emit('connection', socket)
        return
      }
      const request = first.toString('latin1')
      const path = /^[A-Z]+ (\/\S*) HTTP/.exec(request)?.[1] ?? '/'
      const name = /\r\nhost: *([\w.:[\]-]+)/i.exec(request)?.[1] ?? host + ':' + (front.address() as AddressInfo).port
      socket.end(`HTTP/1.1 308 Permanent Redirect\r\nLocation: https://${name}${path}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)
    })
  })
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve, reject) => {
    front.once('error', reject)
    front.listen(port, host, () => {
      const address = front.address() as AddressInfo
      resolve({
        url: `https://${isIP(host) === 6 ? '[' + host + ']' : host}:${address.port}`,
        close: () => new Promise(done => {
          front.close(() => done())
          for (const socket of open) socket.destroy()
        }),
      })
    })
  })
}
