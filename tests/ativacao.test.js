// Ativação: o código só vale para a conta para a qual foi gerado, e só a chave do criador gera códigos.
// O teste positivo usa a chave do criador se ela for informada em INFINYT_CHAVE_GERADOR (caminho do arquivo).
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const a = require(path.join(process.argv[2], 'src/ativacao.js'));
let falhas = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'ERRO ') + m); if (!c) falhas++; };

const falso = 'INF-' + crypto.randomBytes(64).toString('base64url');
ok(!a.verificar('123456789', falso), 'código inventado é recusado');
ok(!a.verificar('123456789', ''), 'código vazio é recusado');
ok(!a.verificar('123456789', 'INF-abc'), 'código curto é recusado');
ok(!a.verificar('abc', falso), 'ID que não é número é recusado');
const outra = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
let erro = null; try { a.gerar('123456789', outra); } catch (e) { erro = e.message; }
ok(!!erro, 'chave de outra pessoa não gera código válido: ' + erro);

const arq = process.env.INFINYT_CHAVE_GERADOR;
if (arq && fs.existsSync(arq)) {
  const chave = fs.readFileSync(arq, 'utf8');
  const c = a.gerar('987654321', chave);
  ok(a.verificar('987654321', c), 'código gerado pelo criador ativa a conta certa');
  ok(!a.verificar('987654322', c), 'o mesmo código não ativa outra conta');
  ok(a.gerar('987654321', chave) === c, 'o mesmo ID sempre gera o mesmo código');
  ok(a.verificar('987654321', '  ' + c.slice(0, 30) + '\n' + c.slice(30) + ' '), 'aceita o código com espaços ou quebra de linha da conversa');
} else console.log('—    testes com a chave do criador pulados (INFINYT_CHAVE_GERADOR não informada)');
console.log(falhas ? `${falhas} FALHA(S)` : 'TUDO OK'); process.exit(falhas ? 1 : 0);
