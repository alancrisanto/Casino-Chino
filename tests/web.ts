import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser, type Page, type WebSocketRoute } from 'playwright'
import { createApp } from '../apps/server/app'
import { RoomStore } from '../apps/server/store'
import { defaultSettings } from '../packages/contracts'
import { assertInvariants, createGame } from '../packages/game-engine'

const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
// Chromium's fake devices stand in for a camera and a microphone, and skip the permission prompt.
const fakeMedia = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']

/** Resolves once the element is really showing a camera, or playing a live voice. */
function streaming(page: Page, selector: string) {
  return page.waitForFunction(query => {
    const media = document.querySelector<HTMLMediaElement>(query)
    const stream = media?.srcObject instanceof MediaStream ? media.srcObject : undefined
    if (!media || !stream || media.paused) return false
    return media instanceof HTMLVideoElement ? media.videoWidth > 0
      : stream.getAudioTracks().some(track => track.readyState === 'live' && !track.muted)
  }, selector)
}

/** Resolves once new pictures keep arriving, so the frozen last frame of a dead call does not count. */
function advancing(page: Page, selector: string) {
  return page.waitForFunction(query => {
    const video = document.querySelector<HTMLVideoElement>(query)
    if (!video) return false
    const seen = video.getVideoPlaybackQuality().totalVideoFrames
    const before = Number(video.dataset.frames ?? NaN)
    video.dataset.frames = String(seen)
    return seen > before
  }, selector, { polling: 500 })
}

async function run(
  flow: (browser: Browser, url: string) => Promise<void>,
  setup?: (store: RoomStore) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), 'friendlycas-browser-'))
  try {
    setup?.(new RoomStore(dir))
    const app = createApp(dir)
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    try {
      const browser = await chromium.launch({ args: fakeMedia })
      try { await flow(browser, url) } finally { await browser.close() }
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('PC y celular completan una partida con recarga, resultado y revancha', () => run(async (browser, url) => {
  const desk = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const phone = await browser.newPage(mobile)
  const late = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors: string[] = []
  for (const page of [desk, phone, late]) {
    page.setDefaultTimeout(6000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto(url)
    await page.locator('.entry').waitFor()
    assert.match(await page.title(), /FriendlyCas/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  await desk.getByPlaceholder('Escribe tu nombre').fill('Ana')
  await desk.getByText('Crear sala').click()
  const code = await desk.locator('.code').innerText()
  await phone.getByText('Unirme con código').tap()
  await phone.getByPlaceholder('Escribe tu nombre').fill('Juan')
  await phone.getByPlaceholder('6 caracteres').fill(code)
  await phone.getByText('Unirme a la sala').tap()
  await phone.locator('.lobby').waitFor()
  // The theme is a per-device choice. On the phone it lives in the folded menu.
  const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme)
  await desk.getByRole('button', { name: 'Usar tema claro' }).click()
  assert.equal(await theme(desk), 'light')
  await desk.getByRole('button', { name: 'Usar tema oscuro' }).click()
  assert.equal(await theme(desk), 'dark')
  await desk.getByRole('button', { name: 'Silenciar sonido' }).click()
  await desk.getByRole('button', { name: 'Activar sonido' }).click()
  await phone.getByRole('button', { name: 'Opciones de mesa' }).tap()
  await phone.getByRole('button', { name: 'Usar tema claro' }).tap()
  assert.equal(await theme(phone), 'light')
  // Voice and video travel between the two browsers, in both directions.
  const rival = '.seat.is-taken:not(.is-mine) '
  await desk.getByRole('button', { name: 'Activar cámara' }).click()
  await streaming(desk, '.seat.is-mine .avatar video')
  await streaming(phone, rival + '.avatar video')
  await phone.locator(rival).getByLabel('Cámara activa').waitFor()
  await phone.locator(rival).getByLabel('Micrófono apagado').waitFor()
  assert.equal(await phone.locator('audio').evaluate((audio: HTMLAudioElement) => audio.muted), false)
  await desk.getByRole('button', { name: 'Activar micrófono' }).click()
  await streaming(phone, 'audio')
  await phone.locator(rival).getByLabel('Micrófono activo').waitFor()
  await phone.getByRole('button', { name: 'Activar cámara' }).tap()
  await streaming(desk, rival + '.avatar video')
  await desk.getByText('Iniciar partida').click()
  await phone.locator('.play-card').first().waitFor()
  assert.equal(await phone.locator('.play-card:enabled').count(), 0)
  // The call carries over from the lobby to the table.
  await streaming(phone, '.arena .avatar video')
  await streaming(desk, '.arena .avatar video')
  const hand = () => phone.locator('.play-card').evaluateAll(cards => cards.map(c => c.ariaLabel))
  const before = await hand()
  await phone.reload()
  await phone.locator('.play-card').first().waitFor()
  assert.deepEqual(await hand(), before)
  assert.equal(await theme(phone), 'light')
  // A reloaded page gets the call back, and its own camera starts off again.
  await streaming(phone, '.arena .avatar video')
  await streaming(phone, 'audio')
  await desk.locator('.arena').getByLabel('Cámara apagada').waitFor()
  assert.equal(await desk.locator('.arena .avatar video').count(), 0)
  await desk.getByRole('button', { name: 'Apagar cámara' }).click()
  await phone.locator('.arena .avatar video').waitFor({ state: 'detached' })
  await desk.getByRole('button', { name: 'Silenciar micrófono' }).click()
  await phone.locator('.arena').getByLabel('Micrófono apagado').waitFor()
  // The chat is docked beside the hand. On the phone it sits below, so a new line is announced on top.
  await phone.evaluate(() => scrollTo(0, 0))
  await desk.getByPlaceholder('Escribe en el chat…').fill('Suerte, Juan')
  await desk.getByRole('button', { name: 'Enviar mensaje' }).click()
  await desk.locator('.chat-log').getByText('Suerte, Juan').waitFor()
  assert.equal(await desk.locator('.chat-peek').count(), 0)
  await phone.locator('.chat-peek', { hasText: 'Suerte, Juan' }).tap()
  await phone.getByPlaceholder('Escribe en el chat…').fill('Igualmente')
  await phone.getByRole('button', { name: 'Enviar mensaje' }).tap()
  await desk.locator('.chat-log').getByText('Igualmente').waitFor()
  // An unsent line must survive every play and the change of screen at the end.
  await phone.getByPlaceholder('Escribe en el chat…').fill('borrador')
  for (const page of [desk, phone]) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  // Whoever arrives during the game waits without cards or a chair.
  await late.goto(url + '/?sala=' + code)
  await late.getByPlaceholder('Escribe tu nombre').fill('Clara')
  await late.getByText('Unirme a la sala').click()
  await late.locator('.waiting').waitFor()
  assert.equal(await late.locator('.play-card, .seat').count(), 0)
  for (let turn = 0; turn < 48; turn++) {
    const current = turn % 2 === 0 ? desk : phone
    await current.locator('.play-card:enabled').first().click()
    await current.locator('.action').first().click()
  }
  await phone.locator('.results').waitFor()
  assert.equal(await phone.getByPlaceholder('Escribe en el chat…').inputValue(), 'borrador')
  await late.getByText('La partida terminó. Ya puedes elegir un asiento libre.').waitFor()
  await late.getByRole('button', { name: 'Asiento 2 libre' }).click()
  await late.locator('.seat.is-mine').getByText('Asiento 2', { exact: true }).waitFor()
  await desk.getByText('Volver a la sala').click()
  await phone.locator('.lobby').waitFor()
  await desk.locator('.lobby summary').click()
  await desk.locator('select').nth(0).selectOption('2')
  await desk.locator('select').nth(1).selectOption('ALL_AT_ONCE')
  await desk.getByLabel('Cartas de mesa').selectOption('6')
  await desk.getByLabel('Barridas').selectOption('score')
  await desk.getByText('Iniciar partida').click()
  await phone.locator('.play-card').first().waitFor()
  // 104 cards: 6 for the table, 2 more that three hands cannot share, and 32 each.
  assert.equal(await phone.locator('.play-card').count(), 32)
  assert.equal(await late.locator('.play-card').count(), 32)
  assert.equal(await late.locator('.community .face').count(), 8)
  assert.deepEqual(errors, [])
}))

// Use a private fixture instead of waiting for a rare shuffle. No test-only server routes.
function seedChoice(store: RoomStore) {
  const players = ['Ana', 'Juan'].map((id, seat) => ({
    id, name: id, seat, tokenHash: createHash('sha256').update(id).digest('hex'),
  }))
  for (const code of ['PRUEBA', 'JUEGAA', 'JUEGAB', 'JUEGAC']) {
    const game = createGame(['Ana', 'Juan'], { ...defaultSettings, dealMode: 'ALL_AT_ONCE', tableCards: 0 }, () => .25)
    const pool = game.players.flatMap(p => p.hand)
    function take(rank: number, suit: string) {
      const index = pool.findIndex(c => c.rank === rank && c.suit === suit)
      assert.ok(index >= 0)
      return pool.splice(index, 1)[0]
    }
    game.players[0].hand = [take(14, '♥'), code === 'JUEGAB' ? take(5, '♦') : take(14, '♠'), take(8, '♠')]
    game.loose = code === 'JUEGAC' ? [take(9, '♣'), take(5, '♥')] : []
    game.builds = [{ id: 'b', target: 14, units: [[take(13, '♣'), { ...take(14, '♦'), declared: 1 }]] }]
    game.players[1].hand = pool.splice(0, 3)
    game.players[1].captured = pool
    assertInvariants(game)
    store.save({ code, host: 'Ana', players, game, revision: 1, updatedAt: Date.now() })
  }
}

test('La llamada se recupera cuando una página se reconecta sin que el servidor lo note', () => run(async (browser, url) => {
  const desk = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const phone = await browser.newPage(mobile)
  const complaints: string[] = []
  // A network that drops without saying goodbye: the page loses its socket and the server keeps the old one open.
  const sockets = new Map<Page, WebSocketRoute[]>([[desk, []], [phone, []]])
  const drop = async (page: Page) => {
    await sockets.get(page)!.at(-1)!.close()
    await page.locator('.live.off').waitFor()
    await page.locator('.live:not(.off)').waitFor()
  }
  for (const page of [desk, phone]) {
    await page.routeWebSocket(/socket\.io/, socket => {
      const server = socket.connectToServer()
      // Closing one side must not close the other.
      socket.onClose(() => {})
      server.onClose(() => {})
      sockets.get(page)!.push(socket)
    })
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => complaints.push(error.message))
    page.on('console', message => { if (message.type() !== 'log' && message.type() !== 'info') complaints.push(message.text()) })
    await page.goto(url)
    await page.locator('.entry').waitFor()
  }
  await desk.getByPlaceholder('Escribe tu nombre').fill('Ana')
  await desk.getByText('Crear sala').click()
  const code = await desk.locator('.code').innerText()
  await phone.getByText('Unirme con código').tap()
  await phone.getByPlaceholder('Escribe tu nombre').fill('Juan')
  await phone.getByPlaceholder('6 caracteres').fill(code)
  await phone.getByText('Unirme a la sala').tap()
  await phone.locator('.lobby').waitFor()
  const rival = '.seat.is-taken:not(.is-mine) '
  await desk.locator(rival).waitFor()
  await desk.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.seat.is-offline')) document.body.dataset.sawOffline = 'yes'
    }).observe(document.body, { subtree: true, attributes: true, childList: true })
  })
  await desk.getByRole('button', { name: 'Activar cámara' }).click()
  await desk.getByRole('button', { name: 'Activar micrófono' }).click()
  await streaming(phone, rival + '.avatar video')
  await streaming(phone, 'audio')
  await phone.getByRole('button', { name: 'Activar cámara' }).tap()
  await advancing(desk, rival + '.avatar video')

  // The phone comes back with its camera still on and calls again from scratch.
  await drop(phone)
  await advancing(phone, rival + '.avatar video')
  await streaming(phone, 'audio')
  await advancing(desk, rival + '.avatar video')

  // The phone comes back with everything off, and still gets the call from the desk.
  await phone.getByRole('button', { name: 'Apagar cámara' }).tap()
  await desk.locator(rival + '.avatar video').waitFor({ state: 'detached' })
  await drop(phone)
  await advancing(phone, rival + '.avatar video')
  await streaming(phone, 'audio')

  // Both come back at the same moment with something to send, so both call at once.
  await phone.getByRole('button', { name: 'Activar cámara' }).tap()
  await advancing(desk, rival + '.avatar video')
  await Promise.all([drop(desk), drop(phone)])
  await advancing(phone, rival + '.avatar video')
  await streaming(phone, 'audio')
  await advancing(desk, rival + '.avatar video')

  // All along the desk saw the phone as connected, because its old sockets never closed.
  assert.equal(await desk.evaluate(() => document.body.dataset.sawOffline), undefined)
  assert.deepEqual(complaints, [])
}))

test('La sección 18 permite extender solo con respaldo y sin otra captura', () => run(async (browser, url) => {
  for (const code of ['PRUEBA', 'JUEGAA', 'JUEGAB', 'JUEGAC']) {
    const page = await browser.newPage(mobile)
    page.setDefaultTimeout(5000)
    await page.addInitScript(c => localStorage.setItem('friendlycas.seat.' + c, 'Ana'), code)
    await page.goto(url + '/?sala=' + code)
    await page.getByRole('button', { name: 'A de corazones' }).tap()
    await page.locator('.action').first().waitFor()
    assert.equal(await page.locator('.action').count(), ['PRUEBA', 'JUEGAA'].includes(code) ? 2 : 1)
    if (code === 'PRUEBA') {
      await page.getByText(/Extender armada/).tap()
      await page.locator('.armada').getByText('A♥(14)').waitFor()
      assert.ok((await page.locator('.armada').innerText()).includes('A♦(1)'))
      assert.equal(await page.locator('.play-card').count(), 2)
    } else {
      await page.getByText(/Llevar armada/).tap()
      await page.locator('.armada').waitFor({ state: 'detached' })
      assert.equal(await page.locator('.community .face').count(), 0)
    }
    await page.close()
  }
}, seedChoice))
