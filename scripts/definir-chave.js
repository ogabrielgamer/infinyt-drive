// Grava a chave do app (api_id e api_hash do Telegram) em src/chave-api.dat, para ir embutida no build.
// Pegue a sua em https://my.telegram.org/apps  (API development tools).
// Uso: node scripts/definir-chave.js <api_id> <api_hash>
// O arquivo gerado está no .gitignore: nunca publique a sua chave.
'use strict';
const { gravarChaveEmbutida, lerChaveEmbutida } = require('../src/chave-api');

const [apiId, apiHash] = process.argv.slice(2);
if (!/^\d+$/.test(apiId || '') || !/^[a-f0-9]{32}$/i.test(apiHash || '')) {
  console.error('Uso: node scripts/definir-chave.js <api_id> <api_hash>\n  api_id: só números; api_hash: 32 caracteres (0-9, a-f).');
  process.exit(1);
}
const arq = gravarChaveEmbutida(apiId, apiHash);
const lida = lerChaveEmbutida();
if (!lida || lida.apiId !== String(apiId)) { console.error('Não consegui conferir a chave gravada.'); process.exit(1); }
console.log('Chave gravada em ' + arq);
