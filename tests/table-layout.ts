import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createApp } from '../apps/server/app'

const names = ['Ana', 'Bruno', 'Clara', 'Diego', 'Eva', 'Felipe', 'Gala', 'Hugo']
const desktop = { viewport: { width: 1366, height: 768 } }
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }

async function checkWidth(page: Page) {
  const dimensions = await page.evaluate(async () => {
    await document.fonts.ready
    return { width: innerWidth, content: document.documentElement.scrollWidth }
  })
  assert.equal(dimensions.width, page.viewportSize()!.width)
  assert.ok(dimensions.content <= dimensions.width,
    `La mesa ocupa ${dimensions.content}px en una pantalla de ${dimensions.width}px`)
}

async function checkTable(pages: Page[], current: number) {
  return Promise.all(pages.map(async (page, index) => {
    const active = index === current
    // Wait for each independent socket to render the new turn before reading the hand.
    if (active) {
      await page.locator('.seat.is-me.is-current').waitFor()
      await page.locator('.play-card:enabled').first().waitFor()
    } else {
      await page.locator('.seat.is-current').filter({ hasText: names[current] }).waitFor()
    }
    assert.equal(await page.locator('.seat').count(), 8)
    assert.equal(await page.locator('.seat:visible').count(), 8)
    assert.equal(await page.locator('.seat.is-me').count(), 1)
    assert.equal(await page.locator('.seat.is-current').count(), 1)
    assert.equal(await page.locator('.seat.is-me.is-current').count(), Number(active))
    assert.equal(await page.locator('.seat:not(.is-me) .play-card').count(), 0)
    const hand = await page.locator('.play-card').evaluateAll(cards => cards.map(c => c.ariaLabel))
    assert.ok(hand.every(Boolean), 'Cada carta privada debe tener nombre accesible')
    // Whoever built an armada may only play the cards that build again or take it.
    const enabled = await page.locator('.play-card:enabled').count()
    const blocked = await page.locator('.play-card.is-blocked').count()
    assert.equal(enabled + blocked, active ? hand.length : 0)
    assert.ok(!active || enabled > 0, 'Quien tiene el turno siempre puede jugar alguna carta')
    await checkWidth(page)
    return hand
  }))
}

async function play(browser: Browser, url: string) {
  const errors: string[] = []
  const pages = await Promise.all(names.map(async (name, index) => {
    const context = await browser.newContext(index % 2 ? mobile : desktop)
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(name + ' · ' + error.message))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(name + ' · ' + message.text())
    })
    await page.goto(url)
    await page.getByPlaceholder('Escribe tu nombre').fill(name)
    return page
  }))

  const host = pages[0]
  await host.getByText('Crear sala').click()
  const code = await host.locator('.code').innerText()
  // Each guest takes the chair that matches the join order: the first turn is desktop, the second touch.
  for (const [index, guest] of pages.entries()) {
    if (!index) continue
    await guest.getByText('Unirme con código').click()
    await guest.getByPlaceholder('6 caracteres').fill(code)
    await guest.getByText('Unirme a la sala').click()
    await guest.locator('.lobby').waitFor()
    const free = guest.getByRole('button', { name: 'Asiento ' + (index + 1) + ' libre' })
    if (await free.count()) await (index % 2 ? free.tap() : free.click())
    await guest.locator('.seat.is-mine').getByText('Asiento ' + (index + 1), { exact: true }).waitFor()
    await checkWidth(guest)
  }
  await host.locator('.lobby .seat.is-taken').nth(7).waitFor()
  await checkWidth(host)
  await host.getByText('Iniciar partida').click()
  const hands = await checkTable(pages, 0)
  assert.ok(hands.every(hand => hand.length === 4))
  assert.equal(new Set(hands.flat()).size, 32, 'Ocho manos distintas con un solo mazo')

  for (const [index, page] of pages.entries()) {
    const card = page.locator('.play-card:enabled').first()
    if (index % 2) await card.tap()
    else await card.click()
    const action = page.locator('.action').first()
    await action.waitFor()
    await checkWidth(page)
    if (index % 2) await action.tap()
    else await action.click()
    hands[index].shift()
    const actual = await checkTable(pages, (index + 1) % pages.length)
    assert.deepEqual(actual, hands, 'Solo cambia la mano de quien jugó')
  }
  assert.deepEqual(errors, [])
}

test('Ocho asientos en PC y celular conservan manos privadas y rotan el turno', { timeout: 240_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'friendlycas-table-'))
  try {
    const app = createApp(dir)
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    try {
      const browser = await chromium.launch()
      try { await play(browser, url) } finally { await browser.close() }
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
