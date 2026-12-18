const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;

// ===== ROTAS =====
const ROTAS = {
  '/': {
    file: path.join(__dirname, 'index.html'),
    type: 'text/html; charset=utf-8',
  },
  '/app': {
    file: path.join(__dirname, 'app.html'),
    type: 'text/html; charset=utf-8',
  },
  '/xscan-app.apk': {
    file: path.join(__dirname, 'xscan-app.apk'),
    type: 'application/vnd.android.package-archive',
    download: 'xscan-app.apk',
  },
};

function negar(res, status, msg) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

// ===== SERVIDOR =====
const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return negar(res, 405, 'Método não permitido');
  }

  // só o caminho, sem query string; sem barra final (exceto "/")
  let caminho = (req.url || '/').split('?')[0];
  if (caminho.length > 1 && caminho.endsWith('/')) caminho = caminho.slice(0, -1);

  const rota = Object.prototype.hasOwnProperty.call(ROTAS, caminho) ? ROTAS[caminho] : null;
  if (!rota) return negar(res, 404, 'Não encontrado');

  fs.stat(rota.file, (err, stat) => {
    if (err || !stat.isFile()) return negar(res, 404, 'Não encontrado');

    const headers = {
      'Content-Type': rota.type,
      'Content-Length': stat.size,
    };
    if (rota.download) {
      headers['Content-Disposition'] = `attachment; filename="${rota.download}"`;
    }

    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();

    const stream = fs.createReadStream(rota.file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });
});

server.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
