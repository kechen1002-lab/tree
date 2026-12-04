import { desc } from "drizzle-orm";
import { getDb } from "../../../db";
import { wishes } from "../../../db/schema";
import { validateWish } from "../../../lib/wish-rules";

export const dynamic = "force-dynamic";

const DEFAULT_PUBLIC_LIMIT = 40;
const MAX_PUBLIC_LIMIT = 80;

function formatDbError(error: unknown) {
  const message = error instanceof Error ? error.message : "服务器保存失败，请稍后重试。";
  if (message.includes("no such table") || message.includes("wishes")) {
    return "数据库尚未初始化，请先应用 D1 迁移后重试。";
  }
  return "保存愿望时遇到临时错误，你的输入已保留，请重试。";
}

function parseLimit(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_PUBLIC_LIMIT;
  return Math.min(parsed, MAX_PUBLIC_LIMIT);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const limit = parseLimit(url.searchParams.get("limit"));

  try {
    const db = getDb();
    const rows = await db
      .select({
        id: wishes.id,
        content: wishes.content,
        createdAt: wishes.createdAt,
      })
      .from(wishes)
      .orderBy(desc(wishes.createdAt))
      .limit(limit);

    return Response.json(
      { wishes: rows },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return Response.json(
      { wishes: [], error: formatDbError(error) },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      { error: "请求格式错误，请重新提交。" },
      { status: 400 },
    );
  }

  const rawContent =
    typeof payload === "object" && payload !== null && "content" in payload
      ? (payload as { content?: unknown }).content
      : undefined;

  const validated = validateWish(rawContent);
  if (!validated.ok) {
    return Response.json(
      { error: validated.error, code: validated.code },
      { status: 400 },
    );
  }

  try {
    const db = getDb();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    await db.insert(wishes).values({
      id,
      content: validated.content,
      charLength: validated.charLength,
      createdAt,
    });

    return Response.json(
      {
        id,
        content: validated.content,
        charLength: validated.charLength,
        createdAt,
      },
      { status: 201 },
    );
  } catch (error) {
    return Response.json(
      { error: formatDbError(error) },
      { status: 500 },
    );
  }
}
