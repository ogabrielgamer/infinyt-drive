// Testa o download em várias conexões com um "Telegram" falso.
const path = require('path');
const crypto = require('crypto');
const { TelegramStorage } = require(path.join(process.argv[2], 'src/telegram.js'));
const CH = 1024 * 1024;
const dados = crypto.randomBytes(37 * CH + 12345);       // "arquivo" de ~37 MB
let usosPorSender = new Map(), extrasCriadas = 0, falharExtra = false, floodUmaVez = false;

function fazSender(nome, extra) {
  return { nome, _extraInfinyt: extra, _dcId: 2, isConnected: () => true, disconnect: async () => {} };
}
async function rodar(desc, conexoes, opts = {}) {
  const tg = new TelegramStorage({ apiId: 1, apiHash: '0'.repeat(32), session: '', log: () => {} });
  tg.previas = null;
  usosPorSender = new Map(); extrasCriadas = 0; falharExtra = !!opts.falharExtra; floodUmaVez = !!opts.flood;
  const principal = fazSender('principal', undefined);
  tg.client.getSender = async () => principal;
  tg.client._createExportedSender = () => fazSender('extra' + (++extrasCriadas), undefined);
  tg.client._connectSender = async (s) => { await new Promise((r) => setTimeout(r, 5)); return s; };
  tg._message = async () => ({});
  tg._localizacao = () => ({ dcId: 2, loc: {} });
  tg.client.invokeWithSender = async (req, sender) => {
    const off = Number(req.offset.toString());
    usosPorSender.set(sender.nome, (usosPorSender.get(sender.nome) || 0) + 1);
    if (falharExtra && sender._extraInfinyt) throw Object.assign(new Error('CONNECTION_NOT_INITED'), { errorMessage: 'CONNECTION_NOT_INITED' });
    if (floodUmaVez && sender._extraInfinyt) { floodUmaVez = false; throw Object.assign(new Error('FLOOD_WAIT_1'), { errorMessage: 'FLOOD_WAIT', seconds: 1 }); }
    await new Promise((r) => setTimeout(r, Math.random() * 8)); // respostas fora de ordem
    return { bytes: dados.subarray(off, off + CH) };
  };
  tg.setConexoes(conexoes);
  const ini = 123, fim = dados.length - 1;
  const partes = [];
  for await (const b of tg.readRange(7, ini, fim)) partes.push(b);
  const lido = Buffer.concat(partes);
  const ok = lido.equals(dados.subarray(ini, fim + 1));
  for (const dc of [...tg._pools.keys()]) tg._fecharPool(dc);
  console.log(`${ok ? 'OK  ' : 'ERRO'} ${desc}: ${lido.length} bytes iguais=${ok}, pedidos por conexão=${JSON.stringify(Object.fromEntries(usosPorSender))}`);
  if (!ok) process.exitCode = 1;
}
(async () => {
  await rodar('1 conexão (como antes)', 1);
  await rodar('4 conexões', 4);
  await rodar('8 conexões', 8);
  await rodar('conexões extras quebradas -> volta para 1', 4, { falharExtra: true });
  await rodar('Telegram pede para ir devagar -> larga as extras', 4, { flood: true });
  process.exit(process.exitCode || 0);
})();
