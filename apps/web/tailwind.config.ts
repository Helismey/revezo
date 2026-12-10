import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        primary: 'var(--color-primary, #0F4C5C)',
        'on-primary': 'var(--color-on-primary, #FFFFFF)',
        ink: 'var(--color-ink, #222222)',
        body: 'var(--color-body, #3F3F3F)',
        'ink-muted': 'var(--color-ink-muted, #6A6A6A)',
        bg: 'var(--color-bg, #FFFFFF)',
        surface: 'var(--color-surface, #FFFFFF)',
        'surface-soft': 'var(--color-surface-soft, #F7F7F7)',
        'surface-strong': 'var(--color-surface-strong, #F2F2F2)',
        line: 'var(--color-line, #DDDDDD)',
        'line-soft': 'var(--color-line-soft, #EBEBEB)',
        'field-border': 'var(--color-field-border, #80868D)',
        success: 'var(--color-success, #1B6E45)',
        'success-soft': 'var(--color-success-soft, #E4F2EA)',
        'success-ink': 'var(--color-success-ink, #14532F)',
        danger: 'var(--color-danger, #B3261E)',
        'danger-soft': 'var(--color-danger-soft, #FCE8E6)',
        'danger-ink': 'var(--color-danger-ink, #8A1C16)',
        warning: 'var(--color-warning, #F2B632)',
        'warning-soft': 'var(--color-warning-soft, #FFF3D1)',
        'warning-ink': 'var(--color-warning-ink, #6A4700)',
        'info-soft': 'var(--color-info-soft, #E3EEF1)',
      },
      borderRadius: {
        control: 'var(--radius-control, 8px)',
        surface: 'var(--radius-surface, 14px)',
        sheet: '32px',
      },
      boxShadow: {
        // Única camada de elevação do sistema (hover de card, menus e selos flutuantes)
        card: 'var(--shadow-card)',
      },
      fontFamily: {
        // Uma família só: a hierarquia vem de tamanho e cor, não de uma segunda fonte
        display: ['var(--font-body, "Inter Variable")', 'system-ui', 'sans-serif'],
        body: ['var(--font-body, "Inter Variable")', 'system-ui', 'sans-serif'],
      },
      spacing: {
        section: '64px',
      },
      minHeight: {
        touch: '48px',
      },
      minWidth: {
        touch: '48px',
      },
      maxWidth: {
        page: '1280px',
      },
    },
  },
  plugins: [],
};

export default config;
