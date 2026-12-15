"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ClipboardCheck,
  FileImage,
  LogOut,
  Mic,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { clearAuthSession } from "@/lib/api";
import { User } from "@/types/sadaform";

interface NavbarProps {
  user: User | null;
}

export function Navbar({ user }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const isGuest = Boolean(user?.email?.endsWith("@guest.sadaform.pk"));
  const role = user?.role || "APPLICANT";

  function handleLogout() {
    clearAuthSession();
    router.push("/");
  }

  const navLinks = [
    {
      href: "/applicant",
      label: "Voice Form Wizard",
      icon: Mic,
      visible: role === "APPLICANT" || role === "ADMIN",
    },
    {
      href: "/document-studio",
      label: "Document Picture Studio",
      icon: FileImage,
      visible: role === "APPLICANT" || role === "ADMIN",
    },
    {
      href: "/officer",
      label: "Officer Review",
      icon: ClipboardCheck,
      visible: role === "OFFICER" || role === "ADMIN",
    },
    {
      href: "/admin",
      label: "System Admin",
      icon: Settings,
      visible: role === "ADMIN",
    },
  ].filter((item) => item.visible);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 text-white backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        {/* Brand Identity */}
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 shadow-inner">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold tracking-tight text-white">
                SadaForm
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                GOV-AI v2.0
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Urdu Voice &amp; Document Vision Governance Suite
            </p>
          </div>
        </Link>

        {/* Workspace Navigation Pills */}
        <nav className="flex flex-wrap items-center gap-1.5">
          {navLinks.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "text-slate-300 hover:bg-slate-900 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Active Session / Role Badge */}
        {user && (
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-xs font-bold text-white">{user.full_name}</p>
              <div className="flex items-center justify-end gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    role === "ADMIN"
                      ? "bg-amber-500/20 text-amber-300"
                      : role === "OFFICER"
                      ? "bg-sky-500/20 text-sky-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  {isGuest ? "GUEST CITIZEN" : role}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title={isGuest ? "Exit Guest Mode / Sign In" : "Sign Out"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isGuest ? "Sign In" : "Logout"}
              </span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
