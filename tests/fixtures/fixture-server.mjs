import http from 'node:http';

// Tiny silent MP3 frame (MPEG1 Layer 3, 128kbps, 44.1kHz, 417 bytes).
function makeMp3Frame() {
  const buf = Buffer.alloc(417, 0);
  buf[0] = 0xff;
  buf[1] = 0xfb;
  buf[2] = 0x90;
  buf[3] = 0x00;
  return buf;
}

const MP3_FRAME = makeMp3Frame();

function encodeIcyMeta(title) {
  const raw = title ? `StreamTitle='${title}';` : '';
  const len = raw.length;
  const blocks = Math.ceil(len / 16);
  const meta = Buffer.alloc(1 + blocks * 16, 0);
  meta[0] = blocks;
  if (len > 0) meta.write(raw, 1, 'utf8');
  return meta;
}

/**
 * Starts a loopback-only HTTP fixture server for deterministic audio/ICY/redirect tests.
 * Endpoints:
 *   /direct.mp3         - streams silent MP3 frames
 *   /redirect.mp3       - 302 redirect to /direct.mp3
 *   /station.pls        - PLS playlist pointing to /direct.mp3
 *   /icy.mp3?title=...  - MP3 with icy-metaint=1024; rotates title if title2 provided
 *   /icy-empty.mp3      - MP3 with icy-metaint=1024 and only empty meta blocks (bounded check)
 *   /icy-no-header.mp3  - MP3 without icy-metaint header
 *   /icy-hung.mp3       - accepts connection and never responds (timeout check)
 *   /icy-single.mp3     - returns 429/503 if Icy-MetaData header is sent (single-connection station)
 *   /slow.mp3?ms=500    - delays headers by ms
 *   /not-found.mp3      - 404
 *   /html               - 200 text/html (trap check)
 */
export async function startFixtureServer() {
  const stats = {
    requests: [],
    bytesSent: 0,
    activeConnections: 0,
    reset() {
      this.requests = [];
      this.bytesSent = 0;
    },
  };

  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;
    const isIcy = Boolean(req.headers['icy-metadata']);
    const entry = {
      path,
      search: url.search,
      method: req.method,
      isIcy,
      startedAt: Date.now(),
      closedAt: null,
      bytes: 0,
    };
    stats.requests.push(entry);
    stats.activeConnections += 1;

    const origWrite = res.write.bind(res);
    res.write = (chunk, ...rest) => {
      const len = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      entry.bytes += len;
      stats.bytesSent += len;
      return origWrite(chunk, ...rest);
    };

    let interval = null;
    let delayTimer = null;
    const cleanup = () => {
      if (interval) { clearInterval(interval); interval = null; }
      if (delayTimer) { clearTimeout(delayTimer); delayTimer = null; }
      if (entry.closedAt === null) {
        entry.closedAt = Date.now();
        stats.activeConnections = Math.max(0, stats.activeConnections - 1);
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);

    if (path === '/html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body>Not audio</body></html>');
      return;
    }

    if (path === '/not-found.mp3') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }

    if (path === '/redirect.mp3') {
      res.writeHead(302, { Location: `http://127.0.0.1:${server.address().port}/direct.mp3` });
      res.end();
      return;
    }

    if (path === '/station.pls') {
      const port = server.address().port;
      res.writeHead(200, { 'Content-Type': 'audio/x-scpls' });
      res.end(`[playlist]\nNumberOfEntries=1\nFile1=http://127.0.0.1:${port}/direct.mp3\nTitle1=Fixture PLS\n`);
      return;
    }

    if (path === '/icy-single.mp3' && isIcy) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Max clients reached');
      return;
    }

    if (path === '/icy-hung.mp3') {
      // Intentionally hang until client aborts.
      return;
    }

    if (path === '/icy-empty.mp3') {
      const metaint = 1024;
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'icy-metaint': String(metaint) });
      const chunk = Buffer.alloc(metaint, 0xaa);
      const send = () => {
        if (res.writableEnded || res.destroyed) return;
        res.write(chunk);
        res.write(encodeIcyMeta(''));
      };
      send();
      interval = setInterval(send, 20);
      return;
    }

    if (path === '/icy.mp3') {
      const metaint = 1024;
      const title1 = url.searchParams.get('title') || 'Fixture Artist - First Song';
      const title2 = url.searchParams.get('title2') || title1;
      const rotateAfter = Number(url.searchParams.get('rotateAfter') || '2');
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'icy-metaint': String(metaint) });
      const audioChunk = Buffer.alloc(metaint, 0x55);
      let count = 0;
      const send = () => {
        if (res.writableEnded || res.destroyed) return;
        count += 1;
        res.write(audioChunk);
        res.write(encodeIcyMeta(count >= rotateAfter ? title2 : title1));
      };
      send();
      interval = setInterval(send, 50);
      return;
    }

    if (path === '/slow.mp3') {
      const ms = Number(url.searchParams.get('ms') || '300');
      delayTimer = setTimeout(() => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.write(MP3_FRAME);
      }, ms);
      return;
    }

    // Default: /direct.mp3, /icy-no-header.mp3, /icy-single.mp3 (audio path)
    res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
    const sendFrame = () => {
      if (res.writableEnded || res.destroyed) return;
      res.write(MP3_FRAME);
    };
    sendFrame();
    interval = setInterval(sendFrame, 25);
  });

  server.on('connection', (sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    stats,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
