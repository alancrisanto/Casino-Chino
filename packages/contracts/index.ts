export type Card = { id: string; rank: number; suit: '♠' | '♥' | '♦' | '♣' }
/** `owner` is whoever built it last. While holding a backing card they must build again or take it. */
export type Build = { id: string; target: number; units: (Card & { declared?: number })[][]; owner?: string }
export type Move = {
  kind: 'capture' | 'create' | 'extend' | 'discard'
  cardId: string
  looseIds: string[]
  buildIds: string[]
  target: number
  aceValue?: 1 | 14
}
export type Settings = {
  decks: number
  dealMode: 'BATCHED' | 'ALL_AT_ONCE'
  batchSize: number
  tableCards: number
  timing: 'START' | 'END'
  builds: boolean
  multipleBuilds: boolean
  /** When true each sweep adds one point to whoever made it. */
  sweepScoring: boolean
}
export const defaultSettings: Settings = {
  decks: 1, dealMode: 'BATCHED', batchSize: 4, tableCards: 4,
  timing: 'START', builds: true, multipleBuilds: true, sweepScoring: false,
}
/** Chairs around the table, numbered clockwise. */
export const seatCount = 8
/** What a room lets the host choose. The engine itself accepts wider values. */
export const limits = { decks: 6, batchSize: 8, tableCards: 8 }
export type Score = {
  id: string; aces: number; tens: number; twos: number; spades: number; cards: number
  majority: boolean; mostCards: boolean; total: number
  /** Sweeps made. They only count towards `total` when the game scores them. */
  sweeps: number
}
/** `taken` counts the table cards a capture collected, without the card played. */
export type Play = { card: Card; kind: Move['kind']; sweep: boolean; target: number; taken: number }
export type ChatMessage = { id: number; from: string; name: string; text: string; at: number }
export type Game = {
  settings: Settings
  players: { id: string; hand: Card[]; captured: Card[]; sweeps: number; last?: Play }[]
  deck: Card[]
  reserved: Card[]
  loose: Card[]
  builds: Build[]
  current: string
  deal: number
  lastCapture: string | null
  lastTurn: string | null
  lastMove?: Play & { playerId: string }
  result?: { scores: Score[]; winners: string[] }
}
export type RoomView = {
  code: string
  revision: number
  me: string
  host: string
  /** `seat` is null while waiting without a chair. `playing` marks the seats dealt into the current game. */
  players: {
    id: string; name: string; online: boolean; seat: number | null; playing: boolean
    /** Whether this person is sending voice or video right now. */
    mic: boolean; cam: boolean
    /** Changes each time this person's page connects again. Whoever kept a call with the old page starts it over. */
    arrival: number
    handCount: number; capturedCount: number; last?: Play
  }[]
  chat: ChatMessage[]
  game?: Pick<Game, 'settings' | 'loose' | 'builds' | 'current' | 'deal' | 'lastMove' | 'result'> & {
    hand: Card[]; moves: Move[]; remaining: number
  }
}
export type Action =
  | { type: 'create'; name: string }
  | { type: 'join'; name: string; code: string }
  | { type: 'resume'; code: string; token: string }
  | { type: 'sit'; seat: number | null }
  | { type: 'start'; settings: Settings }
  | { type: 'play'; revision: number; move: Move }
  | { type: 'rematch' }
  | { type: 'chat'; text: string }
  | { type: 'media'; mic: boolean; cam: boolean }
  | { type: 'leave' }
export type Reply = { ok: true; code?: string; token?: string } | { ok: false; error: string }
/** WebRTC negotiation. The server only relays it between two people of the same room. */
export type Signal = {
  description?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
  /** Names the call that sends this. A page that starts over uses a new name, so the other side notices. */
  session?: string
  /** The call on the other side this is meant for, once it is known. */
  peer?: string
}
export type ClientEvents = {
  action: (action: Action, reply: (response: Reply) => void) => void
  signal: (to: string, data: Signal) => void
}
/** A STUN server tells a browser its public address. A TURN server relays a call that cannot go direct. */
export type IceServer = { urls: string | string[]; username?: string; credential?: string }
export type ServerEvents = {
  state: (view: RoomView) => void
  signal: (from: string, data: Signal) => void
  ice: (servers: IceServer[]) => void
}
