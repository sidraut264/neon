import { HttpError, type Input, type Message } from './types.js';
const invalid = (message: string): never => { throw new HttpError(400, 'INVALID_INPUT', message); };
export async function parseInput(request: Request): Promise<Input> {
  const url = new URL(request.url);
  if (!['GET', 'POST'].includes(request.method)) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use GET or POST.');
  let body: Record<string, unknown> = {};
  if (request.method === 'POST') {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json.');
    const text = await request.text();
    if (Buffer.byteLength(text) > 1_000_000) throw new HttpError(413, 'INPUT_TOO_LARGE', 'Request exceeds 1 MB.');
    try { body = JSON.parse(text); } catch { invalid('Malformed JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body must be an object.');
    if (url.searchParams.has('chat') || url.searchParams.has('messages')) invalid('POST input belongs in the JSON body.');
  } else {
    if (url.searchParams.has('messages') || url.searchParams.getAll('chat').length !== 1) invalid('Supply one chat parameter.');
    body.chat = url.searchParams.get('chat');
  }
  if (url.searchParams.getAll('format').length > 1) invalid('Supply one format.');
  if (url.searchParams.has('format') && body.format !== undefined && url.searchParams.get('format') !== body.format) invalid('Conflicting formats.');
  const format = url.searchParams.get('format') ?? body.format ?? 'json';
  if (format !== 'json' && format !== 'text') invalid('format must be json or text.');
  if (url.searchParams.getAll('model').length > 1) invalid('Supply one model.');
  if (url.searchParams.has('model') && body.model !== undefined && url.searchParams.get('model') !== body.model) invalid('Conflicting models.');
  const model = url.searchParams.get('model') ?? body.model;
  if (model !== undefined && (typeof model !== 'string' || !model.trim() || model !== model.trim())) invalid('model must be a nonempty model code without surrounding whitespace.');
  if (('chat' in body) === ('messages' in body)) invalid('Supply exactly one of chat or messages.');
  let messages: Message[];
  if ('chat' in body) {
    if (typeof body.chat !== 'string' || !body.chat.trim()) invalid('chat must be nonempty text.');
    messages = [{ role: 'user', content: body.chat as string }];
  } else {
    if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 200) invalid('messages must contain 1–200 messages.');
    messages = (body.messages as unknown[]).map(value => {
      if (!value || typeof value !== 'object') return invalid('Invalid message.');
      const m = value as Record<string, unknown>;
      if (!['system', 'user', 'assistant'].includes(String(m.role)) || typeof m.content !== 'string' || !m.content.trim()) return invalid('Each message needs a supported role and nonempty text content.');
      return { role: m.role as Message['role'], content: m.content };
    });
    // Gemini system instructions apply globally; require leading system messages to preserve meaning.
    let conversationStarted = false;
    for (const m of messages) { if (m.role === 'system' && conversationStarted) invalid('System messages must precede conversation messages.'); if (m.role !== 'system') conversationStarted = true; }
    if (!messages.some(m => m.role === 'user')) invalid('Include at least one user message.');
  }
  if (Buffer.byteLength(JSON.stringify(messages)) > 1_000_000) throw new HttpError(413, 'INPUT_TOO_LARGE', 'Input exceeds 1 MB.');
  return { messages, format: format as Input['format'], ...(model !== undefined ? { model: model as string } : {}) };
}
