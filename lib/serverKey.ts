// A deployment may hold its own Monid key, but only behind an access code of 12+ characters.
export function serverKeyEnabled(): boolean {
  const key = process.env.MONID_API_KEY;
  const code = process.env.ACCESS_CODE;
  if (!key) return false;
  if (!code || code.length < 12) {
    console.warn('[config] MONID_API_KEY is set but ACCESS_CODE is missing or under 12 characters, so the server key is switched off.');
    return false;
  }
  return true;
}
