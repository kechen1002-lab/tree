import { desc } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { wishes } from "../../../../../db/schema";
import { getOwnerAccessState } from "../../../../../lib/owner-auth";
import { escapeCsvCell } from "../../../../../lib/wish-rules";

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
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(wishes)
      .orderBy(desc(wishes.createdAt));

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === "json") {
      return new Response(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            total: rows.length,
            wishes: rows,
          },
          null,
          2,
        ),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="christmas-wishes-${dateStamp}.json"`,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const header = ["id", "content", "char_length", "created_at"].join(",");
    const body = rows
      .map((row) =>
        [
          escapeCsvCell(row.id),
          escapeCsvCell(row.content),
          escapeCsvCell(row.charLength),
          escapeCsvCell(row.createdAt),
        ].join(","),
      )
      .join("\r\n");

    // UTF-8 BOM so Excel opens Chinese characters cleanly without mojibake
    const csv = `\uFEFF${header}\r\n${body}\r\n`;

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="christmas-wishes-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "导出失败，请稍后重试。" }, { status: 500 });
  }
}
