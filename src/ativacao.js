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

const CHAVE_PUBLICA = 'yBNXO+c2MZ03RkQB1B9dBBlc41N0f0QFvryF1WW76bg=';
const PREFIXO = 'INF-';
const ARQ_GERADOR = 'gerador-infinyt.key';
// Contas cujo código foi cancelado (por exemplo, código vazado). Atualizado a cada versão do app.
const REVOGADOS = new Set([]);

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const chavePublica = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(CHAVE_PUBLICA, 'base64')]), format: 'der', type: 'spki' });

const mensagem = (id) => Buffer.from('infinyt-drive:ativacao:v1:' + String(id).trim());
const limpar = (codigo) => String(codigo || '').replace(/\s+/g, '').replace(/^INF-/i, '');

/** Confere se o código vale para esta conta do Telegram. */
function verificar(id, codigo) {
  id = String(id || '').trim();
  if (!/^\d{1,20}$/.test(id) || REVOGADOS.has(id)) return false;
  let assinatura;
  try { assinatura = Buffer.from(limpar(codigo), 'base64url'); } catch { return false; }
  if (assinatura.length !== 64) return false;
  try { return crypto.verify(null, mensagem(id), chavePublica, assinatura); } catch { return false; }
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

module.exports = { verificar, gerar, acharChaveGerador, ARQ_GERADOR };
