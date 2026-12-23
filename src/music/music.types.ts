export type Row = Record<string, unknown>;

// Common contract that every music source provider must implement
export interface MusicProvider {
  id: string;
  name: string;
  topMusic(): Promise<Row[]>;
}

export interface MusicProviderSummary {
  id: string;
  name: string;
}

export interface MusicError {
  provider: string;
  error: string;
}

// JSON payload returned by GET /api/music
export interface MusicResponse {
  items: Row[];
  providers: MusicProviderSummary[];
  errors: MusicError[];
}
