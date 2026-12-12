// Tells the page whether this deployment has its own key (then visitors need the access code).
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ serverKey: Boolean(process.env.MONID_API_KEY && process.env.ACCESS_CODE) });
}
