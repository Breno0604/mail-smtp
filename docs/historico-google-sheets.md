# Histórico de envios no Google Sheets

A planilha recebe uma nova linha somente depois que o envio de e-mail é confirmado pelo servidor. Falhas na planilha não aparecem para o usuário nem alteram o envio.

## 1. Criar a planilha

1. Acesse `sheets.new` com a conta Google dona do histórico.
2. Dê um nome à planilha (ex.: **Histórico de Ordens**).
3. Não é preciso criar cabeçalhos: a primeira linha é criada automaticamente no primeiro envio.

## 2. Colar o script

1. Na planilha, abra **Extensões → Apps Script**.
2. Apague o conteúdo do editor e cole o script abaixo.
3. Troque `COLE_AQUI_UMA_SENHA_LONGA` por uma senha longa e aleatória.

```javascript
const TOKEN = 'COLE_AQUI_UMA_SENHA_LONGA';
const HEADERS = [
  'Líder',
  'Parceiro',
  'Município',
  'Coordenadas',
  'UC',
  'OS',
  'Notificado',
  'Placa',
  'Data',
  'Início',
  'Fim',
  'Tipo de Ordem',
  'Retorno',
];

function doGet() {
  return ContentService.createTextOutput('ok');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!TOKEN || body.token !== TOKEN) {
      return ContentService.createTextOutput('unauthorized');
    }
    const row = Array.isArray(body.row) ? body.row : [];
    if (row.length !== HEADERS.length) {
      return ContentService.createTextOutput('invalid row');
    }
    lock.waitLock(5000);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
    sheet.appendRow(row.map(v => (v == null ? '-' : String(v))));
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error');
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
```

4. Salve com **Ctrl+S**.

## 3. Publicar como aplicativo da web

1. Clique em **Implantar → Nova implantação**.
2. No ícone de engrenagem, escolha **Aplicativo da web**.
3. Em **Executar como**, escolha **Eu**.
4. Em **Quem pode acessar**, escolha **Qualquer pessoa**.
5. Clique em **Implantar** e autorize o acesso com a conta Google.
6. Copie a **URL do aplicativo da web**, que termina com `/exec`.

Para conferir, abra a URL no navegador: deve aparecer `ok`.

Se a conta corporativa bloquear a opção “Qualquer pessoa”, será necessário usar uma conta de serviço do Google.

## 4. Configurar no Netlify

1. Abra o site no Netlify → **Configuração do site → Variáveis de ambiente**.
2. Crie `HISTORY_SHEET_URL` com a URL copiada (não precisa marcar como secreta).
3. Crie `HISTORY_SHEET_TOKEN` com a mesma senha do script e marque **Contains secret values**.
4. Salve e faça um novo deploy (**Implantações → Disparar implantação → Implantar site**).

A gravação depende também de `ALERT_KEY`, a chave que a função de envio manda no header `x-alert-key` (não há fallback para outra variável). Sem `ALERT_KEY`, o envio de e-mail continua normal, mas a linha não é gravada e o log registra `HISTORY_SHEET_FAILED`.

## 5. Testar

1. Faça um envio real pelo sistema.
2. Confira se a linha apareceu ao final da planilha com as 13 colunas: os 12 campos do Setor 1, na ordem da tela, e **Retorno** com o mesmo corpo do e-mail enviado, em uma linha só — é o texto completo do envio, não a pré-visualização da seção Revisão (que mostra só campos preenchidos).
3. A data aparece no formato `dd/mm/aaaa` (ex.: `25/12/2026`).
4. Campos vazios aparecem como `-`.
5. Faça outro envio para confirmar que as linhas anteriores permanecem.

## Atualizar o script depois

Alterar o texto no editor não atualiza o link publicado. Use **Implantar → Gerenciar implantações → editar → Nova versão → Implantar**, mantendo o mesmo link.

Se um campo do Setor 1 for adicionado, renomeado ou reordenado, a lista de colunas do histórico no sistema, o `HEADERS` deste script e os testes precisam ser atualizados juntos.
