import { useEffect, useRef, useState } from 'react';
import { PROFILES, mapPlatformToProfile } from '../../components/PhysicalMedia';

/** Consoles without a box of their own borrow the most similar one. */
const SIMILAR_BOX: Record<string, string> = {
  'Virtual Boy': 'gb',
  'Nintendo DS': 'gba',
  'Nintendo 3DS': 'gba',
  'Master System': 'genesis',
  'Game Gear': 'gb',
  'Sega CD': 'saturn',
  'Sega 32X': 'genesis',
  'SG-1000': 'genesis',
  'PC Engine': 'gb',
  'Neo Geo Pocket': 'gb',
  'Neo Geo CD': 'saturn',
  'Atari 2600': 'nes',
  'Atari 5200': 'nes',
  'Atari 7800': 'nes',
  'Atari Lynx': 'gba',
  'Atari Jaguar': 'snes',
  WonderSwan: 'gb',
  '3DO': 'saturn',
  ColecoVision: 'nes',
  Intellivision: 'nes',
  Vectrex: 'nes',
  ScummVM: 'dos',
  'Commodore 64': 'amiga',
  MSX: 'dos',
};

interface Props {
  console: string;
  shortName: string;
  title: string;
  cover?: string;
}

/**
 * 3D box with its cartridge or disc. It is purely visual: the card's own button handles
 * clicks and focus. Nothing is drawn or downloaded until the card is about to be seen.
 */
export function StationMedia({ console: consoleName, shortName, title, cover }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const platform = SIMILAR_BOX[consoleName] ?? mapPlatformToProfile(consoleName);
  const profile = PROFILES[platform];

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: '400px' }
    );
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [visible]);

  // `inert` keeps the custom element, which is a button on its own, out of the tab order.
  useEffect(() => wrapRef.current?.setAttribute('inert', ''), []);

  return (
    <div className="card-media-3d-wrap" ref={wrapRef}>
      <div className="card-media-badge"><span>{shortName}</span></div>
      {visible && (
        // @ts-expect-error Custom element
        <physical-media
          platform={platform}
          short={shortName}
          cover={cover ?? ''}
          media=""
          label={profile.kind === 'cart' ? cover ?? '' : ''}
          title={title}
        />
      )}
    </div>
  );
}
