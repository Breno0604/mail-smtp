// scripts/attachment-identity.js
// Identidade do arquivo escolhido pelo usuário, preservada quando a compactação
// gera uma cópia renomeada (_red) ou otimizada. Serve para detectar duplicatas.
const sourceSignatures = new WeakMap();

export function getFileSignature(file) {
  return {
    name: file.name,
    size: file.size,
    type: file.type,
    lastModified: file.lastModified > 0 ? file.lastModified : 0,
  };
}

export function getSourceSignature(file) {
  return sourceSignatures.get(file) || getFileSignature(file);
}

export function registerSourceSignature(file, signature) {
  if (!file || !signature || typeof signature.name !== 'string') return;
  sourceSignatures.set(file, {
    name: signature.name,
    size: signature.size,
    type: signature.type,
    lastModified: Number.isFinite(signature.lastModified) ? signature.lastModified : 0,
  });
}

export function isSameSourceSignature(file, signature) {
  if (!signature) return false;
  if (
    file.name !== signature.name ||
    file.size !== signature.size ||
    file.type !== signature.type
  ) {
    return false;
  }
  const fileDate = file.lastModified > 0 ? file.lastModified : 0;
  const signatureDate = signature.lastModified > 0 ? signature.lastModified : 0;
  if (fileDate && signatureDate) return fileDate === signatureDate;
  return true;
}
