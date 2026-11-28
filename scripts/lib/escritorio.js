'use strict';
// Estrutura oficial do ESCRITORIO (fonte unica: o instalador e o SessionStart usam esta lista).
const fs = require('fs');
const path = require('path');
const { garantirDir } = require('./comum');

const PASTAS = [
  'CASOS/Ativos',
  'CASOS/Em an\u00e1lise',
  'CASOS/Arquivados',
  'PECAS/modelos',
  'PECAS/minhas-pecas/peticoes-iniciais',
  'PECAS/minhas-pecas/contestacoes',
  'PECAS/minhas-pecas/recursos',
  'PECAS/minhas-pecas/contratos',
  'PECAS/minhas-pecas/pareceres',
  'PECAS/minhas-pecas/outras',
  'ESTILO/amostras',
  'WIKI/raw',
  'WIKI/paginas/jurisprudencia',
  'WIKI/paginas/legislacao',
  'WIKI/paginas/doutrina',
  'WIKI/schema',
  'HANDOFFS',
  'MEMORIA',
  'EXPORTADOS',
  '_versoes',
];

// WrapAdv: a raiz e do app (area/cliente/caso, CLAUDE.md, PRAZOS.md, ESTILO/). O assistente so acrescenta
// as gavetas dele, sem CASOS/ nem PECAS/ (casos e pecas ficam dentro de cada caso do WrapAdv).
const PASTAS_WRAPADV = [
  'ESTILO/amostras',
  'ESTILO/modelos',
  'WIKI/raw',
  'WIKI/paginas/jurisprudencia',
  'WIKI/paginas/legislacao',
  'WIKI/paginas/doutrina',
  'WIKI/schema',
  'HANDOFFS',
  'MEMORIA',
  '_versoes',
];
// Do modelo do escritorio, so o que nao colide com o WrapAdv (origem -> destino relativos).
const MODELO_WRAPADV = [['ESTILO', 'ESTILO'], ['MEMORIA', 'MEMORIA'], ['WIKI', 'WIKI'], [path.join('PECAS', 'modelos'), path.join('ESTILO', 'modelos')]];

const pastasDoLayout = (layout) => (layout === 'wrapadv' ? PASTAS_WRAPADV : PASTAS);

/** Cria pastas que faltam e copia arquivos do modelo que nao existem (nunca sobrescreve). */
function garantirEscritorio(raiz, modelo, layout) {
  const criados = [];
  for (const p of pastasDoLayout(layout)) {
    const d = path.join(raiz, p);
    if (!fs.existsSync(d)) { garantirDir(d); criados.push(p + '/'); }
  }
  if (modelo && fs.existsSync(modelo)) {
    if (layout === 'wrapadv') {
      for (const [o, d] of MODELO_WRAPADV) {
        const origem = path.join(modelo, o);
        if (fs.existsSync(origem)) { garantirDir(path.join(raiz, d)); copiarSemSobrescrever(origem, path.join(raiz, d), raiz, criados); }
      }
    } else copiarSemSobrescrever(modelo, raiz, raiz, criados);
  }
  return criados;
}
function copiarSemSobrescrever(origem, destino, raiz, criados) {
  for (const nome of fs.readdirSync(origem)) {
    const o = path.join(origem, nome), d = path.join(destino, nome);
    if (fs.statSync(o).isDirectory()) { garantirDir(d); copiarSemSobrescrever(o, d, raiz, criados); }
    else if (!fs.existsSync(d)) { fs.copyFileSync(o, d); criados.push(path.relative(raiz, d)); }
  }
}
module.exports = { PASTAS, PASTAS_WRAPADV, pastasDoLayout, garantirEscritorio };
