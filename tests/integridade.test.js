const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), http = require('http');
const SRC = process.argv[2];
const { TelegramStorage } = require(path.join(SRC, 'src/telegram.js'));
const { DriveServer } = require(path.join(SRC, 'src/webdav.js'));
const { IndexStore } = require(path.join(SRC, 'src/index-store.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'integ-'));
let falhas = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'ERRO ') + m); if (!c) falhas++; };

async function testeConferir() {
  const dados = crypto.randomBytes(3 * 1024 * 1024 + 777);
  const arq = path.join(tmp, 'a.bin'); fs.writeFileSync(arq, dados);
  const tg = new TelegramStorage({ apiId: 1, apiHash: '0'.repeat(32), session: '', log: () => {} });
  tg._message = async () => ({}); tg._localizacao = () => ({ dcId: 2, loc: {} }); tg.client.getSender = async () => ({});
  const servidor = (conteudo, modo) => async (req) => {
    if (modo === 'sem') throw Object.assign(new Error('x'), { errorMessage: 'LOCATION_INVALID' });
    const off = Number(req.offset.toString()); const L = 131072; const out = [];
    for (let o = off; o < conteudo.length && out.length < 8; o += L) out.push({ offset: { toString: () => String(o) }, limit: L, hash: crypto.createHash('sha256').update(conteudo.subarray(o, o + L)).digest() });
    return out;
  };
  tg.client.invokeWithSender = servidor(dados);
  ok(await tg.conferirParte(1, null, arq) === 'ok', 'arquivo íntegro -> ok');
  const corrompido = Buffer.from(dados); corrompido[2 * 1024 * 1024 + 5] ^= 1;
  tg.client.invokeWithSender = servidor(corrompido);
  ok(await tg.conferirParte(1, null, arq) === 'diferente', 'um byte trocado no Telegram -> diferente');
  tg.client.invokeWithSender = servidor(dados, 'sem');
  ok(await tg.conferirParte(1, null, arq) === 'indisponivel', 'Telegram sem hashes -> indisponivel (não bloqueia)');
}

async function testePut(modoConf) {
  const index = new IndexStore(path.join(tmp, 'indice.json'));
  const envios = []; let apagados = 0;
  const storage = {
    uploadFile: async (f, name) => { envios.push(name); return { msgId: envios.length }; },
    conferirParte: async () => { const r = modoConf.shift(); return r; },
    deleteMessages: async (ids) => { apagados += ids.length; },
  };
  const srv = new DriveServer({ index, storage, tmpDir: tmp, token: 'tk', log: () => {}, onActivity: () => {}, ganchos: {} });
  await srv.listen(0);
  const corpo = crypto.randomBytes(500000);
  const status = await new Promise((res) => { const r = http.request({ port: srv.port, method: 'PUT', path: '/teste.bin', headers: { Authorization: 'Bearer tk', 'Content-Length': corpo.length } }, (x) => { x.resume(); res(x.statusCode); }); r.end(corpo); });
  srv.server ? srv.server.close() : srv.close && srv.close();
  return { status, node: index.get('/teste.bin'), envios: envios.length, apagados, esperado: crypto.createHash('sha256').update(corpo).digest('hex') };
}

(async () => {
  await testeConferir();
  let r = await testePut(['ok']);
  ok(r.status === 201 && r.node.sha256 === r.esperado && r.node.parts[0].conferido === true && r.envios === 1, `envio normal: status ${r.status}, sha256 certo, parte conferida`);
  r = await testePut(['diferente', 'ok']);
  ok(r.status === 201 && r.envios === 2 && r.apagados === 1 && r.node.parts[0].conferido === true, 'parte chega diferente -> apaga e reenvia, segunda vez ok');
  r = await testePut(['diferente', 'diferente']);
  ok(r.status >= 500 && !r.node && r.apagados === 2, `diferente duas vezes -> envio falha (status ${r.status}) e nada fica no índice`);
  r = await testePut(['indisponivel']);
  ok(r.status === 201 && r.node.parts[0].conferido === false, 'sem hashes do Telegram -> envio segue, marcado como não conferido');
  console.log(falhas ? `${falhas} FALHA(S)` : 'TUDO OK');
  process.exit(falhas ? 1 : 0);
})();
