import { createApp } from '../server/index.js';

export const config = { supportsResponseStreaming: true };

let startup;

export default async function handler(req, res) {
  const url = new URL(req.url, 'https://local.invalid');
  const route = url.searchParams.get('cu_path');
  if (url.pathname === '/api/handler' && route && /^[\w/-]+$/.test(route)) {
    req.url = `/api/${route}`;
  }
  startup ??= createApp({ serverless: true }).catch(error => {
    startup = undefined;
    throw error;
  });
  try {
    const { app } = await startup;
    app(req, res);
  } catch (error) {
    console.error('CU Library initialization failed.', { name: error.name, code: error.code });
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'The library service is temporarily unavailable.' }));
  }
}
