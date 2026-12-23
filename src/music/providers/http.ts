// Fetches JSON from a URL with a 10s timeout and throws on non-2xx responses
export async function getJson(url: string): Promise<any> {
  // Abort after 10s so a slow upstream API cannot hang /api/music indefinitely
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`upstream answered ${res.status}`);
  return res.json();
}
