'use strict';
// Ativação do Infinyt Drive: um código por pessoa, preso à conta do Telegram dela.
//
// Como funciona:
// - O criador tem uma chave privada (arquivo "gerador-infinyt.key", que NUNCA vai para o repositório).
// - Para ativar, a pessoa manda o número da conta dela (ID do Telegram, mostrado no app) para @ogabriel.ssz
//   no Instagram. O criador gera o código com o gerador que aparece no app dele (Opções > Gerador de códigos).
// - O código é uma assinatura digital (Ed25519) do ID da pessoa. O app confere com a chave pública abaixo,
//   sem internet e sem servidor. Um código só funciona na conta para a qual foi gerado.
// - O mesmo ID sempre gera o mesmo código, então não existe risco de "gastar" códigos.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Chave do criador (códigos gerados no PC dele) e chave do site de ativação (códigos pedidos pelo site).
const CHAVE_PUBLICA = 'yBNXO+c2MZ03RkQB1B9dBBlc41N0f0QFvryF1WW76bg=';
const CHAVE_SITE = 'LZq8y1u+X+Dd3FV1dnkoTJIoqEd2+Pg7NPv5MOx8K90=';
// Site de ativação: troca o código curto (ex.: K7P4-QX2M) pelo código completo, uma vez só.
const SITE_ATIVACAO = 'https://infinyt-drive.ogabrielssz.workers.dev';
const PREFIXO = 'INF-';
const ARQ_GERADOR = 'gerador-infinyt.key';
// Contas cujo código foi cancelado (por exemplo, código vazado). Atualizado a cada versão do app.
const REVOGADOS = new Set([]);

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const chaveDe = (b64) => crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(b64, 'base64')]), format: 'der', type: 'spki' });
const chavePublica = chaveDe(CHAVE_PUBLICA);
const chavesAceitas = [chavePublica, chaveDe(CHAVE_SITE)];

const mensagem = (id) => Buffer.from('infinyt-drive:ativacao:v1:' + String(id).trim());
const limpar = (codigo) => String(codigo || '').replace(/\s+/g, '').replace(/^INF-/i, '');

/** Confere se o código vale para esta conta do Telegram. */
function verificar(id, codigo) {
  id = String(id || '').trim();
  if (!/^\d{1,20}$/.test(id) || REVOGADOS.has(id)) return false;
  let assinatura;
  try { assinatura = Buffer.from(limpar(codigo), 'base64url'); } catch { return false; }
  if (assinatura.length !== 64) return false;
  return chavesAceitas.some((k) => { try { return crypto.verify(null, mensagem(id), k, assinatura); } catch { return false; } });
}

/** Código curto do site (8 letras e números, com ou sem traço). Aceita minúsculas e confunde O/0 e I/L/1. */
function normalizarCurto(c) {
  const s = String(c || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s.slice(0, 4) + '-' + s.slice(4) : null;
}

/** Troca o código curto pelo código completo no site de ativação (precisa de internet uma vez). */
async function trocarCurto(id, curto) {
  const c = normalizarCurto(curto);
  if (!c) throw new Error('Código em formato inválido.');
  let r;
  try {
    r = await fetch(SITE_ATIVACAO + '/api/trocar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: String(id), curto: c }), signal: AbortSignal.timeout(20000) });
  } catch { throw new Error('Não consegui falar com o site de ativação. Confira a internet e tente de novo.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403) throw new Error('Código incorreto para esta conta. Confira se digitou certo e se gerou com o número que aparece aqui.');
  if (!r.ok || !j.codigo) throw new Error('O site de ativação não respondeu direito. Tente de novo em alguns minutos.');
  if (!verificar(id, j.codigo)) throw new Error('O código recebido do site não confere. Tente de novo.');
  return j.codigo;
}

/** Gera o código de uma conta (só funciona com a chave privada do criador). */
function gerar(id, chavePrivadaPem) {
  id = String(id || '').trim();
  if (!/^\d{1,20}$/.test(id)) throw new Error('O ID do Telegram tem só números.');
  const chave = crypto.createPrivateKey(chavePrivadaPem);
  const codigo = PREFIXO + crypto.sign(null, mensagem(id), chave).toString('base64url');
  if (!verificar(id, codigo)) throw new Error('Este arquivo de chave não é o do Infinyt Drive.');
  return codigo;
}

/** Procura a chave do gerador na pasta de dados do app ou ao lado do .exe. Só existe no PC do criador. */
function acharChaveGerador(pastas) {
  for (const p of pastas.filter(Boolean)) {
    const arq = path.join(p, ARQ_GERADOR);
    try { if (fs.existsSync(arq)) return fs.readFileSync(arq, 'utf8'); } catch {}
  }
  return null;
}

module.exports = { verificar, gerar, acharChaveGerador, normalizarCurto, trocarCurto, ARQ_GERADOR, SITE_ATIVACAO };
