import { desc } from "drizzle-orm";
import { getDb } from "../../../../db";
import { wishes } from "../../../../db/schema";
import { getOwnerAccessState } from "../../../../lib/owner-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = await getOwnerAccessState();
  if (access.status === "unconfigured") {
    return Response.json({ error: "尚未配置 ADMIN_PASSWORD 环境变量。" }, { status: 503 });
  }
  if (access.status !== "owner") {
    return Response.json({ error: "请先登录管理后台。" }, { status: 401 });
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  try {
    const db = getDb();
    const allRows = await db
      .select()
      .from(wishes)
      .orderBy(desc(wishes.createdAt));

    const filtered = q
      ? allRows.filter(
          (row) =>
            row.content.toLowerCase().includes(q) ||
            row.id.toLowerCase().includes(q),
        )
      : allRows;

    return Response.json({
      total: allRows.length,
      wishes: filtered,
    });
  } catch {
    return Response.json(
      { error: "读取愿望列表失败，请确认 D1 迁移已执行。" },
      { status: 500 },
    );
  }
}
