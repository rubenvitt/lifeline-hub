// Wegwerf LLH-2804: Testserver mit dauerhafter Anmeldung (Cookie) und Update-Manifest.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [, , dir, paket, sig, plattform] = process.argv;
const log = (o) => fs.appendFileSync(path.join(dir, 'server.log'), JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
const html = `<!doctype html><meta charset=utf-8><title>Testserver</title><body style="font:20px sans-serif;padding:40px">
<h1>Testserver</h1><p id=s></p><script>
let n=localStorage.getItem('einstellung'); const neu=!n; if(neu){n='E'+Math.random().toString(36).slice(2,8);localStorage.setItem('einstellung',n)}
fetch('/stand?ls='+n+'&neu='+neu).then(r=>r.json()).then(j=>{document.getElementById('s').textContent='Anmeldung '+j.sitzung+' · Einstellung '+n+(neu?' (neu)':' (erhalten)')})
</script>`;
https.createServer({ key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) }, (q, r) => {
  const sitzung = /sitzung=(\w+)/.exec(q.headers.cookie ?? '')?.[1]; const u = new URL(q.url, 'https://x');
  if (u.pathname === '/api/shell') { r.setHeader('content-type', 'application/json'); return r.end('{"version":"1.0.0-beta.3","shell_contract":2}'); }
  if (u.pathname === '/stand') { log({ sitzung, ls: u.searchParams.get('ls'), neu: u.searchParams.get('neu') }); r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ sitzung })); }
  if (u.pathname !== '/') { r.statusCode = 404; return r.end(); }
  if (!sitzung) r.setHeader('set-cookie', `sitzung=S${Math.random().toString(36).slice(2, 8)}; Max-Age=2592000; Path=/; Secure; HttpOnly; SameSite=Lax`);
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html);
}).listen(8443);
http.createServer((q, r) => {
  log({ update: q.url });
  if (q.url === '/paket') return fs.createReadStream(paket).pipe(r);
  const aktiv = fs.existsSync(path.join(dir, 'update-an'));
  r.setHeader('content-type', 'application/json');
  r.end(JSON.stringify({ version: aktiv ? '1.0.0-beta.4' : '1.0.0-beta.3', notes: '', pub_date: '2027-01-01T00:00:00Z',
    platforms: { [plattform]: { signature: fs.readFileSync(sig, 'utf8').trim(), url: 'http://127.0.0.1:8099/paket' } } }));
}).listen(8099);
