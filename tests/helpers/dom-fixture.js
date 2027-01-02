// tests/helpers/dom-fixture.js
// DOM fixture factory for tests — substitutes duplicated document.body.innerHTML in ~28 test files.
// Uso: import { createTestDOM } from '../helpers/dom-fixture.js';

import { cacheDOM } from '../../scripts/dom.js';

/**
 * Cria a estrutura DOM completa para testes, correspondendo ao index.html real.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.withTipoOrdem=true] - incluir <select id="tipo-ordem"> com opções
 * @param {string[]} [opts.extraTipoOptions=[]] - opções adicionais para tipo-ordem
 * O select estático fica dentro de #iniciais-campos: existe antes de renderIniciais() e é
 * substituído por ela sem duplicar o ID. Opções espelham scripts/data/fields-data.js.
 */
export function createTestDOM(opts = {}) {
  const { withTipoOrdem = true, extraTipoOptions = [] } = opts;

  const tipoOrdemHTML = withTipoOrdem
    ? `
    <select id="tipo-ordem" class="w-full px-3.5 py-3 border rounded-field text-field font-sans outline-none transition-all duration-200 focus:ring-4 focus:ring-primary/10">
      <option value="">Selecione</option>
      <option value="ADEQUACAO SMF">ADEQUACAO SMF</option>
      <option value="CORTE POR FALTA DE PAGAMENTO">CORTE POR FALTA DE PAGAMENTO</option>
      <option value="CORTE DE UC POR DEF TECNICO">CORTE DE UC POR DEF TECNICO</option>
      <option value="DESLIG.PROG.MANUTENÇÃO">DESLIG.PROG.MANUTENÇÃO</option>
      <option value="INSPECAO UC CORTADA I15">INSPECAO UC CORTADA I15</option>
      <option value="LIGACAO NOVA MEDIA TENSAO">LIGACAO NOVA MEDIA TENSAO</option>
      ${extraTipoOptions.join('\n')}
    </select>`
    : '';

  document.body.innerHTML = `
    <main class="login-screen" id="login-screen">
      <div class="login-card">
        <h1 class="login-title">Retorno de Ordens</h1>
        <p class="login-subtitle">Informe sua matrícula para entrar.</p>
        <form id="login-form" novalidate>
          <div class="login-field">
            <label for="login-matricula">Matrícula</label>
            <input id="login-matricula" type="text" inputmode="numeric" maxlength="6" autocomplete="off" />
          </div>
          <p class="login-error" id="login-error" role="alert" aria-live="assertive" hidden></p>
          <button class="btn btn-primary btn-lg login-submit" id="login-submit" type="button">Entrar</button>
        </form>
      </div>
    </main>

    <div class="container bg-surface rounded-container shadow-sm border border-border/50 w-full max-w-[640px] relative" id="app-container" hidden>

      <div class="flex justify-between items-center px-5 pt-3.5 pb-2.5">
        <button class="hamburger" id="hamburger" aria-label="Abrir menu de registros">☰</button>
        <h1 class="text-xl text-text font-bold m-0 tracking-tight">Retorno de Ordens</h1>
        <button class="btn-new-form" id="btn-novo-form" title="Novo formulário">+</button>
      </div>

      <div id="error-msg" role="alert" aria-live="assertive" style="display:none"></div>

      <!-- Section 1: Início -->
      <section class="sec-card" id="sec-inicio">
        <div class="sec-head"><span class="sec-num">1</span> Início</div>
        <div class="sec-body" id="iniciais-campos">
          ${tipoOrdemHTML}
        </div>
      </section>

      <!-- Section 2: Retorno -->
      <section class="sec-card" id="sec-retorno">
        <div class="sec-head"><span class="sec-num">2</span> Retorno</div>
        <div class="sec-body">
          <p id="retorno-desc">—</p>
          <div id="retorno-placeholder"></div>
          <p class="ret-placeholder hidden" id="retorno-info">
            A descrição do serviço está na seção Revisão. Preencha-a somente com informações
            adicionais.
          </p>
          <div id="retorno-campos"></div>
        </div>
      </section>

      <!-- Section 3: Equipamentos -->
      <section class="sec-card" id="sec-equipamentos">
        <div class="sec-head"><span class="sec-num">3</span> Equipamentos</div>
        <div class="sec-body">
          <div class="field-group mb-4">
            <select id="instalado-equip" data-required>
              <option value="">Selecione</option>
              <option value="NAO">NAO</option>
              <option value="SIM">SIM</option>
            </select>
            <label for="instalado-equip" class="floating-label">Foi instalado Equipamentos?</label>
            <span class="field-error"></span>
          </div>
          <div id="sec-equip-instalados" class="hidden">
            <div id="checkboxes-instalados"></div>
            <div id="campos-instalados"></div>
          </div>
          <div class="field-group mb-4">
            <select id="retirado-equip" data-required>
              <option value="">Selecione</option>
              <option value="NAO">NAO</option>
              <option value="SIM">SIM</option>
            </select>
            <label for="retirado-equip" class="floating-label">Foi retirado Equipamentos?</label>
            <span class="field-error"></span>
          </div>
          <div id="sec-equip-retirados" class="hidden">
            <div id="checkboxes-retirados"></div>
            <div id="campos-retirados"></div>
          </div>
        </div>
      </section>

      <!-- Section 4: Anexos -->
      <section class="sec-card" id="sec-anexos">
        <div class="sec-head sec-head-anexos" id="anexos-header">
          <div class="anexos-head-title min-w-0">
            <span class="sec-num">4</span>
            <span class="anexos-title min-w-0">Anexos</span>
            <button
              type="button"
              class="anexos-info-btn"
              id="anexos-info-btn"
              aria-label="Informações sobre anexos"
              title="Informações sobre anexos"
              aria-expanded="false"
              aria-controls="anexos-info-popover"
            ><span aria-hidden="true">i</span></button>
          </div>
          <div class="anexos-head-actions shrink-0 whitespace-nowrap">
            <span class="file-count anexos-count" id="file-count">0/12</span>
            <button
              type="button"
              class="file-upload-btn"
              id="file-upload-btn"
              aria-label="Adicionar anexos (imagens ou PDFs)"
              title="Adicionar anexos"
            ><svg viewBox="0 0 24 24" aria-hidden="true"></svg></button>
          </div>
        </div>
        <div class="sec-body">
          <p class="anexos-empty" id="anexos-empty">Nenhum anexo adicionado. Use o clipe para adicionar imagens ou PDFs.</p>
          <p class="anexos-limit-warning hidden" id="anexos-limit-warning" role="status">Limite de 12 anexos excedido. Remova os anexos excedentes para enviar.</p>
          <input type="file" id="file-input" accept="image/*,application/pdf,.pdf" multiple class="hidden" aria-label="Selecionar imagens ou PDFs">
          <div id="preview-grid"></div>
        </div>
      </section>

      <div
        class="anexos-info-popover hidden"
        id="anexos-info-popover"
        role="dialog"
        aria-label="Informações sobre anexos"
        aria-describedby="anexos-info-min"
      >
        <p id="anexos-info-min">Mínimo 2 anexos (imagens ou PDFs)</p>
        <p>Máximo de 12 arquivos</p>
      </div>

      <!-- Section 5: Revisão -->
      <section class="sec-card" id="sec-revisao">
        <div class="sec-head"><span class="sec-num">5</span> Revisão</div>
        <div class="sec-body">
          <div id="revisao-campos"></div>
          <div class="email-preview hidden" id="email-preview">
            <div id="preview-corpo"></div>
          </div>
        </div>
      </section>

      <!-- Send button -->
      <button class="btn btn-success btn-lg" id="btn-enviar"><span class="btn-label">Enviar</span></button>
    </div>

    <div class="sidebar" id="sidebar" role="complementary" aria-label="Registros">
      <div class="sidebar-inner">
        <button class="sidebar-close" id="sidebar-close" aria-label="Fechar menu de registros">×</button>
        <label for="sidebar-filter" class="sr-only">Buscar</label>
        <input type="search" id="sidebar-filter" placeholder="Buscar...">
        <div id="sidebar-list"></div>
        <div class="sidebar-account">
          <div class="sidebar-account-info">
            <span class="sidebar-account-label">Acesso</span>
            <span class="sidebar-account-name" id="sidebar-tecnico"></span>
          </div>
          <button class="sidebar-logout" id="btn-sair" type="button">Sair</button>
        </div>
      </div>
    </div>
    <div id="sidebar-overlay"></div>

    <div class="toast" id="toast" role="status" aria-live="polite"></div>

    <div class="modal-overlay hidden" id="dup-modal" role="dialog" aria-modal="true">
      <p id="dup-modal-title"></p>
      <p id="dup-modal-body"></p>
      <button id="dup-modal-cancel">Cancelar</button>
      <button id="dup-modal-confirm">Reenviar</button>
    </div>

    <div class="lightbox-overlay hidden" id="lightbox">
      <button id="lightbox-close" aria-label="Fechar">✕</button>
      <img id="lightbox-img" src="" alt="Preview">
      <p class="lightbox-pdf-status hidden" id="lightbox-pdf-status" aria-live="polite"></p>
      <div class="lightbox-pdf hidden" id="lightbox-pdf"></div>
    </div>

    <div class="orientation-overlay" id="orientation-overlay">
      <div class="orientation-overlay-content">
        <div class="orientation-icon">📱</div>
        <p class="orientation-text">Gire o celular na vertical</p>
        <p class="orientation-sub">O formulário funciona melhor no modo retrato.</p>
      </div>
    </div>

    <div class="modal-overlay hidden" id="confirm-modal" role="dialog" aria-modal="true">
      <p id="confirm-modal-title"></p>
      <p id="confirm-modal-text"></p>
      <button class="btn btn-secondary" id="confirm-modal-cancel">Cancelar</button>
      <button class="btn btn-primary" id="confirm-modal-ok">Confirmar</button>
    </div>

    <div class="modal-overlay hidden" id="update-modal">
      <button id="update-modal-ok">OK</button>
    </div>

    <div class="modal-overlay hidden" id="anexos-modal" role="dialog" aria-modal="true" aria-labelledby="anexos-modal-text">
      <div class="modal">
        <p id="anexos-modal-text"></p>
        <button class="btn btn-primary" id="anexos-modal-close">Fechar</button>
      </div>
    </div>

    <div class="modal-overlay hidden" id="send-modal" role="dialog" aria-modal="true" aria-labelledby="send-modal-title">
      <div class="modal">
        <p class="modal-title" id="send-modal-title">Envio de email</p>
        <p class="modal-body" id="send-modal-text"></p>
        <div class="modal-actions">
          <button class="btn btn-secondary" id="send-modal-close">Fechar</button>
          <button class="btn btn-primary hidden" id="send-modal-new">Novo registro</button>
        </div>
      </div>
    </div>
  `;

  // Re-executar cacheDOM para que o Proxy aponte para os novos elementos
  cacheDOM();
}
