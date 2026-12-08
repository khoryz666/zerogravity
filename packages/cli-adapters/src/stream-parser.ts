import type { CliStreamEvent } from './types.js';

const RATE_LIMIT_RE =
  /(rate.?limit|quota|429|too many requests|usage limit|capacity|overloaded|retry.?after|limit reached)/i;

/**
 * Parses a single NDJSON line from `claude --output-format stream-json` or
 * `agy --output-format stream-json` into normalized Zerogravity events.
 */
export function parseStreamJsonLine(line: string): CliStreamEvent[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  const events: CliStreamEvent[] = [];

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    if (RATE_LIMIT_RE.test(trimmed)) {
      events.push({ type: 'rate_limit', rawMessage: trimmed });
    } else {
      events.push({ type: 'text', text: trimmed });
    }
    return events;
  }

  const stepUpdate = parsed.step_update as Record<string, unknown> | undefined;
  const resultObj =
    parsed.result && typeof parsed.result === 'object'
      ? (parsed.result as Record<string, unknown>)
      : undefined;

  // Session / conversation ID extraction
  const sessionId =
    (typeof parsed.session_id === 'string' && parsed.session_id) ||
    (typeof parsed.conversation_id === 'string' && parsed.conversation_id) ||
    (typeof parsed.sessionId === 'string' && parsed.sessionId) ||
    (typeof stepUpdate?.conversation_id === 'string' && stepUpdate.conversation_id) ||
    (typeof resultObj?.conversation_id === 'string' && resultObj.conversation_id) ||
    undefined;

  if (sessionId) {
    events.push({ type: 'session', sessionId });
  }

  // Rate limit or error payload
  if (parsed.type === 'error' || parsed.is_error === true) {
    const msg =
      (typeof parsed.error === 'string' && parsed.error) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      (typeof parsed.result === 'string' && parsed.result) ||
      JSON.stringify(parsed);

    if (RATE_LIMIT_RE.test(msg)) {
      events.push({ type: 'rate_limit', rawMessage: msg });
    } else {
      events.push({ type: 'error', message: msg });
    }
  }

  // Assistant text or content blocks (Claude stream-json & agy stream-json)
  if (typeof stepUpdate?.text_delta === 'string' && stepUpdate.text_delta.length > 0) {
    events.push({ type: 'text', text: stepUpdate.text_delta });
  } else if (typeof parsed.result === 'string' && parsed.type === 'result' && parsed.is_error !== true) {
    events.push({ type: 'text', text: parsed.result });
  } else if (typeof parsed.delta === 'string') {
    events.push({ type: 'text', text: parsed.delta });
  } else if (typeof parsed.text === 'string') {
    events.push({ type: 'text', text: parsed.text });
  }

  const message = parsed.message as Record<string, unknown> | undefined;
  const contentBlocks = Array.isArray(message?.content)
    ? (message.content as Array<Record<string, unknown>>)
    : Array.isArray(parsed.content)
      ? (parsed.content as Array<Record<string, unknown>>)
      : [];

  for (const block of contentBlocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      events.push({ type: 'text', text: block.text });
    } else if (block.type === 'tool_use' && typeof block.name === 'string') {
      const inp = block.input as Record<string, unknown> | undefined;
      if (
        (block.name === 'ask_question' || block.name === 'AskUserQuestion') &&
        inp &&
        Array.isArray(inp.questions)
      ) {
        for (const q of inp.questions as Array<{ question?: string; options?: string[] }>) {
          if (q.question) {
            events.push({
              type: 'question',
              question: q.question,
              options: Array.isArray(q.options) ? q.options.map(String) : [],
            });
          }
        }
      }
      events.push({
        type: 'tool_use',
        name: block.name,
        inputSummary: block.input ? JSON.stringify(block.input).slice(0, 120) : undefined,
      });
    } else if (block.type === 'tool_result') {
      events.push({
        type: 'tool_result',
        isError: block.is_error === true,
      });
    }
  }

  // Usage extraction (Claude Code `result` or `assistant` events, or agy step_update/result usage)
  const usage =
    (parsed.usage as Record<string, unknown> | undefined) ??
    (message?.usage as Record<string, unknown> | undefined) ??
    (stepUpdate?.usage as Record<string, unknown> | undefined) ??
    (resultObj?.usage as Record<string, unknown> | undefined);

  if (usage && typeof usage === 'object') {
    const inputTokens = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0);
    const cacheRead = Number(
      usage.cache_read_input_tokens ?? usage.cache_read_tokens ?? usage.cached_tokens ?? 0
    );
    const cacheCreate = Number(usage.cache_creation_input_tokens ?? 0);
    const outputTokens = Number(usage.output_tokens ?? usage.completion_tokens ?? 0);

    if (inputTokens > 0 || cacheRead > 0 || outputTokens > 0) {
      events.push({
        type: 'usage',
        inputTokens: inputTokens + cacheCreate,
        cachedInputTokens: cacheRead,
        outputTokens,
        measurementKind: 'exact',
      });
    }
  }

  return events;
}

export function detectRateLimitInStderr(stderr: string): string[] {
  return stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && RATE_LIMIT_RE.test(l));
}
