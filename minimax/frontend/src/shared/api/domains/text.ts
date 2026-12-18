import { fetchEventStream } from '@/shared/api/client'

export type TextMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export type TextChatRequest = {
  model: string
  messages: TextMessage[]
  temperature?: number
  topP?: number
}

type OpenAIDelta = { content?: string; role?: string }
type OpenAIChoice = { index: number; delta: OpenAIDelta; finish_reason?: string | null }

export type TextStreamDelta = {
  delta?: string
  content?: string
  text?: string
  error?: { message?: string }
  /** OpenAI-compatible chat completion chunk format */
  choices?: OpenAIChoice[]
}

export async function streamTextChat(
  request: TextChatRequest,
  options: { signal?: AbortSignal; onDelta: (text: string) => void; onMeta?: (value: unknown) => void },
): Promise<void> {
  await fetchEventStream('/v1/text/chat', request, {
    signal: options.signal,
    onEvent: (event) => {
      if (event.done || !event.data) return
      try {
        const payload = JSON.parse(event.data) as TextStreamDelta
        if (payload.error?.message) throw new Error(payload.error.message)
        // OpenAI-compatible format: choices[0].delta.content
        // Fallback to legacy flat fields: delta / content / text
        const delta =
          payload.choices?.[0]?.delta?.content ??
          payload.delta ??
          payload.content ??
          payload.text
        if (delta) options.onDelta(delta)
        else options.onMeta?.(payload)
      } catch (error) {
        if (error instanceof SyntaxError) options.onDelta(event.data)
        else throw error
      }
    },
  })
}
