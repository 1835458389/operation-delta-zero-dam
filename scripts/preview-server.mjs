import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const PORT = Number(process.env.PORT || 5173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

/** @type {Map<string, { raw: Buffer, gzip: Buffer, mime: string, immutable: boolean, compress: boolean }>} */
const cache = new Map();

function loadDir(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relKey = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      loadDir(fullPath, relKey);
    } else {
      const raw = fs.readFileSync(fullPath);
      const ext = path.extname(entry.name).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const gzip = zlib.gzipSync(raw, { level: 6 });
      cache.set(`/${relKey}`, {
        raw,
        gzip,
        mime,
        immutable: relKey.startsWith('assets/'),
        // Never compress HTML so reverse proxies that inspect/rewrite <title> or base tags work cleanly
        compress: ext !== '.html',
      });
    }
  }
}

loadDir(DIST_DIR);

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let asset = cache.get(urlPath);

  if (!asset) {
    const assetsIdx = urlPath.indexOf('/assets/');
    if (assetsIdx >= 0) {
      asset = cache.get(urlPath.slice(assetsIdx));
    }
  }

  if (!asset && (urlPath === '/' || urlPath.endsWith('/') || !path.extname(urlPath))) {
    asset = cache.get('/index.html');
  }

  if (!asset) {
    console.log(`[req] ${req.method} ${urlPath} -> 404 host=${req.headers.host || ''}`);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Not Found: ${urlPath}`);
    return;
  }

  const acceptEnc = String(req.headers['accept-encoding'] || '');
  let body = asset.raw;
  let encoding = '';
  if (asset.compress && acceptEnc.includes('gzip')) {
    body = asset.gzip;
    encoding = 'gzip';
  }

  const headers = {
    'Content-Type': asset.mime,
    'Content-Length': String(body.length),
    'Vary': 'Accept-Encoding',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache, no-store, must-revalidate',
  };
  if (encoding) {
    headers['Content-Encoding'] = encoding;
  }

  console.log(
    `[req] ${req.method} ${urlPath} -> 200 (${encoding || 'raw'}, ${(body.length / 1024).toFixed(1)} kB) host=${req.headers.host || ''}`
  );
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
});

// Listen without an IPv4-only host so Node binds dual-stack [::]:5173 (accepting both IPv4 127.0.0.1 and IPv6 ::1)
server.listen(PORT, () => {
  console.log(
    `[preview-server] Serving ${cache.size} assets from ${DIST_DIR} on dual-stack port ${PORT}`
  );
  for (const [k, v] of cache.entries()) {
    console.log(
      `  ${k}: raw ${(v.raw.length / 1024).toFixed(1)} kB | gzip ${(v.gzip.length / 1024).toFixed(1)} kB`
    );
  }
});
