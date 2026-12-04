import { buildAdminLogoutCookie } from "../../../../lib/owner-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const isHttps = new URL(request.url).protocol === "https:";
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Set-Cookie": buildAdminLogoutCookie(isHttps),
        "Cache-Control": "no-store",
      },
    },
  );
}
