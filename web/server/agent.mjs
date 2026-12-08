// The thinking part of the agent: Claude reads the news on one company and decides BUY, SELL or PASS.
// The rules in rules.mjs still run around it as guardrails (fresh news only, cooldowns, no repeats),
// and every decision, PASS included, is kept and shown in public with its reasoning.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

export const MODEL = 'claude-sonnet-5-5';
// USD per million tokens, for the public spend counter
const PRICE = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };

const Decision = z.object({
  decision: z.enum(['BUY', 'SELL', 'PASS']),
  conviction: z.number().int().describe('1 to 5. 3 means clear, material, new news. 5 is rare.'),
  thesis: z.string().describe('Public reasoning, at most two plain sentences.'),
  evidence: z.array(z.number().int()).describe('Numbers of the headlines the decision rests on.'),
  risks: z.string().describe('What would make this call wrong, one short sentence.'),
});

const SYSTEM = `You are Qubitwire, a public trading-call agent for ten quantum computing stock tokens on Robinhood Chain (IonQ, Rigetti, D-Wave, Quantum Computing Inc., Infleqtion, Xanadu, IBM, Google, Microsoft, Nvidia).

Each time a new headline about one company arrives, you decide whether it should move that company's stock in the next 1 to 24 hours:
- BUY: the news should push the price up.
- SELL: the news should push the price down.
- PASS: anything else. PASS is the default.

Every BUY or SELL is published the moment you make it and graded in public at +1 hour and +24 hours against the token price. Moves under 0.25% count as flat. Wrong calls are never deleted, so only call when the case is clear.

How to judge:
- Is the headline really about this company, and is it new? A reworded old story, a recap of a price move, an opinion piece or a list of stocks is not news.
- Is it material for a company of this size? Quantum news about IBM, Google, Microsoft or Nvidia almost never moves those stocks: PASS unless it is extraordinary. For the small pure-play quantum companies, contracts, government programs, partnerships with large firms, technical milestones, results, share offerings, short reports and probes can move the price.
- Share offerings, convertible notes and dilution are negative. Short-seller reports, regulator probes, missed targets and delays are negative.
- Has the price already moved since the headline came out? If the move looks done, PASS.
- Several outlets carrying one story is still one story.

Write the thesis for the public: plain English, at most two sentences, facts from the headlines, no hype, no emojis, no promises about returns. Cite the headline numbers you used in evidence; at least one must be from the NEW list. Conviction: 1-2 weak, 3 clear and material, 4 strong, 5 rare and unambiguous. A BUY or SELL with conviction under 3 is treated as PASS.`;

// Two ways in: the Anthropic API (ANTHROPIC_API_KEY) or OpenRouter (OPENROUTER_API_KEY), same model, same prompt.
export function makeAgent({ anthropicKey = '', openrouterKey = '' } = {}) {
  if (!anthropicKey && !openrouterKey) return null;
  const ask = anthropicKey ? viaAnthropic(anthropicKey) : viaOpenRouter(openrouterKey);
  return async function think(input) {
    const lines = prompt(input);
    const r = await ask(lines.join('\n'));
    if (!r.decision) {
      return { decision: 'PASS', conviction: 0, thesis: 'The model gave no decision on this headline.', evidence: [], risks: '', model: r.model, cost: r.cost };
    }
    const d = r.decision;
    return { ...d, conviction: Math.max(1, Math.min(5, Math.round(d.conviction))), thesis: d.thesis.trim().slice(0, 400), risks: d.risks.trim().slice(0, 240), model: r.model, cost: r.cost };
  };
}

function viaAnthropic(apiKey) {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 180e3 });
  return async (text) => {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(Decision) },
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: text }],
    });
    const u = res.usage ?? {};
    const cost = ((u.input_tokens ?? 0) * PRICE.input + (u.output_tokens ?? 0) * PRICE.output + (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead + (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite) / 1e6;
    return { decision: res.stop_reason === 'refusal' ? null : res.parsed_output, model: res.model ?? MODEL, cost };
  };
}

const SCHEMA = z.toJSONSchema(Decision);
function viaOpenRouter(key) {
  return async (text) => {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Qubitwire' },
      body: JSON.stringify({
        model: `anthropic/${MODEL.replace(/^claude-(\w+)-(\d+)-(\d+)$/, 'claude-$1-$2.$3')}`,
        max_tokens: 8000,
        reasoning: { effort: 'medium' },
        usage: { include: true },
        response_format: { type: 'json_schema', json_schema: { name: 'decision', strict: true, schema: SCHEMA } },
        messages: [{ role: 'system', content: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }] }, { role: 'user', content: text }],
      }),
      signal: AbortSignal.timeout(180e3),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`openrouter ${r.status}: ${j.error?.message ?? 'no body'}`);
    const msg = j.choices?.[0]?.message?.content ?? '';
    let decision = null;
    try {
      const parsed = Decision.safeParse(JSON.parse(msg.replace(/^```(?:json)?\s*|\s*```$/g, '')));
      decision = parsed.success ? parsed.data : null;
    } catch {
      decision = null;
    }
    return { decision, model: (j.model ?? MODEL).replace(/^anthropic\//, '').replace(/\./g, '-'), cost: Number(j.usage?.cost ?? 0) };
  };
}

function prompt(input) {
  return [
    `Company: ${input.name} (${input.ticker})${input.pure ? ', a pure-play quantum company' : ', a large company where quantum is a small part of the business'}.`,
    `Now: ${new Date(input.now).toISOString()}. Stock token market is open.`,
    `Token price now: $${input.price}. Change over the last hour: ${fmt(input.chg1h)}. Over the last ${input.spanH}h: ${fmt(input.chgSpan)}.`,
    input.last ? `Your last call on ${input.ticker}: ${input.last.side} ${input.last.hoursAgo}h ago at $${input.last.price}${input.last.result ? `, ${input.last.result}` : ''}.` : `You have made no call on ${input.ticker} yet.`,
    input.only ? `Only a ${input.only} is possible right now: the same side as your last call is on cooldown.` : '',
    `Keyword rules score these headlines ${input.rulesScore > 0 ? '+' : ''}${input.rulesScore} (they need ±3 for a call). Treat this as a rough second opinion only.`,
    '',
    'NEW headlines (first seen in the last 15 minutes):',
    ...input.fresh.map((h) => line(h)),
    '',
    'Earlier headlines on this company, last 48 hours:',
    ...(input.earlier.length ? input.earlier.map((h) => line(h)) : ['(none)']),
  ].filter((x) => x !== '');
}

const fmt = (v) => (v == null ? 'unknown' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
const ago = (h) => `${Math.max(1, Math.round(h.minsAgo))} min ago`;
const line = (h) => `[${h.n}] ${h.title} (${h.source}, published ${ago(h)}${h.signals.length ? `; keyword tags: ${h.signals.join(', ')}` : ''})`;
