import { createApp } from './app.js';
import { config, production } from './config.js';
import { connect, disconnect } from './db.js';

await connect();
const server = createApp().listen(config.PORT,production ? '0.0.0.0' : '127.0.0.1',() => console.log('where2buy API listening on port ' + config.PORT));
for (const signal of ['SIGTERM','SIGINT'] as const) process.once(signal,() => {
  server.close(() => { void disconnect().then(() => process.exit(0)); });
});
