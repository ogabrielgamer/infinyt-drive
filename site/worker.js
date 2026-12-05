// Infinyt Drive — site de ativação (Cloudflare Worker, plano grátis).
// A página (site/pagina.html) vem do GitHub; nela não há segredo.
// Precisa de um KV ligado com o nome DADOS. Não tem segredo no código: na primeira vez,
// POST /api/iniciar cria a chave do site DENTRO do Cloudflare e devolve só a chave pública e o caminho secreto.
//   GET  /g/<slug>          página que gera o código curto (ex.: K7P4-QX2M)
//   POST /g/<slug>/gerar    {id}          -> {curto}
//   POST /api/trocar        {id, curto}   -> {codigo}  (o app troca o código curto pelo completo, uma vez)
const CDN = 'https://raw.githubusercontent.com/ogabrielgamer/infinyt-drive/main/site/';
const PAGINA_URL = CDN + 'pagina.html'; // gerador (caminho secreto)
const INICIO_URL = CDN + 'inicio.html'; // página pública do app
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const enc = new TextEncoder();
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const paraB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const b64url = (bytes) => paraB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
const idValido = (id) => typeof id === 'string' && /^\d{5,20}$/.test(id);
let cache = null;
async function config(env) { if (!cache) cache = await env.DADOS.get('config', 'json'); return cache; }

async function iniciar(env) {
  if (await config(env)) return json({ erro: 'Já iniciado.' }, 409);
  const par = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const c = {
    chave: paraB64(await crypto.subtle.exportKey('pkcs8', par.privateKey)),
    publica: paraB64(await crypto.subtle.exportKey('raw', par.publicKey)),
    segredo: paraB64(crypto.getRandomValues(new Uint8Array(32))),
    slug: b64url(crypto.getRandomValues(new Uint8Array(9))),
  };
  await env.DADOS.put('config', JSON.stringify(c));
  cache = c;
  return json({ publica: c.publica, slug: c.slug });
}

async function codigoCurto(c, id) {
  const k = await crypto.subtle.importKey('raw', b64(c.segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('infinyt-drive:curto:v1:' + id)));
  let bits = 0n;
  for (let i = 0; i < 5; i++) bits = (bits << 8n) | BigInt(mac[i]);
  let s = '';
  for (let i = 0; i < 8; i++) { s = ALFABETO[Number(bits & 31n)] + s; bits >>= 5n; }
  return s.slice(0, 4) + '-' + s.slice(4);
}
function normalizarCurto(x) {
  const s = String(x || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s.slice(0, 4) + '-' + s.slice(4) : null;
}
async function codigoCompleto(c, id) {
  const k = await crypto.subtle.importKey('pkcs8', b64(c.chave), { name: 'Ed25519' }, false, ['sign']);
  return 'INF-' + b64url(await crypto.subtle.sign({ name: 'Ed25519' }, k, enc.encode('infinyt-drive:ativacao:v1:' + id)));
}
async function corpo(r) { try { return await r.json(); } catch { return {}; } }
async function servir(url, extra = {}) {
  const p = await fetch(url, { cf: { cacheTtl: 600, cacheEverything: true } });
  if (!p.ok) return new Response('Tente de novo em alguns segundos.', { status: 502 });
  return new Response(await p.text(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...extra } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/api/iniciar') return iniciar(env);
    if (url.pathname === '/api/muse') { let n = await env.DADOS.get('muse:restantes'); n = n === null ? 29 : +n; if (request.method === 'POST') { const ip = request.headers.get('cf-connecting-ip') || 'x'; const k = 'muse:ip:' + b64url(await crypto.subtle.digest('SHA-256', enc.encode('muse:' + ip))); if (n > 0 && !(await env.DADOS.get(k))) { n = n - 1; await env.DADOS.put('muse:restantes', String(n)); await env.DADOS.put(k, '1', { expirationTtl: 2592000 }); } } return json({ restantes: n }); }
    if (request.method === 'GET' && url.pathname === '/') return servir(INICIO_URL);
    const c = await config(env);
    if (!c) return new Response('Infinyt Drive: site ainda não iniciado.', { status: 503 });
    const base = '/g/' + c.slug;
    if (request.method === 'GET' && (url.pathname === base || url.pathname === base + '/')) {
      return servir(PAGINA_URL, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
    }
    if (request.method === 'POST' && url.pathname === base + '/gerar') {
      const { id } = await corpo(request);
      if (!idValido(id)) return json({ erro: 'Digite o número inteiro que aparece no app, só os números.' }, 400);
      return json({ curto: await codigoCurto(c, id) });
    }
    if (request.method === 'POST' && url.pathname === '/api/trocar') {
      const { id, curto } = await corpo(request);
      const n = normalizarCurto(curto);
      if (!idValido(id) || !n || n !== (await codigoCurto(c, id))) return json({ erro: 'Código incorreto para esta conta.' }, 403);
      return json({ codigo: await codigoCompleto(c, id) });
    }
    return Response.redirect(url.origin + '/', 302);
  },
};
