import { describe, it, expect } from 'vitest';
import {
  formatDate,
  formatCoordinateInput,
  base64ToBlob,
  isValidCoordinates,
  isCoordinatesInRange,
  parseCoordinates,
  MAX_SIZE,
  SKIP_SIZE,
  MAX_IMAGE_DIMENSION,
} from '../scripts/utils.js';
import { MAX_TOTAL_SIZE_MB, MAX_TOTAL_SIZE_BYTES } from '../scripts/limits.js';

describe('utils', () => {
  describe('formatCoordinateInput', () => {
    it('insere o sinal "-" antes do primeiro número digitado', () => {
      expect(formatCoordinateInput('3', 1)).toEqual({ value: '-3', cursor: 2 });
    });

    it('insere o sinal "-" após a vírgula separadora', () => {
      expect(formatCoordinateInput('3.4516,', 7)).toEqual({ value: '-3.4516,-', cursor: 9 });
    });

    it('não deixa sinal sobrando quando um número é digitado antes do "-"', () => {
      // dígito digitado na posição 1 de "3-3.45,-38.45": o cursor fica depois do prefixo "-3"
      expect(formatCoordinateInput('3-3.45,-38.45', 1)).toEqual({
        value: '-33.45,-38.45',
        cursor: 2,
      });
    });

    it('remove o "-" no meio da latitude sem deslocar o cursor do resto do texto', () => {
      // cursor original no índice 7 (a vírgula); ao remover o "-", ele vai para 6
      expect(formatCoordinateInput('-3-3.45,-38.45', 7)).toEqual({
        value: '-33.45,-38.45',
        cursor: 6,
      });
    });

    it('trata o valor que começa pela vírgula inserindo o sinal após ela', () => {
      expect(formatCoordinateInput(',38.45', 6)).toEqual({ value: ',-38.45', cursor: 7 });
    });

    it('insere o sinal após a vírgula inicial mesmo sem número depois', () => {
      expect(formatCoordinateInput(',', 1)).toEqual({ value: ',-', cursor: 2 });
    });

    it('não insere sinal após a vírgula inicial quando o próximo caractere não é dígito', () => {
      expect(formatCoordinateInput(',abc', 4)).toEqual({ value: ',abc', cursor: 4 });
    });

    it('colapsa sinais duplicados no início e após a vírgula', () => {
      expect(formatCoordinateInput('--3.4516,--38.4576', 18)).toEqual({
        value: '-3.4516,-38.4576',
        cursor: 16,
      });
    });

    it('remove sinais extras no meio da longitude', () => {
      expect(formatCoordinateInput('-3.45,-3-8.45', 13)).toEqual({
        value: '-3.45,-38.45',
        cursor: 12,
      });
    });

    it('preserva coordenada já formatada e a posição do cursor', () => {
      expect(formatCoordinateInput('-3.4516,-38.4576', 8)).toEqual({
        value: '-3.4516,-38.4576',
        cursor: 8,
      });
      expect(formatCoordinateInput('-3.12345678,-38.41567890')).toEqual({
        value: '-3.12345678,-38.41567890',
        cursor: 24,
      });
    });

    it('devolve valor vazio para entrada vazia ou que não é texto', () => {
      expect(formatCoordinateInput('', 3)).toEqual({ value: '', cursor: 0 });
      expect(formatCoordinateInput(null, 3)).toEqual({ value: '', cursor: 0 });
      expect(formatCoordinateInput(undefined)).toEqual({ value: '', cursor: 0 });
    });
  });

  describe('isValidCoordinates', () => {
    it('aceita o formato -3.1245,-38.4156', () => {
      expect(isValidCoordinates('-3.1245,-38.4156')).toBe(true);
    });

    it('aceita até 8 casas decimais', () => {
      expect(isValidCoordinates('-3.12345678,-38.12345678')).toBe(true);
    });

    it('aceita uma casa decimal', () => {
      expect(isValidCoordinates('-3.1,-38.4')).toBe(true);
    });

    it('rejeita valor vazio', () => {
      expect(isValidCoordinates('')).toBe(false);
      expect(isValidCoordinates(null)).toBe(false);
    });

    it('rejeita espaço depois da vírgula', () => {
      expect(isValidCoordinates('-3.1245, -38.4156')).toBe(false);
    });

    it('rejeita espaço no início ou no fim', () => {
      expect(isValidCoordinates(' -3.1245,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,-38.4156 ')).toBe(false);
    });

    it('rejeita latitude ou longitude sem sinal negativo', () => {
      expect(isValidCoordinates('3.1245,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,38.4156')).toBe(false);
    });

    it('aceita latitude com dois algarismos e longitude com um', () => {
      expect(isValidCoordinates('-33.1245,-38.4156')).toBe(true);
      expect(isValidCoordinates('-3.1245,-8.4156')).toBe(true);
    });

    it('rejeita latitude com três algarismos ou longitude com quatro', () => {
      expect(isValidCoordinates('-123.1245,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,-1234.4156')).toBe(false);
    });

    it('rejeita ausência de ponto decimal', () => {
      expect(isValidCoordinates('-3,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,-38')).toBe(false);
    });

    it('rejeita mais de 8 casas decimais', () => {
      expect(isValidCoordinates('-3.123456789,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,-38.123456789')).toBe(false);
    });

    it('rejeita letras, sinais extras e separadores errados', () => {
      expect(isValidCoordinates('-3.12a5,-38.4156')).toBe(false);
      expect(isValidCoordinates('--3.1245,-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245;-38.4156')).toBe(false);
      expect(isValidCoordinates('-3.1245,-38.4156,-1.0')).toBe(false);
      expect(isValidCoordinates('3.1245,38.4156'.replace('3.1245', '+3.1245'))).toBe(false);
    });

    it('rejeita campo incompleto', () => {
      expect(isValidCoordinates('-3.1245,')).toBe(false);
      expect(isValidCoordinates('-3.1245')).toBe(false);
      expect(isValidCoordinates('-3.1245,-')).toBe(false);
      expect(isValidCoordinates(',-38.4156')).toBe(false);
    });

    it('rejeita ausência da vírgula separadora', () => {
      expect(isValidCoordinates('-3.1245-38.4156')).toBe(false);
    });

    it('aceita o exemplo da especificação com 8 casas decimais', () => {
      expect(isValidCoordinates('-3.12345678,-38.41567890')).toBe(true);
    });

    it('aceita no formato valores fora dos limites, mas reprova na faixa', () => {
      [
        '-91.12345678,-38.41567890',
        '-3.12345678,-190.41567890',
        '-3.12345678,-180.41567890',
        '-3.12345678,-380.41567890',
      ].forEach(value => {
        const coords = parseCoordinates(value);
        expect(coords).not.toBeNull();
        expect(isCoordinatesInRange(coords)).toBe(false);
        expect(isValidCoordinates(value)).toBe(false);
      });
    });

    it('rejeita no formato valores com algarismos além do permitido', () => {
      expect(parseCoordinates('-190.12345678,-38.41567890')).toBeNull();
      expect(parseCoordinates('-3.12345678,-1234.41567890')).toBeNull();
      expect(isValidCoordinates('-190.12345678,-38.41567890')).toBe(false);
      expect(isValidCoordinates('-3.12345678,-1234.41567890')).toBe(false);
    });
  });

  describe('parseCoordinates', () => {
    it('converte o texto em latitude e longitude numéricas', () => {
      expect(parseCoordinates('-3.12345678,-38.41567890')).toEqual({
        latitude: -3.12345678,
        longitude: -38.4156789,
      });
    });

    it('converte valores fora dos limites quando o formato é válido', () => {
      expect(parseCoordinates('-91.12345678,-38.41567890')).toEqual({
        latitude: -91.12345678,
        longitude: -38.4156789,
      });
    });

    it('retorna null para formato inválido', () => {
      expect(parseCoordinates('')).toBeNull();
      expect(parseCoordinates('-3.1245, -38.4156')).toBeNull();
      expect(parseCoordinates('3.1245,-38.4156')).toBeNull();
      expect(parseCoordinates(null)).toBeNull();
    });
  });

  describe('isCoordinatesInRange', () => {
    it('aceita valores dentro dos limites', () => {
      expect(isCoordinatesInRange({ latitude: -3.1245, longitude: -38.4156 })).toBe(true);
      expect(isCoordinatesInRange({ latitude: -90, longitude: -180 })).toBe(true);
    });

    it('rejeita valores fora dos limites ou positivos', () => {
      expect(isCoordinatesInRange({ latitude: -90.5, longitude: -38.4156 })).toBe(false);
      expect(isCoordinatesInRange({ latitude: -3.1245, longitude: -180.5 })).toBe(false);
      expect(isCoordinatesInRange({ latitude: 3.1245, longitude: -38.4156 })).toBe(false);
      expect(isCoordinatesInRange({ latitude: -3.1245, longitude: 38.4156 })).toBe(false);
    });
  });

  describe('constants', () => {
    it('MAX_SIZE should be 650 * 1024', () => {
      expect(MAX_SIZE).toBe(650 * 1024);
    });

    it('SKIP_SIZE should be 670 * 1024', () => {
      expect(SKIP_SIZE).toBe(670 * 1024);
    });

    it('SKIP_SIZE should be greater than MAX_SIZE', () => {
      expect(SKIP_SIZE).toBeGreaterThan(MAX_SIZE);
    });

    it('MAX_IMAGE_DIMENSION should be 2048', () => {
      expect(MAX_IMAGE_DIMENSION).toBe(2048);
    });

    it('total attachment budget should be 4 MB', () => {
      expect(MAX_TOTAL_SIZE_MB).toBe(4);
      expect(MAX_TOTAL_SIZE_BYTES).toBe(4 * 1024 * 1024);
    });
  });

  describe('formatDate', () => {
    it('should format a valid ISO date string', () => {
      const local = new Date(2024, 2, 15, 14, 30);
      expect(formatDate(local.toISOString())).toBe('15/03/2024 14:30');
    });

    it('should format midnight correctly', () => {
      const local = new Date(2024, 0, 1, 0, 0);
      expect(formatDate(local.toISOString())).toBe('01/01/2024 00:00');
    });

    it('should return empty string for null', () => {
      expect(formatDate(null)).toBe('');
    });

    it('should return empty string for undefined', () => {
      expect(formatDate(undefined)).toBe('');
    });

    it('should return empty string for empty string', () => {
      expect(formatDate('')).toBe('');
    });

    it('should pad single-digit months and days', () => {
      const local = new Date(2024, 2, 5, 6, 7);
      expect(formatDate(local.toISOString())).toBe('05/03/2024 06:07');
    });

    it('should format date-only strings without timezone shift when dateOnly is true', () => {
      expect(formatDate('2024-12-25', { dateOnly: true })).toBe('25/12/2024');
    });
  });

  describe('base64ToBlob', () => {
    it('should convert valid base64 string to Blob', () => {
      const base64 = btoa('hello world');
      const blob = base64ToBlob(base64, 'text/plain');
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe('text/plain');
    });

    it('should create a Blob with correct content', async () => {
      const content = 'test content';
      const base64 = btoa(content);
      const blob = base64ToBlob(base64, 'text/plain');
      const text = await blob.text();
      expect(text).toBe(content);
    });

    it('should handle empty base64 string', () => {
      const base64 = btoa('');
      const blob = base64ToBlob(base64, 'application/octet-stream');
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.size).toBe(0);
    });

    it('should handle different MIME types', () => {
      const base64 = btoa('{}');
      const blob = base64ToBlob(base64, 'application/json');
      expect(blob.type).toBe('application/json');
    });

    it('should handle binary data', () => {
      const bytes = new Uint8Array([0, 1, 2, 255, 254]);
      let binary = '';
      bytes.forEach(b => {
        binary += String.fromCharCode(b);
      });
      const base64 = btoa(binary);
      const blob = base64ToBlob(base64, 'application/octet-stream');
      expect(blob.size).toBe(5);
    });
  });
});
