"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { useAdminMe, resetAdminMe } from "@/lib/useAdminMe";
import { canOpenPage, ROLE_LABEL } from "@/lib/admin-roles";
import { Icon, useCountUp, type IconName } from "./ui";
import YearPicker from "./YearPicker";
import "./admin-theme.css";

// Admin shell in the ERP's look: a floating glass rail with coloured icon
// tiles and a stretchy active pill, a soft colour wash behind the page,
// Daylight glass (light) and Midnight (dark) themes, and a short blur-in
// when the page changes.

type Tone = "sage" | "blue" | "butter" | "lilac" | "coral" | "teal" | "pink";
type NavItem = { href: string; label: string; icon: IconName; tone: Tone };

const NAV: NavItem[] = [
  { href: "/admin/dashboard",  label: "Dashboard",  icon: "grid",     tone: "sage" },
  { href: "/admin/students",   label: "Students",   icon: "users",    tone: "blue" },
  { href: "/admin/attendance", label: "Attendance", icon: "calendar", tone: "teal" },
  { href: "/admin/batches",    label: "Batches",    icon: "folder",   tone: "butter" },
  { href: "/admin/results",    label: "Results",    icon: "bars",     tone: "lilac" },
  { href: "/admin/results/maker", label: "Result maker", icon: "trophy", tone: "teal" },
  { href: "/admin/analytics",  label: "Analytics",  icon: "pulse",    tone: "coral" },
  { href: "/admin/qr-codes",   label: "QR codes",   icon: "qr",       tone: "pink" },
  { href: "/admin/settings",   label: "Settings",   icon: "gear",     tone: "sage" },
];

// Owner logins only: staff logins, and who signed in / what they changed.
const OWNER_NAV: NavItem[] = [
  { href: "/admin/users",    label: "Users",         icon: "lock",  tone: "blue" },
  { href: "/admin/activity", label: "Login history", icon: "clock", tone: "butter" },
];

/** The item whose href is the longest match (so Result maker wins over Results). */
function activeIndex(items: NavItem[], pathname: string): number {
  let best = -1;
  items.forEach((n, i) => {
    if (pathname.startsWith(n.href) && (best < 0 || n.href.length > items[best]!.href.length)) best = i;
  });
  return best;
}

/** Sidebar nav with one pill that stretches between items (lead edge fast, trail edge slow). */
function RailNav({ items, pathname }: { items: NavItem[]; pathname: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const prevTop = useRef<number | null>(null);
  const [pill, setPill] = useState<{ top: number; bottom: number; dir: "down" | "up" | "none" } | null>(null);
  const activeIdx = activeIndex(items, pathname);

  useLayoutEffect(() => {
    const box = wrap.current;
    if (!box) return;
    const measure = () => {
      const el = box.querySelector<HTMLElement>(`[data-nav-idx="${activeIdx}"]`);
      if (!el) { setPill(null); prevTop.current = null; return; }
      const c = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const top = r.top - c.top;
      const bottom = c.bottom - r.bottom;
      const dir = prevTop.current == null ? "none" : top > prevTop.current ? "down" : top < prevTop.current ? "up" : "none";
      prevTop.current = top;
      setPill({ top, bottom, dir });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [activeIdx, items.length]);

  const fast = "360ms cubic-bezier(.22,1,.36,1)";
  const slow = "560ms cubic-bezier(.65,0,.35,1)";
  const transition = pill?.dir === "down" ? `bottom ${fast}, top ${slow}` : pill?.dir === "up" ? `top ${fast}, bottom ${slow}` : "none";

  return (
    <div ref={wrap} className="kap-nav">
      {pill && <span className="kap-navpill" aria-hidden="true" style={{ top: pill.top, bottom: pill.bottom, transition }} />}
      {items.map((item, i) => {
        const active = i === activeIdx;
        return (
          <Link key={item.href} href={item.href} data-nav-idx={i} aria-current={active ? "page" : undefined} className={`kap-navlink${active ? " on" : ""}`}>
            <span className={`kap-navico kap-tone-${item.tone}`} aria-hidden="true"><Icon name={item.icon} size={15} /></span>
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

function TodayCard({ present, total }: { present: number; total: number }) {
  const pct = total > 0 ? Math.round((present / total) * 100) : 0;
  const n = useCountUp(present);
  return (
    <div className="kap-today">
      <div className="kap-today-k">Present today</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
        <span className="kap-today-n">{n}</span>
        <span className="kap-today-of">/ {total}</span>
        <span className="kap-today-pct">{pct}%</span>
      </div>
      <div className="kap-today-track"><span style={{ transform: `scaleX(${pct / 100})` }} /></div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [sideStats, setSideStats] = useState<{ present: number; total: number } | null>(null);
  const me = useAdminMe(pathname === "/admin" ? "signed-out" : "signed-in");
  // Only the pages this login's role may open (proxy.ts enforces the same rules).
  const nav = me
    ? [...NAV, ...OWNER_NAV].filter(n => canOpenPage(me.role, n.href))
    : NAV.filter(n => n.href !== "/admin/settings" && n.href !== "/admin/qr-codes" && n.href !== "/admin/results/maker");

  useEffect(() => {
    const saved = localStorage.getItem("admin_dark_mode") === "true";
    setDarkMode(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);

  // Access is enforced server-side by proxy.ts (signed session cookie).

  useEffect(() => { setSidebarOpen(false); }, [pathname]);

  useEffect(() => {
    if (pathname === "/admin") return;

    let id: ReturnType<typeof setInterval> | null = null;

    async function fetchSideStats() {
      try {
        const res = await fetch("/api/admin/stats/today");
        if (res.ok) setSideStats(await res.json());
      } catch {}
    }

    const start = () => { if (!id) id = setInterval(fetchSideStats, 60000); };
    const stop = () => { if (id) { clearInterval(id); id = null; } };
    const onVisibilityChange = () => {
      if (document.hidden) { stop(); return; }
      fetchSideStats();
      start();
    };

    fetchSideStats();
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { stop(); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [pathname]);

  // The theme switch grows as a circle from the button (View Transitions), like the ERP.
  function toggleDark(e?: React.MouseEvent) {
    const next = !darkMode;
    const apply = () => {
      setDarkMode(next);
      localStorage.setItem("admin_dark_mode", String(next));
      document.documentElement.classList.toggle("dark", next);
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce || !e) { apply(); return; }
    document.documentElement.style.setProperty("--vt-x", `${e.clientX}px`);
    document.documentElement.style.setProperty("--vt-y", `${e.clientY}px`);
    doc.startViewTransition(apply);
  }

  function handleLogout() {
    localStorage.removeItem("admin_auth");
    resetAdminMe();
    void fetch("/api/auth/admin/logout", { method: "POST" }).finally(() => router.replace("/admin"));
  }

  if (pathname === "/admin") return <>{children}</>;

  const activeLabel = nav[activeIndex(nav, pathname)]?.label ?? "Admin";

  return (
    <MotionConfig reducedMotion="user">
    <div className="kap-admin">
      <div className="kap-wash" aria-hidden="true" />

      {/* Mobile overlay */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="sidebar-overlay open"
            onClick={() => setSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside className={`admin-sidebar kap-rail${sidebarOpen ? " open" : ""}`}>
        <div className="kap-brand">
          <Image src="/kap_logo_blue.png" alt="KAP Edutech" width={120} height={40} className="kap-logo kap-logo-light" priority />
          <Image src="/kap_logo_blue_dark.png" alt="" aria-hidden="true" width={120} height={40} className="kap-logo kap-logo-dark" priority />
          <span className="kap-brand-sub">Admin</span>
        </div>

        <nav aria-label="Admin" style={{ flex: 1, padding: "6px 10px", overflowY: "auto" }}>
          <RailNav items={nav} pathname={pathname} />
        </nav>

        {/* Academic year (Dec-Nov, like the ERP) */}
        <div className="kap-year">
          <YearPicker />
        </div>

        {sideStats && <TodayCard present={sideStats.present} total={sideStats.total} />}

        <div className="kap-railfoot">
          <div className="kap-me">
            <span className="kap-navico kap-tone-sage" aria-hidden="true"><Icon name="user" size={14} /></span>
            <div style={{ minWidth: 0 }}>
              <div className="kap-me-name">{me?.name ?? "Admin"}</div>
              <div className="kap-me-role">{me ? ROLE_LABEL[me.role] : ""}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="kap-railbtn" onClick={e => toggleDark(e)} aria-label={darkMode ? "Light mode" : "Dark mode"}>
              <Icon name={darkMode ? "sun" : "moon"} size={14} />
              {darkMode ? "Light" : "Dark"}
            </button>
            <button className="kap-railbtn" onClick={handleLogout}>
              <Icon name="logout" size={14} />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="admin-main">
        {/* Mobile topbar */}
        <div className="admin-topbar">
          <button className="kap-iconbtn" onClick={() => setSidebarOpen(o => !o)} aria-label="Menu">
            <Icon name={sidebarOpen ? "x" : "menu"} size={20} />
          </button>
          <span style={{ fontSize: 15, fontWeight: 800, color: "var(--admin-text)", letterSpacing: "-0.2px" }}>{activeLabel}</span>
          <button className="kap-iconbtn" onClick={e => toggleDark(e)} aria-label={darkMode ? "Light mode" : "Dark mode"}>
            <Icon name={darkMode ? "sun" : "moon"} size={18} />
          </button>
        </div>

        {/* Blur-in on page change. A CSS animation with fill "backwards", so no
            transform or filter is left behind to trap the pages' fixed popups. */}
        <div key={pathname} className="kap-page">
          {children}
        </div>
      </main>
    </div>
    </MotionConfig>
  );
}
