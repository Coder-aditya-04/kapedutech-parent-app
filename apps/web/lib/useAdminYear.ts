"use client";
import { useSyncExternalStore } from "react";

// The academic year picked in the admin portal ("" = all years). Kept in
// localStorage so it stays across pages and visits.
const KEY = "admin_year";
const EVENT = "admin-year";

function subscribe(on: () => void) {
  window.addEventListener(EVENT, on);
  window.addEventListener("storage", on);
  return () => { window.removeEventListener(EVENT, on); window.removeEventListener("storage", on); };
}

export function useAdminYear(): [string, (y: string) => void] {
  const year = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) ?? "", () => "");
  function pick(y: string) {
    localStorage.setItem(KEY, y);
    window.dispatchEvent(new Event(EVENT));
  }
  return [year, pick];
}
