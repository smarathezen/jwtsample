/**
 * Code disclaimer: The code snippet above is provided as an example to help with your implementation. It may need to be adapted to your environment and configuration. Please review and test it in a safe, non-production environment before deploying.
 *
 * You’re responsible for validating the code, backing up relevant data, and ensuring it meets your security and compliance requirements. Zendesk does not guarantee that example code will work in every environment or support custom code outside the scope of your plan.
 */
/**
 * Minimal static-file host for the frontend. This avoids adding a frontend
 * framework or build step: requests are mapped to files under this directory
 * and served directly. The API is a separate process in backend/app.js.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3001;
const ROOT = __dirname;
// Explicit MIME types let browsers interpret the app's core assets correctly.
// Other file types use application/octet-stream as a safe generic fallback.
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

http.createServer((req, res) => {
  let pathname;
  try {
    // URL parsing also strips the query string; decode encoded path segments
    // before resolving them against the fixed frontend root directory.
    pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }

  // `/` is the homepage. Resolve every other request under ROOT and reject
  // traversal attempts that resolve outside the frontend folder.
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(ROOT, relativePath);
  if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500).end('File not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': CONTENT_TYPES[path.extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  });
// HOST/PORT are configurable for local development and hosting environments.
}).listen(PORT, HOST, () => console.log(`Frontend listening on http://${HOST}:${PORT}`));
