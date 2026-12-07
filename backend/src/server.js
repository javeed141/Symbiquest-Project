import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import express from 'express';
import { MongoClient, MongoError } from 'mongodb';
import { createAuth } from './auth.js';
import { createConversations } from './conversations.js';
import { prepareDatabase } from './database.js';
import { HttpError } from './http.js';

async function loadConfig() {
  let raw = '';
  try {
    raw = (await readFile(new URL('../.env', import.meta.url), 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read backend/.env.');
  }
  const fileEnv = /^(mongodb:\/\/|mongodb\+srv:\/\/)\S+$/.test(raw)
    ? { MONGODB_URI: raw }
    : parseEnv(raw);
  const env = { ...fileEnv, ...process.env };
  const mongoUri = env.MONGODB_URI?.trim();
  const jwtSecret = env.JWT_SECRET?.trim();
  if (!mongoUri) throw new Error('Set MONGODB_URI before starting the backend.');
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('Set JWT_SECRET to a random secret of at least 32 bytes.');
  }
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set a valid PORT.');
  const policyEndpoint = new URL('/ask', env.POLICY_API_URL ?? 'http://127.0.0.1:8000');
  if (!['http:', 'https:'].includes(policyEndpoint.protocol)) {
    throw new Error('Set POLICY_API_URL to an HTTP or HTTPS origin.');
  }
  return {
    mongoUri, jwtSecret, port, policyEndpoint,
    databaseName: env.MONGODB_DB ?? 'symbiquest_policy_qa',
    host: env.HOST ?? '127.0.0.1',
  };
}

function createApp({ users, conversations }, { jwtSecret, policyEndpoint }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  const { router, requireAuth } = createAuth(users, jwtSecret);
  app.use('/auth', router);
  app.use('/conversations', createConversations(conversations, requireAuth, policyEndpoint));
  app.use((_req, _res, next) => next(new HttpError(404, 'Route not found.')));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      if (error.status === 401) res.set('WWW-Authenticate', 'Bearer');
      return res.status(error.status).json({ detail: error.message });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ detail: 'Send a valid JSON body.' });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ detail: 'The request body is too large.' });
    }
    if (error instanceof MongoError) {
      console.error('MongoDB request failed', error.name, error.code ?? '');
      return res.status(503).json({ detail: 'Account storage is unavailable.' });
    }
    console.error('Unexpected backend error', error.name);
    return res.status(500).json({ detail: 'Something went wrong.' });
  });
  return app;
}

async function main() {
  const config = await loadConfig();
  let client;
  try {
    client = new MongoClient(config.mongoUri, {
      serverSelectionTimeoutMS: 5_000,
      connectTimeoutMS: 5_000,
      socketTimeoutMS: 10_000,
    });
    const collections = await prepareDatabase(client.db(config.databaseName));
    const app = createApp(collections, config);
    const server = await new Promise((resolve, reject) => {
      const listener = app.listen(config.port, config.host, () => resolve(listener));
      listener.once('error', reject);
    });
    console.log(`Backend listening on http://${config.host}:${config.port}`);
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => server.close(() => client.close()));
    }
  } catch (error) {
    await client?.close();
    throw new Error(`Could not start the backend (${error.name}). Check the database and listen settings.`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
