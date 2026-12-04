import {
  AdminLoginCard,
  AdminWishesPanel,
} from "../../components/admin-wishes-panel";
import { getOwnerAccessState } from "../../lib/owner-auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const access = await getOwnerAccessState();

  if (access.status === "unconfigured") {
    return (
      <main
        style={{
          minHeight: "100svh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
        }}
      >
        <div className="glass-card" style={{ maxWidth: "460px", width: "100%" }}>
          <p className="eyebrow" style={{ marginBottom: 0 }}>
            ADMIN SETUP REQUIRED
          </p>
          <h1 className="display-title" style={{ fontSize: "1.8rem", marginBottom: "4px" }}>
            尚未配置后台密码
          </h1>
          <p className="lead-copy">
            请在 Cloudflare Workers 的环境变量 / Secrets（或本地{" "}
            <code>.dev.vars</code>）中设置 <code>ADMIN_PASSWORD</code> 后刷新此页，即可登录管理、导出或删除公开心愿。
          </p>
          <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
            <a href="/" className="secondary-btn" style={{ flex: 1, textDecoration: "none" }}>
              返回圣诞树
            </a>
          </div>
        </div>
      </main>
    );
  }

  if (access.status === "unauthenticated") {
    return (
      <main>
        <AdminLoginCard />
      </main>
    );
  }

  return (
    <main>
      <AdminWishesPanel />
    </main>
  );
}
