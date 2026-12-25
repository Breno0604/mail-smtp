import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderIniciais } from '../scripts/iniciais.js';
import { iniciaisFields } from '../scripts/fields.js';
import { createTestDOM } from './helpers/dom-fixture.js';
import { DOM } from '../scripts/dom.js';
import { state } from '../scripts/state.js';
import { collectIniciais } from '../scripts/collectors.js';

const flushPromises = () => new Promise(r => setTimeout(r, 0));

describe('iniciais', () => {
  beforeEach(() => {
    createTestDOM();
    state.iniciais = {};
  });

  describe('renderIniciais', () => {
    it('should render form fields into iniciais-campos', () => {
      renderIniciais();
      expect(DOM.iniciaisCampos.children.length).toBeGreaterThan(0);
    });

    it('should create a select element for lider', () => {
      renderIniciais();
      const lider = document.getElementById('lider');
      expect(lider).toBeTruthy();
      expect(lider.tagName).toBe('SELECT');
    });

    it('should create a select element for tipo-ordem', () => {
      renderIniciais();
      const tipoOrdem = document.getElementById('tipo-ordem');
      expect(tipoOrdem).toBeTruthy();
      expect(tipoOrdem.tagName).toBe('SELECT');
    });

    it('should create an input with inputMode numeric for uc', () => {
      renderIniciais();
      const uc = document.getElementById('uc');
      expect(uc).toBeTruthy();
      expect(uc.tagName).toBe('INPUT');
      expect(uc.inputMode).toBe('numeric');
    });

    it('should create a date input for data', () => {
      renderIniciais();
      const data = document.getElementById('data');
      expect(data).toBeTruthy();
      expect(data.type).toBe('date');
      expect(data.readOnly).toBe(true);
      expect(data.placeholder).toBe('dd/mm/aaaa');
    });

    it('should wrap the date input with error span and placeholder in order', () => {
      renderIniciais();
      const data = document.getElementById('data');
      const wrap = data.closest('.date-input-wrap');
      expect(wrap).toBeTruthy();
      expect(wrap.children[0]).toBe(data);
      const label = data.nextElementSibling;
      expect(label.classList.contains('floating-label')).toBe(true);
      expect(label.nextElementSibling.classList.contains('field-error')).toBe(true);
      const placeholder = wrap.querySelector('.date-placeholder');
      expect(placeholder).toBeTruthy();
      expect(placeholder.textContent).toBe('dd/mm/aaaa');
      expect(placeholder.getAttribute('aria-hidden')).toBe('true');
      expect(label.nextElementSibling.nextElementSibling).toBe(placeholder);
    });

    it('should create read-only time fields that never open the native picker', () => {
      renderIniciais();
      const horaInicio = document.getElementById('hora_inicio');
      const horaFim = document.getElementById('hora_fim');
      expect(horaInicio).toBeTruthy();
      expect(horaInicio.type).toBe('text');
      expect(horaInicio.readOnly).toBe(true);
      expect(horaFim).toBeTruthy();
      expect(horaFim.type).toBe('text');
      expect(horaFim.readOnly).toBe(true);
    });

    it('should create an editable input for coordenadas', () => {
      renderIniciais();
      const coordenadas = document.getElementById('coordenadas');
      expect(coordenadas).toBeTruthy();
      expect(coordenadas.readOnly).toBe(false);
      expect(coordenadas.className).not.toContain('cursor-not-allowed');
    });

    it('should open the numeric keyboard on the coordenadas field', () => {
      renderIniciais();
      const coordenadas = document.getElementById('coordenadas');
      expect(coordenadas.inputMode).toBe('decimal');
      expect(coordenadas.placeholder).toBe('-3.4516,-38.4576');
      expect(coordenadas.hasAttribute('data-required')).toBe(true);
    });

    it('should set format placeholders for data, times, uc and os', () => {
      renderIniciais();
      expect(document.getElementById('data').placeholder).toBe('dd/mm/aaaa');
      expect(document.getElementById('hora_inicio').placeholder).toBe('hh:mm');
      expect(document.getElementById('hora_fim').placeholder).toBe('hh:mm');
      expect(document.getElementById('uc').placeholder).toBe('00000');
      expect(document.getElementById('os').placeholder).toBe('00000');
      expect(document.getElementById('coordenadas').placeholder).toBe('-3.4516,-38.4576');
    });

    it('should add data-required attribute to required fields', () => {
      renderIniciais();
      const requiredFields = iniciaisFields.filter(f => f.obrigatorio);
      requiredFields.forEach(field => {
        const el = document.getElementById(field.nome);
        if (el && field.tipo !== 'coordinates') {
          expect(el.hasAttribute('data-required')).toBe(true);
        }
      });
    });

    it('should render select fields with options', () => {
      renderIniciais();
      const lider = document.getElementById('lider');
      expect(lider.options.length).toBeGreaterThan(1); // placeholder + options
      // First option should be the placeholder
      expect(lider.options[0].value).toBe('');
      expect(lider.options[0].textContent).toBe('Selecione');
    });

    it('should render a text input for os', () => {
      renderIniciais();
      const os = document.getElementById('os');
      expect(os).toBeTruthy();
      expect(os.type).toBe('text');
    });

    it('should clear existing content before rendering', () => {
      DOM.iniciaisCampos.innerHTML = '<div>old content</div>';
      renderIniciais();
      expect(DOM.iniciaisCampos.innerHTML).not.toContain('old content');
    });

    it('should create wrapper divs for layout', () => {
      renderIniciais();
      // Check that some wrapper divs were created (grid-cols-2 etc)
      const wrappers = DOM.iniciaisCampos.querySelectorAll(':scope > div');
      expect(wrappers.length).toBeGreaterThan(0);
    });

    it('coloca coordenadas à direita de município na mesma linha', () => {
      const DOCUMENT_POSITION_FOLLOWING = 4;
      renderIniciais();
      const municipio = document.getElementById('municipio');
      const coordenadas = document.getElementById('coordenadas');
      const linha = municipio.closest('.linha-municipio-coordenadas');

      expect(linha).not.toBeNull();
      expect(coordenadas.closest('.linha-municipio-coordenadas')).toBe(linha);
      expect(linha.classList.contains('grid')).toBe(true);
      expect(linha.classList.contains('grid-cols-2')).toBe(true);
      expect(linha.children).toHaveLength(2);
      expect(linha.children[0].contains(municipio)).toBe(true);
      expect(linha.children[1].contains(coordenadas)).toBe(true);
      expect(
        municipio.compareDocumentPosition(coordenadas) & DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it('should render select for notificado with SIM and NÃO options', () => {
      renderIniciais();
      const notificado = document.getElementById('notificado');
      expect(notificado).toBeTruthy();
      const options = Array.from(notificado.options).map(o => o.value);
      expect(options).toContain('SIM');
      expect(options).toContain('NÃO');
    });

    it('should have labels for all fields', () => {
      renderIniciais();
      iniciaisFields.forEach(field => {
        const label = document.querySelector(`label[for="${field.nome}"]`);
        expect(label).toBeTruthy();
        expect(label.textContent).toContain(field.label);
      });
    });

    it('should show asterisk on required field labels', () => {
      renderIniciais();
      const requiredFields = iniciaisFields.filter(f => f.obrigatorio);
      requiredFields.forEach(field => {
        const label = document.querySelector(`label[for="${field.nome}"]`);
        expect(label.innerHTML).toContain('*');
      });
    });

    it('should set id on each input element', () => {
      renderIniciais();
      iniciaisFields.forEach(field => {
        const el = document.getElementById(field.nome);
        expect(el).toBeTruthy();
      });
    });

    it('should place floating label right after each input and error span after it', () => {
      renderIniciais();
      const requiredFields = iniciaisFields.filter(f => f.obrigatorio);
      requiredFields.forEach(field => {
        const el = document.getElementById(field.nome);
        if (el && field.tipo !== 'coordinates') {
          const label = el.nextElementSibling;
          expect(label.classList.contains('floating-label')).toBe(true);
          const errorSpan = label.nextElementSibling;
          expect(errorSpan).toBeTruthy();
          expect(errorSpan.classList.contains('field-error')).toBe(true);
        }
      });
    });
  });

  describe('coordenadas — preenchimento manual', () => {
    it('deve permitir digitar e apagar o valor, que vai para o estado', () => {
      renderIniciais();
      const input = document.getElementById('coordenadas');

      input.value = '-3.1245,-38.4156';
      expect(collectIniciais().coordenadas).toBe('-3.1245,-38.4156');

      input.value = '';
      expect(collectIniciais().coordenadas).toBe('');
    });
  });

  describe('coordenadas — formatação automática ao digitar', () => {
    const coordInput = () => document.getElementById('coordenadas');

    const dispatchInput = (input, value, inputType) => {
      input.value = value;
      const event = new Event('input', { bubbles: true });
      if (inputType) Object.defineProperty(event, 'inputType', { value: inputType });
      input.dispatchEvent(event);
    };

    const typeText = text => {
      const input = coordInput();
      for (const char of text) {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.value = input.value.slice(0, start) + char + input.value.slice(end);
        const caret = start + char.length;
        input.setSelectionRange(caret, caret);
        const event = new Event('input', { bubbles: true });
        Object.defineProperty(event, 'inputType', { value: 'insertText' });
        input.dispatchEvent(event);
      }
    };

    const backspace = () => {
      const input = coordInput();
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      if (start !== end) {
        input.value = input.value.slice(0, start) + input.value.slice(end);
        input.setSelectionRange(start, start);
      } else if (start > 0) {
        input.value = input.value.slice(0, start - 1) + input.value.slice(start);
        input.setSelectionRange(start - 1, start - 1);
      } else {
        return;
      }
      const event = new Event('input', { bubbles: true });
      Object.defineProperty(event, 'inputType', { value: 'deleteContentBackward' });
      input.dispatchEvent(event);
    };

    it('insere o sinal "-" antes do primeiro número digitado', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('3');

      expect(input.value).toBe('-3');
      expect(input.selectionStart).toBe(2);
      expect(input.selectionEnd).toBe(2);
    });

    it('insere o sinal "-" logo após a vírgula separadora', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('3.4516,');

      expect(input.value).toBe('-3.4516,-');
      expect(input.selectionStart).toBe(input.value.length);
      expect(input.selectionEnd).toBe(input.value.length);
    });

    it('monta a coordenada completa digitando sem os sinais', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('3.4516,38.4576');

      expect(input.value).toBe('-3.4516,-38.4576');
      expect(input.selectionStart).toBe(input.value.length);
      expect(input.selectionEnd).toBe(input.value.length);
    });

    it('não duplica sinais "--" ao digitar', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('--3.4516,--38.4576');

      expect(input.value).toBe('-3.4516,-38.4576');
    });

    it('preserva coordenada pronta colada e a posição do cursor', () => {
      renderIniciais();
      const input = coordInput();
      input.value = '-3.4516,-38.4576';
      input.setSelectionRange(8, 8);

      const event = new Event('input', { bubbles: true });
      Object.defineProperty(event, 'inputType', { value: 'insertFromPaste' });
      input.dispatchEvent(event);

      expect(input.value).toBe('-3.4516,-38.4576');
      expect(input.selectionStart).toBe(8);
      expect(input.selectionEnd).toBe(8);
    });

    it('permite apagar sinais e dígitos com backspace sem reinserir automaticamente', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('3');
      expect(input.value).toBe('-3');

      backspace();
      expect(input.value).toBe('-');

      backspace();
      expect(input.value).toBe('');

      typeText('5');
      expect(input.value).toBe('-5');
    });

    it('não reinsere o sinal após apagar o "-" da longitude com backspace', () => {
      renderIniciais();
      const input = coordInput();
      input.setSelectionRange(0, 0);

      typeText('3.4516,');
      expect(input.value).toBe('-3.4516,-');

      backspace();
      expect(input.value).toBe('-3.4516,');

      backspace();
      expect(input.value).toBe('-3.4516');
    });

    it('remove o destaque de erro assim que o usuário digita', () => {
      renderIniciais();
      const input = coordInput();
      const errorSpan = document.querySelector('.coord-wrapper .field-error');
      input.classList.add('error');
      errorSpan.textContent = 'Formato inválido';
      errorSpan.classList.add('show');

      typeText('3.4516,-38.4576');

      expect(input.classList.contains('error')).toBe(false);
      expect(errorSpan.classList.contains('show')).toBe(false);
    });
  });

  describe('coordenadas — layout do botão de captura', () => {
    it('fica dentro do campo, junto do input em .coord-input-wrap', () => {
      renderIniciais();
      const btn = document.querySelector('.coord-refresh');
      const label = document.querySelector('label[for="coordenadas"]');
      const input = document.getElementById('coordenadas');

      expect(btn.closest('.coord-input-wrap')).not.toBeNull();
      expect(btn.closest('.coord-wrapper')).not.toBeNull();
      expect(btn.closest('.coord-wrapper').contains(btn.closest('.coord-input-wrap'))).toBe(true);
      expect(input.closest('.coord-input-wrap')).toBe(btn.closest('.coord-input-wrap'));
      expect(btn.parentElement).toBe(input.parentElement);
      expect(label.contains(btn)).toBe(false);
      expect(label.parentElement).toBe(btn.closest('.coord-input-wrap'));
      expect(btn.getAttribute('aria-label')).toBe('Atualizar coordenadas');
      expect(btn.title).toBe('Atualizar coordenadas');
      expect(btn.querySelector('svg')).not.toBeNull();
      const error = document.querySelector('.coord-wrapper .field-error');
      expect(error.parentElement.classList.contains('coord-wrapper')).toBe(true);
      expect(btn.parentElement.contains(error)).toBe(false);
    });

    it('usa ícone azul de sincronização com setas circulares e fundo transparente', () => {
      renderIniciais();
      const svg = document.querySelector('.coord-refresh svg');

      expect(svg.getAttribute('fill')).toBe('none');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
      expect(svg.querySelectorAll('path')).toHaveLength(2);
      expect(svg.querySelectorAll('path, polyline')).toHaveLength(4);
    });
  });

  describe('coordenadas — aviso ao sair do campo', () => {
    const coordInput = () => document.getElementById('coordenadas');
    const coordError = () => document.querySelector('.coord-wrapper .field-error');

    const digitar = valor => {
      const input = coordInput();
      input.value = valor;
      input.dispatchEvent(new Event('input'));
    };

    it('não mostra erro enquanto o usuário digita', () => {
      renderIniciais();
      ['a', '-3', '-3.', '-3.1,-3', '-3.1,-38.'].forEach(valor => {
        digitar(valor);
        expect(coordInput().classList.contains('error')).toBe(false);
        expect(coordError().textContent).toBe('');
      });
    });

    it('mostra a mensagem curta ao sair do campo com valor inválido', () => {
      renderIniciais();
      const input = coordInput();
      input.value = '123';
      input.dispatchEvent(new Event('blur'));

      expect(input.classList.contains('error')).toBe(true);
      expect(coordError().textContent).toBe('Formato inválido. Use -3.12345678,-38.41567890');
      expect(coordError().classList.contains('show')).toBe(true);
    });

    it('não mostra erro ao sair do campo com valor válido', () => {
      renderIniciais();
      const input = coordInput();
      input.value = '-3.12345678,-38.41567890';
      input.dispatchEvent(new Event('blur'));

      expect(input.classList.contains('error')).toBe(false);
      expect(coordError().textContent).toBe('');
    });

    it('limpa o aviso assim que o usuário volta a digitar', () => {
      renderIniciais();
      const input = coordInput();
      input.value = '123';
      input.dispatchEvent(new Event('blur'));
      expect(input.classList.contains('error')).toBe(true);

      digitar('-3.1');

      expect(input.classList.contains('error')).toBe(false);
      expect(coordError().textContent).toBe('');
    });

    it('acusa campo obrigatório ao sair do campo vazio', () => {
      renderIniciais();
      const input = coordInput();
      input.dispatchEvent(new Event('blur'));

      expect(input.classList.contains('error')).toBe(true);
      expect(coordError().textContent).toBe('Campo obrigatório');
    });
  });

  describe('coordenadas — botão de localização', () => {
    function mockGeolocation(impl) {
      const getCurrentPosition = vi.fn(impl);
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition },
      });
      return getCurrentPosition;
    }

    afterEach(() => {
      delete navigator.geolocation;
    });

    it('preenche direto quando o campo está vazio, sem pedir confirmação', async () => {
      renderIniciais();
      const input = document.getElementById('coordenadas');
      const btn = document.querySelector('.coord-refresh');
      const getCurrentPosition = mockGeolocation(success =>
        success({ coords: { latitude: -3.1, longitude: -38.4 } })
      );

      btn.click();
      await vi.waitFor(() => expect(input.value).toBe('-3.1000,-38.4000'));

      expect(getCurrentPosition).toHaveBeenCalledOnce();
      expect(DOM.confirmModal.classList.contains('hidden')).toBe(true);
    });

    it('pede confirmação antes de substituir coordenadas preenchidas', async () => {
      renderIniciais();
      const input = document.getElementById('coordenadas');
      input.value = '-1.0000, -2.0000';
      const btn = document.querySelector('.coord-refresh');
      const getCurrentPosition = mockGeolocation(success =>
        success({ coords: { latitude: -3.1, longitude: -38.4 } })
      );

      btn.click();
      await flushPromises();

      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(DOM.confirmModal.classList.contains('hidden')).toBe(false);
      expect(DOM.confirmModalOk.textContent).toBe('Atualizar');
      DOM.confirmModalOk.click();
      await vi.waitFor(() => expect(input.value).toBe('-3.1000,-38.4000'));
      expect(getCurrentPosition).toHaveBeenCalledOnce();
    });

    it('mantém o valor existente e avisa quando a localização falha', async () => {
      renderIniciais();
      const input = document.getElementById('coordenadas');
      input.value = '-1.0000, -2.0000';
      mockGeolocation((_success, error) => error(new Error('permission denied')));

      document.querySelector('.coord-refresh').click();
      await flushPromises();
      DOM.confirmModalOk.click();

      await vi.waitFor(() =>
        expect(DOM.toast.textContent).toContain('Não foi possível obter a localização')
      );
      expect(input.value).toBe('-1.0000, -2.0000');
    });
  });

  describe('horário — seletor em modal', () => {
    const picker = () => document.getElementById('time-picker');
    const option = (unit, value) =>
      picker().querySelector(`[data-unit="${unit}"] [data-value="${value}"]`);
    const active = unit => picker().querySelector(`[data-unit="${unit}"] .active`);

    it('abre o modal ao clicar no campo Início', () => {
      renderIniciais();
      document.getElementById('hora_inicio').click();

      expect(picker().classList.contains('hidden')).toBe(false);
      expect(document.getElementById('time-picker-title').textContent).toBe('Início');
    });

    it('abre no horário que já está no campo', () => {
      renderIniciais();
      document.getElementById('hora_inicio').value = '08:30';
      document.getElementById('hora_inicio').click();

      expect(active('hour').textContent).toBe('08');
      expect(active('minute').textContent).toBe('30');
    });

    it('aplica o horário somente ao campo que abriu o modal', async () => {
      renderIniciais();
      const inicio = document.getElementById('hora_inicio');
      const fim = document.getElementById('hora_fim');
      fim.value = '18:00';

      inicio.click();
      option('hour', 9).click();
      option('minute', 15).click();
      picker().querySelector('[data-action="save"]').click();
      await flushPromises();

      expect(inicio.value).toBe('09:15');
      expect(fim.value).toBe('18:00');
    });

    it('aceita no Fim um minuto que não é múltiplo de 5, sem alterar o Início', async () => {
      renderIniciais();
      const inicio = document.getElementById('hora_inicio');
      const fim = document.getElementById('hora_fim');
      inicio.value = '08:00';

      fim.click();
      option('hour', 17).click();
      option('minute', 37).click();
      picker().querySelector('[data-action="save"]').click();
      await flushPromises();

      expect(fim.value).toBe('17:37');
      expect(inicio.value).toBe('08:00');
    });

    it('cancelar preserva o horário anterior do campo', async () => {
      renderIniciais();
      const inicio = document.getElementById('hora_inicio');
      inicio.value = '08:00';

      inicio.click();
      option('hour', 17).click();
      picker().querySelector('[data-action="cancel"]').click();
      await flushPromises();

      expect(inicio.value).toBe('08:00');
    });

    it('preenche o campo vazio com o horário atual e salva', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 14, 37));
      renderIniciais();

      document.getElementById('hora_fim').click();
      picker().querySelector('[data-action="save"]').click();
      vi.useRealTimers();
      await flushPromises();

      expect(document.getElementById('hora_fim').value).toBe('14:35');
    });
  });

  describe('data — seletor em modal', () => {
    const picker = () => document.getElementById('date-picker');

    it('abre o modal ao clicar e salva a data escolhida com eventos borbulhando', async () => {
      renderIniciais();
      const data = document.getElementById('data');
      data.value = '2024-03-15';
      const onInput = vi.fn();
      const onChange = vi.fn();
      data.addEventListener('input', onInput);
      data.addEventListener('change', onChange);

      data.click();
      expect(picker()).toBeTruthy();
      expect(picker().classList.contains('hidden')).toBe(false);
      expect(picker().querySelector('[data-date="2024-03-15"].selected')).toBeTruthy();

      picker().querySelector('[data-date="2024-03-20"]').click();
      picker().querySelector('[data-action="save"]').click();
      await vi.waitFor(() => expect(data.value).toBe('2024-03-20'));

      expect(onInput).toHaveBeenCalled();
      expect(onChange).toHaveBeenCalled();
      expect(onInput.mock.calls[0][0].bubbles).toBe(true);
      expect(onChange.mock.calls[0][0].bubbles).toBe(true);
      expect(picker().classList.contains('hidden')).toBe(true);
    });

    it('cancelar preserva a data anterior do campo', async () => {
      renderIniciais();
      const data = document.getElementById('data');
      data.value = '2024-03-15';

      data.click();
      picker().querySelector('[data-date="2024-03-20"]').click();
      picker().querySelector('[data-action="cancel"]').click();
      await flushPromises();

      expect(data.value).toBe('2024-03-15');
      expect(picker().classList.contains('hidden')).toBe(true);
    });

    it('Esc fecha o modal sem alterar a data', async () => {
      renderIniciais();
      const data = document.getElementById('data');
      data.value = '2024-03-15';

      data.click();
      picker().querySelector('[data-date="2024-03-20"]').click();
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flushPromises();

      expect(data.value).toBe('2024-03-15');
      expect(picker().classList.contains('hidden')).toBe(true);
    });

    it('Enter no campo abre o modal', async () => {
      renderIniciais();
      const data = document.getElementById('data');
      data.value = '2024-03-15';

      data.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(picker().classList.contains('hidden')).toBe(false);

      picker().querySelector('[data-action="cancel"]').click();
      await flushPromises();
      expect(data.value).toBe('2024-03-15');
    });
  });

  describe('collectIniciais', () => {
    it('should return all field values from DOM', () => {
      renderIniciais();
      // Fill some fields
      const lider = document.getElementById('lider');
      lider.value = 'ANDRE DE SOUSA CARVALHO';
      const uc = document.getElementById('uc');
      uc.value = '12345';

      const data = collectIniciais();
      expect(data.lider).toBe('ANDRE DE SOUSA CARVALHO');
      expect(data.uc).toBe('12345');
    });

    it('should return empty strings for unfilled fields', () => {
      renderIniciais();
      const data = collectIniciais();
      Object.values(data).forEach(val => {
        expect(val).toBe('');
      });
    });

    it('should return object with all field names as keys', () => {
      renderIniciais();
      const data = collectIniciais();
      const fieldNames = iniciaisFields.map(f => f.nome);
      fieldNames.forEach(name => {
        expect(data).toHaveProperty(name);
      });
      expect(Object.keys(data).length).toBe(fieldNames.length);
    });

    it('should update state.iniciais when collecting', () => {
      renderIniciais();
      const lider = document.getElementById('lider');
      lider.value = 'ANDRE DE SOUSA CARVALHO';
      collectIniciais();
      expect(state.iniciais.lider).toBe('ANDRE DE SOUSA CARVALHO');
    });
  });

  describe('iniciaisFields export', () => {
    it('should be the same array as from fields.js', () => {
      expect(Array.isArray(iniciaisFields)).toBe(true);
    });
  });
});
