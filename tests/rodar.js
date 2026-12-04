// Roda todos os testes contra o código deste repositório: npm test
// O teste do Cofre precisa do rclone instalado (ou da variável RCLONE apontando para ele); sem ele, é pulado.
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const raiz = path.resolve(__dirname, '..');
const temRclone = spawnSync(process.env.RCLONE || 'rclone', ['version'], { stdio: 'ignore' }).status === 0;
let falhou = false;
for (const arq of fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort()) {
  if (arq === 'cofre.test.js' && !temRclone) { console.log(`\n— ${arq}: pulado (rclone não encontrado)`); continue; }
  console.log(`\n— ${arq}`);
  const r = spawnSync(process.execPath, [path.join(__dirname, arq), raiz], { stdio: 'inherit' });
  if (r.status !== 0) falhou = true;
}
console.log(falhou ? '\nAlgum teste falhou.' : '\nTodos os testes passaram.');
process.exit(falhou ? 1 : 0);
