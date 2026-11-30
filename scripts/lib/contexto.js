'use strict';
// Uso da memoria da conversa (contexto), em TOKENS usados. Hooks nao recebem esse numero; a statusline
// recebe (context_window) e grava em estado/contexto-<sessao>.json. Fallback: ler o "usage" da ultima
// resposta no transcript local. v0.8.1: o criterio do handoff e o limite absoluto em tokens
// (c.config().limiteContextoTokens, padrao 450 mil); o % fica so como informacao.
const fs = require('fs');
const path = require('path');
const c = require('./comum');

// Patamar do handoff: depois de disparar, so dispara de novo com +50 mil tokens. Aviso previo: 50 mil antes.
const PASSO_TOKENS = 50000;
const AVISO_ANTES = 50000;

function arqContexto(id) { return path.join(c.P.estado, 'contexto-' + String(id || 'sem-id').replace(/[^\w.-]/g, '_') + '.json'); }

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Tokens usados a partir do bloco context_window da statusline (ou null). */
function tokensDaStatusline(cw) {
  cw = cw || {};
  const u = cw.current_usage;
  if (u && typeof u === 'object') {
    const t = (num(u.input_tokens) || 0) + (num(u.cache_read_input_tokens) || 0) + (num(u.cache_creation_input_tokens) || 0);
    if (t > 0) return t;
  }
  for (const k of ['used_tokens', 'tokens_used']) if (num(cw[k]) != null) return Math.round(cw[k]);
  const pct = num(cw.used_percentage); const tam = num(cw.context_window_size);
  if (pct != null && tam) return Math.round((pct / 100) * tam);
  return null;
}

function gravarContexto(id, pct, tamanho, tokens) {
  try { c.gravarJSON(arqContexto(id), { pct, tamanho, tokens: tokens == null ? null : tokens, ts: Date.now() }); } catch (e) { /* ignora */ }
}

function tokensDoTranscript(transcript) {
  try {
    const st = fs.statSync(transcript);
    const n = Math.min(st.size, 400000);
    const fd = fs.openSync(transcript, 'r'); const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, st.size - n); fs.closeSync(fd);
    const linhas = buf.toString('utf8').split('\n').reverse();
    for (const l of linhas) {
      if (!l.includes('"usage"')) continue;
      try {
        const o = JSON.parse(l); const u = (o.message && o.message.usage) || o.usage;
        if (!u) continue;
        return (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      } catch (e) { /* linha cortada */ }
    }
  } catch (e) { /* sem transcript */ }
  return null;
}

/** So informativo: % da janela, se o tamanho for conhecido. Nao decide o handoff. */
function pctDoTranscript(transcript, tamanhoJanela) {
  const t = tokensDoTranscript(transcript);
  return t == null || !tamanhoJanela ? null : Math.round((t / tamanhoJanela) * 100);
}

/** Retorna {tokens, pct, fonte}; tokens null quando nao ha como saber. */
function usoContexto(ent) {
  const reg = c.lerJSON(arqContexto(ent.session_id), null);
  if (reg && Date.now() - reg.ts < 15 * 60e3) {
    const tok = num(reg.tokens) != null ? reg.tokens : (num(reg.pct) != null && num(reg.tamanho) ? Math.round(reg.pct / 100 * reg.tamanho) : null);
    if (tok != null) return { tokens: tok, pct: num(reg.pct), fonte: 'statusline' };
  }
  const t = ent.transcript_path ? tokensDoTranscript(ent.transcript_path) : null;
  const tam = reg && num(reg.tamanho);
  return { tokens: t, pct: t != null && tam ? Math.round((t / tam) * 100) : null, fonte: t == null ? null : 'transcript' };
}
module.exports = { usoContexto, gravarContexto, tokensDoTranscript, tokensDaStatusline, pctDoTranscript, PASSO_TOKENS, AVISO_ANTES };
