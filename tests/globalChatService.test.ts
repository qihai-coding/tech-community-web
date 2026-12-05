import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiConfig, websocketConfig } from '@/config'
import { globalChatService } from '@/services/globalChatService'
import { getChatMessages } from '@/utils/api'
import { getStoredToken } from '@/utils/tokenValidator'

vi.mock('@/utils/api', () => ({ getChatMessages: vi.fn() }))
vi.mock('@/utils/tokenValidator', () => ({
  getStoredToken: vi.fn(),
  isTokenExpired: () => false
}))
vi.mock('@/services/messageCache', () => ({
  messageCache: { restore: () => [], save: vi.fn(), clear: vi.fn() }
}))
vi.mock('@/utils/ui/toast', () => ({ toast: { info: vi.fn(), error: vi.fn() } }))
vi.mock('@/utils/ui/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static connections: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null = null

  constructor(readonly url: URL) {
    FakeWebSocket.connections.push(this)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(...messages: Array<{ type: string; data: unknown }>) {
    this.onmessage?.({ data: messages.map(message => JSON.stringify(message)).join('\n') })
  }

  close() {
    this.readyState = FakeWebSocket.CLOSING
  }

  finishClose(code = 1006) {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason: '', wasClean: code === 1000 })
  }
}

const defaultBaseUrl = apiConfig.baseURL

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('DEV', false)
  vi.stubGlobal('window', {
    location: { origin: 'http://localhost:3000' },
    setTimeout,
    setInterval,
    clearInterval
  })
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.mocked(getStoredToken).mockReturnValue('test+token/=&')
  vi.mocked(getChatMessages).mockResolvedValue({ messages: [] })
  apiConfig.baseURL = '/api'
  FakeWebSocket.connections = []
})

afterEach(() => {
  globalChatService.disconnect()
  globalChatService.reset()
  apiConfig.baseURL = defaultBaseUrl
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('global chat WebSocket', () => {
  it.each([
    { baseUrl: '/api', development: false, expected: 'ws://localhost:3000/api/chat/ws' },
    {
      baseUrl: 'https://api.example.test:8443/community/api/',
      development: false,
      expected: 'wss://api.example.test:8443/community/api/chat/ws'
    },
    {
      baseUrl: 'http://localhost:3001/api',
      development: true,
      expected: 'ws://localhost:3000/api/chat/ws'
    }
  ])('resolves $baseUrl with development=$development', ({ baseUrl, development, expected }) => {
    apiConfig.baseURL = baseUrl
    vi.stubEnv('DEV', development)

    globalChatService.connect()

    const [{ url }] = FakeWebSocket.connections
    expect(`${url.origin}${url.pathname}`).toBe(expected)
    expect(url.searchParams.get('token')).toBe('test+token/=&')
  })

  it('uses one session for chat and all three content events', async () => {
    const onArticle = vi.fn()
    const onResource = vi.fn()
    const onCode = vi.fn()
    const unsubscribe = [
      globalChatService.onArticleBroadcast(onArticle),
      globalChatService.onResourceBroadcast(onResource),
      globalChatService.onCodeBroadcast(onCode)
    ]

    try {
      const session = globalChatService.quickStart()
      expect(globalChatService.quickStart()).toBe(session)
      globalChatService.connect()
      expect(FakeWebSocket.connections).toHaveLength(1)
      const [socket] = FakeWebSocket.connections
      socket.open()
      await session

      const article = { id: 1, title: 'Article' }
      const resource = { id: 2, title: 'Resource' }
      const snippet = { id: 3, username: 'Example' }
      socket.receive(
        { type: 'message', data: { id: 4, content: 'Chat' } },
        { type: 'new_article', data: { type: 'new_article', article } },
        { type: 'new_resource', data: { type: 'new_resource', resource } },
        { type: 'new_code', data: { type: 'new_code', snippet } }
      )

      expect(globalChatService.messages.value).toEqual([{ id: 4, content: 'Chat' }])
      expect(onArticle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: article }))
      expect(onResource).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: resource }))
      expect(onCode).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: snippet }))

      unsubscribe[2]()
      socket.receive({ type: 'new_code', data: { snippet } })
      expect(onCode).toHaveBeenCalledTimes(1)
    } finally {
      unsubscribe.forEach(stop => stop())
    }
  })

  it('reconnects once and cancels pending reconnect on logout', () => {
    globalChatService.connect()
    const [original] = FakeWebSocket.connections
    original.open()
    original.finishClose()

    vi.advanceTimersByTime(websocketConfig.reconnectDelays[0])
    expect(FakeWebSocket.connections).toHaveLength(2)
    const replacement = FakeWebSocket.connections[1]
    replacement.open()
    replacement.finishClose()

    globalChatService.disconnect()
    globalChatService.reset()
    vi.runOnlyPendingTimers()
    expect(FakeWebSocket.connections).toHaveLength(2)
    expect(globalChatService.connectionStatus.value).toBe('disconnected')
  })

  it('ignores old socket events and in-flight history after a new login', async () => {
    let resolveHistory!: (history: Awaited<ReturnType<typeof getChatMessages>>) => void
    vi.mocked(getChatMessages).mockReturnValueOnce(new Promise(resolve => {
      resolveHistory = resolve
    }))

    const oldSession = globalChatService.quickStart()
    const [oldSocket] = FakeWebSocket.connections
    oldSocket.open()
    globalChatService.disconnect()
    globalChatService.reset()

    vi.mocked(getStoredToken).mockReturnValue('next-token')
    const newSession = globalChatService.quickStart()
    FakeWebSocket.connections[1].open()
    await newSession

    oldSocket.receive({ type: 'message', data: { id: 5, content: 'Old socket' } })
    oldSocket.finishClose(1000)
    resolveHistory({ messages: [{ id: 6, content: 'Old history' }] })
    await oldSession

    expect(globalChatService.connectionStatus.value).toBe('connected')
    expect(globalChatService.messages.value).toEqual([])
    expect(FakeWebSocket.connections).toHaveLength(2)
  })
})
