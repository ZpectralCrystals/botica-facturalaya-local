import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function startIsolatedTestServer() {
  const root = resolve(import.meta.dirname, '..');
  const bundle = join(root, '.next', 'standalone');
  if (!existsSync(join(bundle, 'server.js'))) throw new Error('Ejecuta npm run build antes de las pruebas HTTP.');
  const directory = mkdtempSync(join(tmpdir(), 'botica-http-test-'));
  let child;
  let logs = '';
  const killOnExit = () => child?.kill('SIGTERM');
  async function stop() {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(done => child.once('exit', done));
      child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 5_000);
      force.unref();
      await exited;
      clearTimeout(force);
    }
    process.removeListener('exit', killOnExit);
    rmSync(directory, { recursive: true, force: true });
  }
  try {
    cpSync(bundle, directory, {
      recursive: true,
      filter: source => !basename(source).startsWith('.env') && basename(source) !== '.data',
    });
    cpSync(join(root, '.next', 'static'), join(directory, '.next', 'static'), { recursive: true });
    cpSync(join(root, 'public'), join(directory, 'public'), { recursive: true });
    const probe = createServer();
    await new Promise((done, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', done); });
    const port = probe.address().port;
    await new Promise(done => probe.close(done));
    child = spawn(process.execPath, [join(directory, 'server.js')], {
      cwd: directory,
      env: {
        PATH: process.env.PATH || '', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
        HOSTNAME: '127.0.0.1', PORT: String(port), BOTICA_DB_PATH: join(directory, 'test.sqlite'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    process.once('exit', killOnExit);
    child.stdout.on('data', chunk => { logs = (logs + chunk).slice(-16_000); });
    child.stderr.on('data', chunk => { logs = (logs + chunk).slice(-16_000); });
    let spawnError;
    child.once('error', error => { spawnError = error; });
    const baseUrl = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`El servidor aislado terminó: ${logs}`);
      try {
        const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1_000) });
        if (response.ok && (await response.json()).status === 'ok') return { baseUrl, directory, stop };
      } catch { /* Wait only for this newly created server. */ }
      await delay(100);
    }
    throw new Error(`El servidor aislado no respondió a /health: ${logs}`);
  } catch (error) {
    await stop();
    throw error;
  }
}
