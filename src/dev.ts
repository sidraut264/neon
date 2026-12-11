import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import handler from '../api/chat.js';
import modelsHandler from '../api/models.js';
const port = Number(process.env.PORT ?? 3000);
createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const endpoint = path === '/api/chat' ? handler : path === '/api/models' ? modelsHandler : null;
  if (!endpoint) { res.writeHead(404); res.end('Use /api/chat or /api/models'); return; }
  const controller = new AbortController();
  const abort = () => { if (!res.writableEnded) controller.abort(); };
  res.on('close', abort);
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(',') : value);
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method, headers, signal: controller.signal,
      ...(!['GET', 'HEAD'].includes(req.method ?? 'GET') ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {})
    });
    const response = await endpoint.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch { if (!res.destroyed) { res.writeHead(500); res.end('Internal error'); } }
  finally { res.off('close', abort); }
}).listen(port, () => console.info(`Listening on http://localhost:${port}/api/chat`));
