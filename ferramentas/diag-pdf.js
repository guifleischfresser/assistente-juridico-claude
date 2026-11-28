// Diagnóstico temporário: pdfPaginas (com nova tentativa) no Windows com HOME novo (não fazer merge).
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const linhas = ['A responsabilidade do fornecedor de servicos e objetiva e tem fundamento consti-', 'tucional na defesa do consumidor.'];
const ops = linhas.map((l, i) => 'BT /F1 11 Tf 50 ' + (800 - i * 16) + ' Td (' + l + ') Tj ET').join('\n');
const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
  '<< /Length ' + Buffer.byteLength(ops) + ' >>\nstream\n' + ops + '\nendstream'];
let pdf = '%PDF-1.4\n'; const offs = [];
objs.forEach((o, i) => { offs.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
const xref = Buffer.byteLength(pdf);
pdf += 'xref\n0 6\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-pdf-'));
const cru = {}, lib = {};
const codigo = 'const x = require(' + JSON.stringify(path.join(__dirname, '..', 'scripts', 'lib', 'extrair.js')) + ').pdfPaginas(process.argv[1], false, { silencioso: true }); process.stdout.write(x.pags.join(""));';
for (let i = 0; i < 40; i++) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-home-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const arq = path.join(dir, 'h' + i + '.pdf'); fs.writeFileSync(arq, pdf, 'latin1');
  const a = spawnSync('pdftotext', ['-enc', 'UTF-8', '-layout', arq, '-'], { encoding: 'utf8', env });
  const ka = a.status === 0 && /consti/.test(a.stdout) ? 'ok' : 'quebrou ' + a.status; cru[ka] = (cru[ka] || 0) + 1;
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-home-'));
  const b = spawnSync(process.execPath, ['-e', codigo, arq], { encoding: 'utf8', env: { ...process.env, HOME: home2, USERPROFILE: home2 } });
  const kb = b.status === 0 && /consti/.test(b.stdout) ? 'ok' : 'falhou ' + b.status + ' ' + (b.stderr || '').slice(0, 200); lib[kb] = (lib[kb] || 0) + 1;
}
console.log('pdftotext direto:', JSON.stringify(cru));
console.log('pdfPaginas (com nova tentativa):', JSON.stringify(lib));
if (Object.keys(lib).some((k) => k !== 'ok')) process.exit(1);
