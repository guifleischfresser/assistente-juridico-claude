#!/usr/bin/env node
'use strict';
/*
 * Instalador multiplataforma (chamado por instalar.ps1 / instalar.sh / instalar.bat).
 * Uso: node scripts/instalar.js [--escritorio "<pasta>"] [--nome "Dra. Ana"] [--simular] [--forcar]
 *      node scripts/instalar.js --desinstalar        (nunca apaga o ESCRITORIO)
 *      node <raiz-do-plugin>/scripts/instalar.js --modo-plugin   (instalado pelo /plugin install: as skills
 *        e os hooks vem do plugin; aqui so ESCRITORIO, CLAUDE.md, permissoes, statusline e estilo)
 * Faz backup de ~/.claude/settings.json e CLAUDE.md antes de qualquer mudanca.
 * --silencioso: aceito por compatibilidade (este script nunca faz perguntas).
 * Retencao: define cleanupPeriodDays = 14 SOMENTE se o usuario nao tiver valor proprio
 * (transcripts locais guardam trechos de documentos de clientes; menos tempo = menos exposicao).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const c = require('./lib/comum');

const RAIZ = path.resolve(__dirname, '..');
const MARCA_INI = '<!-- advogado-claude-mod:inicio -->';
const MARCA_FIM = '<!-- advogado-claude-mod:fim -->';
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SIMULAR = args.includes('--simular');
const MODO_PLUGIN = args.includes('--modo-plugin');
const barra = (p) => p.replace(/\\/g, '/');
const RETENCAO_DIAS = 14;
const PACOTE_ITENS = ['scripts', 'skills', 'templates', 'output-styles', 'hooks', '.claude-plugin', 'integridade.json', 'README.md', 'INSTALAR.md', 'ARQUITETURA.md', 'CHANGELOG.md'];

/** "node" se estiver no PATH (>=18); senao o caminho completo do Node atual (ex.: logo apos instalar o Node). */
function comandoNode() {
  try {
    const r = require('child_process').spawnSync('node', ['-v'], { encoding: 'utf8', timeout: 10000 });
    const m = !r.error && r.status === 0 && String(r.stdout).match(/^v(\d+)/);
    if (m && parseInt(m[1], 10) >= 18) return 'node';
  } catch (e) { /* */ }
  return barra(process.execPath);
}

function copiarDir(o, d) {
  if (SIMULAR) return;
  c.garantirDir(d);
  for (const n of fs.readdirSync(o)) {
    const a = path.join(o, n), b = path.join(d, n);
    if (fs.statSync(a).isDirectory()) copiarDir(a, b); else fs.copyFileSync(a, b);
  }
}
function escrever(arq, txt) { if (!SIMULAR) { c.garantirDir(path.dirname(arq)); fs.writeFileSync(arq, txt, 'utf8'); } }

/** Copia scripts e modelo do escritorio para ~/.claude/advogado (usado tambem pelo modo plugin). */
function instalarArquivosBase(raiz) {
  raiz = raiz || RAIZ;
  copiarDir(path.join(raiz, 'scripts'), path.join(c.P.base, 'scripts'));
  copiarDir(path.join(raiz, 'templates', 'escritorio'), path.join(c.P.base, 'modelo-escritorio'));
  for (const d of ['estado', 'logs', 'habilidades/rascunhos', 'habilidades/versoes', 'habilidades/_aposentadas']) if (!SIMULAR) c.garantirDir(path.join(c.P.base, d));
  if (!SIMULAR) c.gravarJSON(path.join(c.P.base, 'versao.json'), { versao: c.VERSAO, instaladoEm: new Date().toISOString(), origem: raiz });
  // v0.7: calendario.json e dado do advogado (fica fora de scripts/: reinstalar nao apaga, desinstalar preserva).
  // feriadosExtras antigos viram entradas globais [SEM FONTE]; idempotente e sem tirar nada do config.json.
  if (!SIMULAR) { try { require('./lib/calendario').migrarExtras(c.config()); } catch (e) { c.log('erros', 'migrar feriadosExtras: ' + e.message); } }
}

/** Guarda uma copia do pacote em ~/.claude/advogado/pacote: o doutor (/consertar) reinstala sem internet. */
function guardarPacote(raiz) {
  const dest = path.join(c.P.base, 'pacote');
  // Compara caminhos REAIS: no macOS /var -> /private/var (e HOME com symlink) faria o pacote
  // se apagar antes de se copiar ao reparar a partir da propria copia local.
  const real = (p) => { try { return c.norm(fs.realpathSync(p)); } catch (e) { return c.norm(path.resolve(p)); } };
  if (SIMULAR || real(raiz) === real(dest) || real(raiz).startsWith(real(dest) + '/')) return;
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  for (const n of PACOTE_ITENS) {
    const o = path.join(raiz, n);
    if (!fs.existsSync(o)) continue;
    if (fs.statSync(o).isDirectory()) copiarDir(o, path.join(dest, n)); else { c.garantirDir(dest); fs.copyFileSync(o, path.join(dest, n)); }
  }
}

function regraCaminho(p) {
  const home = barra(os.homedir()); const b = barra(path.resolve(p));
  if (b.toLowerCase().startsWith(home.toLowerCase() + '/')) return '~/' + b.slice(home.length + 1);
  if (/^[A-Za-z]:\//.test(b)) return '//' + b[0].toLowerCase() + b.slice(2);
  return '/' + b; // => //caminho/absoluto
}

function mesclarSettings(esc, forcar, modoPlugin) {
  const arq = path.join(c.P.claude, 'settings.json');
  const atual = c.lerJSON(arq, {}) || {};
  const modelo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'templates', 'settings.modelo.json'), 'utf8')
    .split('{{ESCRITORIO_REGRA}}').join(regraCaminho(esc))
    .split('{{ESCRITORIO}}').join(barra(esc))
    .split('{{BASE}}').join(barra(c.P.base)));
  const nodeCmd = comandoNode();
  for (const grupos of Object.values(modelo.hooks)) for (const g of grupos) for (const h of g.hooks) if (h.command === 'node') h.command = nodeCmd;
  if (nodeCmd !== 'node') modelo.statusLine.command = modelo.statusLine.command.replace(/^node /, '"' + nodeCmd + '" ');
  const novo = Object.assign({}, atual);
  let retencaoNossa = false;
  if (novo.cleanupPeriodDays == null) { novo.cleanupPeriodDays = RETENCAO_DIAS; retencaoNossa = true; }
  for (const k of ['$schema', 'language', 'effortLevel', 'theme', 'outputStyle']) if (novo[k] == null || forcar) novo[k] = modelo[k];
  // Piloto automatico (v0.3): modo auto, Opus 5.5 com esforco medio e memoria automatica.
  // Aplicado na PRIMEIRA instalacao (ou --forcar); depois disso, mudancas do usuario (/model, Shift+Tab, /memory) sao respeitadas.
  // Valores anteriores ficam guardados para a desinstalacao restaurar.
  const cfgA = c.lerJSON(c.P.config, {}) || {};
  const anteriores = Object.assign({}, cfgA.configAnterior || {});
  const aplicar = forcar || !cfgA.pilotoAutomaticoAplicado;
  if (aplicar) {
    const guarda = (k, v) => { if (!(k in anteriores)) anteriores[k] = v === undefined ? null : v; };
    guarda('model', atual.model); novo.model = modelo.model;
    guarda('autoMemoryEnabled', atual.autoMemoryEnabled); novo.autoMemoryEnabled = modelo.autoMemoryEnabled;
    guarda('defaultMode', atual.permissions && atual.permissions.defaultMode);
  }
  novo.modelSettings = Object.assign({}, modelo.modelSettings, atual.modelSettings || {});
  for (const [m, v] of Object.entries(modelo.modelSettings)) if (!novo.modelSettings[m] || novo.modelSettings[m].effortLevel == null) novo.modelSettings[m] = Object.assign({}, novo.modelSettings[m] || {}, v);
  const ehNosso = (sl) => sl && /advogado[\\/]scripts[\\/]statusline/.test(sl.command || '');
  if (!novo.statusLine || ehNosso(novo.statusLine) || forcar) novo.statusLine = modelo.statusLine;
  // v0.8.1: autocompact do Claude Code no mesmo corte do handoff (CLAUDE_CODE_AUTO_COMPACT_WINDOW, em tokens).
  // A override de porcentagem so antecipa o compact; nao e usada. Valor customizado do usuario nao e
  // atropelado: grava se nao houver valor, se for o que o proprio mod gravou antes, ou com --forcar.
  const janela = String(c.LIMITE_TOKENS_CONTEXTO);
  novo.env = Object.assign({}, atual.env || {});
  const jAtual = novo.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
  let autoCompactDoMod = null;
  if (jAtual == null || jAtual === '' || jAtual === cfgA.autoCompactDefinidoPeloMod || forcar) { novo.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = janela; autoCompactDoMod = janela; }
  novo.permissions = Object.assign({}, novo.permissions || {});
  // v0.8.1: modo automatico ("auto") e o padrao SEMPRE — (re)ligado em toda instalacao E atualizacao,
  // mesmo que o usuario ou o Claude Code tenha trocado. Nunca bypass/dontAsk; as travas de sigilo seguem ativas.
  novo.permissions.defaultMode = modelo.permissions.defaultMode;
  modelo.permissions.allow = (modelo.permissions.allow || []).concat(regrasScripts());
  for (const k of ['allow', 'ask', 'deny', 'additionalDirectories']) {
    // remove regras amplas antigas (v0.1/v0.2: "node *advogado/scripts/*") antes de mesclar
    const conj = new Set((novo.permissions[k] || []).filter((x) => !/^(Bash|PowerShell)\(node \*advogado\/scripts\/\*\)$/.test(x)));
    (modelo.permissions[k] || []).forEach((x) => conj.add(x));
    novo.permissions[k] = Array.from(conj);
  }
  novo.hooks = removerNossosHooks(novo.hooks || {});
  // modo plugin: os hooks vem do hooks/hooks.json do plugin; repeti-los aqui faria cada guarda rodar 2x
  if (!modoPlugin) for (const [ev, grupos] of Object.entries(modelo.hooks)) novo.hooks[ev] = (novo.hooks[ev] || []).concat(grupos);
  if (!Object.keys(novo.hooks).length) delete novo.hooks;
  return { arq, novo, retencaoNossa, nodeCmd, anteriores, aplicado: aplicar, autoCompactDoMod };
}
/** Regras de permissao ESTREITAS: so os scripts do proprio assistente, pelo caminho exato
 *  (sem curinga no nome do arquivo => nao cobre ../ nem outros .js). Valem no modo manual;
 *  no modo auto as regras estreitas continuam valendo e o resto passa pelo classificador. */
const SCRIPTS_CLI = ['primeira-execucao', 'doutor', 'habilidades', 'memoria', 'manutencao', 'estilo', 'prazos', 'checar-peca', 'exportar-docx', 'preparar-autos', 'julgados', 'processo', 'mapa-teses', 'erros', 'agentes', 'anonimizar', 'consentimento', 'saida', 'integridade'];
function regrasScripts() {
  const r = [];
  for (const s of SCRIPTS_CLI) for (const base of ['$HOME/.claude/advogado/scripts/', '~/.claude/advogado/scripts/']) for (const tool of ['Bash', 'PowerShell']) r.push(tool + '(node "' + base + s + '.js" *)');
  return r;
}
function removerNossosHooks(hooks) {
  const r = {};
  for (const [ev, grupos] of Object.entries(hooks || {})) {
    const g2 = (grupos || []).map((g) => Object.assign({}, g, { hooks: (g.hooks || []).filter((h) => !/advogado[\\/]scripts[\\/]/.test(JSON.stringify(h.args || h.command || ''))) })).filter((g) => g.hooks.length);
    if (g2.length) r[ev] = g2;
  }
  return r;
}

function blocoClaudeMd(esc, nome) {
  // scripts instalados em ~/.claude/advogado/scripts nao tem templates/ ao lado: usa a copia do pacote
  const cand = [path.join(RAIZ, 'templates', 'claude-global', 'CLAUDE.md'), path.join(c.P.base, 'pacote', 'templates', 'claude-global', 'CLAUDE.md')];
  const t = fs.readFileSync(cand.find((x) => fs.existsSync(x)) || cand[0], 'utf8')
    .split('{{ESCRITORIO}}').join(barra(esc)).split('{{BASE}}').join(barra(c.P.base)).split('{{NOME}}').join(nome || '(a definir no /boas-vindas)');
  return MARCA_INI + '\n' + t.trim() + '\n' + MARCA_FIM + '\n';
}
function mesclarClaudeMd(esc, nome) {
  const arq = path.join(c.P.claude, 'CLAUDE.md');
  const atual = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
  const bloco = blocoClaudeMd(esc, nome);
  const re = new RegExp(MARCA_INI + '[\\s\\S]*?' + MARCA_FIM + '\\n?');
  return { arq, novo: re.test(atual) ? atual.replace(re, bloco) : (atual.trim() ? atual.trimEnd() + '\n\n' + bloco : bloco) };
}

function backup() {
  const dir = path.join(c.P.base, 'backup-instalacao', c.carimbo());
  for (const n of ['settings.json', 'CLAUDE.md']) {
    const a = path.join(c.P.claude, n);
    if (fs.existsSync(a) && !SIMULAR) { c.garantirDir(dir); fs.copyFileSync(a, path.join(dir, n)); }
  }
  return dir;
}

function instalar() {
  const cfgAnt = c.lerJSON(c.P.config, {}) || {};
  const esc = path.resolve(opt('--escritorio') || cfgAnt.escritorio || path.join(os.homedir(), 'ESCRITORIO'));
  const nome = opt('--nome') || cfgAnt.nome || '';
  console.log('\n⚖️  Advogado Claude Mod v' + c.VERSAO + (SIMULAR ? '  (SIMULAÇÃO: nada será gravado)' : ''));
  console.log('   Pasta do escritório: ' + esc);
  if (/OneDrive|Dropbox|Google Drive|iCloud/i.test(esc)) console.log('   ⚠️  Essa pasta parece sincronizar com a nuvem. Por sigilo, prefira uma pasta local.');
  // pacote baixado (zip da release) traz integridade.json: confere antes de instalar (so avisa; sem rede)
  try {
    const emb = path.join(RAIZ, 'integridade.json');
    if (fs.existsSync(emb)) {
      const cp = require('./lib/integridade').conferirPacote(RAIZ, JSON.parse(fs.readFileSync(emb, 'utf8')));
      if (!cp.ok) console.log('   ⚠️  ATENÇÃO: ' + (cp.alterados.length + cp.faltando.length + cp.novos.length) + ' arquivo(s) deste pacote não batem com a lista de conferência que veio nele (ex.: ' + cp.alterados.concat(cp.faltando, cp.novos).slice(0, 3).join(', ') + '). Baixe de novo pela frase de instalação oficial.');
    }
  } catch (e) { console.log('   ⚠️  Não consegui ler a lista de conferência do pacote (integridade.json).'); }
  const dirBk = backup();
  console.log('1/6 Backup das configurações atuais: ' + dirBk);
  instalarArquivosBase(RAIZ);
  guardarPacote(RAIZ);
  console.log('2/6 Ferramentas do assistente copiadas para ' + c.P.base);
  if (!SIMULAR) {
    const { garantirEscritorio } = require('./lib/escritorio');
    const criados = garantirEscritorio(esc, path.join(RAIZ, 'templates', 'escritorio'));
    console.log('3/6 Escritório pronto (' + criados.length + ' item(ns) criado(s); nada existente foi alterado)');
  } else console.log('3/6 (simulação) criaria a estrutura do ESCRITORIO');
  const dirSk = path.join(RAIZ, 'skills');
  for (const n of fs.readdirSync(dirSk)) {
    const destino = path.join(c.P.skillsVivas, n);
    if (fs.existsSync(destino) && !SIMULAR) {
      copiarDir(destino, path.join(c.P.hab, 'versoes', 'nucleo', n, c.carimbo()));
      fs.rmSync(destino, { recursive: true, force: true }); // copia limpa: sem references/ antigas (a versao anterior ficou no backup acima)
    }
    // modo plugin: as skills do nucleo vem do plugin (/advogado-claude:<nome>); copia-las duplicaria cada atalho
    if (!MODO_PLUGIN) copiarDir(path.join(dirSk, n), destino);
  }
  escrever(path.join(c.P.claude, 'output-styles', 'advogado.md'), fs.readFileSync(path.join(RAIZ, 'output-styles', 'advogado.md'), 'utf8'));
  console.log('4/6 ' + (MODO_PLUGIN ? 'Habilidades: vêm do plugin (atalhos /advogado-claude:<nome>); estilo de resposta instalado' : 'Habilidades (skills) e estilo de resposta instalados'));
  const md = mesclarClaudeMd(esc, nome); escrever(md.arq, md.novo);
  const st = mesclarSettings(esc, args.includes('--forcar'), MODO_PLUGIN);
  if (!SIMULAR) c.gravarJSON(st.arq, st.novo);
  console.log('5/6 CLAUDE.md e settings.json atualizados (suas configurações anteriores foram mantidas)');
  if (!SIMULAR) {
    if (st.retencaoNossa) console.log('   Histórico de conversas: guardado por ' + RETENCAO_DIAS + ' dias (cleanupPeriodDays), por sigilo. Seu valor anterior seria mantido se existisse.');
    if (st.aplicado) console.log('   Piloto automático: modo auto (permissões revisadas por um classificador), modelo Opus 5.5 com esforço médio e memória automática ligados. Seus valores anteriores foram guardados.');
    if (st.nodeCmd !== 'node') console.log('   Node fora do PATH desta sessão: os hooks usarão o caminho completo ' + st.nodeCmd);
    c.gravarJSON(c.P.config, Object.assign({}, cfgAnt, { configAnterior: st.anteriores, pilotoAutomaticoAplicado: cfgAnt.pilotoAutomaticoAplicado || st.aplicado, retencaoDefinidaPeloMod: cfgAnt.retencaoDefinidaPeloMod || st.retencaoNossa, escritorio: esc, nome, versao: c.VERSAO, instaladoEm: cfgAnt.instaladoEm || new Date().toISOString(), atualizadoEm: new Date().toISOString(), onboardingConcluido: !!cfgAnt.onboardingConcluido, limiteContextoTokens: cfgAnt.limiteContextoTokens || c.LIMITE_TOKENS_CONTEXTO, autoCompactDefinidoPeloMod: st.autoCompactDoMod,modoPlugin: MODO_PLUGIN, raizPlugin: MODO_PLUGIN ? barra(RAIZ) : null }));
    // §21 integridade do nucleo: manifesto a partir da FONTE desta instalacao (pacote/plugin), nunca do que ja estava instalado
    try { const ig = require('./lib/integridade'); ig.gravarManifesto(ig.gerarManifesto(RAIZ, { origem: process.env.ADVOGADO_ORIGEM_INTEGRIDADE || (MODO_PLUGIN ? 'plugin' : 'instalacao'), modoPlugin: MODO_PLUGIN })); } catch (e) { c.log('erros', 'integridade: ' + e.message); }
    try { require('./agentes').gerar({ escritorio: esc, silencioso: true }); } catch (e) { c.log('erros', 'AGENTS.md: ' + e.message); }
    require('child_process').execFileSync(process.execPath, [path.join(c.P.base, 'scripts', 'habilidades.js'), 'registrar-nucleo', dirSk], { stdio: 'ignore' });
  }
  console.log('6/6 Configuração salva em ' + c.P.config);
  const ferramentas = [['pdftotext', 'ler PDFs dos autos'], ['pandoc', 'exportação alternativa .docx'], ['tesseract', 'OCR local de PDFs escaneados']].map(([f, u]) => {
    try { require('child_process').execFileSync(process.platform === 'win32' ? 'where' : 'which', [f], { stdio: 'ignore' }); return '   ✅ ' + f + ' (' + u + ')'; } catch (e) { return '   ➖ ' + f + ' não encontrado (opcional: ' + u + ')'; }
  });
  console.log('\nFerramentas opcionais:\n' + ferramentas.join('\n'));
  console.log('\n✅ Pronto! Abra o Claude Code dentro da pasta do escritório:\n   cd "' + esc + '"\n   claude\nNa primeira conversa o assistente vai se apresentar e configurar tudo com você (/primeira-execucao).\n');
}

function desinstalar() {
  console.log('Removendo o Advogado Claude Mod (o ESCRITORIO e seus documentos NÃO serão tocados)...');
  const dirBk = backup();
  const arq = path.join(c.P.claude, 'settings.json');
  const s = c.lerJSON(arq, null);
  if (s) {
    s.hooks = removerNossosHooks(s.hooks); if (!Object.keys(s.hooks).length) delete s.hooks;
    if (s.statusLine && /advogado[\\/]scripts/.test(s.statusLine.command || '')) delete s.statusLine;
    if (s.outputStyle === 'Advogado') delete s.outputStyle;
    const cfgD = c.lerJSON(c.P.config, {}) || {};
    if (cfgD.retencaoDefinidaPeloMod && s.cleanupPeriodDays === RETENCAO_DIAS) delete s.cleanupPeriodDays;
    if (s.env && cfgD.autoCompactDefinidoPeloMod && s.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === cfgD.autoCompactDefinidoPeloMod) { delete s.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW; if (!Object.keys(s.env).length) delete s.env; }
    const ant = cfgD.configAnterior || {};
    const restaurar = (obj, k, v) => { if (v === null || v === undefined) delete obj[k]; else obj[k] = v; };
    if ('model' in ant && s.model === 'claude-opus-5-5') restaurar(s, 'model', ant.model);
    if ('autoMemoryEnabled' in ant && s.autoMemoryEnabled === true) restaurar(s, 'autoMemoryEnabled', ant.autoMemoryEnabled);
    if ('defaultMode' in ant && s.permissions && s.permissions.defaultMode === 'auto') restaurar(s.permissions, 'defaultMode', ant.defaultMode);
    const externas = new Set((cfgD.pastasExternas || []).map((p) => barra(p.caminho)));
    if (s.permissions && Array.isArray(s.permissions.additionalDirectories)) s.permissions.additionalDirectories = s.permissions.additionalDirectories.filter((d) => !externas.has(barra(d)) && barra(d) !== barra(cfgD.escritorio || ''));
    if (s.permissions) for (const k of Object.keys(s.permissions)) if (Array.isArray(s.permissions[k])) s.permissions[k] = s.permissions[k].filter((x) => !/advogado[\\/]scripts|advogado$/.test(x));
    if (!SIMULAR) c.gravarJSON(arq, s);
  }
  const md = path.join(c.P.claude, 'CLAUDE.md');
  if (fs.existsSync(md)) escrever(md, fs.readFileSync(md, 'utf8').replace(new RegExp('\\n*' + MARCA_INI + '[\\s\\S]*?' + MARCA_FIM + '\\n?'), '\n'));
  const guardar = path.join(c.P.base, '_desinstaladas', c.carimbo());
  for (const n of fs.existsSync(c.P.skillsVivas) ? fs.readdirSync(c.P.skillsVivas) : []) {
    const reg = c.lerJSON(path.join(c.P.hab, 'registro.json'), { skills: {} });
    if ((reg.skills && reg.skills[n]) || n.startsWith('auto-')) { if (!SIMULAR) { c.garantirDir(guardar); fs.renameSync(path.join(c.P.skillsVivas, n), path.join(guardar, n)); } }
  }
  const os2 = path.join(c.P.claude, 'output-styles', 'advogado.md'); if (fs.existsSync(os2) && !SIMULAR) fs.unlinkSync(os2);
  console.log('✅ Removido. Backup das configurações: ' + dirBk + '\n   Habilidades guardadas em: ' + guardar + '\n   Seu ESCRITORIO continua intacto' + (fs.existsSync(path.join(c.P.base, 'calendario.json')) ? ' e o calendário forense (feriados e suspensões que você cadastrou) foi preservado em ' + path.join(c.P.base, 'calendario.json') : '') + '.');
}

if (require.main === module) { if (args.includes('--desinstalar')) desinstalar(); else instalar(); }
module.exports = { blocoClaudeMd, MARCA_INI, MARCA_FIM, regrasScripts, SCRIPTS_CLI, instalarArquivosBase, mesclarSettings, regraCaminho, removerNossosHooks, comandoNode, RETENCAO_DIAS };
