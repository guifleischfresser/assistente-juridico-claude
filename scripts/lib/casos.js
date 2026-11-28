'use strict';
// Casos do escritorio e vinculo "uma conversa = um processo" (estado/sessoes-casos.json, local).
// Dois layouts (lib/comum.js layoutDoEscritorio):
//  - classico: ESCRITORIO/CASOS/<fase>/<caso>/          rel = "<fase>/<caso>"
//  - wrapadv:  <raiz>/<area>/<cliente>/<caso>/caso.json  rel = "<area>/<cliente>/<caso>"; a fase vem do caso.json
const fs = require('fs');
const path = require('path');
const c = require('./comum');

const arqVinculos = () => path.join(c.P.estado, 'sessoes-casos.json');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Pastas da raiz do WrapAdv que nunca sao casos (dados do app ou do assistente).
const IGNORAR_WRAPADV = new Set(['node_modules', 'ESTILO', '_cadastro', 'MEMORIA', 'WIKI', 'HANDOFFS', '_versoes', 'EXPORTADOS']);
const PROFUNDIDADE_MAX = 6;
// Fase do caso.json do WrapAdv -> nome usado pelo assistente (o mesmo das pastas do layout classico).
const FASE_WRAPADV = { consulta: 'Em análise', ativo: 'Ativos', suspenso: 'Suspensos', arquivado: 'Arquivados' };

function cfgDe(esc) {
  const cfg = c.config();
  if (!esc || c.norm(esc) === c.norm(cfg.escritorio)) return cfg;
  return Object.assign({}, cfg, { escritorio: esc, layout: c.layoutDoEscritorio(esc, process.env.ADVOGADO_LAYOUT) });
}
const ehWrapadv = (esc) => cfgDe(esc).layout === 'wrapadv';

/** Pasta-base dos casos: ESCRITORIO/CASOS no classico, a propria raiz no WrapAdv. */
function raizCasos(esc) {
  const cfg = cfgDe(esc);
  return cfg.layout === 'wrapadv' ? cfg.escritorio : path.join(cfg.escritorio, 'CASOS');
}
/** Pasta absoluta a partir do rel. */
function pastaDoRel(rel, esc) {
  return path.join(raizCasos(esc), ...String(rel || '').split('/').filter(Boolean));
}
/** Nome curto do caso (ultimo segmento do rel), usado em "/processo <nome>". */
function nomeDoRel(rel) {
  const p = String(rel || '').split('/').filter(Boolean);
  return p[p.length - 1] || '';
}
function lerCasoJson(pasta) { return c.lerJSON(path.join(pasta, 'caso.json'), null); }
/** Fase no vocabulario do assistente (Em analise, Ativos, Suspensos, Arquivados). */
function faseDaPasta(pasta, esc) {
  if (!ehWrapadv(esc)) {
    const rel = path.relative(raizCasos(esc), pasta).split(/[\\/]/);
    return rel[0] || null;
  }
  const j = lerCasoJson(pasta);
  return FASE_WRAPADV[(j && j.fase) || 'ativo'] || 'Ativos';
}

function listarWrapadv(raiz) {
  const out = [];
  const visitar = (dir, nivel) => {
    if (nivel > 0 && fs.existsSync(path.join(dir, 'caso.json'))) {
      const j = lerCasoJson(dir) || {};
      const rel = path.relative(raiz, dir).split(path.sep).join('/');
      out.push({ fase: FASE_WRAPADV[j.fase || 'ativo'] || 'Ativos', nome: path.basename(dir), rel, pasta: dir, titulo: j.titulo || path.basename(dir), numeroCnj: j.numeroCnj || null });
      return;
    }
    if (nivel >= PROFUNDIDADE_MAX) return;
    let filhos = [];
    try { filhos = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of filhos) {
      if (!d.isDirectory() || d.name.startsWith('.') || (nivel === 0 && IGNORAR_WRAPADV.has(d.name))) continue;
      visitar(path.join(dir, d.name), nivel + 1);
    }
  };
  visitar(raiz, 0);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function listar(esc) {
  const cfg = cfgDe(esc);
  if (cfg.layout === 'wrapadv') return listarWrapadv(cfg.escritorio);
  const raiz = path.join(cfg.escritorio, 'CASOS'); const out = [];
  let fases = []; try { fases = fs.readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch (e) { return out; }
  for (const f of fases) {
    let casos = []; try { casos = fs.readdirSync(path.join(raiz, f.name), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.')); } catch (e) { continue; }
    for (const k of casos) out.push({ fase: f.name, nome: k.name, rel: f.name + '/' + k.name, pasta: path.join(raiz, f.name, k.name) });
  }
  return out;
}
/** Acha casos pelo nome (todas as palavras, sem acento), pelo titulo ou pelo numero do processo (DOSSIE ou caso.json). */
function buscar(termo, esc) {
  const todos = listar(esc); const t = semAcento(termo).trim();
  if (!t) return [];
  const exato = todos.filter((k) => semAcento(k.nome) === t || semAcento(k.rel) === t || (k.titulo && semAcento(k.titulo) === t));
  if (exato.length) return exato;
  const pal = t.split(/[\s_\-/]+/).filter(Boolean);
  const porNome = todos.filter((k) => pal.every((p) => semAcento(k.rel + ' ' + (k.titulo || '')).includes(p)));
  if (porNome.length) return porNome;
  const dig = t.replace(/\D/g, '');
  if (dig.length >= 7) {
    return todos.filter((k) => {
      if (k.numeroCnj && String(k.numeroCnj).replace(/\D/g, '').includes(dig)) return true;
      try { return fs.readFileSync(path.join(k.pasta, 'DOSSIE.md'), 'utf8').replace(/\D/g, '').includes(dig); } catch (e) { return false; }
    });
  }
  return [];
}
/** Caso a que pertence um arquivo: rel ("<fase>/<caso>" ou "<area>/<cliente>/<caso>"), ou null. */
function casoDoArquivo(arquivo, esc) {
  const cfg = cfgDe(esc);
  if (cfg.layout === 'wrapadv') {
    const raiz = cfg.escritorio;
    if (!arquivo || !c.dentroDe(arquivo, raiz)) return null;
    // Sobe do arquivo ate a raiz procurando o caso.json (o caso e a pasta mais proxima que o tem).
    let dir = path.resolve(String(arquivo));
    try { if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir); } catch (e) { dir = path.dirname(dir); }
    for (let i = 0; i < 64 && c.dentroDe(dir, raiz) && c.norm(dir) !== c.norm(raiz); i++) {
      if (fs.existsSync(path.join(dir, 'caso.json'))) {
        const rel = path.relative(path.resolve(raiz), dir).split(/[\\/]/);
        if (IGNORAR_WRAPADV.has(rel[0])) return null;
        return rel.join('/');
      }
      const pai = path.dirname(dir); if (pai === dir) break; dir = pai;
    }
    return null;
  }
  const raiz = path.join(cfg.escritorio, 'CASOS');
  if (!c.dentroDe(arquivo, raiz)) return null;
  const m = path.relative(path.resolve(raiz), path.resolve(String(arquivo))).split(/[\\/]/); // preserva maiusculas (Windows)
  return m.length > 2 ? m[0] + '/' + m[1] : null;
}
/** Pasta absoluta do caso que contem o arquivo, ou null. */
function pastaDoArquivo(arquivo, esc) {
  const rel = casoDoArquivo(arquivo, esc);
  return rel ? pastaDoRel(rel, esc) : null;
}
/** O arquivo esta dentro de alguma pasta de caso? */
function dentroDeCaso(arquivo, esc) {
  if (ehWrapadv(esc)) return !!casoDoArquivo(arquivo, esc);
  return c.dentroDe(arquivo, raizCasos(esc));
}
/** Caso arquivado? (pasta CASOS/Arquivados no classico; fase "arquivado" no caso.json do WrapAdv). */
function ehArquivado(arquivo, esc) {
  if (!ehWrapadv(esc)) return c.dentroDe(arquivo, path.join(raizCasos(esc), 'Arquivados'));
  const pasta = pastaDoArquivo(arquivo, esc);
  return !!pasta && faseDaPasta(pasta, esc) === 'Arquivados';
}
/** O arquivo esta na pasta pecas/ de um caso? */
function ehPecaDeCaso(arquivo, esc) {
  const pasta = pastaDoArquivo(arquivo, esc);
  if (!pasta) return false;
  return /^pecas([\\/]|$)/i.test(path.relative(pasta, path.resolve(String(arquivo))));
}

function lerVinculos() { return c.lerJSON(arqVinculos(), {}) || {}; }
function vincular(sessao, rel) {
  if (!sessao || !rel) return;
  const v = lerVinculos(); v[sessao] = { caso: rel, em: new Date().toISOString() };
  const chaves = Object.keys(v).sort((a, b) => String(v[b].em).localeCompare(String(v[a].em)));
  const out = {}; chaves.slice(0, 300).forEach((k) => { out[k] = v[k]; });
  c.gravarJSON(arqVinculos(), out);
}
function vinculado(sessao) { const v = lerVinculos()[sessao]; return v ? v.caso : null; }

module.exports = {
  listar, buscar, casoDoArquivo, vincular, vinculado, lerVinculos, semAcento, arqVinculos,
  raizCasos, pastaDoRel, nomeDoRel, faseDaPasta, pastaDoArquivo, dentroDeCaso, ehArquivado, ehPecaDeCaso,
  ehWrapadv, FASE_WRAPADV, IGNORAR_WRAPADV,
};
