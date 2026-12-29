#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { Inspector } from './inspector.mjs';
import { dataFolder, seed } from './seed.mjs';

const { values: options } = parseArgs({
  options: {
    rounds: { type: 'string', default: '8' },
    scale: { type: 'string', default: '1' },
    only: { type: 'string' },
    out: { type: 'string' },
    profile: { type: 'string' },
    instance: { type: 'string', default: 'perf' },
  },
});

const INSPECTOR_PORT = 9341;
const rounds = Number(options.rounds);
const root = resolve(import.meta.dirname, '..', '..');

const server = createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  const paragraphs = '<p>Lorem ipsum dolor sit amet</p>'.repeat(200);
  response.end(
    `<!doctype html><title>${request.url}</title><link rel="icon" href="data:,">${paragraphs}`,
  );
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address();

seed({ instance: options.instance, port, scale: Number(options.scale) });

const electron = readFileSync(resolve(root, 'node_modules/electron/path.txt'), 'utf8');
const app = spawn(
  resolve(root, 'node_modules/electron/dist', electron),
  [
    root,
    `--inspect=${INSPECTOR_PORT}`,
    `--instance-name=${options.instance}`,
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
  { stdio: 'ignore', env: { ...process.env, ELECTRON_RENDERER_URL: '' } },
);

const median = (list) => {
  const sorted = list.filter((value) => typeof value === 'number').sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10;
};

const results = {};
try {
  const inspector = await Inspector.connect(INSPECTOR_PORT);
  let exposed = false;
  for (let attempt = 0; attempt < 40 && !exposed; attempt++) {
    await wait(250);
    exposed = await inspector.exposeBrowser().catch(() => false);
  }
  if (!exposed) throw new Error('Browser instance not found');
  await wait(2500);
  const names = await inspector.evaluate(
    readFileSync(resolve(import.meta.dirname, 'probe.js'), 'utf8'),
  );
  await inspector.evaluate('__perf.prepare()');

  const only = options.only?.split(',');
  for (const name of names) {
    if (only && !only.includes(name)) continue;
    await inspector.evaluate('__perf.reset()');
    if (options.profile) {
      await inspector.send('Profiler.enable');
      await inspector.send('Profiler.setSamplingInterval', { interval: 200 });
      await inspector.send('Profiler.start');
    }
    const samples = [];
    for (let round = 0; round < rounds; round++) {
      samples.push(
        await inspector.evaluate(`__perf.run('${name}', ${JSON.stringify({ port, round })})`),
      );
    }
    if (options.profile) {
      const { profile } = await inspector.send('Profiler.stop');
      writeFileSync(`${options.profile}-${name}.cpuprofile`, JSON.stringify(profile));
    }
    results[name] = {
      ui: median(samples.map(({ ui }) => ui)),
      content: median(samples.map(({ content }) => content)),
      blocked: median(samples.map(({ blocked }) => blocked)),
      longest: median(samples.map(({ longest }) => longest)),
    };
    console.log(name.padEnd(24), JSON.stringify(results[name]));
  }
  inspector.close();
} finally {
  app.kill('SIGKILL');
  server.close();
  server.closeAllConnections();
  await wait(500);
  rmSync(dataFolder(options.instance), { recursive: true, force: true });
}

if (options.out) writeFileSync(options.out, JSON.stringify(results, null, 2));
