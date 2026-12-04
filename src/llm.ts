// Streaming chat completions from any OpenAI-compatible endpoint (Groq by default).
// Each model in the chain is tried in turn on rate limits or errors, but only before the
// first token: once words have been spoken we never switch model mid-answer.
import OpenAI from 'openai';

export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

const BASE_URL = process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1';
const API_KEY = process.env.LLM_API_KEY || process.env.GROQ_API_KEY || '';
const MODELS = (process.env.LLM_MODELS || 'openai/gpt-oss-20b,qwen/qwen3.8-27b,openai/gpt-oss-120b').split(',').map((s) => s.trim()).filter(Boolean);

let client: OpenAI | null = null;
function llm(): OpenAI {
  if (!API_KEY) throw new Error('no model key: set GROQ_API_KEY (or LLM_API_KEY)');
  return (client ??= new OpenAI({ baseURL: BASE_URL, apiKey: API_KEY, maxRetries: 0, timeout: 20_000 }));
}

/** A model that has not produced its first words by then is skipped for the next one. */
const FIRST_TOKEN_MS = Number(process.env.FIRST_TOKEN_MS || 5000);
/** A stream that goes quiet this long mid-answer is treated as dead. */
const IDLE_MS = Number(process.env.IDLE_MS || 6000);

export type StreamOpts = { signal?: AbortSignal; maxTokens?: number; onModel?: (model: string) => void };

/** Yields answer text as it arrives. Reasoning tokens (if a model emits them) are skipped. */
export async function* streamChat(messages: Msg[], opts: StreamOpts = {}): AsyncGenerator<string> {
  let lastErr: unknown;
  for (const model of MODELS) {
    if (opts.signal?.aborted) return;
    let started = false;
    const local = new AbortController();
    let timer = setTimeout(() => local.abort(new Error(`no first token from ${model} in ${FIRST_TOKEN_MS} ms`)), FIRST_TOKEN_MS);
    const signal = opts.signal ? AbortSignal.any([opts.signal, local.signal]) : local.signal;
    try {
      const params: Record<string, unknown> = {
        model,
        messages,
        stream: true,
        temperature: 0.3,
        max_completion_tokens: opts.maxTokens ?? 500,
      };
      if (model.startsWith('openai/gpt-oss')) params.reasoning_effort = 'low';
      const stream = (await llm().chat.completions.create(params as never, { signal })) as unknown as AsyncIterable<{
        choices: { delta?: { content?: string | null } }[];
      }>;
      opts.onModel?.(model);
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content;
        clearTimeout(timer);
        timer = setTimeout(() => local.abort(new Error(`${model} went quiet for ${IDLE_MS} ms`)), IDLE_MS);
        if (text) {
          started = true;
          yield text;
        }
      }
      clearTimeout(timer);
      return;
    } catch (err) {
      clearTimeout(timer);
      if (opts.signal?.aborted) return; // caller hung up or interrupted: not an error
      if (started) throw err; // half an answer was already spoken; let the caller recover
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('no model available');
}
