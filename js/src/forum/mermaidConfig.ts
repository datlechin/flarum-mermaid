import app from 'flarum/forum/app';
import type { MermaidConfig } from 'mermaid';
import { DEFAULT_MERMAID_THEME, MERMAID_THEMES, type MermaidTheme } from '../common/themes';

// `initialize()` replaces the old config instead of merging into it, so this always has to be complete.
export default function buildMermaidConfig(options: { stockTheme?: boolean } = {}): MermaidConfig {
  const dark = isDarkMode();
  const config: MermaidConfig = {
    startOnLoad: false,
    securityLevel: 'strict',
    ...resolveTheme(options.stockTheme ? 'auto' : themeSetting(), dark),
  };

  const fontFamily = resolveFontFamily();

  if (fontFamily) {
    // Not `themeVariables.fontFamily`, which sequence, C4 and ER text ignores.
    config.fontFamily = fontFamily;
  }

  return config;
}

function resolveTheme(setting: MermaidTheme, dark: boolean): Pick<MermaidConfig, 'theme' | 'themeVariables'> {
  if (setting === 'flarum') {
    const themeVariables = flarumThemeVariables(dark);

    // The other Mermaid themes hard-code most of their colours.
    if (themeVariables) return { theme: 'base', themeVariables };

    setting = 'auto';
  }

  if (setting === 'auto') return { theme: dark ? 'dark' : 'default' };

  return { theme: setting };
}

function themeSetting(): MermaidTheme {
  const setting = app.forum.attribute<string | null>('mermaidTheme');

  return MERMAID_THEMES.includes(setting as MermaidTheme) ? (setting as MermaidTheme) : DEFAULT_MERMAID_THEME;
}

function flarumThemeVariables(dark: boolean): Record<string, unknown> | null {
  const styles = getComputedStyle(document.documentElement);
  const read = (property: string) => resolveColor(styles.getPropertyValue(property).trim());

  const background = read('--body-bg');
  const textColor = read('--text-color');
  const accent = read('--primary-color');
  const lineColor = read('--muted-color');

  if (!background || !textColor || !accent || !lineColor) return null;

  // Only for surfaces. Mermaid rotates the hue of `primaryColor` for the pie, journey and quadrant
  // scales, and a pale tint there gives near-whites.
  const surface = mix(accent, background, 12);

  if (!surface) return null;

  return {
    darkMode: dark,
    background,
    primaryColor: accent,
    mainBkg: surface,
    nodeBkg: surface,
    clusterBkg: surface,
    primaryTextColor: textColor,
    textColor,
    lineColor,
    edgeLabelBackground: background,
  };
}

// Not CSS `color-mix()`: it computes to `color(srgb ...)`, which Mermaid's colour parser throws on.
function mix(color: string, base: string, percentage: number): string | null {
  const from = channels(color);
  const to = channels(base);

  if (!from || !to) return null;

  const weight = percentage / 100;
  const blend = (index: number) => Math.round(from[index] * weight + to[index] * (1 - weight));

  return `rgb(${blend(0)}, ${blend(1)}, ${blend(2)})`;
}

function resolveColor(color: string): string | null {
  const rgb = channels(color);

  if (!rgb) return null;

  const [red, green, blue, alpha] = rgb;

  return alpha < 1 ? `rgba(${red}, ${green}, ${blue}, ${alpha})` : `rgb(${red}, ${green}, ${blue})`;
}

function channels(color: string): [number, number, number, number] | null {
  const probe = document.createElement('span');

  probe.style.color = color;

  // The browser drops values it can't parse.
  if (!probe.style.color) return null;

  probe.style.display = 'none';
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();

  // A wide-gamut colour comes back as `color()`.
  if (!computed.startsWith('rgb')) return null;

  const parts = computed.match(/[\d.]+/g)?.map(Number);

  if (!parts || parts.length < 3) return null;

  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function resolveFontFamily(): string | null {
  const configured = app.forum.attribute<string | null>('mermaidFontFamily')?.trim();
  const fontFamily = configured || inheritedFontFamily();

  if (!fontFamily) return null;

  // Mermaid assigns this to `element.style.fontFamily`, where a trailing semicolon makes it invalid.
  return fontFamily.replace(/;\s*$/, '').trim() || null;
}

function inheritedFontFamily(): string | null {
  // Not from the `<code>` block, which has the monospace font, nor `<body>`, so a theme's post font is picked up.
  const source = document.querySelector('.Post-body') ?? document.body;

  return getComputedStyle(source).fontFamily || null;
}

function isDarkMode(): boolean {
  const scheme = document.documentElement.getAttribute('data-theme');

  // `dark` or `dark-hc`.
  if (scheme) return scheme.startsWith('dark');

  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
