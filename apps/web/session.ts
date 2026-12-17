import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { Action, ClientEvents, Reply, RoomView, ServerEvents } from '../../packages/contracts'

export const socket: Socket<ServerEvents, ClientEvents> = io({ autoConnect: false })
const param = new URL(location.href).searchParams.get('sala')
export const invitation = param?.trim().toUpperCase().slice(0, 6) ?? ''
const key = (code: string) => 'friendlycas.seat.' + code
export type Send = (action: Action) => void

function changeAddress(code?: string) {
  const url = new URL(location.href)
  if (code) url.searchParams.set('sala', code)
  else url.searchParams.delete('sala')
  history.replaceState(null, '', url)
}

export function useSession() {
  const [room, setRoom] = useState<RoomView>()
  const [notice, setNotice] = useState('')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const seat = useRef(invitation)
  const pending = useRef(false)
  const previous = useRef<RoomView | undefined>(undefined)

  const send = useCallback((action: Action) => {
    if (pending.current || !socket.connected) return
    pending.current = true
    setBusy(true)
    setNotice('')
    socket.timeout(10000).emit('action', action, (error: Error | null, reply: Reply) => {
      pending.current = false
      setBusy(false)
      if (error) {
        setNotice('No llegó la respuesta. Volviendo a conectar…')
        socket.disconnect().connect()
        return
      }
      setReady(true)
      if (reply.ok && reply.code && reply.token) {
        seat.current = reply.code
        localStorage.setItem(key(reply.code), reply.token)
        changeAddress(reply.code)
      }
      if ((action.type === 'resume' && !reply.ok) || (action.type === 'leave' && reply.ok)) {
        localStorage.removeItem(key(seat.current))
        seat.current = ''
        previous.current = undefined
        setRoom(undefined)
        changeAddress()
      }
      if (!reply.ok) setNotice(reply.error)
    })
  }, [])

  useEffect(() => {
    function connect() {
      const code = seat.current
      const token = code && localStorage.getItem(key(code))
      if (token) send({ type: 'resume', code, token })
      else setReady(true)
    }
    function disconnect(reason: string) {
      setReady(false)
      pending.current = false
      setBusy(false)
      if (reason === 'io server disconnect') socket.connect()
    }
    function update(view: RoomView) {
      if (previous.current?.game && !previous.current.game.result) {
        if (!view.game) setNotice('Alguien salió de la partida. Pueden empezar otra desde la sala.')
        else if (view.game.result && !view.players.find(p => p.id === view.me)?.playing) {
          setNotice('La partida terminó. Ya puedes elegir un asiento libre.')
        }
      }
      previous.current = view
      setRoom(view)
    }
    socket.on('state', update).on('connect', connect).on('disconnect', disconnect)
    socket.connect()
    return () => {
      socket.off('state', update).off('connect', connect).off('disconnect', disconnect)
      socket.disconnect()
    }
  }, [send])
  /** Chat skips the busy lock, so writing never blocks or drops a move. */
  const say = useCallback((text: string) => {
    socket.timeout(10000).emit('action', { type: 'chat', text }, (error: Error | null, reply: Reply) => {
      if (error) setNotice('No se pudo enviar el mensaje.')
      else if (!reply.ok) setNotice(reply.error)
    })
  }, [])
  return { room, notice, setNotice, ready, busy, send, say }
}
