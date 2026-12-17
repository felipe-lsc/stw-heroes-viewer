const { createReadStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { handleGameData } = require('./game-data.cjs');
const { handleScan } = require('./screenshot-scan.cjs');

const port = Number(process.env.PORT ?? process.env.HOMEBASE_PORT ?? 3000);
const host = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
const files = new Set(['/index.html', '/style.css', '/app.js', '/catalog.js', '/release-dates.js', '/game-reference.js', '/collection-scan.js']);
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp' };

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(request.method === 'HEAD' ? undefined : 'ok');
    return;
  }
  if (await handleScan(request, response, url)) return;
  if (await handleGameData(request, response, url)) return;
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const allowed = files.has(pathname) || /^\/assets\/(?:homebase\.png|(?:cards|game)\/[a-z\d-]+\.(?:png|webp))$/.test(pathname);
  if (!allowed) {
    response.writeHead(404).end('Not found');
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const file = path.join(__dirname, pathname);
  try {
    const info = await stat(file);
    response.writeHead(200, {
      'Content-Type': mime[path.extname(pathname)],
      'Content-Length': info.size,
      'X-Content-Type-Options': 'nosniff'
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. If STW Heroes Viewer is running, open http://127.0.0.1:${port}. To restart, stop the running server and run npm start again.`);
  } else {
    console.error(`STW Heroes Viewer could not start. ${error.message}`);
  }
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log(`STW Heroes Viewer is listening on ${host}:${port}`);
});
