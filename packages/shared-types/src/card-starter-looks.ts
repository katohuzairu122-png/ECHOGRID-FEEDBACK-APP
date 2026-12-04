/**
 * OD-37: the five starter LOOKS (palette, stamp icon, layout, typography) shared by the API (which builds the validated starter designs) and the web app
 * (previews and acceptance fixtures), so there is one source. Appearance only: no rule, balance or threshold. Each look differs in layout and typography
 * as well as colour, so the five starters of a programme are five distinct designs.
 */
export const STARTER_STYLES = ['classic', 'bold', 'soft', 'fresh', 'minimal'] as const;
export type StarterStyle = (typeof STARTER_STYLES)[number];

export interface StarterLook {
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  icon: 'star' | 'heart' | 'coffee' | 'scissors' | 'dumbbell' | 'cutlery' | 'bag' | 'gift' | 'check' | 'crown';
  layout: 'classic' | 'banner' | 'centered' | 'split' | 'compact';
  typography: 'sans' | 'serif' | 'rounded' | 'display';
}

export const STARTER_LOOKS: Readonly<Record<StarterStyle, StarterLook>> = {
  classic: { backgroundColor: '#1f3d36', textColor: '#ffffff', accentColor: '#f5c542', icon: 'coffee', layout: 'classic', typography: 'serif' },
  bold: { backgroundColor: '#111827', textColor: '#ffffff', accentColor: '#f97316', icon: 'star', layout: 'banner', typography: 'display' },
  soft: { backgroundColor: '#fdf2f8', textColor: '#4a044e', accentColor: '#be185d', icon: 'heart', layout: 'centered', typography: 'rounded' },
  fresh: { backgroundColor: '#ecfdf5', textColor: '#064e3b', accentColor: '#047857', icon: 'check', layout: 'split', typography: 'sans' },
  minimal: { backgroundColor: '#ffffff', textColor: '#111827', accentColor: '#2563eb', icon: 'gift', layout: 'compact', typography: 'sans' },
};
