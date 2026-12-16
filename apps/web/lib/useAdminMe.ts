"use client";
import { useEffect, useState } from "react";
import type { AdminRole } from "@/lib/admin-roles";

export type AdminMe = { id: string; name: string; username: string; role: AdminRole };

let cached: Promise<AdminMe | null> | null = null;

/** The signed-in admin (name + role), or null while loading / signed out. */
export function useAdminMe(): AdminMe | null {
  const [me, setMe] = useState<AdminMe | null>(null);
  useEffect(() => {
    cached ??= fetch("/api/admin/me")
      .then(r => (r.ok ? (r.json() as Promise<AdminMe>) : null))
      .catch(() => null);
    let live = true;
    void cached.then(v => { if (live) setMe(v); if (!v) cached = null; });
    return () => { live = false; };
  }, []);
  return me;
}

/** Forget the cached user, e.g. after signing out. */
export function resetAdminMe() { cached = null; }
