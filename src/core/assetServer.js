const fs = require('fs');
const http = require('http');
const path = require('path');
const { isPathInsideRoot } = require('./sharedUtils');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.moc3': 'application/octet-stream',
  '.moc': 'application/octet-stream',
  '.skel': 'application/octet-stream',
  '.atlas': 'text/plain; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function startLocalAssetServer(modelsRoot, voicesRoot) {
  return new Promise((resolve, reject) => {
    const absModelsRoot = path.resolve(modelsRoot);
    const absVoicesRoot = path.resolve(voicesRoot);

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let absRoot = '';
        let relPath = '';
        if (reqUrl.pathname.startsWith('/models/')) {
          absRoot = absModelsRoot;
          relPath = decodeURIComponent(reqUrl.pathname.slice('/models/'.length));
        } else if (reqUrl.pathname.startsWith('/voices/')) {
          absRoot = absVoicesRoot;
          relPath = decodeURIComponent(reqUrl.pathname.slice('/voices/'.length));
        } else {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }

        const target = path.resolve(absRoot, relPath);
        if (!isPathInsideRoot(absRoot, target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }

        const ext = path.extname(target).toLowerCase();
        const stream = fs.createReadStream(target);
        stream.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(404);
            res.end('Not Found');
          } else {
            try {
              res.destroy();
            } catch {}
          }
        });

        res.writeHead(200, {
          'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        });
        stream.pipe(res);
      } catch {
        if (!res.headersSent) {
          res.writeHead(500);
          res.end('Server Error');
        }
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port });
    });
  });
}

module.exports = { startLocalAssetServer };
