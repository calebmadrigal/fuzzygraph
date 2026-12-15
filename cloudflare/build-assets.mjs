import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const assets = fileURLToPath(new URL('./.assets/', import.meta.url));
const read = path => readFileSync(path, 'utf8');
const index = read(dist + 'index.html');
const hosted = index.replace(/<meta\s+name=["']?fuzzygraph-online["']?[^>]*>/i,
    '<meta name="fuzzygraph-online" content="enabled">');
if (hosted === index) throw new Error('Build FuzzyGraph with ./do_build.sh before preparing Cloudflare assets.');

rmSync(assets, { recursive: true, force: true });
cpSync(dist, assets, { recursive: true });
writeFileSync(assets + 'index.html', hosted);
writeFileSync(assets + 'v5.html', hosted);
writeFileSync(assets + '_redirects', '/ /index.html 200\n');
const worker = read(assets + 'service-worker.js');
const revision = createHash('sha256').update(worker).update(hosted).digest('hex');
const hostedWorker = worker.replace(/(const cacheName = `\$\{cachePrefix\})[a-f0-9]{64}/, (_, prefix) => prefix + revision);
if (hostedWorker === worker) throw new Error('The service worker cache revision was not found.');
writeFileSync(assets + 'service-worker.js', hostedWorker);
