'use strict';
// Teste de velocidade da internet usando os servidores do speed.cloudflare.com (__down e __up),
// medido no processo principal: não depende das regras de tempo do navegador, que bloqueiam a
// medição numa página aberta como arquivo local.
const crypto = require('crypto');

const BASE = 'https://speed.cloudflare.com';
const percentil = (lista, p) => {
  if (!lista.length) return 0;
  const o = [...lista].sort((a, b) => a - b);
  const i = (o.length - 1) * p;
  const a = Math.floor(i), b = Math.ceil(i);
  return o[a] + (o[b] - o[a]) * (i - a);
};

/** Erro com o status HTTP e, se o servidor limitou, quantos segundos esperar (Retry-After). */
function erroHttp(r) {
  const espera = Number(r.headers.get('retry-after')) || 0;
  return Object.assign(new Error(`servidor respondeu ${r.status}`), { status: r.status, espera });
}
const minutos = (seg) => Math.max(1, Math.ceil(seg / 60));

async function comPrazo(ms, fn) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fn(ctrl.signal); } finally { clearTimeout(t); }
}

/** Duração que o próprio servidor informa (Server-Timing: cfReqDur;dur=X), em ms. */
function duracaoServidor(res) {
  const st = res.headers.get('server-timing') || '';
  const m = /cfReq(?:uest)?Dur(?:ation)?;dur=([\d.]+)/.exec(st);
  return m ? Number(m[1]) : 0;
}

async function latencia(signalExterno) {
  return comPrazo(10000, async (signal) => {
    const t0 = performance.now();
    const r = await fetch(`${BASE}/__down?bytes=0`, { cache: 'no-store', signal });
    await r.arrayBuffer();
    if (signalExterno && signalExterno.aborted) throw new Error('cancelado');
    return Math.max(0, performance.now() - t0 - duracaoServidor(r));
  });
}

/** Baixa `bytes` e devolve bits por segundo, contando do primeiro ao último byte recebido. */
async function baixar(bytes) {
  return comPrazo(60000, async (signal) => {
    const r = await fetch(`${BASE}/__down?bytes=${bytes}`, { cache: 'no-store', signal });
    if (!r.ok) throw erroHttp(r);
    const leitor = r.body.getReader();
    let recebido = 0, t0 = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (!t0) t0 = performance.now();
      recebido += value.length;
    }
    const seg = (performance.now() - t0) / 1000;
    return seg > 0 ? (recebido * 8) / seg : 0;
  });
}

/** Envia `bytes` e devolve bits por segundo (descontando a latência medida). */
async function enviar(bytes, ping) {
  const corpo = crypto.randomBytes(bytes); // aleatório: não comprime no caminho
  return comPrazo(60000, async (signal) => {
    const t0 = performance.now();
    const r = await fetch(`${BASE}/__up?bytes=${bytes}`, { method: 'POST', body: corpo, headers: { 'content-type': 'application/octet-stream' }, signal });
    await r.arrayBuffer();
    if (!r.ok) throw erroHttp(r);
    // No upload, a duração informada pelo servidor já inclui o tempo de receber o corpo: é o tempo de
    // transferência. Usa o maior entre ela e o tempo total menos a latência, para nunca superestimar.
    const ms = Math.max(duracaoServidor(r), performance.now() - t0 - ping);
    if (ms < 5) return 0; // medição curta demais para ser confiável
    return (bytes * 8) / (ms / 1000);
  });
}

/**
 * Roda o teste completo. onProgresso recebe { fase, download, upload, latencia } em bits/s e ms.
 * Usa o percentil 90 das medições grandes, como o speed.cloudflare.com.
 */
async function testarInternet(onProgresso = () => {}) {
  const res = { download: 0, upload: 0, latencia: 0 };
  const limitado = (e) => {
    if (e.status !== 429) return false;
    res.aviso = `A Cloudflare limitou os testes da sua conexão${e.espera ? ` por cerca de ${minutos(e.espera)} min` : ' por um tempo'}. Mostrando o que deu para medir.`;
    return true;
  };
  // latência
  const pings = [];
  for (let i = 0; i < 10; i++) { pings.push(await latencia()); res.latencia = percentil(pings, 0.5); onProgresso({ fase: 'latencia', ...res }); }
  // download: pedidos de até 10 MB (os grandes são os primeiros a ser limitados)
  const downs = [];
  try {
    await baixar(1e5);
    for (const [tam, vezes] of [[1e6, 4], [1e7, 4]]) {
      for (let i = 0; i < vezes; i++) { downs.push(await baixar(tam)); res.download = percentil(downs, 0.9); onProgresso({ fase: 'download', ...res }); }
    }
  } catch (e) {
    if (!limitado(e) && !downs.length) throw e;
  }
  // upload: com o tamanho exato em cada pedido; se for limitado, para aqui
  const ups = [];
  if (!res.aviso) {
    try {
      for (const [tam, vezes] of [[1e6, 4], [5e6, 3]]) {
        for (let i = 0; i < vezes; i++) { const v = await enviar(tam, res.latencia); if (v) ups.push(v); res.upload = percentil(ups, 0.9); onProgresso({ fase: 'upload', ...res }); }
      }
    } catch (e) {
      if (!limitado(e) && !ups.length) res.aviso = `Não deu para medir o upload (${e.message}).`;
    }
  }
  if (!downs.length && !ups.length && res.aviso) throw Object.assign(new Error(res.aviso), { aviso: true });
  onProgresso({ fase: 'fim', ...res });
  return res;
}

module.exports = { testarInternet, percentil };
