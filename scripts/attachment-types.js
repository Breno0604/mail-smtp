export const PDF_MIME_TYPE = 'application/pdf';

export function isImageFile(file) {
  return Boolean(file) && typeof file.type === 'string' && file.type.startsWith('image/');
}

export function isPdfFile(file) {
  if (!file) return false;
  if (file.type === PDF_MIME_TYPE) return true;
  return typeof file.name === 'string' && /\.pdf$/i.test(file.name);
}

export function isSupportedAttachment(file) {
  return isImageFile(file) || isPdfFile(file);
}

export function attachmentContentType(file) {
  if (file?.type) return file.type;
  return isPdfFile(file) ? PDF_MIME_TYPE : 'application/octet-stream';
}
