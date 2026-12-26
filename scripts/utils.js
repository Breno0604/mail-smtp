export const MAX_SIZE = 650 * 1024;
export const SKIP_SIZE = 670 * 1024;
export const MAX_IMAGE_DIMENSION = 2048;

// Formato obrigatório das coordenadas: -3.12345678,-38.41567890
// latitude: sinal negativo, 1 algarismo, ponto e 1 a 8 casas decimais
// vírgula única sem espaços
// longitude: sinal negativo, 2 algarismos, ponto e 1 a 8 casas decimais
export const COORDINATES_PATTERN = /^-\d\.\d{1,8},-\d{2}\.\d{1,8}$/;

// Limites geográficos. O formato exige valores negativos (sul/oeste),
// portanto o limite superior é 0.
export const LATITUDE_LIMITS = { min: -90, max: 0 };
export const LONGITUDE_LIMITS = { min: -180, max: 0 };

function applyCoordinateEdit(value, cursor, start, end, replacement) {
  const removed = end - start;
  const inserted = replacement.length;
  let nextCursor = cursor;
  if (cursor >= end) nextCursor += inserted - removed;
  else if (cursor > start) nextCursor = start + inserted;
  const nextValue = value.slice(0, start) + replacement + value.slice(end);
  return {
    value: nextValue,
    cursor: Math.max(0, Math.min(nextCursor, nextValue.length)),
  };
}

/**
 * Formata a digitação manual de coordenadas no padrão Google Maps:
 * insere "-" antes do primeiro número e após a vírgula separadora,
 * sem duplicar sinais e preservando a posição do cursor.
 * Edições de exclusão são ignoradas pelo chamador para não prender o backspace.
 * @returns {{value: string, cursor: number}}
 */
export function formatCoordinateInput(value, cursor = value.length) {
  if (typeof value !== 'string' || value === '') {
    return { value: typeof value === 'string' ? value : '', cursor: 0 };
  }

  let state = {
    value,
    cursor: Math.max(0, Math.min(cursor, value.length)),
  };

  const leadingMinus = /^-+/.exec(state.value);
  if (leadingMinus && leadingMinus[0].length > 1) {
    state = applyCoordinateEdit(state.value, state.cursor, 1, leadingMinus[0].length, '');
  }

  if (/^\d/.test(state.value)) {
    state = applyCoordinateEdit(state.value, state.cursor, 0, 0, '-');
  }

  const commaIndex = state.value.indexOf(',');
  if (commaIndex > 0) {
    const afterComma = state.value.slice(commaIndex + 1);
    const minusRun = /^-+/.exec(afterComma);
    if (minusRun && minusRun[0].length > 1) {
      state = applyCoordinateEdit(
        state.value,
        state.cursor,
        commaIndex + 2,
        commaIndex + 1 + minusRun[0].length,
        ''
      );
    }

    const nextChar = state.value[commaIndex + 1];
    if (nextChar === undefined || /\d/.test(nextChar)) {
      state = applyCoordinateEdit(state.value, state.cursor, commaIndex + 1, commaIndex + 1, '-');
    }
  }

  return state;
}

/**
 * Converte o texto no par latitude/longitude.
 * @returns {{latitude: number, longitude: number}|null} null quando o formato é inválido
 */
export function parseCoordinates(value) {
  if (typeof value !== 'string' || !COORDINATES_PATTERN.test(value)) return null;
  const [latitude, longitude] = value.split(',').map(Number);
  return { latitude, longitude };
}

export function isCoordinatesInRange({ latitude, longitude }) {
  return (
    latitude >= LATITUDE_LIMITS.min &&
    latitude <= LATITUDE_LIMITS.max &&
    longitude >= LONGITUDE_LIMITS.min &&
    longitude <= LONGITUDE_LIMITS.max
  );
}

/**
 * Formato válido E dentro dos limites geográficos permitidos.
 */
export function isValidCoordinates(value) {
  const coords = parseCoordinates(value);
  return coords !== null && isCoordinatesInRange(coords);
}

export function fingerprintAttachments(attachments) {
  if (!attachments || attachments.length === 0) return '';
  return attachments
    .map(item => {
      const name = item.filename ?? item.name ?? '';
      const rawContent = item.content ?? item.data ?? '';
      const content = typeof rawContent === 'string' ? rawContent : String(rawContent);
      let hash = 0x811c9dc5;
      for (let i = 0; i < content.length; i++) {
        hash ^= content.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
      }
      const hashHex = (hash >>> 0).toString(16).padStart(8, '0');
      return `${name}:${content.length}:${hashHex}`;
    })
    .join('|');
}

export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

export function formatDate(iso, opts = {}) {
  if (!iso) return '';
  const pad = n => String(n).padStart(2, '0');
  if (opts.dateOnly) {
    // Extract directly from string to avoid timezone issues (date-only YYYY-MM-DD input)
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function base64ToBlob(base64, type) {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type });
}

/**
 * Garante que um <select> aceite um valor que não existe mais nas opções atuais
 * (ex.: nome/placa removidos do cadastro). Sem isso, atribuir o valor zera o campo
 * e o dado antigo é perdido no próximo save.
 */
export function ensureSelectOption(el, value) {
  if (!el || el.tagName !== 'SELECT' || !value) return;
  const exists = Array.from(el.options).some(option => option.value === value);
  if (!exists) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    el.add(option);
  }
}

// Configuração adequada para captura em campo: GPS preciso, leitura recente
// e tempo suficiente para o primeiro fixo em céu aberto.
export const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 0,
};

export function classifyGeolocationError(error) {
  const code = error?.code;
  const name = String(error?.name || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  if (
    code === 1 ||
    name === 'notallowederror' ||
    name === 'permissiondeniederror' ||
    /permission|denied|negad|permissão/.test(message)
  ) {
    return 'permission-denied';
  }
  if (code === 3 || name === 'timeouterror' || /timeout|timed out|tempo esgotado/.test(message)) {
    return 'timeout';
  }
  if (
    code === 2 ||
    name === 'positionunavailableerror' ||
    /unavailable|indispon|sem sinal/.test(message)
  ) {
    return 'unavailable';
  }
  return 'unknown';
}

export function geolocationErrorMessage(errorCode) {
  switch (errorCode) {
    case 'permission-denied':
      return 'Não foi possível obter a localização: permissão negada. Libere o acesso ao GPS nas configurações do navegador.';
    case 'unavailable':
      return 'Não foi possível obter a localização: sinal de GPS indisponível. Vá para uma área aberta e tente novamente.';
    case 'timeout':
      return 'Não foi possível obter a localização: tempo esgotado. Tente novamente.';
    case 'invalid':
      return 'Não foi possível obter a localização. Verifique o formato -3.12345678,-38.41567890.';
    case 'unsupported':
      return 'Não foi possível obter a localização: este dispositivo não oferece GPS.';
    default:
      return 'Não foi possível obter a localização. Verifique a permissão do navegador e o formato -3.12345678,-38.41567890.';
  }
}

/**
 * Solicita a localização atual e devolve o resultado detalhado, sem alterar
 * o valor existente em caso de falha.
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export async function captureCoordinatesDetailed() {
  const coordEl = document.getElementById('coordenadas');
  if (!coordEl || !navigator.geolocation) return { ok: false, error: 'unsupported' };

  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { ...GEOLOCATION_OPTIONS });
    });

    const latitude = position?.coords?.latitude;
    const longitude = position?.coords?.longitude;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return { ok: false, error: 'unavailable' };
    }

    const value = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

    // Só aceita a leitura se ela já estiver no formato e nos limites exigidos
    // (coordenadas positivas, por exemplo, não são representáveis no formato).
    if (!isValidCoordinates(value)) return { ok: false, error: 'invalid' };

    coordEl.value = value;
    coordEl.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: classifyGeolocationError(error) };
  }
}

/**
 * Solicita a localização atual ao navegador e, se conseguir, preenche o campo.
 * Nunca sobrescreve o valor existente em caso de falha.
 * @returns {Promise<boolean>} true quando o campo foi preenchido
 */
export async function captureCoordinates() {
  const result = await captureCoordinatesDetailed();
  return result.ok;
}
