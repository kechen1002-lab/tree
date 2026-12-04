"use client";

import { useCallback, useEffect, useState } from "react";
import type { WishRecord } from "../db/schema";

export function AdminWishesPanel() {
  const [wishes, setWishes] = useState<WishRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.reload();
    }
  };

  const loadWishes = useCallback(async (search = "") => {
    setLoading(true);
    setError(null);
    try {
      const qs = search ? `?q=${encodeURIComponent(search)}` : "";
      const res = await fetch(`/api/admin/wishes${qs}`, { cache: "no-store" });
      const data = (await res.json()) as {
        wishes?: WishRecord[];
        total?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "加载愿望列表失败。");
        return;
      }
      setWishes(data.wishes ?? []);
      setTotal(data.total ?? 0);
    } catch {
      setError("网络请求失败，请刷新重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWishes("");
  }, [loadWishes]);

  const handleDelete = async (id: string) => {
    if (!window.confirm("确定要永久删除这条愿望记录吗？删除后无法恢复。")) {
      return;
    }
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/wishes/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "删除失败。");
        return;
      }
      setWishes((prev) => prev.filter((item) => item.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch {
      setError("删除请求失败，请稍后重试。");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      style={{
        maxWidth: "920px",
        margin: "0 auto",
        padding: "36px 20px 64px",
        display: "flex",
        flexDirection: "column",
        gap: "20px",
      }}
    >
      <header
        className="glass-card"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "16px",
        }}
      >
        <div>
          <p className="eyebrow" style={{ marginBottom: "6px" }}>
            ADMIN CONSOLE · PUBLIC WISHES
          </p>
          <h1
            className="display-title"
            style={{ fontSize: "1.9rem", marginBottom: "4px" }}
          >
            圣诞愿望管理后台
          </h1>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            共 {total} 条已保存心愿（实时同步展示于心愿纷飞星河）
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <a href="/" className="secondary-btn" style={{ textDecoration: "none" }}>
            返回圣诞树
          </a>
          <a
            href="/api/admin/wishes/export?format=csv"
            className="secondary-btn"
            style={{ textDecoration: "none" }}
          >
            导出 CSV
          </a>
          <a
            href="/api/admin/wishes/export?format=json"
            className="secondary-btn"
            style={{ textDecoration: "none" }}
          >
            导出 JSON
          </a>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            className="pill-btn"
            style={{ height: "40px" }}
          >
            {loggingOut ? "退出中…" : "退出登录"}
          </button>
        </div>
      </header>

      <div
        className="glass-card"
        style={{ flexDirection: "row", alignItems: "center", gap: "10px" }}
      >
        <input
          type="search"
          className="wish-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void loadWishes(query);
          }}
          placeholder="按愿望正文或 ID 搜索…"
          aria-label="搜索愿望"
        />
        <button
          type="button"
          className="cta-btn"
          style={{ flexShrink: 0 }}
          onClick={() => void loadWishes(query)}
        >
          搜索
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: "12px 14px",
            borderRadius: "12px",
            background: "rgba(239, 68, 68, 0.14)",
            border: "1px solid rgba(239, 68, 68, 0.32)",
            color: "#fca5a5",
            fontSize: "0.86rem",
          }}
        >
          {error}
        </div>
      )}

      <div className="glass-card" style={{ padding: "8px 0" }}>
        {loading ? (
          <p style={{ padding: "24px", textAlign: "center", color: "var(--text-muted)" }}>
            正在加载愿望记录…
          </p>
        ) : wishes.length === 0 ? (
          <p style={{ padding: "28px", textAlign: "center", color: "var(--text-muted)" }}>
            暂无匹配的愿望记录。
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: "0.88rem",
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--border-subtle)",
                    color: "var(--text-muted)",
                    textAlign: "left",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.72rem",
                  }}
                >
                  <th style={{ padding: "12px 16px" }}>愿望正文</th>
                  <th style={{ padding: "12px 12px" }}>字数</th>
                  <th style={{ padding: "12px 12px" }}>提交时间 (UTC)</th>
                  <th style={{ padding: "12px 12px" }}>ID</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {wishes.map((item) => (
                  <tr
                    key={item.id}
                    style={{ borderBottom: "1px solid rgba(214, 184, 118, 0.08)" }}
                  >
                    <td
                      style={{
                        padding: "13px 16px",
                        color: "var(--text-primary)",
                        maxWidth: "380px",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {item.content}
                    </td>
                    <td
                      style={{
                        padding: "13px 12px",
                        fontFamily: "var(--font-mono)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {item.charLength}
                    </td>
                    <td
                      style={{
                        padding: "13px 12px",
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.78rem",
                        color: "var(--text-secondary)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.createdAt.replace("T", " ").slice(0, 19)}
                    </td>
                    <td
                      style={{
                        padding: "13px 12px",
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.74rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      {item.id.slice(0, 8)}
                    </td>
                    <td style={{ padding: "13px 16px", textAlign: "right" }}>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
                        style={{
                          border: "1px solid rgba(248, 113, 113, 0.35)",
                          background: "rgba(248, 113, 113, 0.1)",
                          color: "#fca5a5",
                          borderRadius: "8px",
                          padding: "5px 10px",
                          fontSize: "0.76rem",
                          whiteSpace: "nowrap",
                          cursor: "pointer",
                        }}
                      >
                        {deletingId === item.id ? "删除中…" : "删除"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminLoginCard() {
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "登录失败，请重试。");
        return;
      }
      window.location.reload();
    } catch {
      setError("网络请求失败，请重试。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100svh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <form
        onSubmit={(e) => void handleLogin(e)}
        className="glass-card"
        style={{ maxWidth: "440px", width: "100%" }}
      >
        <p className="eyebrow" style={{ marginBottom: 0 }}>
          ADMIN ONLY · PASSWORD REQUIRED
        </p>
        <h1 className="display-title" style={{ fontSize: "1.85rem", marginBottom: "4px" }}>
          愿望后台登录
        </h1>
        <p className="lead-copy">
          请输入 <code>ADMIN_PASSWORD</code> 密码登录管理后台，查看、导出或删除公开展示的愿望。
        </p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="输入管理员密码"
          autoComplete="current-password"
          className="wish-input"
          required
        />
        {error && (
          <p style={{ margin: 0, fontSize: "0.84rem", color: "#fca5a5" }}>{error}</p>
        )}
        <div style={{ display: "flex", gap: "10px", marginTop: "6px" }}>
          <button
            type="submit"
            className="cta-btn"
            style={{ flex: 1 }}
            disabled={submitting}
          >
            {submitting ? "验证中…" : "登录后台"}
          </button>
          <a href="/" className="secondary-btn" style={{ textDecoration: "none" }}>
            返回首页
          </a>
        </div>
      </form>
    </div>
  );
}
