import { describe, expect, it } from 'vitest'
import { defaultSettings, type Game, type Move } from '../contracts/index'
import { applyMove, assertInvariants, createGame, legalMoves, scoreGame, validateSettings } from './index'

const players = ['ana', 'leo']
const random = () => 0.35

// Distribute a real deck into known hands, loose cards and pre-existing builds.
function position(hand: string[], loose: string[], builds: string[][] = []): Game {
  const game = createGame(players, { ...defaultSettings, dealMode: 'ALL_AT_ONCE', tableCards: 0 }, random)
  const pool = game.players.flatMap(p => p.hand)
  function take(face: string) {
    const index = pool.findIndex(c => c.rank + c.suit === face)
    if (index < 0) throw new Error('Carta desconocida o repetida ' + face)
    return pool.splice(index, 1)[0]
  }
  game.players[0].hand = hand.map(take)
  game.loose = loose.map(take)
  game.builds = builds.map((faces, i) => {
    const unit = faces.map(take).map(c => c.rank === 14 ? { ...c, declared: 1 } : c)
    const target = unit.reduce((sum, c) => sum + (c.rank === 14 ? 1 : c.rank), 0)
    return { id: 'build' + i, target, units: [unit] }
  })
  game.players[1].hand = pool.splice(0, hand.length)
  game.players[1].captured = pool
  assertInvariants(game)
  return game
}

function movesForFirst(game: Game): Move[] {
  return legalMoves(game).filter(m => m.cardId === game.players[0].hand[0].id)
}

describe('Reparto', () => {
  it('reserva los sobrantes, incluso con cartas de varias barajas', () => {
    const game = createGame(['a', 'b', 'c', 'd', 'e', 'f'], {
      ...defaultSettings, decks: 2, dealMode: 'ALL_AT_ONCE', timing: 'END',
    }, random)
    expect(game.players.map(p => p.hand.length)).toEqual([16, 16, 16, 16, 16, 16])
    expect(game.loose).toHaveLength(8)
    expect(game.deck).toHaveLength(0)
    expect(game.reserved).toHaveLength(0)
    assertInvariants(game)
  })

  it('revela la reserva END justo al repartir la última tanda reducida', () => {
    let game = createGame(['a', 'b', 'c', 'd', 'e'], { ...defaultSettings, timing: 'END' }, random)
    const original = game.reserved
    expect(original).toHaveLength(7)
    expect(game.loose).toEqual([])
    for (let i = 0; i < 40; i++) {
      expect(game.deal).toBe(i < 20 ? 1 : 2)
      expect(game.reserved).toEqual(original)
      const move = legalMoves(game, game.players[i % 5].hand[0].id)[0]
      game = applyMove(game, move)
    }
    expect(game.deal).toBe(3)
    expect(game.players.map(p => p.hand.length)).toEqual([1, 1, 1, 1, 1])
    expect(game.current).toBe('a')
    expect(game.loose).toEqual(expect.arrayContaining(original))
    expect(game.reserved).toEqual([])
  })

  it('rechaza parámetros que impiden una partida válida', () => {
    expect(() => validateSettings(defaultSettings, 1)).toThrow()
    expect(() => createGame(['a', 'a'], defaultSettings, random)).toThrow()
    for (const bad of [{ decks: 1.5 }, { tableCards: -1 }, { tableCards: 51 }, { batchSize: 0 }]) {
      expect(() => validateSettings({ ...defaultSettings, ...bad }, 2)).toThrow()
    }
    expect(() => createGame(players, defaultSettings, () => 1)).toThrow()
  })
})

describe('Jugadas legales y armadas', () => {
  it('exige llevar solo para la carta elegida y registra la barrida', () => {
    const game = position(['7♥', '12♦'], ['3♣', '4♠', '7♦'])
    const original = structuredClone(game)
    const [capture] = movesForFirst(game)
    expect(capture.kind).toBe('capture')
    expect(capture.looseIds).toHaveLength(3)
    expect(legalMoves(game).some(m => m.kind === 'discard' && m.target === 12)).toBe(true)
    expect(() => applyMove(game, { ...capture, kind: 'discard', looseIds: [] })).toThrow()
    expect(() => applyMove(game, { ...capture, looseIds: capture.looseIds.slice(1) })).toThrow()
    expect(() => applyMove(game, { ...capture, looseIds: Array(3).fill(capture.looseIds[0]) })).toThrow()
    const next = applyMove(game, capture)
    expect(next.players[0].captured).toHaveLength(4)
    expect(next.lastMove?.sweep).toBe(true)
    expect(next.players[0]).toMatchObject({ sweeps: 1, last: { kind: 'capture', sweep: true, taken: 3 } })
    expect(next.players[1]).toMatchObject({ sweeps: 0 })
    // A sweep only costs a point when the game was set up to score it.
    const [plain, scored] = [false, true].map(on => scoreGame(next.players, 1, on).scores[0])
    expect(plain).toMatchObject({ sweeps: 1, total: scored.total - 1 })
    expect(next.lastCapture).toBe('ana')
    expect(next.current).toBe('leo')
    expect(game).toEqual(original)
    expect(() => applyMove(next, capture)).toThrow()
  })

  it('ofrece cada elección física del empate sin mezclar cartas', () => {
    const game = position(['10♦'], ['6♣', '6♥', '4♦'])
    const choices = legalMoves(game)
    expect(choices).toHaveLength(2)
    expect(applyMove(game, choices[0]).loose).not.toEqual(applyMove(game, choices[1]).loose)
  })

  it('requiere respaldo después de retirar la carta y permite no armar', () => {
    const game = position(['8♠', '13♥'], ['5♦'])
    const moves = movesForFirst(game)
    expect(moves.map(m => m.kind)).toEqual(['create', 'discard'])
    const next = applyMove(game, moves[0])
    expect(next.builds[0].target).toBe(13)
    expect(next.loose).toEqual([])
    expect(next.players[0].hand.map(c => c.rank)).toEqual([13])
    game.settings.builds = false
    expect(movesForFirst(game).map(m => m.kind)).toEqual(['discard'])
    expect(movesForFirst(position(['8♠'], ['5♦'])).map(m => m.kind)).toEqual(['discard'])
  })

  it('acepta As bajo en sumas al extender y conserva el objetivo previo', () => {
    const game = position(['14♥', '8♣'], ['7♠'], [['5♣', '3♣']])
    const extend = movesForFirst(game).find(m => m.kind === 'extend')!
    expect(extend.aceValue).toBe(1)
    expect(() => applyMove(game, { ...extend, aceValue: 14 })).toThrow()
    expect(() => applyMove(game, { ...extend, target: 9 })).toThrow()
    const next = applyMove(game, extend)
    expect(next.builds[0].units[0]).toEqual(game.builds[0].units[0])
    expect(next.builds[0].units[1][0].declared).toBe(1)
    expect(next.builds[0].target).toBe(8)
  })

  it('aplica §18 a todos los rangos, con un As de distinto valor en cada unidad', () => {
    const game = position(['14♥', '14♠'], [], [['13♣', '14♦']])
    const choices = movesForFirst(game)
    expect(choices.map(m => m.kind)).toEqual(['capture', 'extend'])
    const next = applyMove(game, choices[1])
    expect(next.builds[0].units[0][1].declared).toBe(1)
    expect(next.builds[0].units[1][0].declared).toBe(14)
    expect(next.lastCapture).toBeNull()
    const kings = position(['13♠', '13♦'], [], [['8♥', '5♣']])
    expect(movesForFirst(kings).map(m => m.kind)).toEqual(['capture', 'extend'])
    kings.settings.multipleBuilds = false
    expect(movesForFirst(kings).map(m => m.kind)).toEqual(['capture'])
    const noBackup = position(['13♠', '14♦'], [], [['8♥', '5♣']])
    expect(movesForFirst(noBackup).map(m => m.kind)).toEqual(['capture'])
  })

  it('permite armar con una suma aunque la carta pueda llevar, pero nunca lanzarla', () => {
    const kinds = (game: Game) => movesForFirst(game).map(m => m.kind)
    // Crear: el 4 puede llevar el 4 libre o armar 12 con 7 + As, respaldado por la Q.
    const fresh = position(['4♣', '12♦', '6♣', '13♥'], ['10♦', '4♠', '7♥', '14♦'])
    const [take, create, ...others] = movesForFirst(fresh)
    expect(others).toEqual([])
    expect(take).toMatchObject({ kind: 'capture', looseIds: [fresh.loose[1].id] })
    expect(create).toMatchObject({
      kind: 'create', target: 12, aceValue: 1, looseIds: [fresh.loose[2].id, fresh.loose[3].id],
    })
    const built = applyMove(fresh, create)
    expect(built.builds[0].units[0].map(c => c.declared ?? c.rank)).toEqual([4, 7, 1])
    expect(built.loose.map(c => c.rank)).toEqual([10, 4])
    expect(built.players[0].captured).toEqual([])
    expect(built.lastCapture).toBeNull()

    // Extender: el 7 puede llevar el 7 libre, armar otro 12 o sumarse con el 5 a la armada de 12.
    const game = position(['7♦', '12♥', '8♠'], ['5♦', '7♥', '4♥'], [['3♦', '9♠']])
    expect(kinds(game)).toEqual(['capture', 'create', 'extend'])
    const extend = movesForFirst(game)[2]
    expect(extend).toMatchObject({ target: 12, looseIds: [game.loose[0].id], buildIds: ['build0'] })
    const next = applyMove(game, extend)
    expect(next.builds[0].units.map(unit => unit.map(c => c.rank))).toEqual([[3, 9], [7, 5]])
    expect(next.loose.map(c => c.rank)).toEqual([7, 4])
    expect(next.players[0].hand.map(c => c.rank)).toEqual([12, 8])
    expect(next.lastCapture).toBeNull()

    // Sin respaldo, sin otra carta en la mano o con las armadas desactivadas solo queda llevar.
    expect(kinds(position(['7♦', '8♠', '2♠'], ['5♦', '7♥'], [['3♦', '9♠']]))).toEqual(['capture'])
    expect(kinds(position(['4♣'], ['4♠', '7♥', '14♦']))).toEqual(['capture'])
    game.settings.multipleBuilds = false
    expect(kinds(game)).toEqual(['capture', 'create'])
    game.settings.builds = false
    expect(kinds(game)).toEqual(['capture'])
  })

  it('compromete al armador a armar de nuevo o llevar su armada mientras conserve el respaldo', () => {
    const summary = (game: Game) => legalMoves(game).map(m =>
      m.kind + ' ' + game.players[0].hand.find(c => c.id === m.cardId)!.rank)
    // Ana arma 8 con As + 7 y conserva su 8. En su turno siguiente el 7 y el 3 no arman nada con el 10.
    const start = position(['14♣', '8♦', '7♥', '3♣'], ['7♣', '10♥'])
    const built = applyMove(start, movesForFirst(start).find(m => m.kind === 'create')!)
    expect(built.builds[0]).toMatchObject({ target: 8, owner: 'ana' })
    built.current = 'ana'
    expect(summary(built)).toEqual(['capture 8'])
    expect(() => applyMove(built, { kind: 'discard', cardId: built.players[0].hand[1].id, target: 7, looseIds: [], buildIds: [] })).toThrow()
    const taken = applyMove(built, legalMoves(built)[0])
    expect(taken.builds).toEqual([])
    expect(taken.players[0].captured.map(c => c.rank).sort()).toEqual([14, 7, 8])

    // Con un 5 libre el 3 puede armar otro 8. Con un 7 libre, el 7 sigue sin poder llevarlo.
    const more = structuredClone(built)
    const spare = more.players[1].captured
    more.loose.push(...[5, 7].map(rank => spare.splice(spare.findIndex(c => c.rank === rank), 1)[0]))
    expect(summary(more)).toEqual(['capture 8', 'create 3', 'extend 3'])
    const again = applyMove(more, legalMoves(more)[2])
    expect(again.builds[0].units).toHaveLength(2)
    expect(again.builds[0].owner).toBe('ana')

    // La última carta de respaldo no se gasta en otra armada, aunque tenga con qué respaldarla.
    const tempted = position(['14♣', '8♦', '13♥'], ['7♣', '5♦'])
    const kept = applyMove(tempted, movesForFirst(tempted).find(m => m.kind === 'create')!)
    kept.current = 'ana'
    expect(summary(kept)).toEqual(['capture 8'])

    // Si otra persona extiende la armada, el compromiso pasa a ella.
    built.builds[0].owner = 'leo'
    expect(summary(built)).toEqual(['capture 8', 'discard 7', 'discard 3'])
  })

  it('obliga a llevar todas las armadas y sumas compatibles sin reutilizar cartas internas', () => {
    const game = position(['13♥', '13♦', '8♣'], ['4♣', '9♥'], [['8♦', '5♠'], ['11♦', '2♣']])
    const choices = movesForFirst(game)
    expect(choices.map(m => m.kind)).toEqual(['capture'])
    expect(choices[0].buildIds).toHaveLength(2)
    expect(choices[0].looseIds).toHaveLength(2)
    expect(legalMoves(game, game.players[0].hand[2].id).some(m => m.kind === 'capture')).toBe(false)
    const next = applyMove(game, choices[0])
    expect(next.players[0].captured).toHaveLength(7)
    expect(next.lastMove?.sweep).toBe(true)
    const oneBuild = position(['13♥', '13♦'], ['4♣', '9♥'], [['8♦', '5♠']])
    expect(movesForFirst(oneBuild).map(m => m.kind)).toEqual(['capture'])
  })
})

describe('Cierre y puntos', () => {
  it.each(['leo', null])('asigna sobrantes antes de puntuar con último capturador %s', lastCapture => {
    const game = position(['3♥'], ['14♥'], [['8♦', '5♠']])
    const opponent = game.players[1]
    opponent.captured.push(...opponent.hand)
    opponent.hand = []
    game.lastCapture = lastCapture
    const [move] = legalMoves(game)
    const final = applyMove(game, move)
    expect(final.loose).toEqual([])
    expect(final.builds).toEqual([])
    expect(final.result?.scores[0].cards).toBe(lastCapture ? 0 : 4)
    expect(final.result?.scores[0].aces).toBe(lastCapture ? 0 : 1)
    expect(final.lastMove?.sweep).toBe(false)
    expect(legalMoves(final)).toEqual([])
    expect(() => applyMove(final, move)).toThrow()
  })

  it('cuenta copias, exige mayoría absoluta y comparte puntos y victoria en empates', () => {
    const game = createGame(players, { ...defaultSettings, decks: 2 }, random)
    const all = [...game.loose, ...game.deck, ...game.players.flatMap(p => p.hand)]
    const [a, b] = game.players
    for (const card of all) (Number(card.id.slice(1)) < 52 ? a : b).captured.push(card)
    const tied = scoreGame(game.players, 2)
    expect(tied.winners).toEqual(players)
    for (const score of tied.scores) {
      expect(score).toMatchObject({
        aces: 4, tens: 1, twos: 1, spades: 13, cards: 52, majority: false, mostCards: true, total: 8,
      })
    }
    a.captured.push(...b.captured.splice(b.captured.findIndex(c => c.rank === 2 && c.suit === '♠'), 1))
    const result = scoreGame(game.players, 2)
    expect(result.scores[0]).toMatchObject({ twos: 2, majority: true, mostCards: true, total: 10 })
    expect(result.scores[1].total).toBe(6)
    expect(result.winners).toEqual(['leo'])
  })

  it('termina una partida completa sin perder cartas físicas en varios mazos', () => {
    let game = createGame(['a', 'b', 'c'], { ...defaultSettings, decks: 2 }, random)
    for (let i = 0; i < 99; i++) {
      const moves = legalMoves(game)
      game = applyMove(game, moves[i % moves.length])
    }
    expect(game.result?.scores.reduce((sum, score) => sum + score.cards, 0)).toBe(104)
    expect(game.result?.winners.length).toBeGreaterThan(0)
    expect(game.players.every(p => !p.hand.length)).toBe(true)
  })
})
