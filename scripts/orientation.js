// Tenta travar a tela em retrato quando o ambiente permite (PWA instalado ou
// navegador com suporte). Em aba comum o navegador pode recusar; nesse caso o
// overlay de orientação em styles/overlays.css mantém o formulário fora do modo paisagem.
export function lockPortraitOrientation(orientation = globalThis.screen?.orientation) {
  if (!orientation || typeof orientation.lock !== 'function') return false;
  try {
    const request = orientation.lock('portrait');
    if (request && typeof request.catch === 'function') request.catch(() => {});
    return true;
  } catch {
    return false;
  }
}
