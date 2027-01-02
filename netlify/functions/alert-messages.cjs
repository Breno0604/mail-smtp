// Textos simples dos alertas: o que aconteceu e o que fazer para investigar.

const FALLBACK = {
  summary: 'Ocorreu uma falha durante o uso do aplicativo.',
  hint: 'Verificar os logs do site no Netlify usando a referência informada.',
};

const MESSAGES = {
  SMTP_EAUTH: {
    summary: 'O servidor de e-mail recusou a autenticação.',
    hint: 'Conferir SMTP_USER e SMTP_PASS e se o provedor permite autenticação.',
  },
  SMTP_ECONNECTION: {
    summary: 'Não foi possível conectar ao servidor de e-mail.',
    hint: 'Conferir SMTP_HOST, SMTP_PORT e se o servidor de e-mail está disponível.',
  },
  SMTP_ETIMEDOUT: {
    summary: 'A conexão com o servidor de e-mail demorou demais.',
    hint: 'Conferir SMTP_HOST, SMTP_PORT, a internet do servidor e tentar novamente.',
  },
  SMTP_ESOCKET: {
    summary: 'A conexão com o servidor de e-mail foi encerrada.',
    hint: 'Conferir SMTP_HOST, SMTP_PORT e a disponibilidade do servidor de e-mail.',
  },
  SMTP_EDNS: {
    summary: 'Não foi possível localizar o servidor de e-mail (DNS).',
    hint: 'Conferir se SMTP_HOST está escrito corretamente e se o DNS do servidor resolve.',
  },
  SMTP_EENVELOPE: {
    summary: 'O servidor de e-mail recusou o remetente ou os destinatários.',
    hint: 'Conferir SMTP_FROM e SMTP_TO e se o provedor aceita esses endereços.',
  },
  SMTP_EPROTOCOL: {
    summary: 'O servidor de e-mail respondeu de forma inesperada.',
    hint: 'Conferir SMTP_PORT (465 com conexão segura ou 587) e a configuração do servidor.',
  },
  SMTP_EMESSAGE: {
    summary: 'O servidor de e-mail recusou a mensagem.',
    hint: 'Conferir o tamanho dos anexos e as regras de envio do provedor de e-mail.',
  },
  SMTP_ECONNRESET: {
    summary: 'A conexão com o servidor de e-mail foi interrompida.',
    hint: 'Conferir a rede do servidor e tentar novamente em instantes.',
  },
  SMTP_EPIPE: {
    summary: 'A conexão com o servidor de e-mail caiu durante o envio.',
    hint: 'Conferir a rede do servidor e tentar novamente em instantes.',
  },
  SMTP_OTHER: {
    summary: 'O servidor de e-mail retornou uma falha.',
    hint: 'Verificar os logs da função no Netlify com a referência informada.',
  },
  CONFIG: {
    summary: 'A configuração de e-mail do servidor está incompleta ou inválida.',
    hint: 'Conferir as variáveis SMTP_FROM, SMTP_TO, SMTP_HOST, SMTP_PORT, SMTP_USER e SMTP_PASS no Netlify. No acesso admin, conferir também MATRICULA_ADMIN e email_admin.',
  },
  COORDS_REJECTED: {
    summary: 'O envio foi bloqueado porque as coordenadas estão em formato inválido.',
    hint: 'Conferir as coordenadas do registro. Formato esperado: -3.12345678,-38.41567890.',
  },
  UNEXPECTED: {
    summary: 'Ocorreu um erro inesperado no servidor ao enviar o e-mail.',
    hint: 'Verificar os logs da função no Netlify com a referência informada.',
  },
  SEND_NETWORK: {
    summary: 'Não foi possível confirmar o envio do e-mail por falha de conexão.',
    hint: 'Conferir a internet e o status do site. Antes de reenviar, confirmar se o e-mail chegou à caixa de entrada.',
  },
  SEND_TIMEOUT: {
    summary: 'O envio do e-mail demorou além do esperado e não retornou uma resposta válida.',
    hint: 'Verificar os logs do Netlify e se o e-mail chegou à caixa de entrada antes de reenviar.',
  },
  COMPRESS_FAILED: {
    summary: 'Não foi possível preparar os anexos para o envio.',
    hint: 'Verificar o tipo e o tamanho dos anexos e tentar novamente; se persistir, remover o anexo com problema.',
  },
  IDB_QUOTA: {
    summary: 'O armazenamento do navegador está sem espaço.',
    hint: 'Remover anexos ou registros antigos e liberar espaço no navegador.',
  },
  IDB_FAILED: {
    summary: 'Não foi possível salvar ou ler os dados no armazenamento do navegador.',
    hint: 'Verificar se o navegador permite armazenamento local e se há espaço livre.',
  },
  DUP_CHECK_FAILED: {
    summary: 'Não foi possível verificar se o registro já tinha sido enviado.',
    hint: 'Conferir a caixa de entrada antes de reenviar e verificar os dados salvos no navegador.',
  },
  RESTORE_FAILED: {
    summary: 'Não foi possível recuperar o último registro salvo.',
    hint: 'Recarregar a página e verificar se o navegador permite armazenamento local.',
  },
  SW_FAILED: {
    summary: 'Não foi possível registrar ou atualizar o aplicativo para funcionar offline.',
    hint: 'Recarregar a página e verificar se o navegador permite service worker.',
  },
  SENT_STATUS_FAILED: {
    summary: 'O e-mail foi enviado, mas o status do registro não foi atualizado.',
    hint: 'Confirmar o envio na caixa de entrada e verificar o espaço/armazenamento do navegador.',
  },
  SEND_ATTEMPT_FAILED: {
    summary: 'Não foi possível registrar a tentativa de envio no registro.',
    hint: 'Verificar o armazenamento do navegador e, antes de reenviar, confirmar se o e-mail não saiu.',
  },
  ATTACHMENTS_SAVE_FAILED: {
    summary: 'Não foi possível salvar os anexos do registro no navegador.',
    hint: 'Verificar o espaço livre no navegador e tentar anexar novamente.',
  },
  STARTUP_CLEANUP_FAILED: {
    summary: 'Não foi possível limpar dados antigos ao abrir o aplicativo.',
    hint: 'Verificar o espaço/armazenamento do navegador; a limpeza será tentada novamente ao abrir.',
  },
  SW_CACHE_FAILED: {
    summary: 'Não foi possível guardar os arquivos do aplicativo para uso offline.',
    hint: 'Conferir a internet e se o site carregou por completo; recarregar a página.',
  },
  RESTORE_ATTACHMENTS_FAILED: {
    summary: 'Não foi possível recuperar os anexos do registro.',
    hint: 'Verificar o armazenamento do navegador; os dados do formulário foram mantidos e os anexos podem precisar ser adicionados de novo.',
  },
  APP_ERROR: {
    summary: 'Ocorreu um erro inesperado no aplicativo.',
    hint: 'Anotar o que estava fazendo e a mensagem exibida, recarregar a página e verificar o console do navegador.',
  },
  SEND_SLOW: {
    summary: 'O envio do e-mail demorou mais que o normal.',
    hint: 'Conferir a internet e o tempo de resposta do servidor de e-mail/Netlify.',
  },
  PAYLOAD_REJECTED: {
    summary: 'O envio foi bloqueado porque os dados ultrapassaram os limites permitidos.',
    hint: 'Reduzir anexos ou tamanho (máximo: 12 anexos, 8 MB por anexo e 4 MB no total; o corpo bruto da requisição aceita até 10 MB).',
  },
};

function describeAlert(code) {
  return MESSAGES[code] || FALLBACK;
}

module.exports = { describeAlert };
