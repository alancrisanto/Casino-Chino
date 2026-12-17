import { useEffect, useRef } from 'react'
import type { RoomView } from '../../packages/contracts'

type Note = [frequency: number, start: number, length: number]
// Short synthesized cues, so the game ships no audio files.
const tunes = {
  turn: [[660, 0, .12], [880, .13, .2]],
  card: [[240, 0, .07]],
  end: [[523, 0, .14], [659, .15, .14], [784, .3, .3]],
  chat: [[990, 0, .08]],
} satisfies Record<string, Note[]>

let context: AudioContext | undefined

export function play(name: keyof typeof tunes) {
  // Browsers keep audio locked until the first tap or key press.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume()
    const now = context.currentTime
    for (const [frequency, start, length] of tunes[name]) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'triangle'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(.0001, now + start)
      gain.gain.linearRampToValueAtTime(.12, now + start + .01)
      gain.gain.exponentialRampToValueAtTime(.0001, now + start + length)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(now + start)
      oscillator.stop(now + start + length + .02)
    }
  } catch {
    // Sound is a courtesy. The table works without it.
  }
}

/** Plays a cue for what changed between two room updates. */
export function useSounds(room: RoomView | undefined, muted: boolean) {
  const before = useRef<RoomView | undefined>(undefined)
  useEffect(() => {
    const previous = before.current
    before.current = room
    if (muted || !room || !previous || previous.code !== room.code) return
    const message = room.chat.at(-1)
    if (message && message.from !== room.me && message.id !== previous.chat.at(-1)?.id) play('chat')
    const game = room.game
    const old = previous.game
    if (!game) return
    if (game.result) {
      if (old && !old.result) play('end')
    } else if (game.current === room.me && (!old || old.result || old.current !== room.me)) {
      play('turn')
    } else if (room.revision !== previous.revision && game.lastMove && game.lastMove.playerId !== room.me &&
        room.players.find(p => p.id === room.me)?.playing) {
      play('card')
    }
  }, [room, muted])
}
