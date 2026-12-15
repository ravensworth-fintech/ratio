"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { APP_NAME } from "@/lib/config";
import { useSession } from "./AuthGate";

const TABS = [
  { href: "/pantry", label: "Pantry" },
  { href: "/recipes", label: "Recipes" },
  { href: "/calendar", label: "Calendar" },
  { href: "/tracking", label: "Tracking" },
  { href: "/suggestions", label: "Suggestions" },
  { href: "/settings", label: "Targets" },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const session = useSession();
  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-56 shrink-0 flex-col bg-ink p-5 text-white md:flex">
        <div className="mb-8 text-3xl font-black tracking-tight">{APP_NAME}</div>
        <nav className="flex flex-1 flex-col gap-1">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href}
              className={`rounded-md px-3 py-2 ${path.startsWith(t.href) ? "bg-white font-semibold text-ink" : "text-white/75 hover:bg-white/10"}`}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="text-xs text-white/60">
          <div className="truncate">{session.user.email}</div>
          <button className="mt-1 underline" onClick={() => getSupabase().auth.signOut()}>Sign out</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-5 pb-24 pt-6 md:px-10 md:pb-10">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 flex border-t border-line bg-card md:hidden">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href}
            className={`flex-1 py-3 text-center text-[11px] ${path.startsWith(t.href) ? "font-bold text-beet" : "text-muted"}`}>
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
