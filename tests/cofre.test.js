// Teste real: rclone crypt (via variáveis de ambiente, igual ao app) gravando no servidor interno do app.
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), { execFileSync, spawn } = require('child_process');
const SRC = process.argv[2], RCLONE = process.env.RCLONE || 'rclone';
const { DriveServer } = require(path.join(SRC, 'src/webdav.js'));
const { IndexStore } = require(path.join(SRC, 'src/index-store.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cofre-'));
let falhas = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'ERRO ') + m); if (!c) falhas++; };
const guardados = new Map(); // msgId -> bytes "no Telegram"
(async () => {
  const index = new IndexStore(path.join(tmp, 'indice.json'));
  index.mkdir('/Cofre'); index.mkdir('/Fotos');
  const storage = {
    uploadFile: async (f) => { const id = guardados.size + 1; guardados.set(id, fs.readFileSync(f)); return { msgId: id }; },
    conferirParte: async () => 'ok', deleteMessages: async () => {},
    async *readRange(part, ini, fim) { const id = typeof part === 'object' ? part.msgId : part; yield guardados.get(id).subarray(ini, fim + 1); },
  };
  const srv = new DriveServer({ index, storage, tmpDir: tmp, token: 'principal', log: () => {}, onActivity: () => {}, ganchos: {} });
  srv.setTokenCofre('tokencofre');
  await srv.listen(0);
  const obsc = execFileSync(RCLONE, ['obscure', '-'], { input: 'Senha-Do-Cofre-123' }).toString().trim();
  const envBase = { ...process.env, RCLONE_CONFIG: '/dev/null', RCLONE_CONFIG_LOCAL_TYPE: 'webdav', RCLONE_CONFIG_LOCAL_URL: `http://127.0.0.1:${srv.port}/`, RCLONE_CONFIG_LOCAL_VENDOR: 'other', RCLONE_CONFIG_COFRE_TYPE: 'crypt', RCLONE_CONFIG_COFRE_REMOTE: 'local:Cofre' };
  const envCofre = { ...envBase, RCLONE_CONFIG_LOCAL_BEARER_TOKEN: 'tokencofre', RCLONE_CONFIG_COFRE_PASSWORD: obsc };
  const rc = (args, env) => new Promise((res) => { const p = spawn(RCLONE, args, { env }); let stdout = '', stderr = ''; p.stdout.on('data', (d) => stdout += d); p.stderr.on('data', (d) => stderr += d); const t = setTimeout(() => p.kill(), 60000); p.on('close', (status) => { clearTimeout(t); res({ status, stdout, stderr }); }); });
  // 1) grava um documento secreto pelo Cofre
  const origem = path.join(tmp, 'origem'); fs.mkdirSync(origem);
  const segredo = crypto.randomBytes(300000); fs.writeFileSync(path.join(origem, 'Contrato.pdf'), segredo);
  let r = await rc(['copy', origem, 'cofre:Documentos', '--no-update-modtime'], envCofre);
  ok(r.status === 0, 'gravar no Cofre: ' + (r.status === 0 ? 'ok' : r.stderr.slice(0, 300)));
  // 2) no "Telegram" só existe conteúdo cifrado
  const noTelegram = [...guardados.values()][0];
  ok(noTelegram && !noTelegram.includes(segredo.subarray(1000, 1100)) && noTelegram.length > segredo.length, 'no Telegram o arquivo está cifrado (conteúdo não aparece)');
  const nomes = [...index.nodes.values()].map((n) => n.path).join(' ');
  ok(!/Contrato|Documentos/.test(nomes), 'nomes de arquivo e pasta também cifrados no índice: ' + nomes.slice(0, 120));
  // 3) a unidade principal não enxerga nem acessa a pasta Cofre
  r = await rc(['lsf', ':webdav:', '--webdav-url', `http://127.0.0.1:${srv.port}/`, '--webdav-vendor', 'other', '--webdav-bearer-token', 'principal'], process.env);
  ok(r.status === 0 && !/Cofre/i.test(r.stdout) && /Fotos/.test(r.stdout), 'unidade principal lista a raiz sem a pasta Cofre: ' + JSON.stringify(r.stdout.trim()));
  r = await rc(['lsf', ':webdav:Cofre', '--webdav-url', `http://127.0.0.1:${srv.port}/`, '--webdav-vendor', 'other', '--webdav-bearer-token', 'principal'], process.env);
  ok(r.status !== 0 || !r.stdout.trim(), 'unidade principal não consegue abrir /Cofre');
  // 4) lendo de volta pelo Cofre, com a senha certa, sai igual
  const volta = path.join(tmp, 'volta');
  r = await rc(['copy', 'cofre:Documentos', volta], envCofre);
  ok(r.status === 0 && fs.readFileSync(path.join(volta, 'Contrato.pdf')).equals(segredo), 'lido de volta pelo Cofre: idêntico ao original');
  // 5) senha errada não revela nada
  const errada = execFileSync(RCLONE, ['obscure', '-'], { input: 'senha-errada' }).toString().trim();
  r = await rc(['lsf', '-R', 'cofre:'], { ...envBase, RCLONE_CONFIG_LOCAL_BEARER_TOKEN: 'tokencofre', RCLONE_CONFIG_COFRE_PASSWORD: errada });
  ok(!/Contrato|Documentos/.test(r.stdout), 'com senha errada os nomes não aparecem: ' + JSON.stringify(r.stdout.trim().slice(0, 80)));
  await srv.close();
  console.log(falhas ? `${falhas} FALHA(S)` : 'TUDO OK'); process.exit(falhas ? 1 : 0);
})();
