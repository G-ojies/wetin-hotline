// Streaming chat completions from any OpenAI-compatible endpoint (Groq by default).
// Each model in the chain is tried in turn on rate limits or errors, but only before the
// first token: once words have been spoken we never switch model mid-answer.
import OpenAI from 'openai';

export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

const BASE_URL = process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1';
const API_KEY = process.env.LLM_API_KEY || process.env.GROQ_API_KEY || '';
const MODELS = (process.env.LLM_MODELS || 'openai/gpt-oss-20b,qwen/qwen3.8-27b,openai/gpt-oss-120b').split(',').map((s) => s.trim()).filter(Boolean);

const client = new OpenAI({ baseURL: BASE_URL, apiKey: API_KEY, maxRetries: 0, timeout: 20_000 });

export type StreamOpts = { signal?: AbortSignal; maxTokens?: number; onModel?: (model: string) => void };

/** Yields answer text as it arrives. Reasoning tokens (if a model emits them) are skipped. */
export async function* streamChat(messages: Msg[], opts: StreamOpts = {}): AsyncGenerator<string> {
  let lastErr: unknown;
  for (const model of MODELS) {
    let started = false;
    try {
      const params: Record<string, unknown> = {
        model,
        messages,
        stream: true,
        temperature: 0.3,
        max_completion_tokens: opts.maxTokens ?? 500,
      };
      if (model.startsWith('openai/gpt-oss')) params.reasoning_effort = 'low';
      const stream = (await client.chat.completions.create(params as never, { signal: opts.signal })) as unknown as AsyncIterable<{
        choices: { delta?: { content?: string | null } }[];
      }>;
      opts.onModel?.(model);
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content;
        if (text) {
          started = true;
          yield text;
        }
      }
      return;
    } catch (err) {
      if (opts.signal?.aborted) return; // caller hung up or interrupted: not an error
      if (started) throw err; // half an answer was already spoken; let the caller recover
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('no model available');
}
