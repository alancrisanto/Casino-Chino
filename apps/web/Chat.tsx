import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MessagesSquare, Send } from 'lucide-react'
import type { RoomView } from '../../packages/contracts'
import { MediaControls } from './media'

type ChatProps = {
  room: RoomView
  say: (text: string) => void
  live: boolean
  /** The unsent text lives above the screens, so it survives moving from the lobby to the table. */
  draft: string
  setDraft: (text: string) => void
}

/** Room chat, docked next to the hand. Seated and waiting people share it. */
export function Chat({ room, say, live, draft, setDraft }: ChatProps) {
  const last = room.chat.at(-1)
  const [inView, setInView] = useState(true)
  const [peek, setPeek] = useState(0)
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Whatever was said before this panel appeared is not news.
  const known = useRef(last?.id ?? 0)

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.intersectionRatio > .9), { threshold: .9 })
    observer.observe(log.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight)
    if (!last || last.id === known.current) return
    known.current = last.id
    if (inView || last.from === room.me) return
    // On a phone the chat sits below the hand. Announce the line where the player is looking.
    setPeek(last.id)
    const timer = setTimeout(() => setPeek(0), 5000)
    return () => clearTimeout(timer)
  }, [last?.id])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!draft.trim()) return
    say(draft)
    setDraft('')
  }
  function reveal() {
    log.current?.scrollIntoView({ block: 'center' })
    input.current?.focus({ preventScroll: true })
  }

  return <section className="panel chat" aria-label="Chat de sala">
    <header>
      <MessagesSquare size={18} />
      <h2>Chat de sala</h2>
      <span className="count">{room.chat.length}</span>
      <MediaControls live={live} />
      <small>{live ? 'En vivo' : 'Sin conexión'}</small>
    </header>
    <div className="chat-log" ref={log} aria-live="polite">
      {room.chat.map(m => <p key={m.id}><strong>{m.name}{m.from === room.me && ' (Tú)'}:</strong> {m.text}</p>)}
      {!last && <p>Aún no hay mensajes. Saluda a la sala.</p>}
    </div>
    <form onSubmit={submit}>
      <input ref={input} value={draft} onChange={e => setDraft(e.target.value)} maxLength={200} autoComplete="off"
        placeholder="Escribe en el chat…" aria-label="Mensaje" />
      <button aria-label="Enviar mensaje" disabled={!live || !draft.trim()}><Send size={18} /></button>
    </form>
    {!inView && last && peek === last.id && <button className="chat-peek" onClick={reveal}>
      <b>{last.name}:</b> {last.text}
    </button>}
  </section>
}
