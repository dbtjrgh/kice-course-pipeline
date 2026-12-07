// 공개본용으로 새로 씀
// 미리보기 정적 서버 — node 내장 http 만 씀. runtime/ 와 samples/ 를 http://localhost:5180 에 띄운다.
//   쓰는 법: node runtime/serve.mjs [--port=5180]
//   주소: /?course=<차시ID>&page=<쪽 번호>  (예 /?course=DEMO-KO-001&page=1)
//   /samples/...  = samples 폴더 그대로 (course.json 등)
//   /sound/<이름>.wav?sec=<초>  = 소리 파일이 저장소에 없으므로, 그 길이만큼의 무음 WAV 를 그 자리에서 만들어 준다
//     (화면은 진짜 <audio> 로 틀어서 「재생 중」 상태·끝남 사건이 실제와 같은 길로 난다)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SAMPLES = path.join(ROOT, 'samples');
const portArg = process.argv.find((a) => a.startsWith('--port='));
const PORT = Number(portArg ? portArg.slice(7) : process.env.PORT || 5180);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

/** 무음 WAV(8kHz·8bit·홑소리) — sec 초 */
function silentWav(sec) {
  const rate = 8000;
  const n = Math.max(1, Math.round(Math.min(Math.max(sec, 0.2), 30) * rate));
  const buf = Buffer.alloc(44 + n, 128);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34);
  buf.write('data', 36); buf.writeUInt32LE(n, 40);
  return buf;
}

/** base 안의 파일만 (../ 로 밖에 나가지 않게) */
function inside(base, rel) {
  const p = path.resolve(base, '.' + path.sep + rel);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(u.pathname);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (rel.startsWith('/sound/')) {
    const body = silentWav(Number(u.searchParams.get('sec') || 1));
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': body.length, 'cache-control': 'no-store' });
    return res.end(body);
  }
  let file;
  if (rel === '/' || rel === '/index.html') file = path.join(HERE, 'index.html');
  else if (rel.startsWith('/samples/')) file = inside(SAMPLES, rel.slice('/samples/'.length));
  else file = inside(HERE, rel.slice(1));
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('없음'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
server.on('error', (e) => { console.error(`서버를 못 켬: ${e.message}`); process.exit(2); });
server.listen(PORT, '127.0.0.1', () => console.log(`미리보기: http://localhost:${PORT}/?course=DEMO-KO-001&page=1`));
