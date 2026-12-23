import { createClient } from 'redis';
import type { MusicResponse } from './music.types.ts';

const CACHE_KEY = 'music:top';
const CACHE_TTL_SECONDS = 60;

const redis = createClient({
  url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  socket: { reconnectStrategy: false },
});

redis.on('error', () => {});
redis.connect().catch(() => console.warn('Redis unavailable, cache disabled'));

export async function readCache(): Promise<MusicResponse | null> {
  if (!redis.isReady) return null;

  try {
    const value = await redis.get(CACHE_KEY);
    return value ? (JSON.parse(value) as MusicResponse) : null;
  } catch {
    return null;
  }
}

export async function writeCache(response: MusicResponse): Promise<void> {
  if (!redis.isReady) return;

  try {
    await redis.set(CACHE_KEY, JSON.stringify(response), { EX: CACHE_TTL_SECONDS });
  } catch {
    // Ignore cache write errors so the API still responds
  }
}
