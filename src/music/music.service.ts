import type {
  MusicError,
  MusicProvider,
  MusicProviderSummary,
  MusicResponse,
  Row,
} from './music.types.ts';
import { readCache, writeCache } from './music.cache.ts';

// Aggregates track lists and errors across all injected MusicProvider instances
export class MusicService {
  private readonly providers: MusicProvider[];

  // Receive MusicProvider[] via constructor injection so new sources can be added without editing this service
  constructor(providers: MusicProvider[]) {
    this.providers = providers;
  }

  getProviders(): MusicProviderSummary[] {
    return this.providers.map(({ id, name }) => ({ id, name }));
  }

  async getTopMusic(): Promise<MusicResponse> {
    const cached = await readCache();
    if (cached) return cached;

    // Query all providers in parallel and tag each row with its source and rank
    const results = await Promise.allSettled(
      this.providers.map(async (provider) => {
        // Call topMusic() polymorphically — each provider fetches and normalizes its own API format
        const rows = await provider.topMusic();
        return rows.map((row, index) => ({
          ...row,
          provider: provider.id,
          providerName: provider.name,
          rank: index + 1,
        }));
      })
    );

    const items: Row[] = [];
    const errors: MusicError[] = [];

    // Separate fulfilled tracks from failed providers so one error does not break the rest
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        items.push(...result.value);
      } else {
        errors.push({
          provider: this.providers[index].name,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    });

    const response: MusicResponse = {
      items,
      providers: this.getProviders(),
      errors,
    };

    if (errors.length === 0) await writeCache(response);

    return response;
  }
}
