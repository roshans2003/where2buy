import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import type { ErrorRequestHandler } from 'express';
import auth from './auth.js';
import admin from './admin.js';
import shop from './shop.js';
import { config, production } from './config.js';
import { databaseReady } from './db.js';
import { csrfGuard, HttpError } from './http.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy',config.TRUST_PROXY_HOPS);
  app.use(helmet({ strictTransportSecurity: production ? undefined : false, contentSecurityPolicy: {
    directives: { upgradeInsecureRequests: production ? [] : null, frameSrc: ["'self'",'https://www.google.com'] }
  } }));
  app.use('/api',(_req,res,next) => {
    res.locals.requestId = randomUUID();
    res.set({ 'Cache-Control': 'no-store', 'X-Request-Id': res.locals.requestId });
    next();
  });
  app.get('/api/v1/health',(_req,res) => {
    if (!databaseReady()) throw new HttpError(503,'NOT_READY','The database is temporarily unavailable.');
    res.json({ status: 'ok' });
  });
  app.use('/api/v1',express.json({ limit: '24kb' }),(req,res,next) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) csrfGuard(req,res);
    next();
  });
  app.use('/api/v1/auth',auth);
  app.use('/api/v1/admin',admin);
  app.use('/api/v1',shop);
  app.use('/api',() => { throw new HttpError(404,'NOT_FOUND','This endpoint does not exist.'); });
  const client = resolve('dist/client');
  if (existsSync(client)) {
    app.use(express.static(client));
    app.get('/{*path}',(_req,res) => res.sendFile(resolve(client,'index.html')));
  }
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    void _next;
    const requestId: string = res.locals.requestId ?? randomUUID();
    let status = 500;
    let code = 'INTERNAL';
    let message = 'Something went wrong. Please try again.';
    if (error instanceof HttpError) {
      ({ status,code,message } = error);
    } else if (error.status === 400 || error.status === 413) {
      status = error.status;
      code = 'VALIDATION';
      message = 'The request payload is invalid or too large.';
    } else {
      console.error(JSON.stringify({ event: 'request_failed',requestId,name: error.name }));
    }
    res.status(status).json({ error: { code,message,requestId } });
  };
  app.use(errors);
  return app;
}
