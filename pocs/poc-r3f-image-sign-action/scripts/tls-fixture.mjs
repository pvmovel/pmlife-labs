// O servidor https local do verify.php: faz o papel do site de onde a imagem é baixada, com um certificado próprio
// (gerado pelo verify.php com o openssl) para o nome fictício imagens.aurora.example.org. O PHP conecta nele pelo IP
// fixado (127.0.0.1, liberado só na montagem do teste) e pela porta alta. Cada pedido recebido é escrito numa linha
// ("PEDIDO /caminho"), para o teste conferir quantos pedidos chegaram de fato.
//   node scripts/tls-fixture.mjs <pasta com cert.pem, key.pem e logo.png>
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { Buffer } from 'node:buffer';

const dir = process.argv[2];
const logo = readFileSync(join(dir, 'logo.png'));
const server = createServer({ cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) }, (req, res) => {
  console.log(`PEDIDO ${req.url}`);
  const path = new URL(req.url ?? '/', 'https://x').pathname;
  if (path === '/logo.png') {
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': logo.length });
    return res.end(logo);
  }
  if (path === '/redireciona-interno') {
    res.writeHead(302, { location: 'https://intranet.aurora.example.org/logo.png' });
    return res.end();
  }
  if (path === '/redireciona-http') {
    res.writeHead(301, { location: 'http://imagens.aurora.example.org/logo.png' });
    return res.end();
  }
  if (path === '/redireciona-relativo') {
    res.writeHead(302, { location: '/logo.png' });
    return res.end();
  }
  if (path === '/grande') {
    // 8 MB em blocos de 64 KB, sem Content-Length: só o corte durante o download segura.
    res.writeHead(200, { 'content-type': 'image/png' });
    const block = Buffer.alloc(64 * 1024, 0x41);
    let sent = 0;
    const pump = () => {
      while (sent < 8 * 1024 * 1024) {
        sent += block.length;
        if (!res.write(block)) return res.once('drain', pump);
      }
      res.end();
    };
    res.on('error', () => {});
    return pump();
  }
  if (path === '/svg-disfarcado') {
    res.writeHead(200, { 'content-type': 'image/png' });
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('não existe');
});
server.on('clientError', () => {});
server.listen(0, '127.0.0.1', () => console.log(`PRONTO ${server.address().port}`));
