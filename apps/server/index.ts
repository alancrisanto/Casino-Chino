import { createApp } from './app'
import { certificate, listenSecure } from './secure'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'

function wifiAddress() {
  const addresses = Object.entries(networkInterfaces())
    .filter(([name]) => /^(?:wi-?fi|wlan|en0)(?: ?\d+)?$/i.test(name))
    .flatMap(([, entries]) => entries ?? [])
    .filter(ip => !ip.internal && ip.family === 'IPv4' &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip.address))
  if (addresses.length !== 1) {
    throw new Error('No se detectó una única dirección Wi-Fi privada. Usa HOST con la dirección local correcta.')
  }
  return addresses[0].address
}

const wifi = process.argv.includes('--wifi')
const host = wifi ? wifiAddress() : process.env.HOST || '127.0.0.1'
const directory = process.env.FRIENDLYCAS_DATA_DIR || (wifi ? join(homedir(), '.friendlycas', 'rooms-wifi') : undefined)
const port = Number(process.env.PORT || 4173)
// This computer is already a trusted origin for the browser. Other devices need HTTPS for voice and video.
const secure = !['127.0.0.1', 'localhost', '::1'].includes(host) && !process.argv.includes('--http')
let stop: () => Promise<unknown>
if (secure) {
  const addresses = host !== '0.0.0.0' ? [host] : Object.values(networkInterfaces())
    .flatMap(entries => entries ?? []).filter(ip => ip.family === 'IPv4').map(ip => ip.address)
  const app = createApp(directory, await certificate(join(homedir(), '.friendlycas', 'tls'), addresses))
  await app.ready()
  const front = await listenSecure(app, host, port)
  stop = () => Promise.all([front.close(), app.close().catch(() => {})])
  console.log(`FriendlyCas · ${front.url}`)
  console.log('El certificado lo firma esta PC. Cada navegador avisará una vez: elige «Avanzado» o «Mostrar detalles» y continúa al sitio.')
  console.log('Para servir sin HTTPS, y sin micrófono ni cámara en otros dispositivos, añade --http.')
} else {
  const app = createApp(directory)
  console.log(`FriendlyCas · ${await app.listen({ host, port })}`)
  stop = () => app.close()
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void stop() })
}
