import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { wishes } from "../../../../../db/schema";
import { getOwnerAccessState } from "../../../../../lib/owner-auth";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const access = await getOwnerAccessState();
  if (access.status === "unconfigured") {
    return Response.json({ error: "尚未配置 ADMIN_PASSWORD 环境变量。" }, { status: 503 });
  }
  if (access.status !== "owner") {
    return Response.json({ error: "请先登录管理后台。" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || id.length > 80) {
    return Response.json({ error: "无效的愿望 ID。" }, { status: 400 });
  }

  try {
    const db = getDb();
    const deleted = await db
      .delete(wishes)
      .where(eq(wishes.id, id))
      .returning({ id: wishes.id });

    if (deleted.length === 0) {
      return Response.json({ error: "未找到该愿望记录。" }, { status: 404 });
    }

    return Response.json({ ok: true, id });
  } catch {
    return Response.json({ error: "删除失败，请稍后重试。" }, { status: 500 });
  }
}
