"use client";
import { sadaApi, saveAuthSession } from "@/lib/api";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  FileImage,
  Lock,
  Mic,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from "lucide-react";

import { User } from "@/types/sadaform";

export default function HomePage() {
  const router = useRouter();
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signin");

  // Sign-In / Sign-Up Form State (intentionally blank — no exposed credentials)
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loadingAuth, setLoadingAuth] = useState(false);
  const [loadingGuestTarget, setLoadingGuestTarget] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  function routeByRole(user: User, preferredCitizenPath = "/applicant") {
    if (user.role === "ADMIN") {
      router.push("/admin");
    } else if (user.role === "OFFICER") {
      router.push("/officer");
    } else {
      router.push(preferredCitizenPath);
    }
  }

  async function handleGuestAccess(
    targetPath: "/applicant" | "/document-studio",
  ) {
    setError(null);
    setLoadingGuestTarget(targetPath);
    try {
      const res = await sadaApi.continueAsGuest();
      routeByRole(res.user, targetPath);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start guest session. Ensure backend is running on port 8000.",
      );
    } finally {
      setLoadingGuestTarget(null);
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoadingAuth(true);

    try {
      if (authTab === "signin") {
        const res = await sadaApi.login(email.trim(), password);
        saveAuthSession(res);
        routeByRole(res.user, "/applicant");
      } else {
        const res = await sadaApi.registerUser(
          fullName.trim(),
          email.trim(),
          password,
          "APPLICANT",
        );
        saveAuthSession(res);
        routeByRole(res.user, "/applicant");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoadingAuth(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Governance Header */}
      <header className="border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight">
                  SadaForm
                </span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                  GOV-AI v2.0
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Urdu Voice &amp; Document Vision Governance Suite
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-950/60 px-3 py-1 text-xs font-medium text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            FastAPI + Whisper Ready
          </div>
        </div>
      </header>

      {/* Main Two-Option Workspace Entry */}
      <main className="mx-auto grid max-w-7xl gap-8 px-4 py-12 lg:grid-cols-12 lg:items-start">
        {/* Left 7 Cols: Overview + Option 1 (Use Without Sign-In) */}
        <div className="space-y-6 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-800">
            <Mic className="h-3.5 w-3.5 text-emerald-600" />
            Deterministic Urdu Voice Governance
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
              Voice-Guided Administrative Form Filing with Audit Integrity
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
              SadaForm guides citizens through official English forms and
              scanned paper documents using localized Urdu audio prompts, speech
              recognition, deterministic validation, and verifiable English PDF
              output.
            </p>
          </div>

          {/* OPTION 1: Use Without Sign-In */}
          <div className="rounded-2xl border-2 border-emerald-600/30 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Option 1 • Instant Citizen Access
              </span>
              <span
                className="text-xs font-semibold text-emerald-800"
                dir="rtl"
              >
                بغیر سائن ان کے فوری استعمال کریں
              </span>
            </div>

            <h2 className="mt-3 text-lg font-bold text-slate-900">
              Continue Without Sign-In (Guest Mode)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Fill digital government forms or upload a photo of any paper form
              using Urdu voice prompts right away—no email or password required.
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={loadingGuestTarget !== null}
                onClick={() => handleGuestAccess("/applicant")}
                className="flex items-center justify-between rounded-xl bg-emerald-600 px-4 py-3.5 text-left text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Mic className="h-4 w-4" />
                    {loadingGuestTarget === "/applicant"
                      ? "Starting Session..."
                      : "Voice Form Wizard"}
                  </div>
                  <p className="mt-0.5 text-[11px] text-emerald-100">
                    Guided Urdu voice form filling
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                disabled={loadingGuestTarget !== null}
                onClick={() => handleGuestAccess("/document-studio")}
                className="flex items-center justify-between rounded-xl border border-slate-300 bg-slate-900 px-4 py-3.5 text-left text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <FileImage className="h-4 w-4 text-emerald-400" />
                    {loadingGuestTarget === "/document-studio"
                      ? "Opening Studio..."
                      : "Document Picture Studio"}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    Upload &amp; voice-fill paper forms
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>

            <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              Note: Guest sessions operate strictly with{" "}
              <strong>Citizen (Applicant)</strong> permissions. Officer Review
              and System Administration portals are restricted to authorized
              credentialed staff.
            </p>
          </div>
        </div>

        {/* Right 5 Cols: Option 2 (Sign In / Citizen Registration) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-700">
              Option 2 • Registered &amp; Staff Portal
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-700" />
            <h2 className="text-lg font-bold text-slate-900">
              {authTab === "signin"
                ? "Sign In to Workspace"
                : "Create Citizen Account"}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {authTab === "signin"
              ? "Sign in to view your saved submissions, or enter authorized Officer / Admin credentials."
              : "Register a Citizen (Applicant) account to save and track your form history."}
          </p>

          {/* Mode Switcher */}
          <div className="mt-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthTab("signin");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md py-2 transition ${
                authTab === "signin"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab("signup");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md py-2 transition ${
                authTab === "signup"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Citizen Sign Up
            </button>
          </div>

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-4 space-y-4">
            {authTab === "signup" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Institutional / Citizen Email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Password
              </label>
              <input
                type="password"
                required
                autoComplete={
                  authTab === "signin" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loadingAuth}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              {loadingAuth
                ? "Verifying Credentials..."
                : authTab === "signin"
                  ? "Sign In to Workspace"
                  : "Create Citizen Account"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
