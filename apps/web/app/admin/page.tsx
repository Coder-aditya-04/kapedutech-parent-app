"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { resetAdminMe } from "@/lib/useAdminMe";
import Image from "next/image";
import "./admin-theme.css";

export default function AdminLoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    // The server session cookie is the real gate (see middleware.ts); a stale
    // localStorage flag from the old client-only login must not cause a loop.
    localStorage.removeItem("admin_auth");
  }, [router]);

  async function handleLogin(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        localStorage.setItem("admin_auth", "true");
        resetAdminMe();
        router.push("/admin/dashboard");
        return;
      }
      const data = await res.json().catch(() => ({})) as { message?: string };
      setError(data.message ?? "Wrong username or password.");
    } catch {
      setError("Could not reach the server. Please try again.");
    }
    setLoading(false);
  }

  return (
    <main className="kap-admin kap-login">
      {/* Soft pastel orbs drifting behind a frosted card (login only). */}
      <span className="kap-orb o1" aria-hidden="true" />
      <span className="kap-orb o2" aria-hidden="true" />
      <span className="kap-orb o3" aria-hidden="true" />
      <span className="kap-orb o4" aria-hidden="true" />

      <div className="kap-login-card kap-rise">
        <Image src="/kap_logo_blue.png" alt="KAP Edutech" width={140} height={46} className="kap-logo kap-logo-light" style={{ width: 140 }} priority />
          <Image src="/kap_logo_blue_dark.png" alt="" aria-hidden="true" width={140} height={46} className="kap-logo kap-logo-dark" style={{ width: 140 }} priority />
        <h1 className="kap-login-h">Welcome back 👋</h1>
        <p className="kap-login-sub">Sign in to the admin portal</p>

        <form onSubmit={handleLogin} className="kap-login-form">
          <label className="kap-field">
            <span>Username</span>
            <input
              type="text"
              placeholder="Your username"
              value={username}
              onChange={e => { setUsername(e.target.value); setError(""); }}
              required
              maxLength={30}
              autoFocus
              autoCapitalize="none"
              autoComplete="username"
            />
          </label>
          <label className="kap-field">
            <span>Password</span>
            <input
              type="password"
              placeholder="Your password"
              autoComplete="current-password"
              value={password}
              onChange={e => { setPassword(e.target.value); setError(""); }}
              required
              aria-invalid={!!error}
            />
          </label>
          {error && <div className="kap-login-err" role="alert">{error}</div>}
          <button type="submit" disabled={loading} className="kap-btn kap-btn-ink kap-login-go">
            {loading ? "Signing in..." : "Sign in"}
          </button>
          <p className="kap-login-note">Your own login. Every sign-in and change is recorded.</p>
        </form>
      </div>
    </main>
  );
}
