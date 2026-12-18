"use client";
import { useEffect, useState } from "react";
import type { AdminRole } from "@/lib/admin-roles";

export type AdminMe = { id: string; name: string; username: string; role: AdminRole };

let cached: Promise<AdminMe | null> | null = null;

/**
 * The signed-in admin (name + role), or null while loading / signed out.
 * `key` should change when the sign-in state may have changed (the admin
 * layout passes whether it is on the login page). The layout stays mounted
 * across sign-in, so without this the "not signed in" answer fetched on the
 * login page stuck until a full reload, hiding Users / Login history for
 * owners and showing "Admin · Staff".
 */
export function useAdminMe(key = ""): AdminMe | null {
  const [me, setMe] = useState<AdminMe | null>(null);
  useEffect(() => {
    cached ??= fetch("/api/admin/me", { cache: "no-store" })
      .then(r => (r.ok ? (r.json() as Promise<AdminMe>) : null))
      .catch(() => null);
    const mine = cached;
    let live = true;
    void mine.then(v => {
      if (live) setMe(v);
      if (!v && cached === mine) cached = null; // try again next time
    });
    return () => { live = false; };
  }, [key]);
  return me;
}

/** Forget the cached user, e.g. after signing in or out. */
export function resetAdminMe() { cached = null; }
