/** @type {import('tailwindcss').Config} */
// Os valores abaixo apenas espelham os tokens de :root em styles/tokens.css (a fonte única é lá).
export default {
  content: ['./index.html', './scripts/**/*.js'],
  theme: {
    extend: {
      colors: {
        primary: 'rgb(var(--color-primary-rgb) / <alpha-value>)',
        'primary-hover': 'var(--color-primary-hover)',
        'primary-active': 'var(--color-primary-active)',
        'primary-soft': 'var(--color-primary-soft)',
        'primary-soft-hover': 'var(--color-primary-soft-hover)',
        'primary-border': 'var(--color-primary-border)',
        'primary-border-strong': 'var(--color-primary-border-strong)',
        'section-border': 'var(--color-section-border)',
        success: 'var(--color-success)',
        'success-hover': 'var(--color-success-hover)',
        'success-active': 'var(--color-success-active)',
        'success-soft': 'var(--color-success-soft)',
        danger: 'var(--color-danger)',
        'danger-hover': 'var(--color-danger-hover)',
        'danger-active': 'var(--color-danger-active)',
        'danger-strong': 'var(--color-danger-strong)',
        'danger-soft': 'var(--color-danger-soft)',
        'danger-border': 'var(--color-danger-border)',
        warning: 'var(--color-warning)',
        'warning-strong': 'var(--color-warning-strong)',
        'warning-soft': 'var(--color-warning-soft)',
        'warning-border': 'var(--color-warning-border)',
        text: 'var(--color-text)',
        'text-secondary': 'var(--color-text-secondary)',
        'text-muted': 'var(--color-text-muted)',
        'text-placeholder': 'var(--color-text-placeholder)',
        surface: 'var(--color-surface)',
        'surface-muted': 'rgb(var(--color-surface-muted-rgb) / <alpha-value>)',
        'surface-subtle': 'var(--color-surface-subtle)',
        border: 'rgb(var(--color-border-rgb) / <alpha-value>)',
        'border-strong': 'var(--color-border-strong)',
        overlay: 'var(--color-overlay)',
        'field-empty-bg': 'var(--color-field-empty-bg)',
        'field-empty-border': 'var(--color-field-empty-border)',
        'field-filled-bg': 'var(--color-field-filled-bg)',
        'field-filled-border': 'var(--color-field-filled-border)',
        'field-error-bg': 'var(--color-field-error-bg)',
        'field-error-border': 'var(--color-field-error-border)',
      },
      // Nomes aditivos para não sobrescrever os raios padrão do Tailwind.
      borderRadius: {
        xs: 'var(--radius-xs)',
        soft: 'var(--radius-sm)',
        field: 'var(--radius-md)',
        card: 'var(--radius-lg)',
        container: 'var(--radius-container)',
        pill: 'var(--radius-pill)',
      },
      // Espelha a pilha de fontes do body em styles/base.css.
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
      },
      // O :root não define tokens de fonte; text-field vale 15px (usado nos selects
      // estáticos do formulário — dentro de .sec-card o CSS de styles/forms.css força 16px).
      fontSize: {
        field: '15px',
      },
    },
  },
  plugins: [],
};
