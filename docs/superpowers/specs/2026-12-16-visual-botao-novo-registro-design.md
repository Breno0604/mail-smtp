# Visual do botão "novo registro" (topo direito)

## Intenção

O botão `+` no canto superior direito destoa do restante do cabeçalho: usa degradê azul com brilho forte, enquanto o botão de menu do lado esquerdo é chapado e discreto. Além disso, o `+` é o caractere da fonte, que fica levemente fora de centro. O objetivo é deixá-lo mais harmônico com o cabeçalho, mantendo o ícone `+` sozinho (sem texto).

## Escopo

- **Muda:** apenas o visual do botão (fundo, sombra, desenho/centralização do `+` e efeito de passar o mouse).
- **Não muda:** tamanho (44×44), cantos (10px), posição no cabeçalho, comportamento de clique, `title`/`aria-label` atuais.

## Abordagens consideradas

1. **Azul sólido + `+` desenhado com traço fino (escolhida)** — fundo chapado `#2563eb`, sombra suave (sem brilho azul), `+` feito com duas barras finas centralizadas (traço arredondado). Fica irmão do botão de menu e resolve o desalinhamento do caractere.
2. Manter o degradê e apenas suavizar sombra e centralizar o `+` — menor mudança, mas o brilho azul continua destoando do cabeçalho.
3. Botão só com contorno azul — mais discreto, porém perde força como ação principal da tela.

## Design (abordagem 1)

- Mesmo tamanho e raio do botão de menu, mantendo a simetria do cabeçalho.
- Fundo azul sólido `#2563eb`; ao passar o mouse, azul levemente mais escuro (`#1d4ed8`), sem aumentar o tamanho.
- Sombra discreta (`0 1px 3px rgba(37, 99, 235, 0.3)`), sem o halo atual.
- `+` desenhado por pseudo-elementos CSS (duas barras de 18px × 2.5px, pontas arredondadas, centralizadas), mantendo o caractere `+` no HTML apenas como fallback acessível — ou trocado por `aria-hidden` se necessário. Sem impacto nos testes, que só buscam o botão por id.
- `:focus-visible` com contorno visível para navegação por teclado.
