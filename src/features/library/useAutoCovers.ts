import { useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { GameItem } from '../../types';

const coverOf = (game: GameItem) => game.boxArtUrl || `/games/${game.id}/cover.png`;
const keyOf = (game: GameItem) => `${game.id}|${coverOf(game)}`;

const loads = (url: string) =>
  new Promise<boolean>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });

/**
 * Finds a cover for every port that has none or whose image no longer loads. Covers chosen
 * by the user are left alone while they work, and nothing found here is saved over them.
 */
export function useAutoCovers(
  games: GameItem[],
  setGames: Dispatch<SetStateAction<GameItem[]>>,
  enabled: boolean,
  githubToken: string | null
) {
  const checked = useRef(new Set<string>());
  const replacements = useRef(new Map<string, string>());

  useEffect(() => {
    if (!enabled || !games.length) return;
    let active = true;

    // Scans return the original addresses again, so earlier findings are applied each time.
    const apply = () => {
      const pending = games.some((game) => replacements.current.has(keyOf(game)));
      if (!active || !pending) return;
      setGames((current) =>
        current.map((game) => {
          const cover = replacements.current.get(keyOf(game));
          return cover ? { ...game, boxArtUrl: cover } : game;
        })
      );
    };
    apply();

    const fresh = games.filter((game) => !checked.current.has(keyOf(game)));
    fresh.forEach((game) => checked.current.add(keyOf(game)));
    if (!fresh.length) return;

    void (async () => {
      const results = await Promise.all(fresh.map((game) => loads(coverOf(game))));
      const broken = fresh.filter((_, index) => !results[index]);
      if (!broken.length) return;
      try {
        const found = await invoke<Record<string, string>>('find_port_covers', {
          ports: broken.map((game) => ({
            id: game.id,
            title: game.title,
            originalPlatform: game.originalPlatform || '',
            isUnknown: game.status === 'UNKNOWN',
          })),
          authToken: githubToken,
        });
        for (const game of broken) {
          const cover = found[game.id];
          if (cover && cover !== game.boxArtUrl) replacements.current.set(keyOf(game), cover);
        }
        setGames((current) =>
          current.map((game) => {
            const cover = replacements.current.get(keyOf(game));
            return cover ? { ...game, boxArtUrl: cover } : game;
          })
        );
      } catch (error) {
        console.warn('No se pudieron buscar carátulas:', error);
      }
    })();

    return () => {
      active = false;
    };
  }, [games, setGames, enabled, githubToken]);
}
