// Tells the page whether this deployment has its own key (then visitors need the access code).
import { serverKeyEnabled } from '@/lib/serverKey.ts';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ serverKey: serverKeyEnabled() });
}
