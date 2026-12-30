const { heroui } = require('@heroui/react');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    './node_modules/@heroui/theme/dist/**/*.{js,ts,jsx,tsx}',
    './node_modules/.pnpm/@heroui+theme*/node_modules/@heroui/theme/dist/**/*.{js,mjs,ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI"', '"Microsoft YaHei UI"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
        serif: ['"Noto Serif SC"', '"Songti SC"', '"SimSun"', 'serif'],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', 'Consolas', 'monospace'],
      },
      colors: {
        /* 主题色走 CSS 变量（src/theme.ts 写入 html[data-theme] 的 --atkk-*），
           琥珀 / 青瓷两版只换变量值，类名不变。 */
        atkk: {
          bg: 'var(--atkk-bg, #f2f5fa)',
          surface: 'var(--atkk-surface, #ffffff)',
          surface2: 'var(--atkk-surface2, #f7f9fc)',
          ink: 'var(--atkk-ink, #0f172a)',
          muted: 'var(--atkk-muted, #64748b)',
          line: 'var(--atkk-line, #e6ebf2)',
          accent: 'var(--atkk-accent, #1677ff)',
          accent2: 'var(--atkk-accent2, #0f5fd6)',
          gold: 'var(--atkk-gold, #c98f2d)',
          ok: 'var(--atkk-ok, #16a34a)',
          warn: 'var(--atkk-warn, #d97706)',
          bad: 'var(--atkk-bad, #e11d48)',
          dark: 'var(--atkk-dark, #0f172a)',
          dark2: 'var(--atkk-dark2, #334155)',
        },
        brand: {
          50: '#eef5ff', 100: '#d9e8ff', 200: '#bcd7ff', 300: '#8ebeff', 400: '#599cff',
          500: '#337dff', 600: '#1677ff', 700: '#0f5fd6', 800: '#104da8', 900: '#123f82',
        },
        ink: { 900: '#0f172a', 700: '#334155', 500: '#64748b', 400: '#94a3b8' },
        surface: { page: '#f2f5fa', card: '#ffffff', soft: '#f7f9fc', line: '#e6ebf2' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -12px rgba(16,24,40,0.12)',
        btn: '0 6px 16px -6px rgba(22,119,255,0.55)',
        'btn-stop': '0 6px 16px -6px rgba(244,63,94,0.55)',
      },
      keyframes: {
        /* blob-drift 已删除：大面积模糊漂移在 WebView2 下耗 GPU，且与
           v2「transform/opacity only」动效策略冲突。pulse-ring 只在
           html[data-motion="light"] 下启用，见 src/index.css。 */
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.55' },
          '100%': { transform: 'scale(2)', opacity: '0' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.8s cubic-bezier(0.22,1,0.36,1) infinite',
      },
    },
  },
  plugins: [
    heroui({
      themes: {
        light: {
          colors: {
            background: '#f2f5fa',
            foreground: '#0f172a',
            primary: { DEFAULT: '#1677ff', foreground: '#ffffff' },
            secondary: { DEFAULT: '#6366f1', foreground: '#ffffff' },
            success: { DEFAULT: '#16a34a', foreground: '#ffffff' },
            warning: { DEFAULT: '#f59e0b', foreground: '#1f1300' },
            danger: { DEFAULT: '#f43f5e', foreground: '#ffffff' },
            focus: '#1677ff',
            content1: '#ffffff',
            content2: '#f5f8fc',
            content3: '#eaf0f8',
            content4: '#dbe5f2',
            default: { DEFAULT: '#e8eef6', foreground: '#0f172a' },
          },
        },
        dark: {
          colors: {
            background: '#050914',
            foreground: '#e6eefc',
            primary: { DEFAULT: '#22d3ee', foreground: '#04121b' },
            secondary: { DEFAULT: '#a855f7', foreground: '#ffffff' },
            content1: '#0d1526',
            content2: '#111c31',
            content3: '#16233c',
            content4: '#1c2c4a',
          },
        },
      },
    }),
  ],
};
