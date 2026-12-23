const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { config } = require('./backend/node_modules/dotenv');

const env = { ...process.env };
config({ path: join(__dirname, 'backend/.env'), processEnv: env, quiet: true });
if (!env.DATABASE_URL) throw Error('Set DATABASE_URL in backend/.env');
if ((env.JWT_SECRET || '').trim().length < 32 && (!env.NODE_ENV || env.NODE_ENV === 'development')) {
  env.JWT_SECRET = randomBytes(32).toString('hex');
  console.warn('Using a temporary development JWT secret. Sign in again after restart.');
}
const python = process.env.EMERGE_PYTHON || join(process.env.LOCALAPPDATA, 'Programs/Python/Python312/python.exe');
const children = [];
let stopping = false;
function stop(code, message) {
  if (stopping) return;
  stopping = true;
  if (message) console.error(message);
  process.exitCode = code;
  for (const child of children) child.kill();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

function launch(dir, exe, args, options = {}) {
  const child = spawn(exe, args, {
    cwd: join(__dirname, dir), stdio: ['ignore', 'inherit', 'inherit'], ...options
  });
  children.push(child);
  child.on('error', err => stop(1, dir + ': ' + err.message));
  child.on('exit', code => stop(1, dir + ' exited (' + code + ')'));
}

async function ready(url, validate) {
  const deadline = Date.now() + 150000;
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok && await validate(response)) {
        console.log('Ready:', url);
        return;
      }
    } catch { /* Services may still be loading. */ }
    await delay(750);
  }
  if (!stopping) throw Error('Startup timed out: ' + url);
}

async function main() {
  launch('backend', process.execPath, ['server.js'], { env });
  await ready('http://localhost:' + (env.PORT || 5000) + '/health/ready',
    async r => (await r.json()).status === 'ready');
  if (stopping) return;
  launch('model/inference', python, ['-X', 'utf8', '-u', '-m', 'uvicorn', 'api_server:app', '--host', '127.0.0.1', '--port', '8000']);
  launch('frontend', process.execPath, ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', '8080', '--strictPort']);
  await Promise.all([
    ready('http://127.0.0.1:8000/health', async r => (await r.json()).model_loaded),
    ready('http://localhost:8080', async r => (await r.text()).includes('/@vite/client'))
  ]);
  if (stopping) return;
  console.log('EMERGE-AI ready at http://localhost:8080');
  if (process.argv.includes('--check')) stop(0);
  else console.log('Press Ctrl+C to stop all three services.');
}
main().catch(err => stop(1, err.message));
