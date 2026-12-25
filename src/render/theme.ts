import type { Color } from '../core/marks.ts';
export type Theme = 'dark' | 'light';
export const FONT = '"Hanken Grotesk Variable","Hanken Grotesk",system-ui,sans-serif';
export const PALETTE: Record<Theme, Record<Color, string>> = {
  dark: { bg: '#15191b', panel: '#1e2427', ink: '#f1eee6', dim: '#9aa3a2', faint: '#2f3739', yellow: '#f3cb62', blue: '#7ab6f3', coral: '#f28c7a', green: '#84d29e', violet: '#b8a1f0', teal: '#6acfc8' },
  light: { bg: '#fbfbf9', panel: '#ffffff', ink: '#1a1e21', dim: '#5f686d', faint: '#dfe3e2', yellow: '#8a5d00', blue: '#1c6bc0', coral: '#cc432f', green: '#1b844b', violet: '#6b4bc4', teal: '#0b807b' },
};
