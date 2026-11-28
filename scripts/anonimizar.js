#!/usr/bin/env node
'use strict';
/*
 * Anonimizacao opcional por caso: troca nomes das partes, CPF/CNPJ, nº CNJ, RG, e-mails, telefones,
 * enderecos e CEPs por marcadores estaveis ([PARTE_A], [CPF_1], [PROCESSO_1]...) ANTES de o assistente
 * ler o documento, e restaura os dados reais apenas na exportação local para Word.
 * Uso: node anonimizar.js preparar <caso> [--nome "Nome|Outra grafia"]... [--cpf X] [--endereco "..."] [--sem-dicionario]
 *        cria/atualiza a tabela (DOSSIE: Cliente, Parte contrária, "Anonimizar também:" + o que os
 *        documentos do caso mostrarem) e LIGA a anonimização do caso
 *      node anonimizar.js aplicar <caso> [arquivo ...] [--sem-dicionario]
 *                                         copias anonimizadas em <caso>/anonimizado/ (original intacto)
 *      node anonimizar.js simular <caso> [arquivo ...] [--sem-dicionario]
 *                                         so conta o que viraria marcador (nao grava copia nem tabela)
 *        Nomes soltos ("conversei com Maria Souza") sao achados por um dicionario local de prenomes e
 *        sobrenomes (scripts/lib/dados); --sem-dicionario volta a usar so rotulo/qualificacao/sufixo.
 *        --ia-local [--modelo X] [--porta N] [--host 127.0.0.1|::1]  (preparar, aplicar e simular; opt-in): segunda passada com o Ollama
 *        deste computador (so 127.0.0.1/::1) para nomes sem rotulo, enderecos e razoes sociais que as regras
 *        nao acharam; sem Ollama, avisa e segue so com as regras (codigo 0). O que a IA acha entra com
 *        origem "ia-local" e e contado a parte ("N achado(s) pela IA local — confira a previa").
 *      node anonimizar.js migrar <caso>   protege a tabela antiga no cofre local
 *      node anonimizar.js conferir <arquivo> [--caso <caso>]   marcadores que restam / sem correspondencia
 *      node anonimizar.js estado [<caso>]
 *      node anonimizar.js desligar <caso>   (o cofre continua disponível para exportação)
 * Nunca imprime dado real (a saida vai para a conversa). Codigos: 0 ok, 1 uso, 2 recusa/pendencia, 3 caso.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const c = require('./lib/comum');
const k = require('./lib/casos');
const A = require('./lib/anonimizar');
const cofre = require('./lib/cofre');

const esc = () => c.config().escritorio;
const ROTULOS_DOSSIE = /^(Cliente|Clientes|Parte contrária|Partes contrárias|Partes|Autora?|Réu|Ré|Requerente|Requerid[oa]|Reclamante|Reclamad[oa]|Exequente|Executad[oa]|Representante(?: legal)?|Anonimizar também)$/i;

function unico(termo) {
  const r = k.buscar(termo, esc());
  if (r.length === 1) return r[0];
  if (!r.length) { console.log('Não achei caso com "' + termo + '". Use o nome da pasta do caso (veja /casos).'); process.exit(3); }
  console.log('Mais de um caso combina com "' + termo + '". Qual deles?\n' + r.slice(0, 15).map((x) => '- ' + x.rel).join('\n')); process.exit(3);
}
const FLAGS = new Set(['sem-dicionario', 'ia-local']); // opcoes sem valor
function opcoes(argv) {
  const pos = [], op = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const n = a.slice(2); const v = !FLAGS.has(n) && argv[i + 1] != null && !argv[i + 1].startsWith('--') ? argv[++i] : true; (op[n] = op[n] || []).push(v); } else pos.push(a);
  }
  return { pos, op };
}
/** Estado da segunda passada local desta execucao (ou null sem --ia-local). */
function estadoIA(op) {
  if (!op['ia-local']) return null;
  const ia = { off: false, aviso: null };
  const um = (n) => (op[n] && typeof op[n][0] === 'string' ? op[n][0] : null);
  if (um('modelo')) ia.modelo = um('modelo');
  if (um('porta')) ia.porta = um('porta');
  if (um('host')) ia.host = um('host'); // so loopback: qualquer outro e recusado em lib/ollama.js antes de abrir conexao
  const ms = parseInt(process.env.ADVOGADO_IA_LOCAL_TIMEOUT_MS || '', 10);
  if (ms > 0) ia.timeoutMs = ms;
  return ia;
}
const avisoIA = (ia) => {
  if (!ia) return;
  if (ia.aviso) console.log('⚠️ ' + ia.aviso + (ia.docsOk ? ' (' + ia.docsOk + ' documento(s) já tinham passado pela IA antes de ela parar.)' : ''));
  if (ia.avisoParcial) console.log('⚠️ ' + ia.avisoParcial);
};
const sha = (arq) => crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex');
const relCaso = (pasta, arq) => path.relative(pasta, arq).split(path.sep).join('/');

/** Nomes que o advogado pos no DOSSIE: "Cliente: X · Parte contrária: Y" e "Anonimizar também: A; B". */
function nomesDoDossie(pasta) {
  let t = ''; try { t = fs.readFileSync(path.join(pasta, 'DOSSIE.md'), 'utf8'); } catch (e) { return []; }
  const out = [];
  for (const linha of t.replace(/\r/g, '').split('\n')) {
    for (const seg of linha.replace(/^\s*[-*>]\s*/, '').split(/\s+·\s+/)) {
      const m = seg.match(/^\s*\**([^:*]{2,30}?)\**\s*:\s*(.+)$/);
      if (!m || !ROTULOS_DOSSIE.test(m[1].trim())) continue;
      for (let v of m[2].split(/\s*;\s*/)) {
        v = v.replace(/\([^)]*\)/g, '').replace(/[*_]/g, '').trim().replace(/,$/, '');
        if (!v || /^\[.*\]$/.test(v) || /^\[/.test(v) || !/\p{L}{2}/u.test(v) || v.length > 120) continue;
        out.push(v);
      }
    }
  }
  return out;
}
/** Arquivos do caso que viram copia: documentos/ e autos-md/ (texto, PDF, Word, pagina salva). */
function arquivosDoCaso(pasta) {
  const out = [];
  const andar = (d) => {
    let ns = []; try { ns = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const n of ns.sort((p, q) => p.name.localeCompare(q.name))) {
      const a = path.join(d, n.name);
      if (n.isDirectory()) { if (!/^(_|\.)/.test(n.name) && n.name !== A.PASTA_COPIAS) andar(a); } else if (n.isFile() && (A.TEXTO_EXT.test(n.name) || A.CONVERTE_EXT.test(n.name))) out.push(a);
    }
  };
  for (const sub of ['documentos', 'autos-md']) andar(path.join(pasta, sub));
  return out;
}

async function preparar(argv) {
  const { pos, op } = opcoes(argv);
  if (!pos.length) { console.log('Uso: preparar <caso> [--nome "Nome|Outra grafia"] [--cpf X] [--endereco "..."] [--sem-dicionario] [--ia-local [--modelo X] [--porta N] [--host 127.0.0.1|::1]]'); process.exit(1); }
  const x = unico(pos.join(' '));
  const opAn = { dicionario: !op['sem-dicionario'] };
  const ia = estadoIA(op);
  let t = A.lerTabela(x.pasta); const nova = !t;
  if (!t) t = A.novaTabela(x.rel);
  const antes = t.entradas.length; let iaNovos = 0;
  t.ativa = true; t.caso = x.rel;
  for (const n of nomesDoDossie(x.pasta)) {
    if (/\d{3}/.test(n)) { A.anonimizarTexto(n, t, opAn); continue; }
    A.adicionar(t, 'nome', n);
  }
  const tipos = { nome: 'nome', cpf: 'cpf', cnpj: 'cnpj', processo: 'cnj', rg: 'rg', email: 'email', telefone: 'telefone', endereco: 'endereco', cep: 'cep' };
  for (const [o, tipo] of Object.entries(tipos)) for (const v of op[o] || []) if (typeof v === 'string') A.adicionar(t, tipo, v);
  // o resto vem dos detectores, lendo DOSSIE e documentos (sem gravar copia nenhuma)
  const fontes = [path.join(x.pasta, 'DOSSIE.md')].concat(arquivosDoCaso(x.pasta));
  let lidos = 0;
  for (const f of fontes) {
    if (!fs.existsSync(f) || cofre.ehSaidaProtegida(f) || cofre.ehSaidaProtegida(cofre.realpath(f))) continue;
    const r = A.lerParaAnonimizar(f); if (r.erro) continue;
    if (ia) iaNovos += await A.detectarIA(r.texto, t, opAn, ia);
    A.anonimizarTexto(r.texto, t, opAn); lidos++;
  }
  A.gravarTabela(x.pasta, t);
  const porTipo = {}; for (const e of t.entradas) porTipo[e.tipo] = (porTipo[e.tipo] || 0) + 1;
  console.log('🔒 Anonimização LIGADA no caso ' + x.rel + '. ' + (nova ? 'Tabela criada' : 'Tabela atualizada') + ' com ' + t.entradas.length + ' dado(s) (' + (t.entradas.length - antes) + ' novo(s)): ' + descrever(porTipo) + '. Li ' + lidos + ' arquivo(s) do caso para achar os dados.');
  console.log('A correspondência está protegida no cofre local.');
  if (ia && iaNovos > 0) console.log('🤖 ' + iaNovos + ' achado(s) pela IA local — confira a prévia (rode o simular antes de aplicar).');
  avisoIA(ia);
  console.log('Próximo passo: node "' + path.join(c.P.base, 'scripts', 'anonimizar.js') + '" aplicar "' + x.nome + '"');
}
function descrever(porTipo) {
  const R = { nome: 'parte(s)', cpf: 'CPF', cnpj: 'CNPJ', cnj: 'nº de processo', rg: 'RG', email: 'e-mail', telefone: 'telefone', endereco: 'endereço', cep: 'CEP' };
  const p = Object.keys(R).filter((q) => porTipo[q]).map((q) => porTipo[q] + ' ' + R[q]);
  return p.length ? p.join(', ') : 'nenhum ainda';
}

async function aplicar(argv, simular) {
  const { pos, op } = opcoes(argv);
  const cmd = simular ? 'simular' : 'aplicar';
  const opAn = { dicionario: !op['sem-dicionario'] };
  const ia = estadoIA(op);
  if (!pos.length) { console.log('Uso: ' + cmd + ' <caso> [arquivo ...] [--sem-dicionario] [--ia-local [--modelo X] [--porta N] [--host 127.0.0.1|::1]]'); process.exit(1); }
  // Preserve nomes de caso sem aspas quando não há arquivos explícitos.
  const outros = pos.slice(1);
  const temArquivos = outros.some((p) => /[\\/.]/.test(p) || fs.existsSync(p));
  const arquivos = outros.length && !temArquivos && k.buscar(pos.join(' '), esc()).length ? [] : outros;
  const termo = arquivos.length ? pos[0] : pos.join(' ');
  const x = unico(termo);
  let t = A.lerTabela(x.pasta);
  if (simular) t = t ? JSON.parse(JSON.stringify(t)) : (() => { const n = A.novaTabela(x.rel); for (const v of nomesDoDossie(x.pasta)) if (!/\d{3}/.test(v)) A.adicionar(n, 'nome', v); return n; })();
  if (!simular && (!t || t.ativa === false)) { console.log('A anonimização do caso ' + x.rel + ' está desligada. Ela só liga quando o advogado pede: node "' + path.join(c.P.base, 'scripts', 'anonimizar.js') + '" preparar "' + x.nome + '"'); process.exit(2); }
  const lista = arquivos.length ? arquivos.map((p) => path.resolve(p)) : arquivosDoCaso(x.pasta);
  if (!lista.length) { console.log('Não achei documentos em ' + x.rel + '/documentos nem em autos-md/. Indique os arquivos: ' + cmd + ' "' + x.nome + '" <arquivo>'); process.exit(2); }
  if (opAn.dicionario && !A.dicionarioDisponivel()) console.log('⚠️ O dicionário de nomes (scripts/lib/dados) não foi encontrado: só os nomes com rótulo ou qualificação serão trocados. Rode o /consertar para reinstalar.');
  const trocas = [], feitos = [], falhas = [], copias = new Map();
  const pular = (f) => A.ehDaTabela(f) || A.dentroDasCopias(f, x.pasta) || cofre.ehSaidaProtegida(f) || cofre.ehSaidaProtegida(cofre.realpath(f));
  const leituras = new Map();
  const ler = (f) => { if (!leituras.has(f)) leituras.set(f, A.lerParaAnonimizar(f)); return leituras.get(f); };
  // a IA olha TODOS os documentos antes de qualquer copia ser gravada: um nome achado no 2º vale tambem no 1º
  if (ia) for (const f of lista) {
    let r;
    try { if (pular(f)) continue; r = ler(f); } catch (e) { continue; } // a leitura abaixo registra a falha
    if (!r.erro) await A.detectarIA(r.texto, t, opAn, ia);
  }
  for (const f of lista) {
    let r, soma;
    try {
      if (pular(f)) continue;
      r = ler(f);
      if (!simular && !r.erro) soma = sha(f);
    } catch (e) {
      falhas.push(path.basename(f) + (e.code === 'ENOENT' ? ': arquivo ausente' : ': leitura indisponível'));
      continue;
    }
    if (r.erro) { falhas.push(path.basename(f) + ': ' + r.erro); continue; }
    const an = A.anonimizarTexto(r.texto, t, opAn);
    const destino = A.caminhoCopia(f, x.pasta);
    if (simular) { trocas.push(...an.trocas); feitos.push(relCaso(x.pasta, destino)); continue; }
    const chave = c.dentroDe(f, x.pasta) ? relCaso(x.pasta, f) : 'externo/' + path.basename(f);
    const registro = { sha256: soma, copia: relCaso(x.pasta, destino), em: new Date().toISOString() };
    copias.set(destino, { texto: an.texto, chave, registro });
    trocas.push(...an.trocas); feitos.push(relCaso(x.pasta, destino));
  }
  if (!simular && copias.size) A.gravarTabela(x.pasta, t, (pasta, id) => {
    for (const { texto, chave, registro } of copias.values()) {
      const destino = cofre.seguro(pasta, path.join(pasta, registro.copia));
      const dir = path.dirname(destino);
      fs.mkdirSync(dir, { recursive: true });
      const quebra = texto.includes('\r\n') ? '\r\n' : '\n';
      cofre.gravarAtomico(destino, cofre.cabecalhoPeca(id) + quebra + texto, '.anonimizar-');
      t.documentos[chave] = registro;
    }
  });
  if (!feitos.length) { avisoIA(ia); console.log('Nenhum documento ' + (simular ? 'legível' : 'anonimizado') + ' em ' + x.rel + (falhas.length ? ': ' + falhas.join('; ') : '.')); process.exit(2); }
  const dic = A.resumoDicionario(trocas);
  const resIA = A.resumoIA(trocas);
  if (simular) {
    console.log('🔎 Simulação (nada foi gravado) em ' + feitos.length + ' documento' + (feitos.length > 1 ? 's' : '') + ' do caso ' + x.nome + ': ' + A.resumoContagem(trocas).replace(/viraram marcadores$/, 'virariam marcadores').replace(/virou marcador$/, 'viraria marcador') + '.' + (opAn.dicionario ? '' : ' (sem o dicionário de nomes)'));
    if (dic) console.log(dic.replace('confira na cópia', 'confira na cópia depois de aplicar') + '.');
    if (resIA) console.log('🤖 ' + resIA + '.');
    avisoIA(ia);
    if (falhas.length) console.log('Não consegui ler: ' + falhas.join('; '));
    return;
  }
  console.log('🔒 Anonimizei ' + feitos.length + ' documento' + (feitos.length > 1 ? 's' : '') + ' do caso ' + x.nome + ': ' + A.resumoContagem(trocas) + '. A correspondência está no cofre local.');
  console.log('Mantenha o comentário advogado-caso da cópia no início da peça.');
  console.log('Cópias para trabalhar (leia só estas):\n' + feitos.slice(0, 30).map((f) => '- ' + f).join('\n') + (feitos.length > 30 ? '\n- … e mais ' + (feitos.length - 30) : ''));
  if (dic) console.log('🔎 ' + dic + ' (nomes sem rótulo, reconhecidos por prenome + sobrenome; se algum não for pessoa, avise o advogado).');
  if (resIA) console.log('🤖 ' + resIA + ' (nomes e endereços sem rótulo, achados por um modelo que roda só neste computador; se algum não for dado do cliente, avise o advogado).');
  avisoIA(ia);
  if (falhas.length) console.log('Não consegui ler: ' + falhas.join('; '));
  console.log('⚠️ A detecção de nomes não é perfeita (apelidos, nome só com o sobrenome, nome raro que não está no dicionário). Peça ao advogado para passar o olho nas cópias antes; o que escapou entra na linha "Anonimizar também:" do DOSSIE.md (ou preparar --nome) e depois aplicar de novo.');
}

function tabelaPara(arquivo, op) {
  let pasta = null;
  if (op.caso && typeof op.caso[0] === 'string') pasta = unico(op.caso[0]).pasta;
  else pasta = A.pastaDoCaso(arquivo, esc());
  if (!pasta) { console.log('Esse arquivo não está dentro de um caso. Diga de qual caso é: --caso "<caso>"'); process.exit(3); }
  const t = A.lerTabela(pasta);
  if (!t) { console.log('O caso ' + path.basename(pasta) + ' não tem tabela de anonimização (nunca foi anonimizado).'); process.exit(3); }
  return { pasta, t };
}

function reverter() {
  console.log('Para restaurar os dados, execute localmente: node exportar-docx.js "<peça com marcadores.md>" --restaurar');
  process.exitCode = 2;
}

function migrar(argv) {
  const { pos } = opcoes(argv);
  if (!pos.length) { console.log('Uso: migrar <caso>'); process.exit(1); }
  const x = unico(pos.join(' '));
  console.log(cofre.migrar(x.pasta) ? 'Migração concluída. A correspondência foi validada no cofre.' : 'Nenhuma correspondência antiga a migrar.');
  console.log('Revise localmente os arquivos *-dados-reais.md antigos e suas versões em _versoes, inclusive saídas personalizadas e backups.');
}

function conferir(argv) {
  const { pos, op } = opcoes(argv);
  const arq = pos[0];
  if (!arq || !fs.existsSync(arq)) { console.log('Uso: conferir <arquivo> [--caso <caso>]'); process.exit(1); }
  const ms = A.marcadores(fs.readFileSync(arq, 'utf8'));
  if (!ms.length) { console.log('✅ Nenhum marcador de anonimização em ' + path.basename(arq) + '.'); return; }
  const { t } = tabelaPara(arq, op);
  const orf = ms.filter((m) => { const e = t.entradas.find((x) => x.id === m.id); return !e || !e.formas[m.variante - 1]; });
  console.log(path.basename(arq) + ': ' + ms.length + ' marcador(es) a reverter (' + Array.from(new Set(ms.map((m) => m.id))).length + ' dado(s) diferentes)' + (orf.length ? '; ⚠️ ' + orf.length + ' sem correspondência: ' + orf.slice(0, 10).map((m) => m.marcador + ' (linha ' + m.linha + ')').join(', ') : '; todos têm correspondência') + '.');
  process.exit(orf.length ? 2 : 0);
}

function estado(argv) {
  const { pos } = opcoes(argv);
  if (!pos.length) {
    const l = A.casosComTabela(esc());
    if (!l.length) { console.log('Nenhum caso anonimizado. A anonimização é opcional, por caso: /anonimizar <caso>.'); return; }
    l.forEach((x) => { const t = A.lerTabela(x.pasta) || { entradas: [], documentos: {} }; console.log('- ' + x.rel + ': ' + (t.ativa === false ? 'desligada' : 'LIGADA') + ' · ' + t.entradas.length + ' dado(s) · ' + Object.keys(t.documentos || {}).length + ' documento(s)'); });
    return;
  }
  const x = unico(pos.join(' '));
  const t = A.lerTabela(x.pasta);
  if (!t) { console.log('O caso ' + x.rel + ' não está anonimizado (a anonimização é opcional: /anonimizar ' + x.nome + ').'); return; }
  const porTipo = {}; for (const e of t.entradas) porTipo[e.tipo] = (porTipo[e.tipo] || 0) + 1;
  console.log('Caso ' + x.rel + ': anonimização ' + (t.ativa === false ? 'desligada (o cofre continua para exportar)' : 'LIGADA') + '. Tabela: ' + descrever(porTipo) + '. Marcadores: ' + t.entradas.map((e) => '[' + e.id + ']').slice(0, 40).join(' '));
  const docs = Object.entries(t.documentos || {});
  if (docs.length) console.log('Documentos:\n' + docs.map(([o, d]) => { const abs = o.startsWith('externo/') ? null : path.join(x.pasta, o); const mudou = abs && fs.existsSync(abs) && sha(abs) !== d.sha256; return '- ' + d.copia + (mudou ? ' ⚠️ o original mudou depois — rode aplicar de novo' : '') + (fs.existsSync(path.join(x.pasta, d.copia)) ? '' : ' (cópia apagada)'); }).join('\n'));
}

function desligar(argv) {
  const { pos } = opcoes(argv);
  const x = unico(pos.join(' '));
  const t = A.lerTabela(x.pasta);
  if (!t) { console.log('O caso ' + x.rel + ' não está anonimizado.'); return; }
  t.ativa = false; A.gravarTabela(x.pasta, t);
  console.log('Anonimização desligada no caso ' + x.rel + '. O cofre continua disponível para exportar peças com marcadores; para religar: preparar "' + x.nome + '".');
}

if (require.main === module) {
  const [cmd, ...resto] = process.argv.slice(2);
  const f = { preparar, aplicar, simular: (a) => aplicar(a, true), reverter, migrar, conferir, estado, desligar }[cmd];
  if (!f) { console.log('Uso: anonimizar.js preparar <caso> | aplicar <caso> [arquivo...] [--sem-dicionario] [--ia-local [--modelo X] [--porta N]] | simular <caso> [arquivo...] [--sem-dicionario] [--ia-local] | migrar <caso> | conferir <arquivo> [--caso <caso>] | estado [<caso>] | desligar <caso>'); process.exit(1); }
  Promise.resolve().then(() => f(resto)).catch(() => { console.log(cofre.MSG); process.exitCode = 2; });
}
module.exports = { nomesDoDossie, arquivosDoCaso };
