import {
  buildAdminSessionCookie,
  verifyAdminPassword,
} from "../../../../lib/owner-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求格式错误。" }, { status: 400 });
  }

  const password =
    typeof payload === "object" &&
    payload !== null &&
    "password" in payload &&
    typeof (payload as { password?: unknown }).password === "string"
      ? (payload as { password: string }).password.trim()
      : "";

  if (!password) {
    return Response.json({ error: "请输入后台密码。" }, { status: 400 });
  }

  const result = await verifyAdminPassword(password);
  if (!result.ok) {
    if (result.status === "unconfigured") {
      return Response.json(
        { error: "尚未配置 ADMIN_PASSWORD 环境变量。" },
        { status: 503 },
      );
    }
    return Response.json({ error: "密码不正确，请重试。" }, { status: 401 });
  }

  const isHttps = new URL(request.url).protocol === "https:";
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Set-Cookie": buildAdminSessionCookie(result.token, isHttps),
        "Cache-Control": "no-store",
      },
    },
  );
}
