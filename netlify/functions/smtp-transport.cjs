const { createTransport } = require('./alerting.cjs');

let sharedTransport = null;

/**
 * Reutiliza uma conexão SMTP entre invocações quentes da função.
 * O pool do nodemailer descarta sockets ociosos fechados pelo servidor e abre
 * uma nova conexão, evitando o handshake TLS a cada envio.
 */
function getSendTransport() {
  if (!sharedTransport) {
    sharedTransport = createTransport({
      pool: true,
      maxConnections: 1,
      maxMessages: 100,
    });
  }
  return sharedTransport;
}

module.exports = { getSendTransport };
