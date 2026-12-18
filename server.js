const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const TRUST_PROXY = process.env.TRUST_PROXY === '1'; // use 1 se estiver atrás de nginx/cloudflare

// ===== ROTAS PERMITIDAS (só essas existem) =====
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

// ===== LIMITE DE REQUISIÇÕES =====
const JANELA_MS = 10_000;   // janela de 10s
const MAX_REQ = 30;         // máximo de requisições por IP na janela
const BLOQUEIO_MS = 60_000; // bloqueio de 60s quando estourar

const ips = new Map(); // ip -> { count, inicio, bloqueadoAte }

function getIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'desconhecido';
}

function limitado(ip) {
  const agora = Date.now();
  let r = ips.get(ip);

  if (!r) {
    ips.set(ip, { count: 1, inicio: agora, bloqueadoAte: 0 });
    return false;
  }
  if (agora < r.bloqueadoAte) return true;

  if (agora - r.inicio > JANELA_MS) {
    r.count = 1;
    r.inicio = agora;
    return false;
  }

  r.count++;
  if (r.count > MAX_REQ) {
    r.bloqueadoAte = agora + BLOQUEIO_MS;
    return true;
  }
  return false;
}

// limpa IPs antigos da memória
setInterval(() => {
  const agora = Date.now();
  for (const [ip, r] of ips) {
    if (agora > r.bloqueadoAte && agora - r.inicio > JANELA_MS) ips.delete(ip);
  }
}, 60_000).unref();

// ===== SERVIDOR =====
function negar(res, status, msg) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

const server = http.createServer((req, res) => {
  const ip = getIp(req);

  if (limitado(ip)) {
    res.setHeader('Retry-After', '60');
    return negar(res, 429, 'Muitas requisições. Tente mais tarde.');
  }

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
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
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

// proteção contra conexões lentas/penduradas
server.headersTimeout = 10_000;
server.requestTimeout = 60_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 50;

server.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
