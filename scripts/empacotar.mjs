// Monta a versão para Windows do Infinyt Drive (pasta pronta + .zip), a partir do código deste repositório.
//
// Uso:   npm ci && npm run empacotar
// Antes: grave a chave do app com   node scripts/definir-chave.js <api_id> <api_hash>
//
// O script baixa os componentes oficiais (Electron, rclone e WinFsp) direto do GitHub de cada projeto,
// confere o SHA-256 de cada download e só então monta o pacote. Funciona em Windows, macOS e Linux.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as asar from '@electron/asar';
import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
const VERSAO = pkg.version;
const NOME = 'Infinyt Drive';
const CACHE = path.join(RAIZ, '.cache-downloads');
const SAIDA = path.join(RAIZ, 'dist');

// Componentes oficiais, com o SHA-256 conferido em cada download.
const COMPONENTES = {
  electron: { url: 'https://github.com/electron/electron/releases/download/v45.5.0/electron-v45.5.0-win32-x64.zip', sha256: '20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd' },
  rclone: { url: 'https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-windows-amd64.zip', sha256: '8b4fd2737ade4e70c057ef4a49deb7cffe94b0fb9d7587c189d149823f21a1dc' },
  winfsp: { url: 'https://github.com/winfsp/winfsp/releases/download/v2.2/winfsp-2.2.26323.msi', sha256: '36ce01f9eedbbe6842b7fb4bedc79d7d4f71983e8aceb6877b46a07b331c7e19' },
  rcloneLicenca: { url: 'https://raw.githubusercontent.com/rclone/rclone/v1.76.0/COPYING', sha256: '8cd2e9e750b90a04b7d82dbbca3930c696ae0309d7c10464f90a44f45754cd04' },
  winfspLicenca: { url: 'https://raw.githubusercontent.com/winfsp/winfsp/v2.2/License.txt', sha256: '68ae2fa9d8e6110ebdc9a236beecf118e279f8a26530daf09c9e682c231f7879' },
};

const passo = (m) => console.log('• ' + m);
const sha256 = (arq) => crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex');

async function baixar(nome) {
  const { url, sha256: esperado } = COMPONENTES[nome];
  const destino = path.join(CACHE, path.basename(new URL(url).pathname));
  if (fs.existsSync(destino) && sha256(destino) === esperado) return destino;
  passo(`baixando ${path.basename(destino)}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download falhou (${r.status}): ${url}`);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
  const obtido = sha256(destino);
  if (obtido !== esperado) { fs.rmSync(destino); throw new Error(`SHA-256 diferente em ${url}\n  esperado ${esperado}\n  obtido   ${obtido}`); }
  return destino;
}

function extrairZip(zip, destino) {
  fs.mkdirSync(destino, { recursive: true });
  if (process.platform === 'win32') execFileSync('tar', ['-xf', zip, '-C', destino]); // tar do Windows 10+ abre .zip
  else execFileSync('unzip', ['-q', '-o', zip, '-d', destino]);
}

function limparDocs(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { limparDocs(f); if (!fs.readdirSync(f).length) fs.rmdirSync(f); }
    else if (/^(readme|changelog|history)(\.|$)/i.test(e.name) || /\.d\.ts$/.test(e.name) || e.name === '.DS_Store') fs.rmSync(f);
  }
}

function copiar(de, para) { fs.cpSync(de, para, { recursive: true }); }

function editarExe(exe, icone) {
  const pe = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = PELibrary.NtExecutableResource.from(pe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icone));
  for (const g of ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((i) => i.data));
  }
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const lang = vi.getAllLanguagesForStringValues()[0];
  const [a, b, c] = VERSAO.split('.').map(Number);
  vi.setStringValues(lang, {
    CompanyName: 'Gabriel Souza (@ogabriel.ssz)', FileDescription: NOME, InternalName: NOME, ProductName: NOME,
    OriginalFilename: `${NOME}.exe`, LegalCopyright: 'Licença MIT - veja LICENSE.txt', FileVersion: VERSAO, ProductVersion: `${VERSAO}.0`,
  });
  vi.setFileVersion(a, b, c, 0, lang.lang);
  vi.setProductVersion(a, b, c, 0, lang.lang);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(pe);
  fs.writeFileSync(exe, Buffer.from(pe.generate()));
}

async function main() {
  if (!fs.existsSync(path.join(RAIZ, 'src', 'chave-api.dat'))) {
    throw new Error('Falta a chave do app. Rode antes: node scripts/definir-chave.js <api_id> <api_hash>  (pegue em https://my.telegram.org/apps)');
  }

  const [zElectron, zRclone, msi, licWinfsp, licRclone] = [await baixar('electron'), await baixar('rclone'), await baixar('winfsp'), await baixar('winfspLicenca'), await baixar('rcloneLicenca')];

  const pasta = path.join(SAIDA, NOME);
  const tmp = path.join(SAIDA, '.tmp');
  fs.rmSync(SAIDA, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  passo('montando o Electron');
  extrairZip(zElectron, pasta);
  fs.renameSync(path.join(pasta, 'electron.exe'), path.join(pasta, `${NOME}.exe`));
  fs.renameSync(path.join(pasta, 'LICENSE'), path.join(pasta, 'LICENSE.electron.txt'));
  fs.rmSync(path.join(pasta, 'version'), { force: true });
  fs.rmSync(path.join(pasta, 'resources', 'default_app.asar'), { force: true });
  fs.copyFileSync(path.join(RAIZ, 'LICENSE.txt'), path.join(pasta, 'LICENSE.txt'));

  passo('empacotando o app (app.asar)');
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  for (const item of ['main.js', 'preload.js', 'package.json', 'package-lock.json', 'LICENSE.txt', 'assets', 'renderer', 'src']) copiar(path.join(RAIZ, item), path.join(app, item));
  // Só as dependências do app: as ferramentas de build (devDependencies) ficam de fora.
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: app, stdio: 'inherit', shell: process.platform === 'win32' });
  fs.rmSync(path.join(app, 'node_modules', '.bin'), { recursive: true, force: true }); // atalhos de linha de comando não vão no app
  fs.rmSync(path.join(app, 'node_modules', '.package-lock.json'), { force: true });
  fs.rmSync(path.join(app, 'package-lock.json'), { force: true });
  limparDocs(path.join(app, 'node_modules')); // leia-mes e tipos do TypeScript não servem para nada no app
  await asar.createPackageWithOptions(app, path.join(pasta, 'resources', 'app.asar'), { unpackDir: '{node_modules/bufferutil,node_modules/utf-8-validate}' });

  passo('adicionando rclone e WinFsp');
  const vendor = path.join(pasta, 'resources', 'vendor');
  fs.mkdirSync(vendor, { recursive: true });
  const rc = path.join(tmp, 'rclone');
  extrairZip(zRclone, rc);
  const exeRclone = fs.readdirSync(rc).map((d) => path.join(rc, d, 'rclone.exe')).find((f) => fs.existsSync(f));
  fs.copyFileSync(exeRclone, path.join(vendor, 'rclone.exe'));
  fs.copyFileSync(msi, path.join(vendor, 'winfsp.msi'));
  fs.copyFileSync(licWinfsp, path.join(vendor, 'LICENSE-winfsp.txt'));
  fs.copyFileSync(licRclone, path.join(vendor, 'LICENSE-rclone.txt'));

  passo('aplicando ícone e versão no .exe');
  editarExe(path.join(pasta, `${NOME}.exe`), path.join(RAIZ, 'assets', 'icon.ico'));

  fs.rmSync(tmp, { recursive: true, force: true });

  passo('gerando o .zip');
  const zip = path.join(SAIDA, `${NOME} ${VERSAO}.zip`);
  if (process.platform === 'win32') execFileSync('tar', ['-a', '-c', '-f', zip, NOME], { cwd: SAIDA });
  else execFileSync('zip', ['-q', '-r', '-X', zip, NOME], { cwd: SAIDA });
  const hash = sha256(zip);
  fs.writeFileSync(zip + '.sha256', `${hash}  ${path.basename(zip)}\n`);
  console.log(`\nPronto: ${zip}\nSHA-256: ${hash}`);
}

main().catch((e) => { console.error('\nErro: ' + e.message); process.exit(1); });
