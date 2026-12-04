// Times the routing call per model: time to the full JSON reply.
//   GROQ_API_KEY=... npx tsx test/bench-router.ts
import OpenAI from 'openai';

const client = new OpenAI({ baseURL: 'https://api.groq.com/openai/v1', apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const SYS = 'Reply with JSON only: {"lang":"english"|"pidgin","intent":"question"|"urgent"|"goodbye","queries":["2-3 short formal legal English search phrases"]}';
const ASK = ['Police wan carry me go station now', 'my oga never pay me for three months', 'okay thank you bye', 'can police search my phone at checkpoint', 'landlord lock my shop'];

for (const model of ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b']) {
  const times: number[] = [];
  for (const q of ASK) {
    const t0 = Date.now();
    const p: Record<string, unknown> = { model, messages: [{ role: 'system', content: SYS }, { role: 'user', content: q }], max_completion_tokens: 300, temperature: 0 };
    if (model.startsWith('openai/')) p.reasoning_effort = 'low';
    if (model.startsWith('qwen/')) p.reasoning_effort = 'none';
    try {
      const r = await client.chat.completions.create(p as never);
      times.push(Date.now() - t0);
      if (q === ASK[0]) console.log(model, '->', ((r as { choices: { message: { content: string } }[] }).choices[0]?.message.content ?? '').slice(0, 160));
    } catch (e) {
      console.log(model, 'ERR', String(e).slice(0, 160));
      times.push(-1);
    }
  }
  console.log(model, 'ms:', times.join(', '));
}
