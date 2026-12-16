# Identidade visual uniforme ("azul único") — Design

## Intenção e o porquê

A aplicação acumulou estilos de épocas diferentes: cada seção tem uma cor de número, os cards têm borda azul grossa, botões misturam degradê, cor sólida, formato comprimido e emojis, modais têm títulos e corpos divergentes, e o estado de erro pode ser encoberto pelo estado preenchido. O objetivo é deixar toda a aplicação com uma identidade única e coerente — **azul como cor estrutural, cinza neutro como base e verde/vermelho/âmbar apenas com significado** (sucesso/preenchido, erro/excluir, atenção) — mantendo a leitura forte em uso externo (sol, celular, toque).

## Escopo

**Muda:**

- Cores, bordas, cantos, sombras e hierarquia tipográfica de todos os componentes visíveis.
- Botões (primário, secundário, sucesso, perigo, ícone "+", menu lateral, enviar), ícones (trocar emojis por SVG de traço), modais (títulos, corpo, ações, variante destrutiva), cards de seção, menu lateral, área de anexos, revisão e cabeçalho.
- Largura máxima do formulário no desktop (voltar ao limite de 640px previsto no HTML).
- Contorno de foco visível em todos os controles interativos.
- Prioridade visual: erro sempre vence preenchido; preenchido vence vazio.
- Títulos e textos de modais de confirmação (título por contexto) e variante destrutiva com botão vermelho.

**Não muda:**

- Campos, ordem das seções, regras de validação, dados salvos, texto do email, backend, persistência, fluxo de envio ou anexos.
- Tamanho/área de toque dos controles (mínimo 44px preservado).
- Esquema funcional de cores dos campos: vazio azul-claro/borda azul, preenchido verde-claro/borda verde, erro vermelho-claro/borda vermelha.
- Layout interno das grades do formulário (larguras de campos, quebra em telas pequenas).

## Fora de escopo / anti-objetivos

- Tema escuro, nova fonte, nova biblioteca ou mudança de stack.
- Deixar o app "minimalista" a ponto de perder o alto contraste e a caixa alta dos rótulos (identidade atual para uso em campo).
- Redesenhar o formulário ou mover campos entre seções.
- Alterar o conteúdo dos emails enviados.

## Abordagens consideradas

1. **Azul único (escolhida)** — uma cor principal para estrutura, botões e números; cinza neutro para superfícies/ secundário; verde/vermelho/âmbar só semânticos. Cards com borda leve, botões sem degradê, ícones SVG, modais e tipografia padronizados. Unifica a marca e preserva legibilidade em campo.
2. **Manter cores por seção** — mesma padronização de componentes, mas números das seções continuam em azul/verde/laranja/roxo/cinza e cards com borda neutra. Mais colorido e menos "marca única"; descartada pelo objetivo de uniformidade.
3. **Visual mais leve** — além de unificar, reduzir caixa alta/negrito e afinar tudo. Mudaria mais a cara do app e poderia prejudicar leitura sob sol forte; descartada.

## Design (abordagem 1)

### 1. Cores e superfícies

- **Primária (azul):** `#2563eb` (base), `#1d4ed8` (hover), `#1e40af` (pressionado).
- **Azuis de apoio:** `#eff6ff` (fundo suave), `#dbeafe` (hover suave), `#bfdbfe` (borda de card/cabeçalho de seção), `#93c5fd` (destaque de cabeçalho fixo).
- **Semânticas:** sucesso `#16a34a` / hover `#15803d` / pressionado `#166534` / suave `#dcfce7`; erro/excluir `#dc2626` / hover `#b91c1c` / suave `#fef2f2` / borda `#fca5a5`; atenção `#b45309` sobre `#fffbeb` / borda `#fde68a`.
- **Neutros:** texto forte `#0f172a`, texto secundário `#475569`, texto apagado `#64748b`, placeholder `#94a3b8`, superfícies `#ffffff`, `#f8fafc`, `#f1f5f9`, bordas `#e2e8f0` e `#cbd5e1`.
- **Regra de uso:** azul = estrutura e ação principal; verde = preenchido/sucesso; vermelho = erro/excluir; âmbar = atenção/alteração; cinza = apoio.
- **Cards de seção:** fundo branco, borda `1px solid #bfdbfe`, raio 10px, sombra discreta `0 1px 3px rgba(15,23,42,0.06)`. Cabeçalho de seção com fundo chapado `#eff6ff` (sem degradê), borda inferior `1px solid #bfdbfe`; quando fixo no topo, borda `#93c5fd` e sombra leve. Número da seção em azul `#2563eb` para **todas** as seções.
- **Fundo da página/container:** mantém o gradiente suave atual e o container branco de cantos 20px; no desktop o container para em 640px e fica centralizado (como previsto no HTML).

### 2. Tipografia e caixa

- **Caixa alta em todo texto visível:** decisão de projeto — títulos, rótulos, botões, valores digitados/selecionados nos campos, placeholders, corpo de modais, mensagens de erro, textos de apoio, contagem de anexos, aviso de mínimo, estados vazios, mensagens de toast, datas do menu lateral, nome do mês no seletor de data, selos de status e nomes de arquivo nas miniaturas. Nenhuma exceção de caixa mista; regras atuais de `text-transform: none` são removidas.
- **Hierarquia sem alternância de caixa:** a distinção entre título, rótulo, corpo e apoio vem de tamanho, peso e cor.
- **Tamanhos fixos:** título do app e do menu lateral 18px; título de seção 14px; rótulo de campo 13px; valor de campo 17px (700); placeholder 17px (400); botões 14px (700), ações do menu lateral 13px; título de modal 16px (700); corpo de modal 14px (400, `#475569`, altura 1.5); erros de campo 12px; selo de status 11px; texto de apoio 12–14px.
- **Peso:** títulos, rótulos, botões e valores de campo em 700; textos de apoio e corpo de modal em peso normal (400/500).

### 3. Campos e estados

- Mantém os três estados visuais (vazio azul-claro com borda azul 2px; preenchido verde-claro com borda verde 2px; erro vermelho-claro com borda vermelha 2px e anel suave vermelho).
- **Ordem de prioridade obrigatória:** erro > preenchido > vazio. Um campo preenchido e inválido (ex.: coordenadas) aparece vermelho, nunca verde.
- Foco visível uniforme nos campos (anel azul suave) e nos botões/controles (contorno azul 2px com 2px de afastamento; no lightbox, contorno branco).
- O campo de busca do menu lateral deixa de usar o azul de "vazio obrigatório": passa a ser campo neutro (fundo branco, borda cinza 1px, foco azul), com o mesmo raio 10px e fonte legível (15px), sem verde temporário.
- Campos do formulário continuam com fonte 17px e as mesmas larguras atuais.

### 4. Botões

- Base única: raio 10px, altura mínima 44px, texto em caixa alta 700, sem degradê, sem mudança de tamanho/posição no hover; hover só escurece a cor e ajusta a sombra.
- **Primário:** azul sólido `#2563eb` (hover `#1d4ed8`); **Secundário:** cinza suave `#f1f5f9` com texto `#475569` (hover `#e2e8f0`); **Sucesso:** verde sólido `#16a34a`; **Perigo (novo):** vermelho sólido `#dc2626` com texto branco, usado em confirmações destrutivas.
- **Botão "+" do topo:** mantém o desenho atual (azul sólido, 44×44, raio 10, "+" centralizado), ganha o mesmo padrão de foco e hover dos demais.
- **Botão Enviar:** usa o botão de sucesso padrão (raio 10px, sem formato de comprimido, sem degradê), apenas um pouco mais largo/alto (48px) com ícone SVG de envio + texto "Enviar" (o rótulo "Enviando..." é trocado apenas no texto, mantendo o ícone).
- **Ações do menu lateral:** continuam em azul suave (Editar) e vermelho suave (Excluir), agora sem borda, raio 10px, 44px de altura e com foco visível.
- Todos os botões recebem `:focus-visible` uniforme; nenhum usa emoji.

### 5. Modais

- Estrutura única para todos: overlay escuro (40%), caixa branca centralizada com largura até 420px/90%, raio 10px, padding 28px, sombra forte; **título** (16px, caixa alta, 700, `#0f172a`), **corpo** (14px, caixa alta, peso normal, `#475569`), **ações** centralizadas com espaçamento de 12px e margem superior de 24px.
- **Títulos:** seletor de data = rótulo do campo (ex.: "DATA"); seletor de hora = rótulo do campo (ex.: "INÍCIO"); confirmação = título por contexto ("Excluir registro", "Remover envios antigos", "Atualizar coordenadas", "Reenviar registro"; padrão "Confirmar ação"); anexos = "Anexos"; envio = "Envio de email"; duplicidade e atualização mantêm os títulos já existentes.
- **Ordem das ações:** Cancelar/Fechar (secundário) à esquerda; ação principal (primário/sucesso) à direita. Modal com uma única ação mantém o botão centralizado.
- **Confirmar exclusão/remoção** usa botão vermelho de perigo; confirmações não destrutivas (atualizar coordenadas, reenviar) usam botão azul primário.
- No modal de envio, quando houver "Novo registro", ele fica à direita de "Fechar".
- Todos os títulos de modal são caixa alta (o seletor de hora deixa de ser exceção).

### 6. Menu lateral

- Cabeçalho alinhado ao cabeçalho principal; botão de fechar deixa de ser um "X" vermelho solto e passa a ser botão neutro 44×44 com raio 10px, fundo `#f1f5f9`, ícone `#475569`, hover azul suave — mesma linguagem do botão de menu. No desktop, o menu acompanha a coluna de 640px centralizada; no celular, ocupa a tela toda.
- Itens de registro: cartão branco com borda 1px `#bfdbfe` (mesma borda clara dos cards de seção), raio 10px, sombra discreta; status em selo arredondado caixa alta (rascunho cinza, enviado verde, alterado âmbar); ações suaves azul/vermelho sem borda; título 14px caixa alta; data 12px cinza.
- Estado vazio em caixa alta, 15px, `#64748b`.
- Campo de busca neutro conforme seção 3.

### 7. Anexos, revisão e mensagens

- Área de anexos: borda tracejada 2px `#cbd5e1`, fundo `#f8fafc`, raio 10px, hover borda azul `#2563eb`/fundo `#eff6ff`; ícone SVG de clipe/upload em `#64748b`; texto principal 14px 600 caixa alta; contagem 12px `#64748b`; aviso de mínimo em `#b45309`, 12px, 600, caixa alta, sem cor fixa no HTML (classe no CSS).
- Miniaturas: borda 1px `#e2e8f0`, raio 10px; botão remover circular escuro com hover vermelho (mantém); nome do arquivo em caixa alta, 11px, `#64748b`.
- Caixa de revisão: fundo `#f8fafc`, borda 1px `#e2e8f0`, raio 10px; texto em caixa alta como todo o restante.
- Alerta de erro do topo e toast mantêm linguagem atual, com raio 10px e cores semânticas; textos em caixa alta.
- Estado de orientação: ícone SVG de celular (em vez de emoji); título "GIRE O CELULAR NA VERTICAL" em caixa alta e negrito (título de tela), subtítulo 14px, `#475569`, também em caixa alta.
- Lightbox: botão fechar branco com área de toque 44px e foco branco visível; imagem com raio 10px.

### 8. Ícones

- Ícones funcionais são SVG de traço (stroke 2, `currentColor`, 18–20px): envio (avião de papel), editar (lápis), excluir (lixeira), anexo (clipe/upload), setas de mês do seletor de data (chevrons), menu (três linhas), localização/atualizar, além dos já existentes (calendário, relógio, "+").
- Ícones decorativos de estado vazio/tela cheia podem ser maiores (24–48px), mantendo o mesmo traço e família: estado vazio de Retorno 24px; upload 28px; orientação 48px com a animação de rotação atual.
- Emojis são removidos de botões, upload, estado vazio de Retorno, orientação e menu lateral. Símbolos tipográficos de fechar ("×"/"✕") podem permanecer dentro dos botões padronizados.

### 9. Calls de design (detalhes decididos na revisão)

- **Menu lateral no desktop:** acompanha a coluna do formulário — largura máxima de 640px centralizada (no celular continua em tela cheia, deslizando da esquerda); o fundo escuro cobre a tela inteira.
- **Texto do Tipo de Ordem no topo da seção Retorno:** mantém caixa alta e negrito (título curto de resumo), 16px.
- **Caixa alta:** todo texto visível da aplicação fica em caixa alta (decisão do projeto), sem exceções de caixa mista.
- **Itens do menu lateral:** usam a mesma borda azul-clara 1px dos cards de seção.
- **Ícone e setas citados:** o ícone do menu (☰) e as setas de mês (‹ ›) viram SVG de traço, sem exceção além dos símbolos de fechar.

### 10. Acessibilidade visual

- Foco visível em todos os botões, abas, campos, itens clicáveis e controles de modal.
- Contraste mínimo AA mantido em textos, rótulos e botões (texto branco sobre azul/verde/vermelho; cinza de apoio escurecido quando necessário em textos pequenos; aviso âmbar em tom escuro).
- Áreas de toque de 44px preservadas em botões, ações do menu lateral, dias do calendário, navegação de mês e fechar.

## Impacto técnico (alto nível)

- A maior parte das mudanças fica em `style.css` (tokens de cor/raio/sombra/foco, componentes de botão, modal, cards, campos, menu lateral, upload).
- `index.html` e os módulos que criam interfaces (`datepicker.js`, `timepicker.js`, `sidebar.js`, `attachments.js`, `send.js`, `ui.js`, `dom.js`) passam a usar as classes padronizadas e os ícones SVG; o modal de confirmação ganha título e opção de ação destrutiva.
- Testes existentes são atualizados onde o texto do botão Enviar e a estrutura do modal de confirmação mudarem; novos testes cobrem a opção destrutiva/título do `showConfirm` e o rótulo do botão Enviar.
- Verificação: lint, suíte completa, e conferência visual em 390px e 1100px (inicial, preenchido, erro, menu lateral com registro, modais de data/hora/confirmação).

## Decisões deixadas ao construtor

- Detalhes exatos de sombras e espaçamentos internos que não alterem as larguras atuais dos campos em telas de 330–390px.
- Forma de centralizar os estilos compartilhados (classes CSS reutilizáveis vs. pequenos ajustes por componente), desde que a fonte de verdade visual fique única e sem regras conflitantes.
- Nome exato das classes utilitárias/CSS novas e dos ícones SVG escolhidos, seguindo os tokens definidos.
