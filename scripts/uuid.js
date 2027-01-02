// scripts/uuid.js
const UUID_KEY = 'currentUUID';
// Fallback em memória quando o localStorage está bloqueado (SecurityError).
let memoryUUID = '';

/**
 * Generate a new UUID v4
 * @returns {string} UUID v4
 */
export function generateUUID() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Get current UUID from localStorage
 * @returns {string} Current UUID or empty string
 */
export function getCurrentUUID() {
  try {
    return localStorage.getItem(UUID_KEY) || memoryUUID;
  } catch {
    return memoryUUID;
  }
}

/**
 * Set current UUID in localStorage
 * @param {string} uuid - UUID to set
 * @returns {string} The UUID that was set
 */
export function setCurrentUUID(uuid) {
  memoryUUID = uuid;
  try {
    localStorage.setItem(UUID_KEY, uuid);
  } catch {
    // localStorage bloqueado: mantém o valor em memória durante a sessão.
  }
  return uuid;
}

/**
 * Clear current UUID from localStorage
 */
export function clearCurrentUUID() {
  memoryUUID = '';
  try {
    localStorage.removeItem(UUID_KEY);
  } catch {
    // localStorage bloqueado: nada a limpar em disco.
  }
}
