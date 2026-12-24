// Which STARK panels (LM, Quick, Checkout) the signed-in person may open, from today's signed pass (server only).
import { cookies } from 'next/headers';
import { COOKIE, parsePanels, readToken } from '../auth-token';
import type { BusinessKey } from './businesses';

export async function myPanels(): Promise<BusinessKey[]> {
  const t = await readToken(cookies().get(COOKIE.dev)?.value, 'dev');
  if (!t) return [];
  return (t.p === undefined ? ['lm', 'quick'] : parsePanels(t.p)) as BusinessKey[];
}
