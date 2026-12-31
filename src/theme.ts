/* ==========================================================================
   AtkkPing v2 主题系统（redesign/amber-celadon）
   - 两套完整主题：琥珀 AMBER / 青瓷 CELADON，取自设计提案
     atkkping-ui-redesign（index.html 内的 CSS 变量块，原样抄录）。
   - 亮色 / 深色保留为回退主题；auto 跟随系统。
   - Celadon 金色冲突已定：CSS 变量块写 --gold:#b9974f，§05 色板写
     #C9A95C——以 CSS 变量块为准，取 #b9974f，见 CELADON_TOKENS 注释。
   - 延迟分级（两版语义一致）：<50ms 正常 / 50–150ms 偏高 / >150ms 或超时 异常。
   - 动效：MOTION_KEY，'light'（轻量，默认）/ 'off'（零动画，= v1.3.3 模式）。
     轻量动效只允许 transform / opacity，见 src/index.css 的 .motion-on 规则。
   ========================================================================== */

export const THEME_KEY = 'atkk_theme';
export const MOTION_KEY = 'atkk_motion';

export type ThemeMode = 'amber' | 'celadon' | 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'amber' | 'celadon' | 'light' | 'dark';
export type MotionMode = 'light' | 'off';

export type ThemeTokens = Record<string, string>;

export const AMBER_TOKENS: ThemeTokens = {
  '--atkk-bg': '#f6c87e',
  '--atkk-surface': '#fff7e8',
  '--atkk-surface2': '#ffefd0',
  '--atkk-inset': '#fffdf6',
  '--atkk-ink': '#38220e',
  '--atkk-muted': '#7a5a36',
  '--atkk-faint': '#a3804f',
  '--atkk-line': '#e9c892',
  '--atkk-line2': '#d9a961',
  '--atkk-accent': '#e86a17',
  '--atkk-accent2': '#b44a08',
  '--atkk-gold': '#c98f2d',
  '--atkk-ok': '#3d7a2e',
  '--atkk-warn': '#c47b12',
  '--atkk-bad': '#bf3b26',
  '--atkk-dark': '#3d2410',
  '--atkk-dark2': '#5a3418',
  '--atkk-on-dark': '#ffe9c4',
  '--atkk-on-dark-muted': '#d9b98a',
  '--atkk-nav-bg': '#ffefd0',
  '--atkk-nav-ink': '#7a5a36',
  '--atkk-nav-on-bg': '#3d2410',
  '--atkk-nav-on-ink': '#ffe9c4',
  '--atkk-btn-grad': 'linear-gradient(180deg,#ffdc94,#ffb84d)',
  '--atkk-btn-ink': '#4a2c08',
  '--atkk-chart-line': '#e86a17',
  '--atkk-chart-fill': 'rgba(232,106,23,.22)',
  '--atkk-chart-grid': '#ecd3a4',
  '--atkk-shadow': '0 24px 60px rgba(122,66,8,.28)',
  '--atkk-page-bg': 'linear-gradient(165deg,#fde7b8 0%,#f8cd85 42%,#f3b264 100%)',
};

export const CELADON_TOKENS: ThemeTokens = {
  '--atkk-bg': '#f0efe1',
  '--atkk-surface': '#fbfaf1',
  '--atkk-surface2': '#f1f0df',
  '--atkk-inset': '#fffef8',
  '--atkk-ink': '#123128',
  '--atkk-muted': '#4f6b5c',
  '--atkk-faint': '#7e9484',
  '--atkk-line': '#d9dcc6',
  '--atkk-line2': '#b3c0a2',
  '--atkk-accent': '#0e5c46',
  '--atkk-accent2': '#0a4636',
  /* 注意：设计稿 §05 色板另写 #C9A95C，与 CSS 变量块 #b9974f 冲突；
     以 CSS 变量块为准，取 #b9974f。 */
  '--atkk-gold': '#b9974f',
  '--atkk-ok': '#0e7a55',
  '--atkk-warn': '#b07d16',
  '--atkk-bad': '#b3402e',
  '--atkk-dark': '#0a3a2c',
  '--atkk-dark2': '#06231b',
  '--atkk-on-dark': '#ece5c9',
  '--atkk-on-dark-muted': '#a9c2ae',
  '--atkk-nav-bg': 'linear-gradient(180deg,#0d4433,#06231b)',
  '--atkk-nav-ink': '#b9cfba',
  '--atkk-nav-on-bg': 'rgba(236,229,201,.14)',
  '--atkk-nav-on-ink': '#f3e9c8',
  '--atkk-btn-grad': 'linear-gradient(180deg,#f6e3ae,#ecd28e)',
  '--atkk-btn-ink': '#173d2c',
  '--atkk-chart-line': '#0e7a55',
  '--atkk-chart-fill': 'rgba(14,122,85,.18)',
  '--atkk-chart-grid': '#dde0c8',
  '--atkk-shadow': '0 24px 60px rgba(10,58,44,.22)',
  '--atkk-page-bg': 'linear-gradient(165deg,#f7f6ea 0%,#f0efe1 45%,#e6e8d2 100%)',
};

export const THEME_TOKENS: Record<ResolvedTheme, ThemeTokens | null> = {
  amber: AMBER_TOKENS,
  celadon: CELADON_TOKENS,
  light: null, // 亮色沿用 index.css 原有浅色样式
  dark: null, // 深色沿用 index.css 原有 html[data-theme="dark"] 覆盖
};

export const THEME_META: Record<ResolvedTheme, { label: string; slogan: string; kicker: string }> = {
  amber: { label: '琥珀 AMBER', slogan: '让延迟，落纸成金。', kicker: 'WARM · LOCAL · ORIGINAL FORMAT' },
  celadon: { label: '青瓷 CELADON', slogan: '落一纸探测，启一程安心。', kicker: 'CELADON EDITION / 青瓷 · LOCAL · OFFLINE' },
  light: { label: '浅色', slogan: '让延迟，落纸成金。', kicker: 'LIGHT' },
  dark: { label: '深色', slogan: '让延迟，落纸成金。', kicker: 'DARK' },
};

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'amber' || mode === 'celadon' || mode === 'light' || mode === 'dark') return mode;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  try {
    document.documentElement.dataset.theme = resolved;
    const tokens = THEME_TOKENS[resolved];
    const root = document.documentElement.style;
    // 先清掉上一套主题的变量，再写入当前主题，避免残留串色
    Object.keys(AMBER_TOKENS).forEach((k) => root.removeProperty(k));
    if (tokens) Object.entries(tokens).forEach(([k, v]) => root.setProperty(k, v));
  } catch {}
  return resolved;
}

const TEST_FORCE: ThemeMode | null = null;

export function loadThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'amber' || saved === 'celadon' || saved === 'light' || saved === 'dark' || saved === 'auto') {
      return saved;
    }
  } catch {}
  // 设计稿默认琥珀；老用户之前存的 light/dark/auto 不受影响
  return TEST_FORCE ?? 'amber';
}

/* ---------------- 动效 ---------------- */

export function loadMotionMode(): MotionMode {
  try {
    const saved = localStorage.getItem(MOTION_KEY);
    if (saved === 'off' || saved === 'light') return saved;
  } catch {}
  return 'light';
}

/** 把动效模式写到 html[data-motion]；系统开了减弱动效时强制 off。
 *  高频探测时调用方传 degraded=true（见 App.tsx），自动降级。 */
export function applyMotion(mode: MotionMode, degraded = false): MotionMode {
  let next: MotionMode = mode;
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) next = 'off';
  } catch {}
  if (degraded) next = 'off';
  try {
    document.documentElement.dataset.motion = next;
  } catch {}
  return next;
}

/* ---------------- 延迟分级（两版语义一致） ---------------- */

export type LatencyTier = 'ok' | 'warn' | 'bad' | 'idle';

export function latencyTier(rtt: number | null | undefined): LatencyTier {
  if (rtt === null || rtt === undefined) return 'bad';
  if (typeof rtt !== 'number' || Number.isNaN(rtt)) return 'idle';
  if (rtt < 50) return 'ok';
  if (rtt <= 150) return 'warn';
  return 'bad';
}

export const TIER_TEXT_CLASS: Record<LatencyTier, string> = {
  ok: 'text-emerald-600',
  warn: 'text-amber-600',
  bad: 'text-rose-600',
  idle: 'text-slate-800',
};

export function tierColor(theme: ResolvedTheme, tier: LatencyTier): string {
  const tokens = THEME_TOKENS[theme];
  if (tokens) {
    if (tier === 'ok') return tokens['--atkk-ok'];
    if (tier === 'warn') return tokens['--atkk-warn'];
    if (tier === 'bad') return tokens['--atkk-bad'];
  }
  if (tier === 'ok') return '#16a34a';
  if (tier === 'warn') return '#d97706';
  if (tier === 'bad') return '#e11d48';
  return '#334155';
}
