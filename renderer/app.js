// Interface do Infinyt Drive (sem Node: só window.api via preload)
const $ = (id) => document.getElementById(id);
const api = window.api;
let estado = null;
let telaAtual = 'unidade';
let aba = 'qr';
let qrPedido = false;

const fmt = (b) => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return (b / 1024 ** i).toFixed(i ? 1 : 0).replace('.', ',') + ' ' + u[i];
};

// ---------- velocidade das transferências (medida aqui, a partir do quanto cada uma avança) ----------
const medidas = new Map(); // chave -> { done, t, taxa }
let maiorHoje = 0;
const mbps = (bps) => (bps * 8 / 1e6);
const fmtTaxa = (bps) => bps >= 1024 * 1024 ? `${(bps / 1024 / 1024).toFixed(1).replace('.', ',')} MB/s` : `${Math.round(bps / 1024)} KB/s`;
const fmtMbps = (bps) => { const v = mbps(bps); return v >= 100 ? `${Math.round(v)} Mbps` : `${v.toFixed(1).replace('.', ',')} Mbps`; };
const fmtTempo = (seg) => !isFinite(seg) || seg <= 0 ? '' : seg < 60 ? 'menos de 1 min' : seg < 3600 ? `${Math.round(seg / 60)} min` : `${Math.floor(seg / 3600)} h ${Math.round((seg % 3600) / 60)} min`;
function medir(atividade) {
  const agora = performance.now();
  const vistos = new Set();
  let up = 0, down = 0;
  for (const a of atividade) {
    const k = `${a.type}|${a.name}`;
    vistos.add(k);
    const m = medidas.get(k);
    if (!m) { medidas.set(k, { done: a.done, t: agora, taxa: 0 }); a.taxa = 0; continue; }
    const dt = (agora - m.t) / 1000;
    if (dt >= 0.4) {
      const inst = Math.max(0, (a.done - m.done) / dt);
      m.taxa = m.taxa ? m.taxa * 0.6 + inst * 0.4 : inst; // média móvel: número estável, sem pular
      m.done = a.done; m.t = agora;
    }
    a.taxa = m.taxa;
    if (a.type === 'recebendo') down += m.taxa; else up += m.taxa;
  }
  for (const k of [...medidas.keys()]) if (!vistos.has(k)) medidas.delete(k);
  maiorHoje = Math.max(maiorHoje, up, down);
  return { up, down };
}

function toast(msg, erro) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('oculto'), erro ? 7000 : 3500);
}

async function chamar(botao, fn, ...args) {
  if (botao) botao.disabled = true;
  const erroEl = botao && botao.closest('.cartao') ? botao.closest('.cartao').querySelector('.erro-inline') : null;
  if (erroEl) erroEl.classList.add('oculto');
  try {
    const r = await api[fn](...args);
    if (!r.ok) { toast(r.error, true); if (erroEl) { erroEl.textContent = r.error; erroEl.classList.remove('oculto'); } return null; }
    return r.data === undefined ? true : r.data;
  } finally { if (botao) botao.disabled = false; }
}

function mostrar(id) {
  for (const s of document.querySelectorAll('.tela')) s.classList.toggle('oculto', s.id !== id);
}

function render(s) {
  estado = s;
  const conectado = s.status === 'conectado' || s.status === 'montado';
  const ativo = !!(s.ativacao && s.ativacao.ativo);
  const logado = conectado && ativo;
  document.querySelector('nav').classList.toggle('oculto', !logado);
  $('usuario').innerHTML = s.user ? `Conectado como<br><b></b>` : '';
  if (s.user) $('usuario').querySelector('b').textContent = s.user.name || s.user.phone;

  $('semChave').classList.toggle('oculto', !!s.hasApi);
  $('cartaoGerador').classList.toggle('oculto', !(s.ativacao && s.ativacao.gerador));
  if (conectado && !ativo) {
    mostrar('telaAtivar');
    $('ativId').textContent = s.ativacao.id || '—';
  } else if (!logado) {
    mostrar('telaLogin');
    const reconectando = s.status === 'reconectando';
    $('passoReconectando').classList.toggle('oculto', !reconectando);
    $('dicaReconectando').textContent = s.semRede ? 'Sem internet ou o Telegram não respondeu. Tentando de novo sozinho... (o login continua salvo)' : 'Usando o login salvo. Não precisa escanear de novo.';
    const inicio = s.status === 'desconectado' || s.status === 'aguardando-qr';
    $('abas').classList.toggle('oculto', !inicio);
    $('passoQr').classList.toggle('oculto', !(inicio && aba === 'qr'));
    $('passoTel').classList.toggle('oculto', !(inicio && aba === 'tel'));
    $('passoCod').classList.toggle('oculto', s.status !== 'aguardando-codigo');
    $('passoSenha').classList.toggle('oculto', s.status !== 'aguardando-senha');
    document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativo', x.dataset.aba === aba));
    if (s.qr) { $('qrImg').src = s.qr.dataUrl; $('qrCarregando').classList.add('oculto'); }
    else { $('qrImg').removeAttribute('src'); $('qrCarregando').classList.remove('oculto'); }
    // QR Code começa sozinho, sem clicar em nada
    if (s.hasApi && aba === 'qr' && s.status === 'desconectado' && !qrPedido) { qrPedido = true; api.qrIniciar(); }
    if (s.status === 'aguardando-qr') qrPedido = true;
  } else {
    qrPedido = false;
    mostrar({ unidade: 'telaUnidade', velocidade: 'telaVelocidade', sync: 'telaSync', opcoes: 'telaOpcoes', registro: 'telaRegistro' }[telaAtual]);
    renderSync(s.sync);
  }

  // painel da unidade
  const m = s.mounted;
  $('disco').classList.toggle('montado', !!m);
  $('disco').classList.toggle('transferindo', !!(m && s.activity.length));
  $('discoLetra').textContent = `${m ? m.letter : ($('letra').value || s.letter || 'T')}:`;
  $('discoTitulo').textContent = 'Infinyt Drive';
  $('discoSub').textContent = m ? 'Montada. Abra pelo Explorador de Arquivos como qualquer disco.' : (logado ? 'Pronta para montar.' : 'Desconectada.');
  $('discoUso').textContent = `${fmt(s.stats.bytes)} guardados no seu Telegram. Espaço ilimitado.` + (s.stats.files ? ` ${s.stats.conferidos.toLocaleString('pt-BR')} de ${s.stats.files.toLocaleString('pt-BR')} arquivos conferidos.` : '');
  renderCofre(s.cofre || {}, !!m);
  $('btMontar').classList.toggle('oculto', !!m);
  $('btAbrir').classList.toggle('oculto', !m);
  $('btDesmontar').classList.toggle('oculto', !m);
  $('letra').disabled = !!m;
  const sel = $('letra');
  const letras = [...new Set([...(m ? [m.letter] : []), ...s.freeLetters])].sort();
  const atual = m ? m.letter : (sel.value || s.letter);
  if (sel.dataset.l !== letras.join()) {
    sel.innerHTML = letras.map((L) => `<option value="${L}">${L}:</option>`).join('');
    sel.dataset.l = letras.join();
  }
  sel.value = letras.includes(atual) ? atual : (letras.includes(s.letter) ? s.letter : letras[letras.length - 1] || '');
  $('nArq').textContent = s.stats.files.toLocaleString('pt-BR');
  $('nPastas').textContent = s.stats.dirs.toLocaleString('pt-BR');
  $('nUso').textContent = fmt(s.stats.bytes);
  $('nModo').textContent = m ? (m.mode === 'rclone' ? 'Completo' : 'Nativo') : '—';
  $('avisoWinfsp').classList.toggle('oculto', s.winfsp);
  if (s.channel) $('nomeCanal').textContent = s.channel.title;
  const mi = s.miniaturas;
  $('infoMiniaturas').textContent = !mi || !mi.ligado ? 'Desligado.' : !s.mounted ? 'Começa quando a unidade estiver montada.'
    : mi.total ? `${mi.feitos.toLocaleString('pt-BR')} de ${mi.total.toLocaleString('pt-BR')} prontos${mi.rodando ? ' — preparando...' : mi.feitos >= mi.total ? ' ✓' : ''}` : (mi.ativo ? 'Começando...' : '');
  $('infoPrevias').textContent = s.previas ? `Em uso: ${fmt(s.previas.bytes)} (${s.previas.arquivos.toLocaleString('pt-BR')} prévias)` : '';

  const ritmo = medir(s.activity);
  const partes = [];
  if (ritmo.up > 0) partes.push(`enviando a ${fmtTaxa(ritmo.up)}`);
  if (ritmo.down > 0) partes.push(`baixando a ${fmtTaxa(ritmo.down)}`);
  $('ritmo').textContent = partes.length ? partes.join(', ').replace(/^./, (c) => c.toUpperCase()) : '';
  $('tUp').textContent = ritmo.up > 0 ? fmtMbps(ritmo.up) : '—';
  $('tDown').textContent = ritmo.down > 0 ? fmtMbps(ritmo.down) : '—';
  $('tMax').textContent = maiorHoje > 0 ? fmtMbps(maiorHoje) : '—';
  const at = $('atividade');
  if (!s.activity.length) {
    at.innerHTML = '<p class="vazio"></p>';
    at.firstChild.textContent = m ? `Nada sendo transferido agora. Arraste arquivos para a unidade ${m.letter}: e eles vão para o seu Telegram.` : 'Monte a unidade para enviar e baixar arquivos.';
  } else {
    at.innerHTML = '';
    const TIPOS = { enviando: 'Enviando', recebendo: 'Baixando' };
    for (const a of s.activity) {
      const pct = a.total ? Math.min(100, (a.done / a.total) * 100) : 0;
      const el = document.createElement('div');
      el.className = 'item ' + (a.type || '');
      el.innerHTML = '<span class="tipo"></span><span class="nome"></span><span class="qtd"></span><div class="barra"><i></i></div>';
      el.children[0].textContent = TIPOS[a.type] || a.type;
      el.children[1].textContent = a.name;
      el.children[1].title = a.name;
      const resto = a.total && a.taxa > 0 ? fmtTempo((a.total - a.done) / a.taxa) : '';
      el.children[2].textContent = (a.total ? `${fmt(a.done)} de ${fmt(a.total)}` : fmt(a.done)) + (a.taxa > 0 ? `, ${fmtTaxa(a.taxa)}` : '') + (resto ? `, faltam ${resto}` : '');
      el.querySelector('.barra i').style.width = `${pct.toFixed(1)}%`; // via CSSOM: a CSP bloqueia style="" no HTML
      at.appendChild(el);
    }
  }
  const log = $('log');
  const fim = log.scrollTop + log.clientHeight >= log.scrollHeight - 10;
  log.textContent = s.log.join('\n');
  if (fim) log.scrollTop = log.scrollHeight;
}

// ---------- eventos ----------
document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', async () => {
  document.querySelectorAll('.nav').forEach((x) => x.classList.toggle('ativo', x === b));
  telaAtual = b.dataset.tela;
  if (telaAtual === 'opcoes') carregarOpcoes();
  if (telaAtual === 'sync' && !conversas) carregarConversas();
  if (estado) render(estado);
}));

function normalizaTelefone(p) {
  let s = String(p || '').trim();
  const temMais = s.startsWith('+') || s.startsWith('00');
  let d = s.replace(/[^0-9]/g, '');
  if (s.startsWith('00')) d = d.slice(2);
  if (!temMais) { d = d.replace(/^0+/, ''); if (d.length === 10 || d.length === 11) d = '55' + d; }
  // Brasil: tira o 0 antes do DDD (+55 0 92 ...) e confere o formato
  if (d.startsWith('55')) {
    d = '55' + d.slice(2).replace(/^0+/, '');
    const resto = d.slice(2);
    if (resto.length !== 10 && resto.length !== 11) return null;
  }
  if (d.length < 8) return null;
  return '+' + d;
}

const previa = () => { const v = $('tel').value.trim(); const n = normalizaTelefone(v); $('telPrevia').textContent = v ? (n ? 'O código vai para: ' + n : 'Número incompleto: digite DDD + número.') : ''; };
$('tel').addEventListener('input', previa);
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => {
  aba = b.dataset.aba;
  document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativo', x === b));
  if (aba === 'tel') { api.qrCancelar(); setTimeout(() => $('tel').focus(), 50); }
  else qrPedido = false; // volta a gerar o QR
  if (estado) render(estado);
}));
api.aoErro((m) => { toast(m, true); qrPedido = aba === 'qr'; setTimeout(() => { qrPedido = false; if (estado) render(estado); }, 5000); });
$('btCodigo').onclick = async () => {
  const r = await chamar($('btCodigo'), 'enviarCodigo', $('tel').value);
  if (r) { $('dicaCod').textContent = r.viaApp ? 'O código chegou no app do Telegram (conversa "Telegram").' : 'O código foi enviado por SMS.'; setTimeout(() => $('cod').focus(), 50); }
};
$('btVoltarTel').onclick = () => { aba = 'tel'; render({ ...estado, status: 'desconectado' }); };
$('btEntrar').onclick = async () => {
  const r = await chamar($('btEntrar'), 'entrar', $('cod').value);
  if (r && !r.needPassword) toast('Conectado! Montando a unidade...');
  if (r && r.needPassword) setTimeout(() => $('senha').focus(), 50);
};
$('btSenha').onclick = async () => {
  const r = await chamar($('btSenha'), 'senha', $('senha').value);
  $('senha').value = '';
  if (r) toast('Conectado! Montando a unidade...');
};
for (const [inp, bt] of [['tel', 'btCodigo'], ['cod', 'btEntrar'], ['senha', 'btSenha']]) {
  $(inp).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(bt).click(); });
}

$('btMontar').onclick = async () => {
  toast('Montando a unidade...');
  if (await chamar($('btMontar'), 'montar', $('letra').value)) toast('Unidade montada! Abra o Explorador de Arquivos.');
};
$('btAbrir').onclick = () => api.abrirUnidade();
$('btOutraConta').onclick = () => { qrPedido = false; api.pararReconexao(); };
$('btWinfsp').onclick = async () => { toast('Instalando o WinFsp... confirme a permissão do Windows.'); if (await chamar($('btWinfsp'), 'instalarWinfsp')) toast('WinFsp instalado! A unidade agora aceita arquivos de qualquer tamanho.'); };
$('btDesmontar').onclick = () => chamar($('btDesmontar'), 'desmontar');
$('letra').addEventListener('focus', () => api.letras());

async function carregarOpcoes() {
  const o = await chamar(null, 'opcoes');
  if (!o) return;
  $('optAutoMount').checked = o.autoMount;
  $('optAutoStart').checked = o.autoStart;
  $('optCache').value = o.cacheSizeGB;
  $('optMiniaturas').checked = o.miniaturas;
  $('optConexoes').value = o.conexoes || 4;
}
$('btSalvarOpc').onclick = async () => {
  if (await chamar($('btSalvarOpc'), 'salvarOpcoes', { autoMount: $('optAutoMount').checked, autoStart: $('optAutoStart').checked, cacheSizeGB: Number($('optCache').value), miniaturas: $('optMiniaturas').checked, conexoes: Number($('optConexoes').value) })) toast('Opções salvas.');
};
$('btBackup').onclick = async () => { if (await chamar($('btBackup'), 'backup')) toast('Índice salvo no canal.'); };
$('btDados').onclick = () => api.abrirDados();
$('btLimparPrevias').onclick = async () => { if (await chamar($('btLimparPrevias'), 'limparPrevias')) toast('Cache de carregamento limpo.'); };
$('btSair').onclick = async () => {
  if (!confirm('Sair da conta? A unidade será desmontada. Os arquivos continuam no canal do Telegram.')) return;
  await chamar($('btSair'), 'sair');
};

// ---------- sincronização ----------
let conversas = null;
const quando = (t) => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
function renderSync(sy) {
  if (!sy) return;
  const st = $('syncStatus');
  if (sy.rodando) {
    const p = sy.progresso;
    st.textContent = p ? `Sincronizando "${p.conversa}"... ${p.vistos} verificados, ${p.novos} novos` : 'Sincronizando...';
  } else if (sy.ultimo) st.textContent = `Última sincronização: ${quando(sy.ultimo)} · ${sy.marcadas} conversa(s) marcada(s)`;
  else st.textContent = sy.marcadas ? `${sy.marcadas} conversa(s) marcada(s). Clique em Sincronizar agora.` : 'Ainda não sincronizado. Marque as conversas abaixo e clique em Sincronizar agora.';
  $('syncBarra').classList.toggle('oculto', !sy.rodando);
  $('btSincronizar').disabled = !!sy.rodando;
  if (document.activeElement !== $('optSyncAuto')) $('optSyncAuto').checked = sy.auto;
  desenharPastas(sy.pastas || []);
}
let pastasAssin = '';
function desenharPastas(lista) {
  const assin = JSON.stringify(lista);
  if (assin === pastasAssin) return;
  pastasAssin = assin;
  const el = $('listaPastas');
  if (!lista.length) { el.innerHTML = '<p class="vazio">Nenhuma pasta ainda. Crie uma pasta na unidade ou um canal privado no Telegram.</p>'; return; }
  el.innerHTML = '';
  for (const p of lista) {
    const row = document.createElement('div');
    row.className = 'conv';
    row.innerHTML = '<span class="t"></span><span class="tag"></span>';
    row.querySelector('.t').textContent = p.path.slice(1) + (p.title && p.title !== p.path.slice(1) ? `  (canal "${p.title}")` : '');
    row.querySelector('.tag').textContent = p.apagado ? 'canal apagado no Telegram' : p.off ? 'fora da unidade' : `${p.arquivos} arquivo(s) · sincronizada`;
    if (p.off && !p.apagado) {
      const b = document.createElement('button');
      b.className = 'sec'; b.textContent = 'Trazer de volta';
      b.onclick = async () => { if (await chamar(b, 'reativarPasta', p.chave)) toast('Pasta de volta na unidade. Os arquivos vão aparecendo.'); };
      row.appendChild(b);
    }
    el.appendChild(row);
  }
}
const rotulo = { salvas: 'Mensagens Salvas', canal: 'Canal', grupo: 'Grupo' };
function desenharConversas() {
  const lista = $('listaConv');
  const f = $('filtroConv').value.trim().toLowerCase();
  lista.innerHTML = '';
  const mostrar = conversas.filter((c) => !f || c.title.toLowerCase().includes(f));
  if (!mostrar.length) { lista.innerHTML = '<p class="vazio">Nenhuma conversa encontrada.</p>'; return; }
  for (const c of mostrar) {
    const el = document.createElement('label');
    el.className = 'conv';
    el.innerHTML = '<input type="checkbox"><span class="t"></span><span class="tag"></span>';
    el.querySelector('input').checked = c.on;
    el.querySelector('input').onchange = (e) => { c.on = e.target.checked; };
    el.querySelector('.t').textContent = c.title;
    el.querySelector('.tag').textContent = [rotulo[c.kind], c.kind !== 'salvas' && c.criador ? 'seu' : '', c.jaSincronizada ? 'sincronizada' : ''].filter(Boolean).join(' · ');
    lista.appendChild(el);
  }
}
async function carregarConversas() {
  $('listaConv').innerHTML = '<p class="vazio">Carregando suas conversas...</p>';
  const r = await chamar(null, 'conversas');
  if (!r) { $('listaConv').innerHTML = '<p class="vazio">Não consegui carregar as conversas.</p>'; return; }
  conversas = r;
  desenharConversas();
}
const escolha = () => (conversas || []).map(({ key, title, kind, ref, on }) => ({ key, title, kind, ref, on }));
$('filtroConv').addEventListener('input', () => conversas && desenharConversas());
$('btMarcarMeus').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = c.kind === 'salvas' || c.criador; }); desenharConversas(); };
$('btDesmarcar').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = false; }); desenharConversas(); };
$('btSalvarConv').onclick = async () => { if (conversas && await chamar($('btSalvarConv'), 'salvarSync', { conversas: escolha() })) toast('Escolha salva.'); };
$('optSyncAuto').onchange = () => chamar(null, 'salvarSync', { conversas: [], auto: $('optSyncAuto').checked });
$('btSincronizar').onclick = async () => {
  if (conversas && !(await chamar($('btSincronizar'), 'salvarSync', { conversas: escolha() }))) return;
  if (conversas && !conversas.some((c) => c.on)) return toast('Marque pelo menos uma conversa.', true);
  if (await chamar($('btSincronizar'), 'sincronizar')) toast('Sincronizando... os arquivos vão aparecendo na pasta Telegram da unidade.');
};
$('btBuscar').onclick = async () => {
  const r = await chamar($('btBuscar'), 'buscarMudancas');
  if (r !== null) toast(r === true ? 'Mudanças do outro computador aplicadas.' : 'Já está tudo igual.');
};

api.aoMudarEstado(render);
chamar(null, 'estado').then((s) => s && render(s));

$('lnkInsta').onclick = (e) => { e.preventDefault(); api.abrirInstagram(); };
{ const g = $('igGlyph'); if (g) { const ok = () => { g.hidden = false; }; const ruim = () => g.remove(); if (g.complete) (g.naturalWidth ? ok() : ruim()); else { g.addEventListener('load', ok); g.addEventListener('error', ruim); } } }

// ---------- teste de velocidade da internet (servidores da Cloudflare, medido pelo app) ----------
const lerUltimo = () => { try { return JSON.parse(localStorage.getItem('ultimoTeste') || 'null'); } catch { return null; } };
function mostrarTeste(r, final) {
  $('vDown').textContent = r.download ? fmtMbps(r.download / 8) : '—';
  $('vUp').textContent = r.upload ? fmtMbps(r.upload / 8) : '—';
  $('vPing').textContent = r.latencia ? `${Math.round(r.latencia)} ms` : '—';
  if (final && r.quando) $('vEstado').textContent = `Último teste: ${new Date(r.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Feito com os servidores da Cloudflare; o resultado fica só no seu PC.`;
}
{ const u = lerUltimo(); if (u) mostrarTeste(u, true); }
const FASES = { latencia: 'Medindo a latência...', download: 'Medindo o download...', upload: 'Medindo o upload...' };
api.aoProgressoTeste((p) => { mostrarTeste(p, false); if (FASES[p.fase]) $('vEstado').textContent = FASES[p.fase]; });
$('btTeste').onclick = async () => {
  const bt = $('btTeste');
  bt.disabled = true; bt.textContent = 'Testando...';
  $('vEstado').textContent = 'Começando. Leva de 15 a 40 segundos.';
  try {
    const r = await chamar(null, 'testarInternet');
    if (r) { const final = { ...r, quando: Date.now() }; try { localStorage.setItem('ultimoTeste', JSON.stringify(final)); } catch {} mostrarTeste(final, true); if (r.aviso) $('vEstado').textContent = r.aviso; }
    else $('vEstado').textContent = 'O teste não terminou. A mensagem no canto da tela diz o motivo.';
  } finally {
    bt.disabled = false; bt.textContent = 'Testar internet';
  }
};

// ---------- Cofre ----------
function renderCofre(c, montado) {
  const L = c.letra;
  $('btAbrirCofre').classList.toggle('oculto', !L);
  $('btAbrirCofre').textContent = L ? `Abrir Cofre (${L}:)` : 'Abrir Cofre';
  $('btAbrirCofre2').classList.toggle('oculto', !L);
  $('btAbrirCofre2').textContent = $('btAbrirCofre').textContent;
  $('btEsquecerCofre').classList.toggle('oculto', !c.desbloqueado);
  const pedeSenha = !c.desbloqueado;
  $('cofreForm').classList.toggle('oculto', !pedeSenha);
  $('cofreConfirmaRotulo').classList.toggle('oculto', !!c.existe);
  $('cofreAviso').classList.toggle('oculto', !!c.existe || !pedeSenha);
  $('btCofre').classList.toggle('oculto', !pedeSenha);
  $('btCofre').textContent = c.existe ? 'Desbloquear Cofre' : 'Criar Cofre';
  $('cofreEstado').textContent = !c.existe ? 'Ainda não criado.'
    : !c.desbloqueado ? 'Já existe na sua conta. Digite a senha para usar neste PC.'
    : L ? `Ativo na unidade ${L}:.` : (montado ? 'Desbloqueado. Montando...' : 'Desbloqueado. Aparece quando a unidade principal for montada.');
}
$('btCofre').onclick = async () => {
  const senha = $('cofreSenha').value;
  const existe = estado && estado.cofre && estado.cofre.existe;
  const erro = document.querySelector('#cartaoCofre .erro-inline');
  if (!existe && senha !== $('cofreConfirma').value) { erro.textContent = 'As duas senhas não são iguais.'; erro.classList.remove('oculto'); return; }
  if (await chamar($('btCofre'), 'ativarCofre', senha)) {
    $('cofreSenha').value = ''; $('cofreConfirma').value = '';
    toast(existe ? 'Cofre desbloqueado.' : 'Cofre criado. Guarde a senha num lugar seguro.');
  }
};
$('btEsquecerCofre').onclick = async () => {
  if (!confirm('Tirar a senha do Cofre deste PC? Os arquivos continuam no Telegram, cifrados. Para usar de novo, você vai precisar digitar a senha.')) return;
  if (await chamar($('btEsquecerCofre'), 'esquecerCofre')) toast('Senha do Cofre removida deste PC.');
};
$('btAbrirCofre').onclick = () => api.abrirCofre();
$('btAbrirCofre2').onclick = () => api.abrirCofre();

// ---------- Ativação (um código por conta do Telegram) ----------
$('btCopiarId').onclick = async () => {
  if (estado && estado.ativacao && estado.ativacao.id && await chamar($('btCopiarId'), 'copiar', estado.ativacao.id)) toast('Número copiado. Agora mande no Instagram @ogabriel.ssz.');
};
$('btAtivInsta').onclick = () => api.abrirInstagram();
$('btAtivar').onclick = async () => {
  const codigo = $('ativCodigo').value.trim();
  const erro = $('btAtivar').closest('.cartao').querySelector('.erro-inline');
  if (!codigo) { erro.textContent = 'Digite o código que você gerou no site (ex.: K7P4-QX2M).'; erro.classList.remove('oculto'); return; }
  if (await chamar($('btAtivar'), 'ativar', codigo)) { $('ativCodigo').value = ''; toast('Infinyt Drive ativado! Montando a unidade...'); }
};
$('ativCodigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btAtivar').click(); });
$('btAtivSair').onclick = async () => { if (await chamar($('btAtivSair'), 'sair')) toast('Conta desconectada. Entre com a outra conta.'); };

// ---------- Gerador de códigos (só no PC do criador) ----------
let ultimoCodigo = null;
async function atualizarTotalCodigos() {
  const r = await api.historicoCodigos();
  if (r.ok) $('gerTotal').textContent = r.data.length ? `${r.data.length} ${r.data.length === 1 ? 'código gerado' : 'códigos gerados'} até agora (lista em codigos-gerados.csv, na pasta de dados).` : '';
}
$('btGerar').onclick = async () => {
  const id = $('gerId').value.replace(/\D/g, '');
  const erro = $('btGerar').closest('.cartao').querySelector('.erro-inline');
  if (!id) { erro.textContent = 'Cole o número da conta que a pessoa mandou (só números).'; erro.classList.remove('oculto'); return; }
  const r = await chamar($('btGerar'), 'gerarCodigo', id, $('gerNome').value.trim());
  if (!r) return;
  ultimoCodigo = r;
  $('gerCodigo').textContent = r.codigo;
  const quando = (d) => new Date(d).toLocaleDateString('pt-BR');
  $('gerInfo').textContent = r.jaGerado
    ? `Este número já recebeu código em ${quando(r.jaGerado.data)}${r.jaGerado.nome ? ' (' + r.jaGerado.nome + ')' : ''}. É o mesmo código de antes.`
    : `Código da conta ${r.id}. Ele só funciona nessa conta.`;
  $('gerResultado').classList.remove('oculto');
  atualizarTotalCodigos();
};
$('gerId').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btGerar').click(); });
$('btCopiarCodigo').onclick = async () => { if (ultimoCodigo && await chamar($('btCopiarCodigo'), 'copiar', ultimoCodigo.codigo)) toast('Código copiado.'); };
$('btCopiarMensagem').onclick = async () => {
  if (!ultimoCodigo) return;
  const msg = `Seu código de ativação do Infinyt Drive:\n\n${ultimoCodigo.codigo}\n\nCopie o código inteiro, cole no app, na tela "Ative o Infinyt Drive", e clique em Ativar. Ele é pessoal e só funciona na sua conta do Telegram.`;
  if (await chamar($('btCopiarMensagem'), 'copiar', msg)) toast('Mensagem copiada. É só colar no Direct.');
};
atualizarTotalCodigos();
