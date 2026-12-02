import { handleRequest } from '../server.mjs';

export default function handler(req, res) {
  if (!process.env.GMS_DATABASE_URL) {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'GMS database is not configured. Set GMS_DATABASE_URL on the server.' }));
    return;
  }
  const url = new URL(req.url, 'http://internal');
  const route = url.searchParams.get('__gmsRoute');
  if (route) {
    url.pathname = '/api/' + route;
    url.searchParams.delete('__gmsRoute');
  }
  req.url = url.pathname + url.search;
  return handleRequest(req, res);
}
