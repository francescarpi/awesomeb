import daisyThemes from 'daisyui/theme/object';

const FALLBACK_BACKGROUND = '#ffffff';
const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/i;

function toSrgbChannel(linear: number): string {
  const gamma = linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
  const value = Math.round(Math.min(1, Math.max(0, gamma)) * 255);
  return value.toString(16).padStart(2, '0');
}

export function oklchToHex(color: string): string | null {
  const match = OKLCH.exec(color.trim());
  if (!match) return null;

  const lightness = parseFloat(match[1]) / (match[2] ? 100 : 1);
  const chroma = parseFloat(match[3]);
  const hue = (parseFloat(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);

  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return `#${toSrgbChannel(red)}${toSrgbChannel(green)}${toSrgbChannel(blue)}`;
}

export function uiThemeBackgroundColor(theme: string): string {
  const base = (daisyThemes as Record<string, { '--color-base-100'?: string }>)[theme]?.[
    '--color-base-100'
  ];
  return (base && oklchToHex(base)) || FALLBACK_BACKGROUND;
}
