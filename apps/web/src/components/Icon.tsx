import { ICONS } from './iconPaths';

export function Icon({ name, size = 18, color = 'currentColor', stroke = 1.8 }: { name: string; size?: number; color?: string; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" style={{ flex: 'none' }} dangerouslySetInnerHTML={{ __html: ICONS[name] ?? '' }} />
  );
}

export function Logo({ dark = false, height = 32 }: { dark?: boolean; height?: number }) {
  return <img src={dark ? '/img/tilli-logo-dark.png' : '/img/tilli-logo.png'} alt="Tilli" style={{ height, width: 'auto', alignSelf: 'flex-start', flex: 'none' }} />;
}
