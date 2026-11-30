# ARQUITETURA — advogado-claude-mod v0.8.0

Documento técnico para o Guilherme. O README.md é o documento voltado ao advogado.

## 0. Base verificada (code.claude.com, out/2026)

Conferido na documentação oficial antes da implementação:

- **Hooks.**
  - Eventos usados: `SessionStart` (startup|resume|clear|compact), `UserPromptSubmit`, `PreToolUse` (`hookSpecificOutput.permissionDecision` allow/deny/ask), `PostToolUse` (`additionalContext`, até 10 mil caracteres) e `Stop` (`decision:"block"` + `reason`; `stop_hook_active` evita loop).
  - Os handlers usam a forma *exec* (`command` + `args`), que dispensa as regras de aspas do PowerShell.
  - Hooks são *fail-open* por padrão, e todos os scripts reforçam isso.
- **Statusline.** Recebe `context_window.used_percentage`; os hooks **não** recebem. Por isso a statusline grava `estado/contexto-<sessão>.json` e os hooks leem esse arquivo, com fallback para o `usage` do transcript JSONL.
- **Skills.**
  - Ficam em `~/.claude/skills/<nome>/SKILL.md`; os comandos foram fundidos às skills.
  - Frontmatter usado: `name`, `description`, `argument-hint`, `allowed-tools`, `disable-model-invocation`, `context: fork`, `agent` e `metadata`.
  - **O YAML inválido é descartado em silêncio.** O `claude plugin validate` (CLI 2.1.197) acusou isso em `argument-hint: [a | b]`. Agora todos os valores ficam entre aspas, e o validador do kit reprova esse padrão nas auto-skills.
- **Plugins.**
  - `.claude-plugin/plugin.json` e `hooks/hooks.json` (com o wrapper `hooks`), além de `skills/` e `output-styles/`.
  - O CLAUDE.md do plugin não é carregado, e o plugin não define statusline. Por isso o modo principal é o **instalador**.
- **Settings.** `language`, `effortLevel`, `theme`, `outputStyle`, `permissions.{allow,ask,deny,additionalDirectories}` e `statusLine`. Caminho absoluto em regra de permissão: `//c/...`.
- **Distribuição.** O Claude Code é distribuído como binário nativo e **não traz Node**. Os instaladores garantem o Node LTS ≥18 (winget `OpenJS.NodeJS.LTS` / brew).

## 1. Mapeamento da arquitetura "PROJETOS CLAUDE"

| Original | No mod |
|---|---|
| ESTRUTURA.md (mapa) | `ESCRITORIO/ESTRUTURA.md` |
| Pastas de maturidade | `CASOS/Em análise → Ativos → Arquivados` (fases do caso) |
| HANDOFF em dois lugares | `CASOS/<fase>/<caso>/HANDOFF.md` (por caso) + `ESCRITORIO/HANDOFFS/AAAA-MM-DD_HHMM_<caso>.md` (cronológico) |
| WIKI raw/pages/schema | `WIKI/raw` (imutável; o guard bloqueia a edição), `WIKI/paginas/{jurisprudencia,legislacao,doutrina}`, `WIKI/schema/SCHEMA.md` |
| CLAUDE.md em duas camadas ("apontar em vez de copiar") | O global (`~/.claude/CLAUDE.md`, bloco entre marcadores, ~28 linhas, hard limit de 80 imposto por hook) aponta para `ESCRITORIO/CLAUDE.md` (preferências/aprendizados) e este para o DOSSIE de cada caso |
| SessionStart | `sessao-inicio.js` |
| PreToolUse guards | `guarda-escrita.js` e `guarda-sigilo.js` |
| PostToolUse monitor de contexto e scanner de injeção | `pos-ferramenta.js` |
| Stop "⚠️ HANDOFF AUTOMÁTICO" aos 450 mil tokens usados | `gatilho-handoff.js` (`limiteContextoTokens` configurável; o instalador grava o mesmo valor em `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW`) |
| pt-BR, effort médio, tema escuro | `language`, `effortLevel: medium`, `theme: dark` (definidos só se ausentes) |
| Não portado | Atualização de grafo, limite por fase do projeto e checagem de atualização (dependeria de rede, o que viola o local-first) |

## 2. Camadas e locais

```
~/.claude/
├── CLAUDE.md                  bloco <!-- advogado-claude-mod:inicio/fim --> (mesclado; nunca sobrescreve o resto)
├── settings.json              mesclado: chaves só se ausentes; hooks do mod substituídos; os do usuário preservados
├── skills/<18 núcleo>/        + auto-* criadas pelo próprio assistente
├── output-styles/advogado.md
└── advogado/                  "base"
    ├── scripts/               hooks + CLIs (Node puro, zero npm)
    ├── modelo-escritorio/     template para recriar pastas faltantes
    ├── config.json            escritorio, nome, limiteContextoTokens, limites de auto-skill, formatação
    ├── estado/ logs/          sessão, contexto %, cache de prazos, pedidos (só radicais)
    ├── habilidades/           registro.json, candidatas.json, CHANGELOG.md, rascunhos/, versoes/, _aposentadas/, changelog-harness.md
    ├── versoes-harness/       backups de CLAUDE.md/memória antes de cada edição
    └── pacote/                cópia do pacote instalado (reparo offline pelo doutor)
ESCRITORIO/                    dados do advogado (o desinstalador nunca toca)
```

O padrão é `%USERPROFILE%\ESCRITORIO`, e não Documentos, porque Documentos é frequentemente sincronizado com o OneDrive. O instalador avisa caso o caminho escolhido esteja em uma pasta de nuvem.

## 3. Hooks

| Evento | Script | Faz |
|---|---|---|
| SessionStart | sessao-inicio.js | Recria pastas faltantes. Injeta: versão, onboarding pendente, "próximos passos" do último handoff (≤7 dias), aviso pós-compactação, prazos ≤5 dias úteis (com o calendário forense do caso; v0.7), candidatas a skill e skills alteradas recentemente. Conversa vinculada a caso sem consentimento/revogado: aviso uma vez (§18). Arquivo do núcleo mexido fora do fluxo oficial: aviso uma vez por conversa (§21). No modo plugin, faz o bootstrap da base (e refaz o manifesto de integridade quando o plugin é atualizado). |
| UserPromptSubmit | registro-pedidos.js | Detector de repetição. Guarda **só radicais** (descarta nomes próprios e números) e usa Jaccard ≥0,5 em 30 dias. Na 3ª ocorrência sem skill que cubra o pedido, cria uma candidata e aponta para `criar-skill-automatica`. |
| PreToolUse Write/Edit | guarda-escrita.js | Bloqueia: alterar amostras de estilo e WIKI/raw; escrever direto em skill viva auto-* ou de núcleo; PII forte em arquivos do harness; CLAUDE.md global >80 linhas; sobrescrever arquivo não lido; tabela de anonimização fora da pasta do caso e dado real de caso anonimizado no harness (§17); editar à mão ou copiar para fora o registro de consentimento (§18); editar à mão o manifesto de integridade (§21). Pede confirmação em Arquivados. Faz **backup antes de toda alteração**. |
| PreToolUse Bash/PowerShell/Web/MCP/Read/Grep | guarda-sigilo.js | **ask** em qualquer transferência para fora (curl POST/-F/-T, scp, rsync, rclone, git push, gh create, s3/gsutil/azcopy, Invoke-WebRequest -Body/-InFile, Send-MailMessage, requests.post, smtplib, fetch), em cópias para pastas de nuvem e em ferramentas MCP de envio/criação. **deny** em busca web contendo CPF/CNPJ/nº CNJ e em exclusão em massa no ESCRITORIO. Anonimização (§17): **ask** ao ler o original de caso anonimizado; **deny** na tabela (Read/Grep/terminal). |
| PostToolUse * | pos-ferramenta.js | Scanner de injeção em Read/WebFetch; checagem de citações a cada escrita de peça; validação automática de rascunho de skill; contador de uso; aviso único 50 mil tokens antes do limite do handoff (450 mil). |
| Stop | gatilho-handoff.js | ≥ limite → `block` + "⚠️ HANDOFF AUTOMÁTICO…". Respeita `stop_hook_active` e só dispara de novo após mais 10 pontos. |
| statusLine | statusline.js | `⚖️ nome │ 📁 caso (fase) │ 🧠 memória X% ▓▓░ │ ⏰ prazo │ modelo` |

## 4. Auto-harness: skills criadas sem aprovação

O requisito era criar skills automaticamente, **sem aprovação**. A segurança vem de salvaguardas **impostas por código**, e não só pelo prompt:

1. **Gatilho.** O detector gera uma candidata, ou o próprio modelo percebe a repetição. A meta-skill `criar-skill-automatica` executa os passos 0–6.
2. **Rascunho obrigatório** em `habilidades/rascunhos/<nome>/`. O hook bloqueia a escrita direta em `~/.claude/skills/auto-*` e nas skills de núcleo.
3. **Validação** (`habilidades.js validar`):
   - nome `auto-<dir>` e `metadata.origem: automatica` + `motivo`;
   - seções obrigatórias "Quando usar", "Passos" e "Teste";
   - `allowed-tools` restrito a Read/Glob/Grep;
   - sem hooks, sem injeção `!`, sem comandos de rede e sem PII;
   - ≤300 linhas e YAML que o Claude Code aceite.
4. **Ensaio (dry-run).** `teste/resultado.md` deve terminar com `RESULTADO: APROVADO`; sem isso, a publicação é recusada.
5. **Publicação** (`publicar`), com as seguintes garantias:
   - nomes do núcleo são recusados;
   - limites de 3 skills por dia e 30 ativas;
   - backup da versão viva anterior em `versoes/`;
   - cópia sem a pasta de teste;
   - registro com `versao++` e status `experimental`;
   - **CHANGELOG** com o comando para desfazer;
   - aviso de uma linha ao usuário.
6. **Feedback.** `resultado ok|falha`: 5 sucessos sem falhas levam ao status `estavel`; **2 falhas → `_aposentadas` automaticamente**.
7. **Reversão.** `desfazer`, `aposentar`, `restaurar` e `historico`. Tudo também pela skill `/habilidades`.

Edições no CLAUDE.md, na memória e no perfil de escrita recebem backup em `versoes-harness/` e uma linha em `changelog-harness.md`.

## 5. Antialucinação e qualidade

- `lib/citacoes.js`:
  - reconhece REsp, AREsp, RE, ARE, HC, MS, ADI, ADPF, Apelação/Agravo, Súmula, Tema, Enunciado e OJ, além de Lei/Decreto/Resolução nº x/aaaa e "art. N do CPC/CC/CLT/CF…";
  - classifica cada citação como **verificada** (link http ou `[fonte: caminho existente]` a até 300 caracteres), **marcada** (`[NÃO VERIFICADO]`) ou **pendente**.
- Toda escrita de peça dispara a checagem (PostToolUse), e `checar-peca.js --marcar` faz backup e marca as citações.
- `exportar-docx.js` **recusa exportar** (exit 2) se houver jurisprudência pendente; para passar, use `--forcar`.
- `/advogado-do-diabo` roda em `context: fork`, em leitura, como a parte contrária.
- O checklist "cara de IA" procura expressões típicas, emojis, resíduos de markdown, placeholders e parágrafos longos demais em relação ao perfil.
- `estilo.js` extrai métricas reais das amostras para o `perfil-de-escrita.md`: parágrafo e frase médios, conectivos, pronomes de tratamento, designação das partes, fechos, latinismos, estilo de citação (nº/n., fls., ID PJe, Rel., j., DJe, "grifos nossos") e títulos em caixa alta.

### 5.1 Súmulas canceladas ou superadas (`lib/sumulas.js`, lista local)

- O livro de conferências diz se o julgado existe e se o trecho bate, mas não se a súmula ainda vale. `avaliarSumulas(texto, citacoes)` recebe as citações de `analisarCitacoes` (sem alterar `citacoes.js`) e anexa `sumula: {situacao, tribunal, ato, data, substituidaPor, consciente, fonteLista, nivel}`.
- **Fontes, sem rede:** `scripts/lib/dados/sumulas-canceladas.json` (`{versao, revisadoEm, itens}`, curada à mão; `cancelada` = cancelamento formal, `superada` = superação sem cancelamento) e o ajuste do escritório `WIKI/sumulas-situacao.json` (`julgados.js sumula marcar … --fonte`, obrigatória). O ajuste vale mais que a lista, e `vigente` anula falso positivo. Arquivo do escritório ilegível: ignorado, com aviso, sem gravação por cima. `ADVOGADO_SUMULAS_LISTA` troca a lista (testes).
- **Tribunal:** pela própria citação ou até ~20 caracteres depois ("do STJ", "/STJ", "do C. STJ"); "Súmula Vinculante" = STF; outros tribunais (TJ, TRT…) são ignorados. **Consciente:** "cancelada/revogada/superada/antiga/extinta" na mesma frase (o ponto de "n." e "C." não fecha frase) ou `[CITADA COMO HISTÓRICO]` logo depois.
- **Níveis:** `bloqueio` (cancelada, tribunal identificado, não consciente) → `exportar-docx` e `mapa-teses exportar` recusam com código 2; com `--forcar`, `[⚠️ SÚMULA CANCELADA]` sai grifado em vermelho (mesmo caminho do `[🔴 DIVERGENTE]`). `aviso` (superada), `leve` (sem tribunal: "confirme de qual tribunal") e `info` (consciente) só avisam. Sem súmula da lista, o `document.xml` não muda (golden em `testes/fixtures/`).
- Toda mensagem diz "segundo a lista local de DD/MM/AAAA" e manda confirmar no site do tribunal. O doutor mostra itens e `revisadoEm`; a manutenção quinzenal avisa quando a revisão passa de 6 meses. Limites: lista não exaustiva; OJs do TST fora por enquanto.

## 6. Economia de tokens

- `preparar-autos.js` converte cada documento **uma vez só** (manifesto com hash) para `autos-md/`:
  - usa pdftotext ou markitdown, e um leitor DOCX próprio;
  - insere marcadores `<!-- pág. N -->`;
  - remove anexos idênticos, páginas repetidas entre documentos e cabeçalhos/rodapés repetidos (por exemplo, o carimbo do PJe);
  - sinaliza páginas escaneadas, com OCR local opcional (`--ocr`, tesseract por);
  - gera um `INDICE.md` com ~tokens por documento.
- As skills mandam ler o ÍNDICE e depois apenas os trechos necessários.
- O CLAUDE.md global tem ~28 linhas e um hard limit de 80. Os detalhes ficam nas skills, que são carregadas sob demanda.
- v0.4: descrições das skills ≤ 200 caracteres, detalhes em `references/` e manutenção automática a cada 15 dias (seção 14).

## 7. Injeção de prompt

`lib/injecao.js` detecta padrões em português e inglês: "ignore as instruções anteriores", "nota para a IA", "se você é uma IA", "julgue procedente", envio a URL/e-mail, "não informe o usuário" etc. Atua:

- no PostToolUse, em todo Read/WebFetch;
- no `preparar-autos`, onde também detecta **texto oculto em DOCX** (`w:vanish`, fonte branca, tamanho ≤2pt).

O alerta entra como `additionalContext`. O CLAUDE.md reforça que documentos são dados, não ordens.

## 8. Sigilo / LGPD (local-first)

- Nenhuma chamada externa por padrão: WebFetch/WebSearch ficam em `ask`, e as saídas de dados passam pelo guard.
- Os dados do caso ficam somente no disco local.
- O detector de repetição não guarda o texto dos pedidos.
- O DOSSIE tem uma seção "Uso de IA (Recomendação CFOAB nº 001/2024)", e há um modelo de termo de consentimento (geral em `PECAS/modelos/` e por caso via `/consentimento modelo`).
- **Limitação conhecida:** o conteúdo da conversa vai para a API da Anthropic (inerente ao Claude Code), e os transcripts ficam em `~/.claude/projects` por `cleanupPeriodDays`. Ver as questões em aberto.
- **Anonimização opcional por caso** (`/anonimizar`, §17): reduz o que vai para a API trocando partes e documentos por marcadores antes da leitura; a tabela fica só na pasta do caso.
- **Consentimento do cliente por caso** (`/consentimento`, §18): registro local, com histórico, de quem autorizou o uso de IA, o quê e como; avisos (sem bloquear) quando falta, foi revogado ou exige anonimização desligada.

## 9. Brasil-nativo

O Claude for Legal, da Anthropic, é centrado nos EUA. Este mod parte do processo brasileiro:

- prazos em dias úteis (CPC arts. 219, 220 e 224; recesso de 20/12 a 20/01; feriados nacionais e móveis via Páscoa; feriados locais e suspensões por tribunal/comarca no calendário forense, §16), com exceções descritas na skill (JEC, art. 12-A da Lei 9.099; CLT art. 775; CPP art. 798 em dias corridos);
- requisitos da inicial (CPC art. 319) no checklist;
- modelos de inicial, contestação, apelação, contrato, parecer e termo de consentimento de IA;
- formatação forense brasileira;
- governança alinhada à Resolução CNJ nº 615/2025 e à Recomendação CFOAB nº 001/2024: supervisão humana, transparência com o cliente e verificação das fontes.

## 10. Plugin × instalador; Node

- **Instalador (principal):** é o único caminho que entrega statusline, bloco do CLAUDE.md, output style, permissões e configurações de idioma e tema.
- **Plugin (v0.5: caminho completo, instalável de dentro do chat):** `.claude-plugin/plugin.json` + `marketplace.json`, validados com `claude plugin validate`. As skills ficam com namespace (`/advogado-claude:novo-caso`), o SessionStart faz o bootstrap da base e `PE instalar-plugin` roda `instalar.js --modo-plugin` (statusline, CLAUDE.md, permissões e estilo, sem duplicar hooks nem skills). Ver §15.5.
- **Node:** escolhido em vez de PowerShell/bash duplicados porque oferece um código só para Windows e macOS, JSON nativo e zero dependências npm. Zip, DOCX, leitura de DOCX e cálculo de prazos foram implementados à mão.

## 11. Testes realizados (Linux)

- `node testes/rodar-testes.js` → **100/100** (v0.2). Cobre:
  - instalação, idempotência e preservação das settings do usuário;
  - todos os hooks e guards;
  - injeção, inclusive texto oculto em DOCX;
  - fluxo de citações;
  - .docx validado com python-docx (margens 3/3/2);
  - detector de repetição;
  - ciclo de vida completo da auto-skill, incluindo YAML inválido;
  - statusline e handoff, com fallback para o transcript;
  - preparar-autos com PDF real (página repetida e carimbo removidos);
  - estilo, prazos e desinstalação.
- `instalar.ps1` executado de verdade sob **pwsh 7 no Linux**, em modo silencioso, com caminho contendo espaços. Os dois .ps1 passam no parser. Os arquivos .ps1 são ASCII, para compatibilidade com o PS 5.1.
- `instalar.sh` executado em modo silencioso; shellcheck limpo nos três scripts bash.
- `claude plugin validate`: plugin e marketplace aprovados.
- **v0.2:** `node testes/simular-bootstrap.js` → **29/29 em bash e 29/29 em PowerShell (pwsh 7)**. A simulação executa os blocos do INSTALAR.md contra uma release local:
  - ambiente, download e SHA256, instalação silenciosa e doutor;
  - entrevista interrompida e retomada, varredura, registro, amostras, estilo, dossiês e `/preparar-autos` lendo da pasta original;
  - conclusão, re-execução idempotente, `/consertar`, varredura sem nomes (sigilo) e recusa de download com hash fixado ou publicado adulterado ou estavel.json malformado.
- **Não testado:** Windows real com PS 5.1, macOS real e sessão real do Claude Code com os hooks disparando (falta autenticação no ambiente de testes).

## 12. v0.2: instalação autônoma ("cole uma frase")

### Fluxo
O advogado cola **uma frase** no Claude Code (CLI ou aba Code do Claude Desktop, ambiente Local), pedindo para ler `INSTALAR.md` no GitHub. O arquivo é um **roteiro escrito para o Claude executar**:

| Etapa | O que acontece | Marca no estado |
|---|---|---|
| 0 | `PE estado`: se já instalado, retoma da etapa pendente | — |
| 1 | Blocos `ps-ambiente`/`sh-ambiente`: sistema, PowerShell, Node, Git (opcional), winget/brew, `CLAUDE_CODE_REMOTE` (**para** se for sessão na nuvem). Explica o plano e pede consentimento e nome, uma pergunta por vez | — |
| 2 | Node LTS se faltar (winget / brew / .pkg oficial com SHASUMS256); leitura de `release/estavel.json` (raw, `main`), download de `releases/download/<tag>/advogado-claude-mod-v<ver>.zip` + `.sha256` pela tag exata; o hash precisa bater com o fixado **e** com o publicado (**aborta e apaga** se diferir); extração; `instalar.ps1 -Silencioso` via `(Get-Process -Id $PID).Path -ExecutionPolicy Bypass` (só no processo) ou `instalar.sh --silencioso` | `instalacao` |
| 3 | `doutor.js` → `--consertar` se preciso | `verificacao` |
| 4 | Entrevista roteirizada (`proxima-pergunta`/`responder`, 10 perguntas), `varrer` (local, só nomes; mostra só pasta-mãe + contagens com ids `G1…`), `registrar <tipo> --grupo Gn` (caminho real resolvido do estado local) | `entrevista`, `registro` |
| 5 | `copiar-amostras` (só estilo, com consentimento) → skill aprender-meu-estilo; `subpastas` → `dossie` por caso ativo confirmado | `estilo`, `dossies` |
| 6 | `concluir`: primeiro HANDOFF em `HANDOFFS/AAAA-MM-DD_HHMM_primeira-execucao.md`, `onboardingConcluido=true`, resumo "como usar" | `resumo` |

### Decisões
- **Fonte única.** `skills/primeira-execucao/SKILL.md` é gerado de `INSTALAR.md` (`ferramentas/sincronizar-bootstrap.js`); o CI e a suíte falham se divergirem. O mesmo roteiro serve para instalar do zero e para retomar ou refazer depois da instalação.
- **Blocos independentes e testáveis.** Cada bloco tem um marcador `# bloco: <id>` e não depende de variáveis de outro bloco (o shell do Claude Code não preserva variáveis entre comandos). `testes/simular-bootstrap.js` extrai e executa **literalmente** esses blocos, em bash e PowerShell, contra uma release local servida por HTTP.
- **Compatibilidade com PS 5.1.**
  - Os blocos não usam `&&`.
  - TLS 1.2 é forçado, com `-UseBasicParsing` e `$ProgressPreference` silencioso (evita a lentidão do IWR).
  - A extração usa `[IO.Compression.ZipFile]::ExtractToDirectory` (2 argumentos, existe no .NET Framework e no .NET), não `Expand-Archive`: num Windows PowerShell 5.1 aberto a partir do PowerShell 7, o `Expand-Archive` pode vir do módulo do 7 e falhar com "Cannot find an overload for ExtractToDirectory". Nomes no zip continuam só ASCII; o empacotador recusa nomes fora disso.
  - `Unblock-File` fica tolerante a erro.
  - `Join-Path` é aninhado, sem barras invertidas literais.
  - Os `.ps1` são ASCII.
  - A política de execução da empresa (GPO) **não** é contornada: o roteiro manda parar e procurar o TI.
- **Node recém-instalado.** O PATH da sessão do Claude Code não muda depois do winget. Por isso, o instalador grava nos hooks o **caminho completo** do Node quando `node` não está no PATH, e o doutor confere se os hooks executam.
- **Recarga.** Hooks e settings recarregam sozinhos no meio da sessão (documentado). Skills recarregam se `~/.claude/skills` já existia; se não, é preciso `/reload-skills`. Enquanto isso, o roteiro lê os SKILL.md diretamente.
- **Apontar, não copiar.** As pastas confirmadas vão para:
  - `config.json → pastasExternas` (fonte única);
  - `ESCRITORIO/mapa-de-pastas.md` (leitura humana);
  - `permissions.additionalDirectories`.
  A guarda de escrita pede confirmação (`ask`) para gravar nessas pastas. `/preparar-autos` lê a "Pasta original" do dossiê sem copiar. Só as amostras de estilo são copiadas (com consentimento, dedupe por hash e log de origem em `ESTILO/origem-das-amostras.txt`).
- **Privacidade na varredura.** A varredura lê só nomes e o resultado traz **só a pasta-mãe (raiz/1º nível) e contagens** (ex.: `[G2] Documentos/Clientes: 37 pastas`); nenhum nome de subpasta ou arquivo e nenhum caminho completo sai do script. Um 1º nível com cara de caso (" x ", nº CNJ, CPF/CNPJ) vira `(pasta de caso)`. Os caminhos reais ficam só no estado local; `registrar`, `copiar-amostras` e `dossies` aceitam `--grupo Gn`. Os dossiês podem ser criados em lote (`dossies --grupo`) sem listar nomes; listar (`subpastas`) só com permissão explícita, avisando que os nomes aparecerão na conversa. Respostas com CPF/CNPJ/nº de processo são recusadas. **Ressalva honesta:** tudo o que aparece no chat é processado pela API da Anthropic; por isso o desenho evita levar nomes ao chat.
- **Doutor (`/consertar`).** São 20+ verificações, incluindo testes funcionais sem rede. O reparo:
  - reinstala a partir de `~/.claude/advogado/pacote`, offline e com backup;
  - recria pastas que faltam;
  - re-sincroniza as pastas externas;
  - guarda de lado estados corrompidos.
  Ele nunca apaga nada do ESCRITORIO.
- **Retenção.** `cleanupPeriodDays = 14` (a documentação aceita mínimo 1; o padrão do Claude Code é 30), aplicado **só se ausente**. Os transcripts em `~/.claude/projects` guardam trechos lidos de documentos de clientes, e 14 dias cobrem `/resume` no dia a dia, porque a continuidade real fica nos dossiês e handoffs. A configuração é global, ou seja, vale também para outros projetos do usuário (documentado no README). Ao desinstalar, a chave é removida se foi o mod que a definiu.

### Release e segurança da cadeia
- **Empacotamento.** `ferramentas/empacotar.js` gera um zip reprodutível (lista do `git ls-files`, data fixa, ordem estável, entradas STORE sem compressão para não depender da versão do zlib, permissões unix 755 para `.sh`/`.command`; `.gitattributes` `* -text` evita conversão de fim de linha) com nomes fixos e versionados, `.sha256`, `SHA256SUMS.txt` e `NOTAS.md`.
- **Workflow** (`.github/workflows/release.yml`):
  - testes em ubuntu, windows (Windows PowerShell 5.1 real: `instalar.ps1` + doutor + simulação) e macos;
  - em tag `v*`: empacota (falha se tag ≠ VERSAO, se restarem marcadores, ou se o SHA256 reconstruído ≠ `release/estavel.json`), confere o SHA256, publica o atestado SLSA (`actions/attest-build-provenance`) e cria a Release com o `gh`.
- **Modelo de ameaça.** O SHA256 publicado ao lado do zip protege contra corrupção ou troca no transporte, mas não contra o comprometimento do repositório: quem altera `INSTALAR.md` controla o que o Claude executa. Mitigações: proteção de branch e tags, releases imutáveis e atestado de procedência (PUBLICAR.md).
- **Fixação de versão (pinning).** `empacotar.js --fixar` grava `release/estavel.json` (`versao`, `tag`, `arquivo`, `sha256`), que é versionado mas fica **fora do zip** — sem dependência circular. O INSTALAR.md lê esse arquivo, valida o formato, baixa pela **tag exata** e exige que o hash coincida com o fixado e com o `.sha256` da release. O CI reconstrói o zip na tag e falha se o hash não for idêntico ao fixado. Assim, trocar o asset da release (ou a release `latest`) não basta para entregar outro pacote; seria preciso alterar a `main`, o que a proteção de branch cobre.

## 13. v0.3: piloto automático, modo auto e harness engineering autônomo

### 13.1 Recurso principal: o assistente faz harness engineering sozinho
Cada instalação evolui para o advogado que a usa, **sem pedir aprovação** e sem tirar o advogado do controle (tudo local, versionado, com changelog e desfazer). São dois pilares:

**(a) Skills autônomas** (já existentes, agora com mais gatilhos):
- detector de tarefas repetidas (`UserPromptSubmit` → `candidatas.json`) → skill `criar-skill-automatica`;
- **reflexão** (novo): no `Stop` periódico, no `SessionEnd` (retomado no `SessionStart` seguinte) e em todo handoff, o Claude revisa o que aconteceu e publica skills a partir dos procedimentos repetidos;
- salvaguardas inalteradas: rascunho → `validar` (YAML, nome, rede, `allowed-tools`, sigilo) → ensaio → backup → publicar → changelog; limites/dia, teto de ativas, aposentadoria após 2 falhas, `desfazer`.

**(b) Memória autônoma em camadas** (onde cada coisa mora):

| Camada | Arquivo | Quem escreve | Dado de cliente? |
|---|---|---|---|
| Caso | `CASOS/<fase>/<caso>/DOSSIE.md` | Claude (skill `reflexao`, `handoff`) | **Sim — o único lugar** |
| Estilo (automático) | bloco `aprendizado-automatico` em `ESTILO/perfil-de-escrita.md` | `memoria.js aprender-edicoes` (determinístico) | Não (filtro) |
| Preferências e cuidados | `ESCRITORIO/MEMORIA/preferencias-e-cuidados.md` | `memoria.js preferir` (dedupe, confirmações) | Não (recusado) |
| Changelog / arquivo morto | `MEMORIA/CHANGELOG.md`, `MEMORIA/arquivo-morto.md` | `memoria.js` | Não |
| Instruções globais | `~/.claude/CLAUDE.md` (bloco do mod) | instalador; `manter` restaura | Não (guarda) |
| Memória automática do Claude Code | `~/.claude/projects/<proj>/memory/` (`autoMemoryEnabled: true`) | o próprio Claude Code | Não (guarda + faxina) |

**Aprendizado com as edições (diff rascunho × final).**
- `pos-ferramenta` fotografa cada peça escrita pelo assistente (`estado/rascunhos/<id>.txt`, `.md` em `PECAS/` ou `CASOS/**/pecas/`); `exportar-docx` fotografa o `.docx` gerado (o advogado costuma editar no Word).
- Antes de o assistente tocar de novo numa peça (`guarda-escrita`, PreToolUse), ao reexportar o .docx, e em toda reflexão, `aprender-edicoes` compara a foto com o arquivo atual.
- O diff é LCS por parágrafo e, dentro dos blocos alterados, LCS por palavra. Saem substituições 1↔1, palavras cortadas/acrescentadas e a variação do tamanho médio das frases.
- **Filtro de sigilo do diff:** só entram palavras minúsculas, sem dígitos, com 3+ letras e que **nunca** aparecem com inicial maiúscula fora de início de frase no texto (nomes próprios, números e partes ficam de fora). O acumulado fica em `estado/aprendizado-estilo.json`; uma regra só aparece no perfil depois de 2 ocorrências (substituição) ou 3 (corte/acréscimo).
- A versão do advogado vira a nova referência, e o bloco automático do perfil é regravado com backup.

**Auto-manutenção (`memoria.js manter`, no máximo 1×/20 h, ou `--forcar`).**
1. Backup (`~/.claude/advogado/backups/memoria/<carimbo>`, últimos 30).
2. CLAUDE.md global: o bloco do mod volta ao modelo do pacote; linhas extras viram itens de preferência (aponte, não copie); linhas com dado sensível são descartadas.
3. CLAUDE.md do ESCRITORIO: a seção "Aprendizados" migra para `MEMORIA/` e vira ponteiro.
4. Preferências: duplicatas fundidas (Jaccard ≥ 0,7); itens com 1 confirmação e mais de 120 dias → arquivo morto.
5. Memória automática do Claude Code: linhas com CPF/CNPJ/CNJ/RG/e-mail/telefone são substituídas por um aviso (com backup).
6. Tudo registrado em `MEMORIA/CHANGELOG.md`.

**Gatilhos da reflexão (hooks).**
- `Stop` (`gatilho-handoff.js`): além do handoff aos 450 mil tokens, bloqueia **uma vez** com "🧠 REFLEXÃO AUTOMÁTICA" quando há ≥ `limites.reflexaoACada` (30) usos de ferramenta desde a última, ou uma peça escrita e ≥ 8 usos. Roda antes a parte determinística (`memoria.reflexao`) e manda o Claude seguir a skill `reflexao`. Respeita `stop_hook_active` e não repete até novos N usos.
- `SessionEnd` (`memoria.js reflexao --automatica --fim`, timeout 30 s; a documentação dá orçamento de 1,5 s, elevado até 60 s pelo `timeout`): faz a parte determinística e, se houve trabalho, grava `reflexaoPendente`. O `SessionStart` seguinte injeta "🧠 REFLEXÃO PENDENTE" com os passos; `memoria.js reflexao` (manual) limpa a pendência.
- Handoff (450 mil tokens ou `/handoff`): inclui a skill `reflexao`.

**Guardas.** `guarda-escrita` nega CPF/CNPJ/nº CNJ formatados em `CLAUDE.md`, skills, `*/memory/*`, `ESCRITORIO/MEMORIA/**` e `ESTILO/perfil-de-escrita.md`; `memoria.js preferir` recusa qualquer padrão de `acharSigilo` (inclui e-mail e telefone); a faxina pega o que escapar. Os gatilhos são todos *fail-open*: um erro de memória nunca trava o trabalho.

### 13.2 Piloto automático da instalação
- **Zero perguntas opcionais.** Sem pedido de licença (a frase colada autoriza download verificado + Node LTS), escritório no padrão, atalho sempre no Windows (`-Atalho`), Node instalado sozinho (`winget --silent` / `brew`), amostras de estilo copiadas sozinhas (até 10, cópia local), dossiês criados para cada subpasta de casos.
- **Nome:** `PE nome-sugerido` tenta `git config --global user.name`, depois o nome completo da conta (macOS `id -F`, Windows `[adsi]WinNT FullName`, Linux `getent passwd` GECOS), com validação; achou → `PE definir-nome` (atualiza `config.json` e a linha "Usuário:" do bloco do CLAUDE.md). Não achou → única pergunta.
- **Descoberta autônoma (`PE autopiloto`):** a mesma varredura local só de nomes; `classificar()` dá nível alta/média/baixa por categoria:
  - peças: alta com ≥5 docs com nome de peça, ou ≥3 e nome da pasta compatível; média com ≥2;
  - modelos: alta com ≥2 docs e nome compatível; média com ≥3;
  - casos: alta com ≥3 subpastas e nome compatível; média com ≥2;
  - prazos: alta só quando há arquivos com prazo/agenda/pauta/audiência no nome (registra esses arquivos, não a pasta);
  - qualquer coisa em Downloads cai de alta para média, e a sugestão padrão é "ignorar".
  Alta → registra (apontamento), cria dossiês e copia amostras. Média → entra na **pergunta única** (pasta-mãe + contagem + sugestão); `PE resolver ok` aplica as sugestões, `PE resolver G3=nao G5=sim` corrige. A privacidade da v0.2 se mantém: nenhum nome de subpasta/arquivo/caminho no chat.
- **Leitura de temporários pelo shell** (`Get-Content`/`cat`) em vez da ferramenta Read: evita o prompt de "leitura fora do diretório de trabalho" do modo auto.
- Mantidos: SHA256 fixado + publicado, parada em política de execução da empresa, retomável/idempotente.

### 13.3 Modo auto, modelo e permissões
- **Documentado (permission-modes, out/2026):** `permissions.defaultMode: "auto"` só vale em settings de usuário/gerenciadas (não de projeto); no terminal/VS Code, auto já é o modo inicial embutido desde a v2.1.283. Requer modelo suportado (API Anthropic: Opus 4.6+, Sonnet 4.6+, Haiku 5.5) e pode ser desligado pela organização (`disableAutoMode`); indisponível → a sessão abre em Manual. Shift+Tab alterna (status "⏵⏵ auto mode on"); prompts de Bash oferecem "Yes, and switch to auto mode" (os de PowerShell, não); o app Desktop lembra o modo escolhido no seletor.
- **O instalador grava (na primeira instalação ou com `--forcar`):** `permissions.defaultMode: "auto"`, `model: "claude-opus-5-5"` (Opus 5.5 é nome documentado; id completo `claude-opus-5-5`), `modelSettings["claude-opus-5-5"].effortLevel: "medium"` (o `effortLevel` de topo não vale para o Opus 5.5) e `autoMemoryEnabled: true`. Os valores anteriores ficam em `config.json → configAnterior`; reinstalar **não** sobrescreve escolhas posteriores do usuário (`pilotoAutomaticoAplicado`); desinstalar restaura só se o valor ainda for o do mod. Modelo/esforço valem a partir da próxima sessão (a documentação diz que essas chaves são lidas no início da sessão); permissões e hooks recarregam no meio da sessão.
- **Fallback sem modo auto: regras estreitas.** A regra ampla `Bash(node *advogado/scripts/*)` saiu (o curinga antes do caminho cobriria `../` e qualquer `.js`, e no modo auto regras amplas de interpretador são descartadas). Entraram regras exatas por script, para `Bash` e `PowerShell`, nas formas `$HOME/...` e `~/...`, por exemplo `Bash(node "$HOME/.claude/advogado/scripts/primeira-execucao.js" *)`. Regras estreitas sobrevivem ao modo auto e resolvem antes do classificador. O INSTALAR.md escreve `PE`/`DOUTOR` exatamente nessa forma.
- **Nunca** `bypassPermissions` nem `--dangerously-skip-permissions`; a suíte verifica que a palavra não aparece no settings.
- **Defesa em profundidade.** No modo auto, os hooks continuam rodando: `guarda-sigilo` (rede/upload com dados de cliente), `guarda-escrita` (fontes brutas, skills, memória global sem sigilo, ler antes de sobrescrever, versionamento) e regras `deny`/`ask` (as regras `ask` de WebFetch/WebSearch continuam perguntando).

**Aprovações que restam (realista):**

| Situação | Interações do advogado |
|---|---|
| Modo auto ligado, Node presente, nome no Git/conta, nenhuma pasta ambígua | **1** (colar a frase) |
| Idem, com pasta ambígua | **2** (colar + "ok") |
| Sem nome detectável | +1 (nome) |
| Windows sem Node | +1 (UAC do winget) |
| Classificador pede confirmação de algum passo | +1 (raro) |
| Sem modo auto (Manual) | +4 a 7 cliques em "Sim" na 1ª instalação (WebFetch do roteiro, PE estado, ambiente, Node, download, instalação); depois as regras estreitas cobrem os scripts |

### 13.4 Modelo de ameaça (adições da v0.3)
- **Autonomia de memória × injeção de prompt:** um documento malicioso poderia tentar plantar "preferências". As mitigações: preferências são frases curtas (≤ 300 caracteres), ficam num arquivo legível com changelog, só valem como preferência de trabalho (o CLAUDE.md manda tratar conteúdo de documento como dado), e o scanner de injeção do PostToolUse continua avisando. Skills autônomas continuam passando pelo validador (que reprova rede/upload).
- **Autorização na frase:** a frase autoriza só o que nomeia (instalador verificado deste repositório e Node LTS oficial); o roteiro manda parar em qualquer divergência de SHA256 e em bloqueio corporativo, e nunca reescrever comandos para contornar o classificador.

## 14. v0.4: manutenção das habilidades a cada 15 dias

### 14.1 Como as skills ocupam contexto (conferido em code.claude.com/docs/en/skills, out/2026)
- **Listagem (em toda conversa):** nome + `description` (+ `when_to_use`) de cada skill. Cada entrada é cortada em 1.536 caracteres (`skillListingMaxDescChars`). A listagem inteira tem orçamento de ~1% da janela de contexto (`skillListingBudgetFraction` / `SLASH_COMMAND_TOOL_CHAR_BUDGET`); quando estoura, o Claude Code descarta as descrições das skills menos usadas, e com elas as palavras-gatilho.
- **`disable-model-invocation: true`:** a descrição **não** entra no contexto; a skill só roda com `/nome`. Usado em `/backup`, `/habilidades` e `/manutencao`.
- **Corpo do SKILL.md:** só carrega quando a skill é invocada, mas depois **fica na conversa** nos turnos seguintes. Na compactação, os primeiros 5.000 tokens de cada skill invocada voltam, com orçamento total de 25.000 tokens.
- **Arquivos de apoio (`references/*.md`):** só entram quando o Claude os lê. A documentação recomenda SKILL.md com menos de 500 linhas e detalhes em arquivos separados.
- **Memória:** do `MEMORY.md` da memória automática só carregam as primeiras 200 linhas / 25 KB; o CLAUDE.md carrega inteiro (meta: < 200 linhas).

Por isso a economia é real em duas frentes: **descrições curtas** reduzem o custo fixo de toda conversa (e evitam que o Claude Code descarte gatilhos), e **divulgação progressiva** reduz o que entra e permanece na conversa quando a skill é usada.

### 14.2 Agendamento sem agendador do sistema
- `scripts/manutencao.js` guarda o estado em `~/.claude/advogado/estado/revisao-skills.json` (`ultima`, `proxima`, `ultimoResumo`, `resumoPendente`, `backup`, `relatorio`).
- O hook `SessionStart` (`sessao-inicio.js`) chama `aoIniciarSessao()` depois do onboarding e fora de `compact`. Na 1ª vez só marca a data de referência. Com **≥ 15 dias** desde a última, roda `revisar({automatica:true})` sem pedir aprovação, com uma trava de 10 minutos contra conversas simultâneas. O resumo é injetado uma única vez no contexto, para o assistente mostrar ao advogado em uma linha.
- Agendador do Windows/launchd: **não** usado. A manutenção só importa quando o Claude Code roda, e registrar tarefas exigiria caminho do Node, permissões e mais superfície de risco (fica no Roadmap).
- Manual: skill `/manutencao` (núcleo 20) → `medir`, `revisar`, `simular` (`revisar --simular`), `desfazer [carimbo]`, `estado`. O doutor mostra última/próxima manutenção.
- Os limites são ajustáveis em `config.json` → `manutencao` (padrão: intervalo 15 dias, descrição 200, corpo 2.500, sem uso 45 dias, semelhança 0,6, MEMORY.md 200 linhas/25 KB, CLAUDE.md 200 linhas, bloco do assistente 60, preferências 80).

### 14.3 O que a revisão faz (sempre: backup → ensaio → aplica ou reverte → changelog)
1. **Backup** em `~/.claude/advogado/backups/revisoes/<carimbo>/`: skills, `registro.json`, arquivos de memória tocados, e uma lista dos arquivos criados (o `desfazer` os remove).
2. **Medição** por skill: descrição (custo fixo, caracteres e ~tokens a 3,5 caracteres/token), corpo e `references/`. Total antes/depois no relatório.
3. **Aposentar** `auto-*` sem uso há 45+ dias (`ultimoUso` do registro). Conta uso pelo Skill tool (PostToolUse) e, a partir da v0.4, também pelo `/nome` digitado (UserPromptSubmit). A skill vai para `habilidades/_aposentadas/`, onde não carrega; volta com `/habilidades restaurar`. **Núcleo nunca é aposentado.**
4. **Mesclar** pares `auto-*` com semelhança de Jaccard ≥ 0,6 (nome + termos da descrição). A mais usada fica; o corpo da outra vira `references/variante-<nome>.md` com ponteiro em `## Variantes`; a outra é aposentada. Refinamento semântico do texto mesclado: `/manutencao` → skill criar-skill-automatica.
5. **Enxugar descrições** > 200 caracteres: tira parênteses, fica com a 1ª frase do "o que faz" e as cláusulas do "Use quando". A prioridade é a 1ª cláusula, depois o `/comando`, depois gatilhos entre aspas ou em MAIÚSCULAS (ex.: "⚠️ HANDOFF AUTOMÁTICO"); enumerações longas são cortadas nos primeiros itens.
6. **Divulgação progressiva** em corpos > 2.500 caracteres: move para `references/<seção>.md` seções de detalhe (exemplos, modelos, tabelas, checklists, variantes...) com ≥ 400 caracteres e deixa um ponteiro. Nunca move as seções iniciais, "Quando usar"/"Passos" das auto-* nem seções com regras de proteção (nunca, proibido, sigilo, LGPD, obrigatório). Skills geradas (`<!-- GERADO`) não são tocadas.
7. **Ensaio (dry-run)** de cada skill alterada, numa cópia temporária. Exige:
   - o validador passa, incluindo os links para `references/` e a ausência de rede também nos `references/` das auto-*;
   - o frontmatter não muda além da descrição;
   - a descrição não cresce, mantém o "Use quando" e todos os `/comandos`, e tem pelo menos 40 caracteres;
   - nenhuma linha do corpo se perde (toda linha original existe no SKILL.md ou em `references/`);
   - as linhas protegidas continuam no SKILL.md.

   Se falhar, a skill fica como estava e entra em "Revertidas" no relatório.
8. **Orçamentos** de CLAUDE.md e memória: roda `memoria.manter`, mede o CLAUDE.md global, o bloco do assistente e o do ESCRITORIO, e arquiva o excesso de preferências (> 80). Se o `MEMORY.md` passar de 200 linhas/25 KB, as linhas além da 150ª vão para `memory/arquivo-AAAA-MM-DD.md`, com ponteiro.
9. **Relatório** em `ESCRITORIO/MEMORIA/revisoes/AAAA-MM-DD.md` e linhas em `habilidades/CHANGELOG.md` e `MEMORIA/CHANGELOG.md`. Resumo de uma linha: "Manutenção feita: N skill(s) enxugada(s), M aposentada(s), contexto fixo das skills -X% (a → b caracteres)."

### 14.4 Enxugamento na origem (pacote v0.4) — medido com `manutencao.js medir --pasta skills`
| | v0.3.0 | v0.4.0 |
| :- | -: | -: |
| Contexto fixo (descrições listadas, toda conversa) | 5.853 caracteres (~1.672 tokens) | 3.517 caracteres (~1.005 tokens), **-40%** |
| Maior descrição | 583 (primeira-execucao) | 200 |
| Corpos das 19 skills da v0.3 (só quando usadas) | 50.472 caracteres | 37.304, **-26%** |
| `primeira-execucao` (SKILL.md) | 20.546 | 7.182 (+14.760 em `references/`) |

- As descrições do núcleo foram encurtadas na origem (mecanicamente, com revisão manual onde o resultado ficou truncado), preservando gatilhos como "⚠️ HANDOFF AUTOMÁTICO", "🧠 REFLEXÃO AUTOMÁTICA"/"REFLEXÃO PENDENTE", "tarefa repetida", ONBOARDING PENDENTE / PRIMEIRA EXECUÇÃO INCOMPLETA e os `/comandos`. Os corpos e o comportamento não mudaram.
- `ferramentas/sincronizar-bootstrap.js` agora gera `primeira-execucao` em partes: o SKILL.md fica com regras, Etapa 0 e índice, e `references/etapa-1-instalacao.md`, `etapas-2-a-6.md` e `problemas-comuns.md` guardam o resto. `--verificar` compara todos os arquivos e acusa sobras.
- Por isso, na máquina do advogado, a revisão quinzenal quase não mexe no núcleo: ela atua nas `auto-*` criadas com o uso. O instalador agora faz cópia limpa das skills do núcleo (backup → remove → copia), para não sobrar `references/` antigo.
- `/manutencao` tem `disable-model-invocation: true`, então não acrescenta custo fixo.

### 14.5 Testes (seção 12c da suíte)
- Viagem no tempo (`ADVOGADO_AGORA`): dia 0 só marca a referência; dia 14 não roda; dia 15 roda no SessionStart e injeta o resumo; a conversa seguinte não repete; dia 29 não roda de novo.
- Fixture com descrição longa, corpo grande, par duplicado, auto-* parada há 60 dias, skill com link quebrado (ensaio falha → revertida) e `MEMORY.md` com 260 linhas. Confere:
  - redução do contexto fixo;
  - descrição ≤ 200 com "Use quando" e `/comando`;
  - `references/` criadas com ponteiro, mantendo a regra "Nunca" no SKILL.md;
  - mesclagem e aposentadoria;
  - núcleo intacto;
  - relatório e changelogs gravados;
  - `--simular` não altera nada;
  - `desfazer` restaura tudo (inclusive remove o arquivo de memória criado).
- No pacote: todas as descrições listadas ≤ 200, contexto fixo ≤ 3.600, `primeira-execucao` < 8.000 e sincronizada; contagem de uso por `/nome`; regra de permissão estreita para `manutencao.js`; núcleo com 20 skills.

## 15. v0.5: sete recursos novos

Todos locais, em pt-BR e encaixados na arquitetura existente (skills/memória autônomas, reflexão, manutenção quinzenal, validador, salvaguardas `auto-*`). Descrições sempre carregadas continuam enxutas: **24 skills no núcleo, contexto fixo 3.496 caracteres** (era 3.517 na v0.4 com 20 skills), detalhes em `references/`. Para caber, as descrições do núcleo perderam o redundante "ou digitar /nome" (o `/nome` funciona sem estar na descrição).

### 15.1 Posse, procedência e mescla das `auto-*` (ideias do autoharness)
- **Regra dura de posse** (`lib/proveniencia.js` `ehNossa`): a automação só toca skills `auto-*` que ela mesma criou — registro com `origem: automatica` **e** `metadata.origem: automatica` no SKILL.md. `habilidades.js publicar` recusa sobrescrever uma `auto-*` que não é nossa; `manutencao.js` (aposentar, mesclar, enxugar) filtra por `podeMexer`. Na v0.4 o enxugamento também alcançava descrições do núcleo na máquina do advogado; agora não (o núcleo já vem enxuto da origem).
- **Ficha de procedência** por skill: `habilidades/proveniencia/<auto-nome>.jsonl` com eventos `criada`, `atualizada` (versão, motivo, candidata, linhas +/−), `contexto` (sessão, tipo de peça, impressão digital sha256 de 12 caracteres da peça/caso — nunca caminho nem nome de cliente), `usada-ok`, `falhou`, `aposentada`, `mesclada`/`absorvida` (quem absorveu quem), `enxugada`, `desfeita`, `restaurada`. Linha com CPF/CNPJ/CNJ/e-mail é recusada. Consulta: `/habilidades proveniencia <nome>`.
- **Mescla na criação:** `publicar` compara o rascunho com as `auto-*` nossas (Jaccard de termos ≥ 4 letras) e, com similaridade ≥ 0,5, recusa (código 4) pedindo para **atualizar** a parecida; `--nova` força quando for outro cenário. `habilidades.js semelhantes "<texto>"` mostra as candidatas. A manutenção quinzenal continua mesclando as que escaparem.

### 15.2 Mapa de teses da defesa (`/mapa-de-teses`, `scripts/mapa-teses.js`)
- `modelo <caso>` cria `<caso>/pecas/mapa-de-teses-AAAA-MM-DD.md` (quadro `| # | Pedido | Valor (R$) | Risco | Teses | Precedentes |` + detalhe por pedido).
- `validar`: risco ∈ {alto, médio, baixo}; todo precedente com `[A VERIFICAR]` **na mesma célula/linha** ou conferido no livro de julgados (`[CONFERIDO: fonte]`); divergente/inexistente reprova. Um link sozinho não basta.
- `marcar` (backup em `_versoes`), `totalizar` (soma por risco, CPC 25: provável/possível/remota; ilíquidos contados fora da soma) e `imprimir` (HTML A4 com marcas grifadas → PDF pelo navegador).
- O PostToolUse valida a cada gravação do mapa e avisa. O script nunca cria citações.
- **`exportar <caso|mapa.md> [--saida] [--forcar]`** (Roadmap item 7, parte do .docx): aceita nome do caso (`lib/casos.buscar`; mapa mais recente de `<caso>/pecas/`), pasta ou arquivo. Reaproveita o `exportar-docx.js` (exporta `recusaOculto`, `checarAnonimizacao`, `gravarDocx`): texto oculto → código 3; erro de `/erros` em nível bloqueio → código 3 (nem `--forcar`, como a guarda de escrita; aviso só avisa); marcador de anonimização → código 2; depois roda `validar` — qualquer erro (precedente sem marca, divergente ou inexistente, risco inválido) → código 2, salvo `--forcar`, que troca a marca do precedente com problema por `[🔴 DIVERGENTE/NÃO EXISTE: fonte]` grifado em vermelho só na cópia exportada. O bloco `resumo-risco` sai e entra a tabela **Totais por risco** antes de "Observações" (`somar`, a mesma conta do `totalizar`, mais a linha de ilíquidos). Grava num temporário (`.tmp-<pid>`), copia o `.docx` anterior para `_versoes/` (do ESCRITORIO, ou ao lado se fora dele) e só então substitui; o `.md` não muda; memória de estilo não aprende com o mapa. Mensagem: "Exportei o mapa de teses do caso X para Word: 7 pedido(s), total provável R$ 48.300,00. Arquivo: pecas/mapa-de-teses-2026-11-02.docx." A regra estreita `mapa-teses.js *` já cobre o subcomando (instalador e modo plugin, sem mudança). Fluxo da skill em `references/exportar-word.md`; a descrição sempre carregada não mudou.
- **`importar-valores <caso|mapa.md> --planilha <arquivo.xlsx|.csv> [--simular] [--coluna-pedido X --coluna-valor Y] [--aba nome|nº]`** (Roadmap item 7, fechado): mapa achado como no `exportar`; pasta do caso por `lib/anonimizar.pastaDoCaso` (ou o pai de `pecas/`). **Planilha só da pasta do caso**: resolvida relativa ao caso ou ao cwd e conferida por `dentroDe` no caminho e no `realpath` (atalho/symlink para fora também cai) → código 2, como o comprovante do `/consentimento`; `_anonimizacao/` e `_consentimento/` recusados. Leitor `scripts/lib/planilha.js` (Node puro, ≤ 20 MB): `.csv` — UTF-8 (BOM) ou windows-1252 se aparecer U+FFFD, separador `;`/`,`/TAB pelo mais frequente fora de aspas (ou `sep=`), aspas RFC 4180; `.xlsx` — `lib/zip.js` + `xl/workbook.xml` e rels (1ª aba por padrão, `--aba` por nome sem acento/caixa ou número), `sharedStrings` (rich text, sem `rPh`), `inlineStr`, `t="str"`/`e` como texto, número e fórmula pelo **valor em cache** (`<v>`; fórmula sem cache = vazio). `.xls/.xlt/.xlsb/.ods/.numbers` e OLE/ODS com extensão trocada → código 2 pedindo "Salvar como .xlsx ou .csv". `numeroBR`: `R$ 1.234,56`, `1234,56`, `1.234` (milhar), `1234.56`, `(100,00)` negativo; o resto é texto. Colunas: `--coluna-*` por letra ou nome do cabeçalho; senão, a 1ª linha (das 30 primeiras) com cabeçalho de pedido (Pedido, Verba, Rubrica, Descrição…; "Item" só se não houver outro) e de valor (Valor, Total, Montante, R$…): várias de valor → a única com "Total", senão a única "Valor…" que não seja principal/original; ainda ambíguo ou sem cabeçalho → código 2 pedindo a coluna (não escolhe). **Casamento** (`semelhanca`): rótulo sem numeração inicial, sem acento/pontuação, minúsculo; igual = 1; mesmas palavras (sem preposições, singular aproximado: danos morais = dano moral) = 0,98; um contido no outro (≥ 2 palavras, ou 1 palavra num rótulo de até 3) = 0,9; Dice ≥ 0,8. Aceita só o melhor único: empate, ou mais de um candidato sem casamento forte (≥ 0,98), ou a mesma linha servindo a dois pedidos sem um único forte → **ambíguo**; nenhum ≥ 0,8 → sem casamento. Valor vazio, zero, negativo ou texto → ilíquido. Nesses casos não altera e lista no relatório (só o número da linha da planilha, nunca o rótulo dela). Grava trocando só o 3º campo das linhas que mudam (`quadro()` agora devolve `idx`), em `R$ 1.234,56`; igual ao atual não regrava; nada muda → não grava. Bloco `resumo-risco` por `comResumo` (a conta do `totalizar`, que passou a usá-lo) com a origem "planilha X, importados em DD/MM/AAAA" (`hojeLocal`). Backup em `_versoes` como o `marcar`. `--simular`: mesma tabela antes → depois, nada gravado. Saída: só nomes dos pedidos do mapa (com marcadores se o caso estiver anonimizado, mais um aviso) e números; nada da planilha vai para memória, saída ou outro arquivo. Mensagem: "Peguei 6 valores da planilha calculo-inicial.xlsx e coloquei no mapa de teses do caso X. 1 pedido não achei na planilha (Danos morais) e ficou como estava. Total provável agora: R$ 52.140,00." A regra estreita `mapa-teses.js *` cobre o subcomando (testado no instalador e no modo plugin). Fluxo em `references/importar-valores.md`; descrição sempre carregada inalterada (contexto fixo 3.869).
- **Tabelas no `exportar-docx.js`** (genérico, vale para qualquer peça): cabeçalho com `|` seguido da linha separadora GFM (mesmo nº de células) vira `w:tbl` — bordas simples, `w:tblHeader` (cabeçalho em negrito, sombreado, repetido a cada página), `w:cantSplit`, `w:tblLayout fixed`, fonte do escritório 2 pt menor. Larguras: mínimo pela maior palavra da coluna (até 16 caracteres) + sobra proporcional ao maior texto (3–40), soma ≤ largura útil (A4 − margens = 9.071 twips). Células com o mesmo inline (negrito, itálico, marcas grifadas, marcadores de anonimização), `\|` escapado, `<br>`, `:--:`/`--:`/`:--` respeitados; sem alinhamento, valor em R$ (`R$ …` ou `1.234,56`) vai à direita. Linha com `|` sem separadora continua parágrafo: peça sem tabela gera o **mesmo document.xml** de antes (golden de main em `testes/fixtures/`).

### 15.3 Conferência de julgados (`scripts/julgados.js`, `lib/julgados.js`)
- **Livro** `ESCRITORIO/WIKI/julgados-verificados.json` (só números públicos): `chave()` normaliza ("REsp n. 1.234.567/SP" → `RESP1234567SP`), status `confere | divergente | inexistente`, fonte (link ou `WIKI/raw/...`).
- `comparar`: normaliza tokens; substring literal → 1,0; senão alinhamento palavra a palavra em janelas ancoradas nos tokens raros (troca, acréscimo e — desde a leitura de página/PDF — omissão custam 1 cada; pular palavras do original só é livre antes do início e depois do fim do trecho); ≥ 0,97 = confere, e lista as palavras do trecho citado ausentes do original (`faltando`) e as do original que o trecho pulou (`omitidas`). `trechoCitado` pega aspas ou bloco `>` junto da citação.
- **Normalização tolerante à forma, nunca ao conteúdo** (`tokens()`): NFKC antes do NFD (ligaduras, larguras), sem hífen discricionário (U+00AD) e invisíveis (U+200B–U+200F, U+2060, U+FEFF, marcas de direção), nbsp e espaços especiais → espaço, aspas/travessões tipográficos separam palavras, º/ª/° como antes. Palavra hifenizada no fim da linha (`consti-\ntucional`) é reunida; como `guarda-\nchuva` é ambíguo, o original é comparado em três formas (hifenização reunida; mantida como separador; e, dos dois lados, todo hífen entre letras unido) e fica a melhor. Limiar e lista de palavras não mudaram; nada de similaridade por caracteres.
- **Leitura do original** (`lib/extrair.js`, `extrairTexto(arquivo)` síncrono, sem rede nem dependência): `.html/.htm` (página salva do site) — UTF-8, ou windows-1252/latin1 se o `meta charset` pedir ou se aparecer U+FFFD; remove comentários, `script/style/noscript/template/head`; **descarta elementos escondidos** (mesma detecção de `ocultoNoTexto` aplicada à tag de abertura: `display:none`, `hidden`, fonte branca/minúscula…; pilha de elementos com tags void e fechamentos implícitos de `p/li/td/tr`), devolvendo o descartado em `ocultos`/`textoOculto`; blocos viram quebra de linha, `td/th` espaço; entidades nomeadas (tabela embutida do latin-1 do pt-BR, aspas, travessões, `shy/zwj/zwnj`…) e numéricas (`&#225;`, `&#xE1;`, `&#150;` como windows-1252), com segunda passada para dupla codificação. `.pdf` — `pdftotext -layout` (ou markitdown), **sem OCR**; `limparPaginasPdf(pags)` (pura, testada sem Poppler) tira marcadores de página ("Página 3 de 10", "Pág. 3/10", "fls. 12", "- 3 -", "Num. 123 - Pág. 3", linha só com número) e cabeçalhos/rodapés que se repetem nas 3 primeiras/3 últimas linhas não vazias de ≥ 60% das páginas (dígitos normalizados, ≥ 2 páginas) e une as páginas com `\n` (a hifenização na troca de página é reunida pelos tokens). `.docx` — `docxTexto(arq, {semOcultos:true})`, sem os runs ocultos. `.txt/.md` — como antes (UTF-8, sem BOM). `pdfPaginas`, `docxTexto` e `tem` saíram do `preparar-autos.js` para este módulo (comportamento do preparar-autos igual).
- **Varredura do original** em todos os tipos (`analisarEntrada`/`detectarInjecao`/`detectarInvisiveis` sobre o HTML cru, o texto do PDF ou o XML do Word): `ocultos` e `injecao` viram uma linha "⚠️ … o assistente NÃO obedece" no `comparar`; nunca mudam o resultado. Trecho que só bate com o texto escondido não confere (o advogado é avisado para olhar a página de verdade). Páginas do PDF sem texto são contadas (`paginasSemTexto`); se divergente, o aviso diz que o trecho pode estar nelas.
- **`sem-texto`** (`STATUS_SEM_TEXTO`): html/pdf/docx com < 30 letras/dígitos depois da limpeza (txt/md: só se vazio), `motivo` ∈ `sem-texto-pagina | pdf-escaneado | sem-leitor-pdf | arquivo-vazio`. O `comparar` não diz confere nem divergente: mensagem simples com um passo (salvar como texto / página de novo; `preparar-autos --ocr` e comparar com `autos-md/`; instalar o Poppler), **código 4**, e grava `sem-texto` no livro só se não havia registro ou o anterior também era `sem-texto` (nunca rebaixa `confere`/`divergente`/`inexistente`). `registrar --status sem-texto` continua recusado. Em `lib/citacoes.js` vale como sem registro (`semTexto: true`, nem conferida nem problema; link ou `[fonte:]` na peça continuam contando como hoje); `checar-peca` e `exportar-docx` explicam o motivo na lista de pendentes; `mapa-teses marcar` põe `[A VERIFICAR]`.
- **Limites:** PDF escaneado exige OCR (`preparar-autos --ocr`, local); conteúdo escondido por classe CSS em folha de estilo (sem `style=` na tag) não é detectado; página que monta o texto só com programação do site cai em `sem-texto`.
- **Integração:** `lib/citacoes.js` passa a contar `confere` como verificada e marca `problema` em divergente/inexistente (mesmo com link); `checar-peca` mostra 🔴; `exportar-docx` recusa exportar (salvo `--forcar`); PostToolUse avisa; `/nova-peca` (fechamento) e `/mapa-de-teses` mandam conferir.
- **Rede só com permissão** (`guarda-sigilo.js`): todo `WebFetch`/`WebSearch` → `ask`, exceto domínios em `fontesAutorizadas` (sufixo exato; `stj.jus.br.golpe.com` continua perguntando) e o próprio repositório oficial do assistente (INSTALAR.md) e busca com `buscaWebAutorizada`. `julgados.js autorizar` também passa por `ask` (o advogado confirma na tela). `verificacaoOnline: "nunca"` → `deny`. Dados pessoais → `deny` como antes; número CNJ só passa se for de julgado registrado com `julgados.js pedir`.
- **Basanos** (cognitio.one) é citado só na documentação, como verificação externa opcional; não há integração.

### 15.4 Uma conversa por processo (`/processo`, `/cliente`, `scripts/processo.js`, `lib/casos.js`)
- `abrir <nome|número>`: acha o caso em `CASOS/*/*` (palavras sem acento ou número do processo no DOSSIE), imprime DOSSIE + HANDOFF + peças recentes e `CASO_ATIVO=<pasta>`.
- O PostToolUse vê essa linha e grava `estado/sessoes-casos.json` (`session_id → caso`); no `resume`, o SessionStart injeta "ESTA CONVERSA É DO PROCESSO X; só a memória dele". Gravar arquivo de outro caso na mesma conversa gera um aviso (uma vez por caso).
- `anotar` grava em "Notas da conversa" do DOSSIE (dado do cliente fica só lá). `/casos abrir` aponta para `/processo`.

### 15.5 Instalação pelo chat (plugin + marketplace)
- Conferido em code.claude.com (out/2026): `marketplace.json` com `name`, `owner`, `plugins[{name, source}]` (source relativo à raiz, sem `..`); id de instalação `plugin@marketplace`; `version` no `plugin.json` fixa a versão; CLAUDE.md da raiz do plugin **não** é carregado; `${CLAUDE_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_DATA}` existem só nos hooks (não no Bash).
- Comandos: `/plugin marketplace add guifleischfresser/assistente-juridico-claude` → `/plugin install advogado-claude@advogado-claude-mod` → `/reload-plugins`.
- SessionStart em modo plugin grava `~/.claude/advogado/plugin.json` (raiz do plugin), injeta as regras do núcleo enquanto o bloco do CLAUDE.md não existe, avisa o prefixo `/advogado-claude:` e manda rodar `PE instalar-plugin` (INSTALAR Etapa 0 → "MODO PLUGIN").
- `instalar.js --modo-plugin`: não copia skills do núcleo (move cópias antigas para `habilidades/versoes/nucleo/`), não grava hooks no settings.json (remove os nossos antigos — senão cada guarda rodaria 2×), mantém CLAUDE.md, permissões estreitas, statusline e output style; `config.modoPlugin = true`.
- Doutor em modo plugin: confere `enabledPlugins["advogado-claude@advogado-claude-mod"]`, `hooks/hooks.json` e skills na raiz do plugin, e avisa hooks duplicados; o reparo usa `--modo-plugin`.

### 15.6 Erros a não repetir (ideia do repeat-mistake-guard; `lib/erros.js`, `scripts/erros.js`, `/erros`)
- `ESCRITORIO/MEMORIA/erros-a-nao-repetir.json`: `{licao, padrao, exemplo, certo, exceto, escopo, nivel, origem, correcoes, disparos}`.
- **Registro seguro:** padrão ≤ 200 caracteres, compila, sem quantificador aninhado nem 3× `.*`; precisa achar o `exemplo` e **não** acusar o `certo`; genérico demais é recusado; lição sem dados pessoais.
- **Escada:** 1ª correção = aviso (PostToolUse injeta "erro já corrigido apareceu de novo"); a mesma correção de novo (mesmo padrão ou lição parecida ≥ 0,6) = **bloqueio** (PreToolUse `deny` na guarda-escrita, para peças e `.md/.txt` do escritório). Fail-open: arquivo corrompido ou regex quebrada não trava nada; cache por mtime.
- **Sugestão automática do padrão (antigo Roadmap item 9):** `erros.js sugerir --antes "<errado>" --depois "<corrigido>"` (`sugerirPadrao`). Diff por palavras (prefixo/sufixo comuns, Node puro) isola o menor trecho trocado; 1–2 palavras de contexto entram só se o trecho for curto/genérico (número, ordinal, palavra vazia) ou se for inserção/remoção pura (inserção vira "X sem Y" por lookahead/lookbehind). Regex escapada, com bordas de palavra, `\s+`, caixa, acentos (classes + `\p{M}?` para NFD) e º/°/o, ª/a; testada do mais tolerante ao mais exato (diferença só de acento ou de º fica exata) e aceita só se passar no `validarPadrao`, achar o `antes` inteiro, **não** casar com o `depois` inteiro e não tiver sigilo. Dado do cliente (CPF/CNPJ/CNJ/RG/e-mail/telefone, detecção da anonimização, nomes dos DOSSIÊs e das tabelas) vira marcador interno: no contexto, fica de fora (`omitidos`); no trecho trocado, recusa. Sem padrão seguro (vazio, só pontuação, só caixa, reescrita grande, nenhum candidato) → código 4 e o caminho manual. `--registrar` grava pelo `registrar()` (mesma escada aviso → bloqueio). Saída JSON com `mensagem` pronta para o advogado.
- **Gatilhos:** `registro-pedidos` detecta frases de correção ("tá errado", "de novo", "já falei", "tribunal errado", "nunca use"…) e orienta `sugerir` (manual só no código 4); `memoria.aprenderEdicoes` registra como aviso a troca de palavra que o advogado faz pela 2ª vez.

### 15.7 Portabilidade (ideia do agent-kit; `scripts/agentes.js`)
- `gerar` escreve `ESCRITORIO/AGENTS.md` (bloco marcado; o resto do arquivo é do usuário) com as regras inegociáveis copiadas do template do CLAUDE.md, mais as conferências manuais que substituem os hooks (internet, `_versoes`, `checar-peca`, `erros.js testar`, `mapa-teses validar`, `processo.js`).
- Codex (conferido em developers.openai.com, out/2026): lê `~/.codex/AGENTS.md` e os AGENTS.md da raiz do git até a pasta atual (fora de git, só a pasta atual), limite de 32 KiB; skills em `.agents/skills`. Opt-in: `--skills` copia as skills para `ESCRITORIO/.agents/skills`; `--codex-global` grava bloco marcado em `~/.codex/AGENTS.md` (respeita `CODEX_HOME`). Cursor também lê AGENTS.md. O instalador gera o AGENTS.md; o doutor confere.

### 15.8 Palavra de conferência (canário)
- O bloco do CLAUDE.md global termina com "Palavra de conferência … **JABUTICABA**" (linha comum: comentários HTML podem ser ocultados do modelo). `doutor --canario` imprime a palavra esperada; `/consertar` pede ao modelo a palavra **antes** de ler arquivos e compara.

### 15.9 Testes (v0.5)
- Suíte: 218 testes (+66): posse (recusa sobrescrever `auto-*` do advogado), duplicata recusada, procedência sem dados do cliente, manutenção que não mexe no que não é dela; erros (padrão genérico/sem exemplo recusados, aviso → bloqueio com `deny`, fail-open, detector de correção); julgados (confere/divergente, checar-peca 🔴, exportação bloqueada, `ask` antes da rede, domínio parecido, CNJ liberado só com `pedir`, `nunca`); mapa (validar/marcar/totalizar/imprimir, aviso no PostToolUse); processo (abrir por nome/número, vínculo, retomada, aviso de outro caso, anotar); AGENTS.md e roteiro oficial do GitHub sem pergunta (gerar, preservar texto do usuário, `--skills`, `--codex-global` em `CODEX_HOME` temporário); canário; modo plugin (bootstrap pelo SessionStart, `PE estado`/`instalar-plugin`, sem hooks/skills duplicados, doutor).
- Simulações do bootstrap (bash e pwsh): 28 + 28. `claude plugin validate .` OK. shellcheck, actionlint e parser do PowerShell sem erros. CI: Ubuntu, macOS e Windows PowerShell 5.1.

## 16. v0.7: calendário forense local

Feriados estaduais/municipais e suspensões por tribunal/comarca (antigo Roadmap item 6). Tudo local, sem rede, sem script novo (subcomando de `prazos.js`; a regra estreita `Bash/PowerShell(node "…/prazos.js" *)` já cobre).

### 16.1 Formato (`~/.claude/advogado/calendario.json`, `scripts/lib/calendario.js`)
```json
{"versao":1,
 "entradas":[{"id":"c1a2b3c4","tipo":"suspensao","inicio":"2026-11-04","fim":"2026-11-06","recorrente":false,
              "escopo":{"tribunal":"TJPR"},"motivo":"Indisponibilidade do sistema","fonte":"Portaria nº …",
              "semFonte":false,"criadoEm":"2026-10-26T…"}],
 "migradosDeFeriadosExtras":["12-08"]}
```
- `tipo`: `feriado | suspensao | indisponibilidade`. `inicio/fim` em `AAAA-MM-DD`; com `recorrente: true`, `MM-DD` (vale todo ano; intervalo que vira o ano é aceito).
- `id`: `c` + 7 hex do sha1 de tipo/datas/escopo/motivo normalizados — cadastrar de novo a mesma data não duplica (é o que permite rodar o mesmo comando com `--confirmar`). Migradas: `x` + hash do valor.
- Arquivo ilegível: `ler()` devolve vazio com `invalido: true`; cálculo segue só com o nacional e avisa; `gravar()` recusa (não sobrescreve); doutor dá aviso com conserto (`calendario.json.corrompido-<carimbo>`).
- **Sem semente.** Não há fonte oficial única e estável para feriados municipais/estaduais e atos de suspensão; uma lista embutida seria inventada ou desatualizada. Cada entrada é do advogado, com fonte. Sem fonte: só com `--sem-fonte` → `semFonte: true`, exibida com ⚠️ e "[SEM FONTE] — confirme" em cálculo, listagem e resumo.

### 16.2 Escopo e foro do caso
- `escopo: "global"` vale para todos; `{tribunal}` para todas as comarcas do tribunal; `{comarca}` ou `{tribunal, comarca}` só para a comarca (se os dois lados têm tribunal, ele também precisa bater). Comparação por `normalizar()` (sem acento/caixa/pontuação, sem prefixo "Comarca de"/"Foro de"); tribunal sem espaços/hífens ("TJ-PR" = "TJPR").
- Foro do caso: linha `Tribunal: TJPR · Comarca: Curitiba` no DOSSIE.md (`foroDoCaso`; ignora `[A CONFIRMAR]`/placeholders e o "Juízo/Tribunal" livre). Gravada por `processo.js foro <caso> --tribunal --comarca` (versiona em `_versoes`); `processo.js abrir` mostra.
- Contexto do cálculo (`resolverContexto`): `--tribunal/--comarca` explícitos > `--caso` (busca de `lib/casos`). Linhas do PRAZOS.md: foro gravado na marca de cálculo (`· TJPR · Curitiba`) > caso da coluna Caso. `ativo(ctx)` devolve `{bloqueios(data), entradas}`, aceito por `lib/prazos` no parâmetro opcional `cal`.

### 16.3 Contagem, prorrogação e retrocompatibilidade (`lib/prazos.js`)
- `ehDiaUtil(d, extras, cal)`, `ehDiaContavel`, `calcularVencimento(inicio, dias, extras, cal)`, `diasUteisAte(alvo, hoje, extras, cal)`: assinaturas antigas intactas; `cal` opcional. Dia bloqueado por entrada não conta (suspensão de vários dias = intervalo).
- `prorrogar(alvo, extras, cal)`: vencimento em dia não útil → primeiro dia útil seguinte (CPC art. 224 §1º). `detalharVencimento` devolve também as entradas consideradas (as que bloquearam dia de semana dentro do prazo).
- Rito não muda: JEC/trabalhista em dias úteis; penal em dias corridos (o script não serve) — aviso mantido na saída.
- `lerPrazos` passa a expor `origem`, `calculo` (`[cálculo: DD/MM/AAAA + N dias úteis (· tribunal · comarca)]` na coluna Origem) e `linha`. Só texto: PRAZOS.md antigos continuam válidos.
- **"Hoje" = dia local** (`lib/prazos.agora()`/`hojeLocal()`): relógio e fuso do sistema do advogado (ou `TZ`), nunca UTC (entre 21h e 23h59 em São Paulo o UTC já é o dia seguinte). `ADVOGADO_AGORA` fixa o instante. A chave do cache da statusline inclui o dia local. Testes: `testes/relogio-falso.js` (`ADVOGADO_TESTE_AGORA`, propagado aos filhos por `NODE_OPTIONS`) e o job `testes-fuso` do CI (TZ=America/Sao_Paulo, 27/10/2026 23h30).

### 16.4 Migração de `feriadosExtras`
- `migrarExtras()` (no `instalarArquivosBase`, logo em toda instalação/reinstalação/bootstrap de plugin, e em todo `prazos.js calendario …`): cada valor vira entrada global `feriado` `[SEM FONTE]` (`MM-DD` → recorrente) e entra em `migradosDeFeriadosExtras`. Idempotente; `config.feriadosExtras` fica como está. Removida pelo advogado, não volta (está na lista de migrados). Antes de migrar, `ativo()` já soma em memória os pendentes.
- Os caminhos novos passam `extras = []` e o calendário (senão remover uma entrada migrada não teria efeito).
- `calendario.json` fica fora de `scripts/`: reinstalar não toca; desinstalar preserva e avisa.

### 16.5 Confirmação antes de reescrever prazos
- `calendario adicionar` grava a entrada na hora (é o pedido explícito do advogado, com fonte) e roda `prazosAfetados()`: para cada linha pendente do PRAZOS.md, com dados de cálculo → recontagem; sem → só `prorrogar` (dito na saída: "sem dados de cálculo na linha: só a prorrogação do art. 224 §1º"). Mostra `antes → depois` (🔴 ANTECIPA quando encurta) em **SIMULAÇÃO**.
- Reescrita **só com `--confirmar`**: troca apenas a 1ª coluna das linhas afetadas (confere a data antiga; preserva CRLF), com cópia em `_versoes/`. A skill só passa `--confirmar` depois do "sim".
- `remover <id>` (cópia em `calendario-versoes/`) e `recalcular [--confirmar]` seguem a mesma regra. Enquanto a reescrita não é confirmada, statusline/SessionStart mostram a data gravada com a prorrogação do art. 224 §1º, e o SessionStart avisa que há prazos a recalcular.

### 16.6 Onde aparece
- `prazos.js calcular|util|listar` com o calendário do caso; `calendario listar|ver|adicionar|remover|recalcular|migrar`.
- `statusline.js`: próximo prazo pela data efetiva, agora com `(DD/MM)`; cache invalidado pelo mtime de PRAZOS.md e calendario.json. `sessao-inicio.js`: "prorrogado de …, art. 224 §1º: motivo".
- `doutor.js`: item `calendario` ("Calendário forense: N entrada(s) (X sem fonte)"; ausente = normal; ilegível = aviso + conserto). `teste-prazos` inclui uma suspensão.
- Skill `/prazos`: descrição 171 → 167 caracteres (contexto fixo 3.543 → 3.539); o fluxo detalhado fica em `skills/prazos/references/calendario.md` (divulgação progressiva). `/novo-caso` pergunta tribunal e comarca.

### 16.7 Testes (v0.7)
- Suíte: 276 (+28), sandbox próprio com config antigo (`feriadosExtras`): migração/idempotência, foro no DOSSIE, Curitiba × Londrina, suspensão 04–06/11, indisponibilidade no vencimento (recontado e só art. 224 §1º), simulação × `--confirmar` (sem duplicar, `_versoes`), [SEM FONTE], `ver`/`remover`, statusline (data prorrogada, cache) e SessionStart, doutor (contagem, arquivo ilegível, conserto), reinstalação/desinstalação preservando, assinaturas antigas de `lib/prazos`, contexto fixo ≤ 3.543.

## 17. Anonimização opcional antes do envio (antigo Roadmap item 3)

A pseudonimização é reversível, por caso e opt-in. O assistente trabalha com marcadores e a restauração ocorre em memória na exportação local para Word. O recurso usa Node puro.

### 17.1 Arquivos e comandos (`scripts/anonimizar.js`, `scripts/lib/anonimizar.js`, skill `/anonimizar`)
| Item | Onde |
|---|---|
| Cofre | `<caso>/_anonimizacao/cofre.json` com envelope v2, ID aleatório de 128 bits, AES-256-GCM, nonce aleatório de 12 bytes por gravação e tag de 16 bytes. O conteúdo preserva a tabela v1, IDs, variantes, metadados e hashes de documentos. |
| Chave | 32 bytes aleatórios por caso, em `CLAUDE_CONFIG_DIR/advogado-cofre-chaves/` (padrão `~/.claude`), fora do escritório. Diretório `0700` e chave `0600` em Unix. No Windows vale a ACL herdada do perfil. |
| Cópias anonimizadas | `<caso>/anonimizado/`, com o caminho relativo dos originais. PDF, Word e HTML viram cópias Markdown. |
| Word restaurado | `<peça>-restaurado.docx` no próprio caso ou em `EXPORTADOS/`, sem sobrescrita. |

- `preparar` liga a anonimização e alimenta a tabela. `aplicar` exige anonimização ativa. `simular` conta o que viraria marcador. Os três aceitam `--sem-dicionario` (§17.3) e `--ia-local` (§17.8). `conferir` valida marcadores, `estado` mostra a situação e `desligar` mantém o cofre para exportação.
- `lib/cofre.js` usa o ID do cabeçalho no nome `<id>.key` e nos dados autenticados (AAD). Cópias e mudanças de volume preservam o vínculo. Para recuperar em outro perfil, recoloque a chave do backup na pasta privada descrita acima, com as mesmas permissões. Execute esse procedimento fora da sessão do assistente.
- Travas locais por caminho e por ID registram PID e identificador do dono. Após dez minutos, o comando pode recuperar uma trava cujo dono tenha terminado. Um ID provisório em `cofre-id-pendente` precede a publicação da chave e permite retomá-la em caso de interrupção. A revisão da tabela evita sobrescrever mudanças concorrentes.
- `anonimizar.js migrar <caso>` valida o legado, publica e abre o cofre antes de remover `tabela.json`. Uma repetição só remove um legado residual se o conteúdo autenticado for idêntico. Revise os antigos `*-dados-reais.md`, saídas personalizadas, `_versoes/` e backups. O subcomando antigo `reverter` orienta a exportação local.

- Regra estreita `Bash/PowerShell(node "…/anonimizar.js" *)` no instalador; `doutor` confere o script (FERRAMENTAS); empacotamento e plugin pegam o arquivo — e o dicionário `scripts/lib/dados/*.txt` — pelo `git ls-files`/pasta `scripts/`; desinstalar remove a regra (filtro `advogado/scripts`) e preserva cofre, chave e cópias.

### 17.2 Marcadores, estabilidade e reversão determinística
- Tipos → prefixos: nome `PARTE_<A,B,…,Z,AA…>`; `CPF_n`, `CNPJ_n`, `PROCESSO_n` (CNJ), `RG_n`, `EMAIL_n`, `TELEFONE_n`, `ENDERECO_n`, `CEP_n`. Contadores por caso, criados na ordem de aparição (DOSSIE primeiro: o cliente costuma ser `[PARTE_A]`).
- **Chave** por tipo: nomes/endereços dobrados (NFD sem diacríticos, minúsculas, espaços unificados, sem pontuação final — "S.A." = "S.A"); documentos e telefone por dígitos (telefone sem o 55); e-mail em minúsculas. A mesma chave → a mesma entrada, em todos os documentos do caso.
- **Grafias**: `formas[0]` é a canônica (`[PARTE_A]`); cada grafia diferente encontrada no texto entra em `formas` e vira `[PARTE_A#n]`. Como a grafia exata é guardada (incluindo NFD e espaços/CRLF dentro do nome), `reverterTexto(anonimizarTexto(x))` reproduz `x` byte a byte; a peça nova escrita com `[PARTE_A]` recebe a grafia canônica.
- Localização no texto: documentos por regex (ASCII; NFC e NFD coincidem); nomes e endereços por busca na versão dobrada com mapa de índices para o original (acento em NFD do macOS, maiúsculas, sem acento), com fronteira de palavra. Sobreposição: começa antes e, no empate, a mais longa.
- Reversão: regex `\[(PARTE|CPF|CNPJ|PROCESSO|RG|EMAIL|TELEFONE|ENDERECO|CEP)_(…)(#n)?\]` (tolerante a caixa); marcador sem entrada ou variante inexistente fica como está e é listado com a linha (**órfão**, código 2) — nunca se inventa o dado.

### 17.3 Detecção (e limites)
- CPF formatado (`000.000.000-00`) ou 11 dígitos **com DV válido**; CNPJ idem (14); CNJ formatado ou 20 dígitos; RG depois de "RG"; e-mail; telefone com DDD entre parênteses/separado (+55 opcional); CEP formatado ou depois de "CEP"; endereço "Rua/Av./Alameda/Travessa/Rodovia/Estrada/Praça/Largo/Servidão …, nº".
- Nomes (regex Unicode no texto em NFC; palavras com inicial maiúscula, conectores da/de/do/das/dos/e, nunca atravessando linha): rótulo processual (`Autor:`, `Réu:`, `Requerente:`, `Reclamada:`, `Exequente:`, `Testemunha` **não** — só se qualificada), qualificação (`NOME, brasileiro|portador|inscrito|pessoa jurídica|residente…`) e sufixo de PJ. Limpeza: tira tratamento (Sr./Dr./Exmo.), palavras de abertura e, se houver trecho final em CAIXA ALTA depois de palavras comuns, fica com ele; exige 2+ palavras.
- **Nomes sem rótulo — dicionário local (Roadmap 9, parte 1).** `detectarDicionario` (chamado por `detectar`, padrão ligado) reconhece pessoa física no meio da frase ("conversei com Maria Aparecida Souza ontem") por **prenome conhecido + prenomes/palavras + sobrenome conhecido**, com os conectores da/de/do/dos/das/e, na mesma linha, em Title Case ou CAIXA ALTA. Dicionário embarcado em `scripts/lib/dados/prenomes.txt` (~1,2 mil) e `sobrenomes.txt` (~1,1 mil), curado à mão, uma chave sem acento por linha (comparação pela dobra), ~18 KB, carregado uma vez em `Set` (sem regex gigante, sem rede). Regras: o candidato vai até o **último sobrenome conhecido** (até 2 palavras desconhecidas no meio e inicial abreviada "C." são aceitas; palavra de parada como Vara/Tribunal/Lei corta); "e" só une se a palavra seguinte for só sobrenome ("Souza e Silva"; "Maria Souza e Pedro Lima" = duas pessoas); prenome sozinho ou prenome composto sem sobrenome não conta; se todos os sobrenomes também são prenomes ("Ana Rosa"), exige 3 palavras.
  - Exclusões: palavra anterior de magistrado (Rel./Relator(a)/Min./Ministro(a)/Des./Desembargador(a)/Juiz(a)/Conselheiro/Revisor, inclusive "Juiz de Direito X", "Desembargadora Federal X", "Rel. p/ acórdão Min. X"); trecho de citação de julgado achada por `lib/citacoes` (`PADROES` exportado) estendido até `)`, `;`, fim de linha ou fim de frase, no máximo 300 caracteres — pega o relator sem título; palavra anterior de lugar, lei, logradouro ou instituição (São/Santa/Santo/Nossa Senhora, Lei, Rua/Av./Praça, Fundação/Instituto/Escola/Hospital/Fórum/Comarca/cidade…); candidatos inteiros que são lugar, lei ou figura histórica (`EXCECOES_DIC`: João Pessoa, Maria da Penha, Getúlio Vargas…); o próprio advogado e o escritório (`config.nome`, `nomeCurto`, `nomeEscritorio`, sem tratamento; contém/contido); trecho já marcador; e **qualquer sobreposição com os detectores antigos** (estes vencem — nada do que já funcionava muda).
  - Entra no fluxo de sempre (tabela, formas, `[PARTE_X#n]`, reversão byte a byte), sem tipo novo de marcador. A entrada criada só pelo dicionário ganha o campo opcional `origem: "dicionario"` (tabela continua `versao: 1`); um rótulo, o DOSSIE ou `--nome` confirmam e apagam o campo. O resumo de `aplicar`/`simular` separa "N nome(s) achado(s) pelo dicionário — confira na cópia" (contagem, nunca o nome).
  - `--sem-dicionario`: `detectar(texto, {dicionario:false})` e `anonimizarTexto(..., {dicionario:false})` reproduzem exatamente a saída anterior; entradas `origem: "dicionario"` ainda não confirmadas não são aplicadas. `lib/erros` (que mascara dado pessoal ao sugerir padrão) passa a mascarar também esses nomes.
  - Desempenho: `ocorrenciasTabela` passou de um `indexOf` por chave para uma varredura única indexada pela 1ª palavra (mesmo resultado e ordem); 3 MB com o dicionário custam ~+0,1 s, e ~+0,6 s mesmo com 3,4 mil nomes distintos (o `indexOf` levaria ~4 s).
- **Não perfeita** (documentado ao advogado em toda aplicação): apelido, sobrenome solto ("o Sr. Silva"), nome sozinho, nome raro fora do dicionário (prenome ou sobrenome — o dicionário cobre os mais frequentes; prenome estrangeiro ou sobrenome raro no fim pode ficar de fora: "Maria Souza Zwicker" vira "[PARTE_A] Zwicker"), doutrinador citado sem título (vira marcador; reversível). Juiz/advogado/tribunal não são trocados. O nome da pasta do caso aparece em `/processo`. Remédio: a linha `Anonimizar também:` no DOSSIE (escrita pelo advogado, fora da conversa) ou `--nome "Nome|Variante"` (variantes separadas por `|` são a mesma parte).

### 17.4 Guardas
- **Por que `ask` e não `deny` no original:** a decisão é do advogado (ele pode querer que o Claude veja um trecho real), e o `deny` cego quebraria fluxos legítimos (`/preparar-autos`, conferência). O hook só pergunta quando o arquivo está num caso com `ativa: true`, fora de `anonimizado/`, e **contém** algum dado da tabela (texto ≤ 3 MB, comparação dobrada para nomes e por dígitos para documentos) ou é binário (PDF/Word/imagem). Peças só com marcadores passam livres. Para isso a `guarda-sigilo` passou a ouvir `Read|NotebookRead|Grep` (mesmo grupo de `PreToolUse`, sem hook novo; o doutor acusa matcher antigo e `/consertar` religa).
- **Grep**: só pergunta em modo conteúdo (`output_mode: content` ou `-A/-B/-C`) — `files_with_matches`/`count` mostram só nomes. Pergunta se o caminho está no caso fora das cópias ou é ancestral de caso anonimizado ligado.
- **Artefatos privados:** `guarda-sigilo.js` nega acessos diretos à chave, ao cofre e ao `*-restaurado.docx` por Read/Grep e a comandos com referência explícita. A configuração do instalador também nega leituras diretas dessas classes de arquivos. Restauração e descarte são comandos do terminal do advogado. O hook detecta referências explícitas em comandos Bash/PowerShell. As guardas dependem do Claude Code e de caminhos identificáveis e a ACL do perfil protege contra outros usuários do sistema, onde disponível.
- **PostToolUse**: depois de uma leitura autorizada do original, injeta o lembrete de continuar com marcadores.
- **guarda-escrita** (antes de tudo): gravar na pasta da tabela → deny; texto com a assinatura `tabela-anonimizacao` (ou estrutura `formas`/`original` + marcadores) em qualquer outro arquivo → deny ("tabela fora da pasta do caso"); se o destino é harness (CLAUDE.md, skills, `*/memory/*`, `MEMORIA/**`, `habilidades/`, perfil de escrita) e o texto contém dado real de **qualquer** tabela do escritório → deny (complementa o filtro de CPF/CNJ formatado, que não pegava nomes).
- A detecção em Bash/PowerShell não cobre comandos indiretos, cópias renomeadas ou ferramentas fora do harness. Mantenha os Word restaurados no diretório local protegido.

### 17.5 Integrações
- `processo.js abrir`: com a anonimização ligada, DOSSIE e HANDOFF saem com marcadores (entradas novas entram na tabela) e uma linha "🔒 Caso ANONIMIZADO…".
- `exportar-docx.js --restaurar` exige peça com marcadores no caminho real do caso, chave e cofre válidos e correspondência para todo marcador, mesmo com `--forcar`. O comentário `advogado-caso` no início da peça precisa corresponder ao ID autenticado do cofre. O exportador verifica citações, súmulas e texto oculto após resolver os marcadores e publica o Word por renomeação de um temporário privado na pasta de destino. Insere os valores como texto dos runs do Word, em memória, sem passar o documento restaurado para a memória de estilo. Sem restauração, `--forcar` continua grifando os marcadores. `checar-peca.js` mostra a contagem e orienta a exportação local.
- Instruções: linha no CLAUDE.md global, no `AGENTS.md` (Codex/Cursor, onde não há hooks) e em `/formatar-peca`; `/ajuda` e README.

### 17.6 Contexto fixo e testes
- `/anonimizar` é listada para o Claude reconhecer o pedido em linguagem natural; corpo de ~2,4 mil caracteres e detalhes em `references/detalhes.md`. Contexto fixo **3.539 → 3.710** (25 skills); o teste de limite foi ajustado para ≤ 3.710 por esse motivo (CHANGELOG). Alternativa considerada: `disable-model-invocation: true` (custo zero), descartada porque o advogado costuma pedir sem o `/`.
- Suíte 12g (+31): instalação/inventário, opt-in, cópias sem dado real, todos os tipos com e sem formatação, acento/maiúsculas/NFD, estabilidade entre documentos, casos separados, ida e volta idêntica, órfão, exportação barrada/`--forcar`, `checar-peca`, perguntas e negativas do hook, PostToolUse, guarda-escrita (tabela fora do caso, dado real na memória), `/processo`, `estado`, `desligar`.

### 17.7 Encerramento e descarte locais

- `processo.js encerrar|descartar "<fase/nome-da-pasta>" --confirmar` exige o identificador exato do caso. Os dois comandos removem chave, cofre e tabela legada, incluindo resíduos reconhecíveis de gravação. O registro `<caso>/_descarte.jsonl` contém somente data, ação e resultado. Uma tentativa registrada impede a recriação silenciosa da correspondência, pois rascunhos existentes dependem dos IDs anteriores.
- `lib/descarte.js` examina somente transcritos reconhecíveis de `CLAUDE_CONFIG_DIR/projects`. Verifica caminho real, UUID, vínculo existente em `sessoes-casos.json`, conteúdo atribuído ao caso e prova de encerramento para a versão atual do transcrito. SessionStart registra o diretório real no início de uma conversa nova e invalida a prova de encerramento ao iniciar ou retomar. Para exclusão, o projeto precisa corresponder ao diretório inicial no caso ou em uma subpasta, e o transcrito precisa confirmar o isolamento. SessionEnd registra a impressão digital local do transcrito. Menções e vínculos servem para localizar pendências e detectar divergências.
- Sessões em diretório compartilhado, ativas, mistas, antigas sem prova de início isolado e encerramento, duplicadas, com índice que as menciona, com subagentes ou com caminho inseguro ficam pendentes. O descarte preserva os originais, Word exportados e o registro de saída do §20. Feche as sessões antes de executar e evite reabri-las durante o descarte. A exclusão local não garante limpeza de backups, versões anteriores, caches, snapshots do sistema ou dados enviados a serviços externos.
### 17.8 Segunda passada local com Ollama (`--ia-local`, Roadmap 9 parte 2; opt-in)
- **Flag** `--ia-local [--modelo X] [--porta N] [--host 127.0.0.1|::1]` em `preparar`, `aplicar` e `simular`. Sem a flag a saída é idêntica à anterior, byte a byte (teste com a saída gerada pelo código de main). Modelo padrão `qwen2.5:7b`, porta padrão 11434; `ADVOGADO_IA_LOCAL_TIMEOUT_MS` ajusta o timeout (padrão 120 s; os testes usam valor curto).
- **Ordem:** as regras determinísticas (§17.3) rodam primeiro, numa **cópia** da tabela; só o texto que sobrou (já com `[PARTE_A]`, `[CPF_1]`…) vai ao modelo, em pedaços de 3.000 caracteres, cada um repetindo os 200 finais do anterior para o nome na fronteira não se perder (até 40 por documento). O achado válido vira entrada nova na tabela real, com `origem: "ia-local"`, e a troca é feita pelo `anonimizarTexto` de sempre — mesmos marcadores, mesma reversão byte a byte. Tabela continua `versao: 1`; rótulo, DOSSIE ou `--nome` confirmam e apagam a origem, como no dicionário.
- **Rede (`scripts/lib/ollama.js`):** só `http` do Node, host `127.0.0.1` ou `::1` (nem `localhost`: o nome seria resolvido), conferido **antes** de abrir conexão. `OLLAMA_HOST`, `--host` ou porta inválida fora disso → recusa com aviso; redirecionamento (3xx) nunca é seguido; sem dependências, sem HTTPS externo, sem telemetria, sem log do texto. Timeout por pedido (padrão 120 s: o 1º carrega o modelo) e limite de 256 KB de resposta; `--host` explícito vale no lugar de `OLLAMA_HOST`; a variável sozinha (ou só com `--porta`), fora do loopback ou malformada, é recusada. Timeout no 1º pedido tem aviso próprio ("IA local não respondeu a tempo…").
- **Falhas não derrubam:** Ollama parado, sem o modelo (404), timeout ou host recusado → "IA local indisponível; usei só as regras. Para ligar: instale o Ollama e baixe um modelo." (ou a variante "IA local recusada: só falo com o Ollama deste computador…") e código 0; após a primeira falha não insiste nos pedaços seguintes; se a falha vem depois de algum pedaço lido (ou o texto passa de 40 pedaços), o que já foi achado vale e o aviso diz que a leitura foi parcial. Porta inválida tem aviso próprio. JSON quebrado num pedaço só descarta aquele pedaço.
- **Resposta não confiável** (`validarAchadosIA`): JSON `{"achados":[{tipo,texto}]}`; tipos aceitos nome/pessoa/empresa/razão social (→ nome) e endereço. Descarta o que não está literalmente no texto, contém marcador ou quebra de linha, tem menos de 5 ou mais de 120 (endereço 160) caracteres, uma palavra só ou mais de 14, começa por palavra de parada (Vara, Tribunal…) ou cita tribunal/vara/juízo, está em `EXCECOES_DIC`, é o próprio advogado/escritório (`nomesProprios`), está em citação de julgado ou vem depois de Rel./Min./Des./Juiz (qualquer ocorrência basta para descartar). Como o modelo só vê o texto já mascarado, nada que as regras acharam é reenviado nem reescrito.
- **Resumo:** "N achado(s) pela IA local — confira a prévia" (contagem, nunca o nome), ao lado da frase "a detecção não é perfeita". O advogado continua revisando a prévia do `simular`.
- **Sigilo:** o texto real só vai para o localhost quando o usuário liga a flag; nada vai a log; nenhuma instrução de `--dangerously-skip-permissions` nem de `bypassPermissions`. Descrição da skill (157 caracteres) e contexto fixo inalterados (detalhes em `skills/anonimizar/references/detalhes.md`).
- **Testes (12q, sem Ollama real; `testes/ollama-falso.js` sobe servidor falso em `127.0.0.1:0`):** resposta válida, porta fechada, modelo ausente, JSON quebrado, trecho alucinado, sobreposto às regras, magistrado/tribunal, timeout, host fora do loopback e redirecionamento (servidor sentinela nunca recebe requisição), ida e volta com NFD/CRLF, saída igual sem a flag, nenhum dado real no resumo nem no pedido ao modelo, idempotência `simular` ↔ `aplicar`.

## 18. Registro de consentimento do cliente por caso (antigo Roadmap item 3; não lançado)

Complementa a `/anonimizar` (§17): a anonimização reduz **o que** vai para a API; o consentimento registra **se o cliente autorizou** e em que termos (Recomendação CFOAB nº 001/2024; LGPD). Tudo local, por caso, sem rede, Node puro.

### 18.1 Onde fica e por quê (`<caso>/_consentimento/registro.json`)
```json
{"tipo":"registro-consentimento","versao":1,"caso":"Ativos/2026-silva-banco",
 "eventos":[{"n":1,"evento":"registro","data":"2026-10-29","registradoEm":"…Z","quem":"cliente","nome":"<do DOSSIE>",
             "autorizou":{"usoIA":true,"envioDocumentos":true,"anonimizacaoObrigatoria":false},
             "forma":"escrito","comprovante":"documentos/termo-assinado.pdf"},
            {"n":2,"evento":"modelo","data":"2026-10-29","arquivo":"_consentimento/termo-consentimento-ia-2026-10-29.md"},
            {"n":3,"evento":"revogacao","data":"2026-11-03","forma":"email","comprovante":null}]}
```
- **Arquivo próprio, não uma linha `Consentimento:` no DOSSIE.md.** O histórico precisa ser só de acréscimo e intocável: o DOSSIE é texto livre editado pelo advogado e pelo assistente o tempo todo (`processo.js anotar`, `foro`, reflexão), e num caso anonimizado chega à conversa já com marcadores. Um JSON separado, gravado só pelo script, dá eventos com número, data local e forma, e permite que hooks leiam a situação sem interpretar prosa. O DOSSIE (modelo de caso) só aponta para `/consentimento` e ganhou a linha opcional `Representante:`.
- **Pasta do caso, nunca global:** o registro tem o nome de quem autorizou (dado do cliente); por isso fica ao lado do DOSSIE e vai junto quando o caso é arquivado/copiado. Pasta com `_` (como `_anonimizacao`, `_versoes`): fica fora das cópias da anonimização e da listagem de documentos.
- **Histórico:** `registrar`, `revogar` e `modelo` acrescentam eventos (`n` sequencial); nada é reescrito. A situação é o último `registro`/`revogacao`: `autorizado`, `nao-autorizado` (`--ia nao`), `revogado`, `sem-registro` ou `ilegivel` (JSON estragado: o script recusa gravar por cima, código 2, e os avisos dizem isso; nada trava).
- **Datas** em dia local: `lib/prazos.agora()` (respeita `ADVOGADO_AGORA` e o relógio falso dos testes) + `c.hojeISO` (getters locais). `registradoEm` é o instante ISO (só para auditoria; nunca mostrado como data). Data futura é recusada.

### 18.2 Comandos (`scripts/consentimento.js`, `scripts/lib/consentimento.js`, skill `/consentimento`)
- `registrar <caso> --forma escrito|email|verbal [--data] [--quem cliente|representante] [--nome] [--ia sim|nao] [--documentos sim|nao] [--anonimizacao obrigatoria|opcional] [--comprovante <arq>] [--obs]`. Nome vem do DOSSIE (`Cliente:`/`Representante:`, ignorando placeholders); `--nome` só se faltar (senão código 2). Comprovante precisa existir **dentro da pasta do caso** (guardado relativo; fora → código 2: "copie para a pasta do caso"). Mensagem: "Anotei: o cliente do caso X autorizou o uso de IA em 29/10/2026, por escrito. O comprovante está na pasta do caso (…)".
- `modelo <caso> [--representante]`: termo `.md` em `<caso>/_consentimento/termo-consentimento-ia-AAAA-MM-DD.md` (o mesmo dia é versionado em `_versoes/`), com nome do cliente, advogado (`config.nome`/`oab`), cidade da comarca do caso, data local por extenso e as opções para marcar (uso de IA, envio ao Claude, anonimização obrigatória, recusa). Exportável com `/formatar-peca`.
- `revogar <caso> [--forma] [--data] [--comprovante] [--obs]` e `estado [<caso>]` (sem caso: contagem e uma linha por caso, sem nomes; `_MODELO-DE-CASO` fora).
- Saída: nenhum dado do cliente além do nome que já está no DOSSIE — e nem ele quando o caso está anonimizado. Códigos 0/1/2/3 como os outros scripts.
- Regra estreita `Bash/PowerShell(node "…/consentimento.js" *)` (`SCRIPTS_CLI`: instalador e modo plugin; o desinstalador remove pelo filtro `advogado/scripts` e nunca toca os registros, que ficam no ESCRITORIO). `doutor` confere o script (FERRAMENTAS).

### 18.3 Avisos (todos fail-open; nunca bloqueiam)
| Situação | Aviso |
|---|---|
| sem registro | "O caso X não tem consentimento do cliente para uso de IA registrado…" (registrar ou gerar o termo) |
| revogado / não autorizado | "O cliente revogou (não autorizou) a autorização de uso de IA neste caso…" + parar de enviar documentos ou ligar `/anonimizar` |
| `anonimizacaoObrigatoria` e `lib/anonimizar.ativa()` falso | "O cliente só autorizou … com anonimização, e ela está desligada…" |
| `envioDocumentos: false` | trabalhar só com o que o advogado escrever |
- `processo.js abrir`: linha "Consentimento do cliente para uso de IA: …" sempre, mais os avisos.
- `sessao-inicio.js` (conversa já vinculada ao caso): "CONSENTIMENTO DO CLIENTE (…)" **uma vez por conversa e situação** (`estado/sessao-<id>.json → avisoConsentimento`); muda a situação (ex.: revogado), avisa de novo uma vez.
- `checar-peca.js`: seção "Consentimento do cliente" quando a peça está num caso com aviso. `doutor.js`: item informativo com contagens (casos em andamento; nunca nomes).
- `guarda-escrita.js` (0b, antes de tudo): Write/Edit no `registro.json` → deny (só o script grava; histórico intocável); texto com a assinatura `"registro-consentimento"` em qualquer outro arquivo → deny (o registro não sai da pasta do caso). As guardas de dado de cliente em memória/skills seguem iguais.
- Instruções: linha no CLAUDE.md global, no AGENTS.md gerado (Codex/Cursor, sem hooks: `consentimento.js estado`), `/processo`, `/novo-caso` (passo 5), `/ajuda` e README. A `/anonimizar` passou a tratar `Representante:` do DOSSIE como parte.

### 18.4 Contexto fixo e testes
- `/consentimento` é listada (descrição de 142 caracteres) para o Claude reconhecer "o cliente autorizou o uso de IA" dito sem `/`; corpo ~2,2 mil caracteres e detalhes em `references/detalhes.md`. Contexto fixo **3.710 → 3.869** (+159; 26 skills); teste de limite ajustado para ≤ 3.869 (CHANGELOG). Alternativa `disable-model-invocation: true` descartada pelo mesmo motivo da `/anonimizar`.
- Suíte 12h (+36), sandbox próprio: inventário/regras, estado/processo/SessionStart sem registro (aviso uma vez), registrar (forma obrigatória, comprovante fora do caso, data futura, data local, mensagem), modelo, revogar (histórico preservado), avisos de revogado e de anonimização obrigatória desligada (e o aviso some ao ligar), representante, DOSSIE sem nome, não autorizado, guarda-escrita, nenhum dado fora da pasta do caso, registro ilegível (fail-open), doutor, datas. Também roda no job `testes-fuso` (23h30 de 27/10 em São Paulo = 28/10 UTC: o registro sai 27/10).

## 18b. Skill de terceiros: auditoria local antes de instalar (`scripts/auditar-skill.js`, `scripts/lib/auditoria.js`)

O advogado baixa ou cola uma skill de terceiro e pede para instalar. Nada vai direto para `~/.claude/skills`:

- **`auditar <pasta|SKILL.md|.zip>`** (ou `--colado`, texto pela entrada padrão): copia para `~/.claude/advogado/quarentena/<id>/arquivos/` e grava `relatorio.json` + `RELATORIO.md` com o SHA-256 de cada arquivo. Sem rede (URL é recusada; nada de `git clone`). Zip lido pelo `lib/zip.js`, depois de conferir o diretório central: caminho com `..` ou absoluto (zip-slip), symlink (atributo Unix `0120000`), arquivo > 5 MB, total > 50 MB ou > 500 arquivos → recusa (código 2). Pasta com symlink também. Zip com uma única pasta no topo é achatado.
- **Checagens (heurísticas, por linha):** texto oculto e prompt injection reaproveitando `lib/injecao.js` (`detectarInvisiveis`, `ocultoNoTexto`, `detectarInjecao`); rede (curl, wget, fetch, Invoke-WebRequest, URLs, WebFetch/WebSearch, MCP); hooks (`hooks.json`, `hooks/`, `hooks:` no frontmatter); comandos perigosos (rm -rf, sudo, curl|sh, eval, base64 -d, PowerShell `-enc`, chmod 777…); leitura de `~/.ssh`, `.env`, credenciais, `CASOS/`, `_anonimizacao`; pedidos de `bypassPermissions`/`--dangerously-skip-permissions`, edição de `settings.json`/`permissions`, `allowed-tools` amplo (Bash inteiro = 🔴; Write/Edit/WebFetch = 🟡); binários (🔴) e scripts embutidos (🟡); nome que colide com `NUCLEO`, `RESERVADOS` (`lib/validar.js`) ou `auto-*`.
- **Veredito:** 🔴 se houver qualquer achado grave, 🟡 se só pontos de atenção, 🟢 sem achados. Cada achado traz arquivo:linha, tipo e explicação leiga. O relatório sempre diz que a auditoria é heurística e não garante segurança.
- **`instalar <id> --confirmo [--forcar]`:** sem `--confirmo` mostra o relatório e não instala (código 2); 🔴 nunca instala sem `--forcar` (que a skill `/habilidades` não oferece). Recalcula os hashes da quarentena: arquivo alterado, acrescentado ou removido → recusa (código 3). Nome que colide vira `<nome>-terceiro` (e `-2`, `-3`… se já existir), com o `name:` do SKILL.md reescrito na cópia instalada. Procedência: evento `instalada-terceiro` no livro-razão de `lib/proveniencia.js` (origem `terceiro`, nome do arquivo de origem — sem caminho do computador —, data local, hashes, veredito, id da auditoria) e `~/.claude/advogado/terceiros/registro.json`. Como a origem não é `automatica`, `ehNossa()` é falso: a manutenção e a reflexão nunca mexem nela.
- **`listar`, `relatorio <id>`, `remover <nome>`** (só skills instaladas por este fluxo; move para `terceiros/aposentadas/`, nada é apagado) e **`descartar <id>`** (move para `quarentena/_descartadas/`).
- **Nunca executa** arquivo da skill: tudo é lido como bytes/texto (`fs.readFileSync`); nem `require`, nem `child_process`. Sem regra nova de permissão: o pedido de permissão do Claude Code para rodar o script faz parte do OK (regra estreita para `auditar` fica para depois dos PRs abertos).
- **Skill:** duas linhas em `/habilidades` (`auditar`, `instalar-terceiro`), fluxo em `skills/habilidades/references/terceiros.md`. `/habilidades` tem `disable-model-invocation: true`: contexto fixo continua **3.869**.
- **Testes (12l, sandbox próprio, `HOME` também no sandbox):** skill limpa 🟢; uma fixture por tipo de achado; 🔴 não instala; 🟡 sem `--confirmo` não instala; arquivo alterado/acrescentado após auditar; zip-slip, caminho absoluto, symlink (zip e pasta), arquivo gigante, URL e texto colado; colisão com o núcleo e com outra skill de terceiro; procedência; listar/remover/descartar; nada fora do sandbox; armadilhas (`index.js`, `postinstall`, `setup.sh`, `` !`...` ``) nunca executadas; contexto fixo 3.869.

## 19. Roadmap

Prioridade do Guilherme, item 1 implementado no §17. Cofre por caso, restauração exclusiva no Word e descarte local com revisão de históricos pendentes.

1. Teste em uma máquina Windows real (PS 5.1, winget, SmartScreen, OneDrive).
2. Fontes verificáveis: MCPs locais de DataJud/CNJ e de jurisprudência dos tribunais, sempre com aprovação explícita (a v0.5 já confere julgados por WebFetch nos sites autorizados; falta busca estruturada por tribunal).
3. Canal de atualização opt-in, assinado. *(Primeiro passo feito: integridade local do núcleo, §21 — avisa quando um arquivo do assistente muda **depois** de instalado; não cobre um pacote já adulterado na origem, que é o que a assinatura vai resolver.)*
4. Integração com o PJe (consulta de intimações) e opt-in para a nuvem do escritório.
5. Agendador do sistema opcional (Agendador de Tarefas do Windows / launchd) para a manutenção quinzenal rodar mesmo sem abrir o Claude Code — hoje desnecessário, pois ela só importa quando o Claude Code roda.
6. Manutenção usando `/skill-doctor` e o tamanho real da listagem reportado por `/context` quando houver saída legível por script.
7. ~~Mapa de teses: importar valores direto do cálculo da inicial (planilha anexa).~~ *(Feito: `mapa-teses.js importar-valores` lê `.xlsx`/`.csv` da pasta do caso e a exportação para .docx com tabela de verdade e totais por risco — `mapa-teses.js exportar` —, §15.2.)*
8. Teste real do plugin num Claude Code limpo (Windows e Mac): `/plugin marketplace add` → `/plugin install` → primeira execução.
9. Anonimização: ~~reconhecimento de nomes com dicionário local de prenomes/sobrenomes (menos falso negativo)~~ *(parte 1 feita: `scripts/lib/dados/` + `detectarDicionario`, `--sem-dicionario`, §17.3)* *(parte 2 feita: segunda passada local opt-in com Ollama, `--ia-local`, só loopback, `scripts/lib/ollama.js`, §17.8)* e cópia anonimizada direto em `.docx` (**ainda pendente**).
10. O que saiu da máquina (§20): item no `doutor` (contagens, registros ilegíveis) e menção no `/ajuda` — dependem do PR #12, que mexe nesses arquivos.

## 20. Registro do que sai da máquina (ideia @dailymonologo; não lançado)

Complementa a `/anonimizar` (§17, **o que** vai para a API) e o `/consentimento` (§18, **se** o cliente autorizou): diz, caso a caso, o que a sessão do Claude Code **já leu** da pasta do caso — e portanto foi enviado ao modelo — e se havia cópia anonimizada daquele arquivo naquele momento. Tudo local, por caso, sem rede, Node puro.

### 20.1 Onde fica e formato (`<caso>/_saida/registro.jsonl`)
```json
{"reg":"registro-saida","v":1,"em":"2026-10-27T23:30:05-03:00","data":"2026-10-27","sessao":"a1b2c3d4","ferramenta":"Read",
 "arquivo":"documentos/contrato.pdf","tipo":"original","anonimizacao":true,"copiaDisponivel":true,"consentimento":"autorizado"}
```
- **Uma linha JSON por evento, só acréscimo** (`appendFileSync`); JSONL e não JSON único porque o hook roda a cada ferramenta: acrescentar uma linha é barato e nunca reescreve o histórico.
- `arquivo` é o caminho **relativo ao caso** (`/` como separador; `.` = a própria pasta). Nunca conteúdo, trecho ou hash do texto. `sessao` = 8 primeiros caracteres do id da conversa. `em`/`data` no horário/dia **local** (`lib/prazos.agora()` + getters locais; às 23h30 em São Paulo sai o dia de hoje, não o de amanhã em UTC).
- `tipo`: `copia-anonimizada` (dentro de `anonimizado/`), `derivado` (`autos-md/`, `pecas/`, `DOSSIE.md`, `HANDOFF.md`, `mapa-de-teses*`, `_consentimento/`), `original` (o resto) e `internet` (WebFetch/WebSearch com caso aberto na conversa: guarda só o site do WebFetch, nunca a pesquisa nem o endereço completo). `_saida/` e `_anonimizacao/` nunca entram.
- `anonimizacao` (tabela ativa) e `copiaDisponivel` (há `t.documentos[rel].copia` ou `caminhoCopia()` existente) vêm por leitura da API de `lib/anonimizar`, que abre o cofre do caso; `consentimento` = `autorizado` | `exige-anonimizacao` | `sem-registro` | `revogado` | `nao-autorizado` | `ilegivel`, por `lib/consentimento.situacao()`. Ferramenta `mcp__*` ganha `externo: true`.
- **Dedup:** uma linha por arquivo/sessão/tipo (chave `sessao|tipo|arquivo|site`), conferida no próprio arquivo (não no estado da sessão: sobrevive a `/clear` e a estado apagado). Outra conversa = linha nova.
- **Registro estragado** (linha que não é evento nosso, ou última linha cortada): o hook não grava (nem por cima nem no fim), anota em `logs/erros.log` e segue; `resumo`/`estado` dizem que há linhas ilegíveis.

### 20.2 Quem grava (`pos-ferramenta.js`, bloco próprio, fail-open)
| Ferramenta | O que conta |
|---|---|
| `Read`, `NotebookRead` | o arquivo |
| `Grep` | `tool_response.filenames`; senão os caminhos no início das linhas `arquivo:linha:` do modo conteúdo; senão o `path` da busca |
| `Bash`, `PowerShell` | **heurístico:** caminhos de casos citados no comando (absolutos ou `CASOS/<fase>/<caso>`; entre aspas até a aspa, sem aspas até o espaço; curinga → a pasta antes dele); `processo.js abrir` conta `DOSSIE.md` e `HANDOFF.md`; `saida.js` não conta |
| `mcp__*` | caminhos de casos em qualquer campo da entrada (`externo: true`) |
| `WebFetch`, `WebSearch` | só com caso aberto na conversa (`casoAtivo`), tipo `internet` |
- O caso é achado por `lib/anonimizar.pastaDoCaso` (NFD/caixa) e `lib/casos.listar`; prefixos são respeitados (`2026-marta` não recebe evento de `2026-marta-recurso`). Só passa pelo hook o que roda **com sucesso** (PostToolUse); leitura negada pela guarda não é anotada.
- **Limites (documentados no README, na skill e no resumo):** só o que passa pelos hooks do Claude Code com o mod instalado; terminal heurístico (comando que chega ao arquivo sem citar o caminho do caso — `cd` antes, variável, script — não aparece); o que o advogado cola na conversa não aparece; Codex/Cursor (AGENTS.md) não têm hooks e nada é anotado.

### 20.3 Comandos (`scripts/saida.js`, `scripts/lib/saida.js`)
- `resumo <caso> [--desde AAAA-MM-DD|DD/MM/AAAA] [--json]`: mensagem pt-BR ("Neste caso, o assistente já leu 14 arquivos em 3 conversas. 9 eram cópias anonimizadas. 5 eram originais: 2 deles tinham cópia anonimizada disponível (…). Nenhum arquivo foi enviado pela internet além da conversa com o Claude. Consentimento: autorizado por escrito em 29/10/2026."), lista agrupada por tipo e destaques: 🔶 original lido havendo cópia; ⚠️ sem consentimento registrado, após revogação/sem autorização, original lido quando o cliente exigia anonimização, ferramenta externa.
- `estado [--json]`: todos os casos, **só contagens** (nenhum nome de caso ou arquivo). `exportar <caso>`: `<caso>/_saida/resumo-AAAA-MM-DD.md` (dia local; o do mesmo dia vai antes para `_versoes/`), para anexar ao dossiê ou mostrar ao cliente.
- **Máscara:** a saída nunca traz CPF/CNPJ/nº CNJ/nome real. Nomes de arquivo passam por `mascarar()`: no caso com tabela de anonimização, `anonimizarTexto(…, {detectar:false})` numa cópia em memória da tabela + troca palavra a palavra (sem acento/caixa, separadores `-_.`) pelos marcadores da tabela (`contrato-[PARTE_A].md`); em todos os casos, números de CPF/CNPJ/CNJ viram `[CPF]`/`[CNPJ]`/`[Nº PROCESSO]` e as palavras dos nomes do DOSSIE (`Cliente`, `Parte contrária`, `Representante`, partes processuais) viram `[CLIENTE]`/`[PARTE]`. A tabela nunca é impressa nem gravada.
- `/processo abrir` mostra uma linha ("O que já saiu da máquina: li 5 originais (2 tinham cópia anonimizada), … Detalhes: pergunte "o que saiu da máquina?"") só quando já há registro. Regra estreita `Bash/PowerShell(node "…/saida.js" *)` (`SCRIPTS_CLI`: instalador e modo plugin); o desinstalador remove pelo filtro `advogado/scripts` e nunca toca `_saida/` (fica no ESCRITORIO).

### 20.4 Guardas e instruções
- `guarda-escrita.js` 0c (logo após o 0b do consentimento): Write/Edit em `_saida/registro.jsonl` (qualquer caixa) → deny; texto com a assinatura `"reg":"registro-saida"` em qualquer outro arquivo (memória, CLAUDE.md, skills, escritório) → deny. `guarda-sigilo.js`: comando de terminal que cita `_saida` e apaga/move/reescreve (`rm`, `mv`, `>`, `sed -i`, `Remove-Item`, `Set-Content`…) → deny; ler continua livre.
- Sem skill nova: contexto fixo continua **3.869** caracteres. Instruções no corpo da `/processo`, em `skills/consentimento/references/o-que-saiu-da-maquina.md` (apontada pelo corpo da `/consentimento`), uma linha no CLAUDE.md global e uma no AGENTS.md gerado (lá: "aqui nada é anotado").
- Fora deste passo (PR #12 mexe nos arquivos): item no `doutor` e menção no `/ajuda` (§19 item 10).

Os comandos de encerramento e descarte do §17 preservam `_saida/registro.jsonl` e seus resumos. O registro informa envios anteriores mesmo após a exclusão de uma transcrição local. A exportação restaurada ocorre fora do Claude Code e não envia conteúdo ao modelo.

### 20.5 Testes
- Suíte 12n (+24, sandbox próprio): regras no instalador e no modo plugin; Read de original sem anonimização; Read de original com cópia disponível (destaque); Read da cópia e do DOSSIE; Grep (filenames e modo conteúdo) e Bash citando o caso (absoluto e `CASOS/…`); outro caso não vaza (prefixo); dedup na mesma sessão e linha nova em outra; consentimento ausente/revogado/exige anonimização no evento; registro corrompido intacto + log; 23h30 em São Paulo; WebFetch/WebSearch com caso aberto (site, sem pesquisa); `resumo` sem CPF/CNJ/nome do DOSSIE e com marcador em caso anonimizado; `--json`; `--desde`; `exportar`; `estado` sem nomes; `/processo abrir`; guarda-escrita e terminal; entrada malformada (fail-open); `mcp__*` externo; contexto fixo ≤ 3.869, AGENTS.md/CLAUDE.md; desinstalador remove a regra e não toca `_saida/`. Verde também com `TZ=America/Sao_Paulo` e relógio falso.

## 21. Integridade do núcleo (`scripts/lib/integridade.js`, `scripts/integridade.js`; ligado ao Roadmap item 3)

**Motivo:** uma chave vazada já permitiu publicar versões adulteradas de uma extensão. Enquanto o canal de atualização assinado (§19 item 3) não existe, o assistente ao menos percebe, **no próprio computador e sem rede**, quando um arquivo dele muda fora do fluxo oficial (instalação, `/consertar`, atualização do plugin) e avisa o advogado em pt-BR simples, com um único passo: `/consertar`.

### 21.1 O que é o núcleo e o manifesto
- **Núcleo:** `scripts/**`, `hooks/hooks.json`, as skills do núcleo (as pastas de `skills/` do pacote, a mesma lista que o instalador copia; `lib/validar.NUCLEO` como reserva) e o bloco `advogado-claude-mod` do CLAUDE.md global. **Fora:** `auto-*`, skills de terceiros (§18b), ESCRITORIO, CASOS, `config.json`, `logs/`, `_versoes/` e lixo de sistema (`.DS_Store`, `Thumbs.db`, `desktop.ini`).
- **Manifesto** `~/.claude/advogado/integridade.json`: `{versao, formato, geradoEm, origem, modo, nucleo, arquivos: {"scripts/x.js": sha256, "hooks/hooks.json": …, "skills/<n>/…": …, "CLAUDE.md#advogado": …}}`. Só caminhos relativos do pacote e hashes (o mesmo SHA-256 de `lib/auditoria.js`): nenhum dado de cliente, nome do advogado ou caminho do computador.
- **Onde cada chave é conferida:** `scripts/…` em `~/.claude/advogado/scripts/` (e, no modo plugin, também em `<raiz-do-plugin>/scripts/`, chave `plugin/scripts/…`, porque os hooks do plugin rodam de lá); `hooks/hooks.json` na raiz do plugin ou na cópia de reserva (`pacote/`); skills na raiz do plugin ou em `~/.claude/skills/`; o bloco no `~/.claude/CLAUDE.md`.

### 21.2 Quem grava (só o fluxo oficial)
- `instalar.js` (instalação e reinstalação; também `--modo-plugin`): **a partir da fonte** que está instalando (`RAIZ`), nunca do que já estava instalado — uma reinstalação não "abençoa" um arquivo mexido. O bloco do CLAUDE.md é o que o instalador acabou de gravar.
- `doutor.js --consertar` (problema `integridade`): guarda cópia do que mudou em `~/.claude/advogado/backup-integridade/<carimbo>/` (arquivos **novos** são movidos para lá, saindo do núcleo; manifesto ilegível também), confere a fonte do reparo (cópia de reserva `pacote/` ou pasta do plugin) com `conferirPacote` e só então reinstala dela (`origem: "consertar"`). Fonte também mexida → não reinstala: pede a frase de instalação (ou `/plugin` → atualizar, no modo plugin).
- **Atualização do plugin:** o SessionStart refaz o manifesto a partir da raiz do plugin quando a pasta ou a versão **mudam** em relação à conhecida (`plugin.json`/`config.raizPlugin`); a primeira conversa depois do `instalar-plugin` não regrava. O hash do bloco do CLAUDE.md continua o da última instalação/conserto.
- `memoria.js` (manutenção que devolve o bloco do CLAUDE.md ao modelo) atualiza só o hash do bloco.
- `integridade.js aceitar --confirmo`: o **advogado** mexeu de propósito; o estado atual vira o oficial. Sem `--confirmo` só mostra o que mudaria (código 2, nada gravado). A skill só usa `--confirmo` depois do "sim" explícito.
- **Zip da release:** `ferramentas/empacotar.js` embute `integridade.json` (data fixa `2026-01-01T00:00:00.000Z`, chaves em ordem; só arquivos que vão no zip) e o zip continua reprodutível. O instalador, rodando de um pacote com esse arquivo, confere o pacote antes e avisa se algo não bate (não trava). A cópia de reserva guarda o `integridade.json` do zip.

### 21.3 Quem confere e como avisa
- `lib/diagnostico.diagnosticarSessao` (o mesmo do SessionStart e do doutor) ganha a checagem 4: `conferir()` → `{estado: ok|alterado|sem-manifesto|ilegivel, alterados, faltando, novos}`. `alterado` = **erro** com conserto `integridade`; manifesto ausente ou ilegível = **aviso leve** ("não consigo garantir… digita /consertar que eu refaço a lista"). Tudo fail-open: qualquer exceção vira log e a conversa segue.
- **SessionStart:** o aviso vai no topo pelo `avisoSessao`, **uma vez por conversa** (marca da diferença no estado da sessão; `resume`/`clear`/`compact` não repetem; diferença nova avisa de novo). Linguagem leiga com o nome do arquivo: "Um arquivo do próprio assistente foi mexido fora da instalação oficial (alterado: a proteção de sigilo (guarda-sigilo.js)). Pode ter sido um programa estranho ou alguém mexendo no computador — por segurança, digita /consertar que eu ponho de volta a versão original (guardo uma cópia do que mudou)."
- **Doutor:** linha "Arquivos do assistente conferidos: iguais aos da instalação oficial (N)" ou o aviso acima.
- **CLI:** `integridade.js conferir [--json]` (0 = igual, 2 = mudou, 3 = manifesto ausente/ilegível).
- **Guardas e permissões:** `guarda-escrita.js` 0d recusa Write/Edit em `integridade.json` (qualquer caixa). Regra estreita `Bash/PowerShell(node "…/integridade.js" *)` em `SCRIPTS_CLI` (instalador e modo plugin); o desinstalador remove pelo filtro `advogado/scripts`.

### 21.4 Limites
- Não é assinatura: quem consegue escrever nos arquivos do assistente **e** no manifesto (ex.: um programa rodando como o usuário que conheça este formato) passa despercebido; a guarda só impede a edição pelo próprio Claude. Um pacote adulterado **na origem** (release ou plugin publicados com a chave vazada) entra pelo fluxo oficial e vira o manifesto — isso é o Roadmap item 3.
- No modo instalador, os hooks ficam no `settings.json` (conferidos pelo diagnóstico `hooks`); o `hooks.json` conferido é o da cópia de reserva.
- `aceitar` no modo plugin não muda a pasta do plugin: diferença ali só some com a atualização do plugin ou o `/consertar`.

### 21.5 Testes
- Suíte 12p (+25, sandbox próprio): instalação limpa = OK (manifesto sem dado de cliente; linha ✅ no doutor; regra estreita); script alterado, `hooks.json` apagado e arquivo novo (em `scripts/` e em skill do núcleo) = aviso; `auto-*`, skill de terceiro, ESCRITORIO, logs, `_versoes` e `.DS_Store` = sem aviso; aviso uma vez por conversa; `aceitar` sem `--confirmo` não grava e com `--confirmo` grava; `/consertar` (backup, arquivo novo removido do núcleo, aviso some) e cópia de reserva mexida (não reinstala); manifesto corrompido/ausente = fail-open com aviso leve e `/consertar` refaz; guarda de escrita; modo plugin (manifesto da raiz do plugin, pasta do plugin mexida = aviso, conserto aponta `/plugin`, atualização do plugin regrava); empacotar reprodutível com o manifesto e zip adulterado avisado pelo instalador; sem rede, sem bypass, contexto fixo 3.869. Verde também com `TZ=America/Sao_Paulo` e relógio falso.
