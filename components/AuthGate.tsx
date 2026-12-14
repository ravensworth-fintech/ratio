"use client";
import { createContext, FormEvent, ReactNode, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";

const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext) as Session;

export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const configured = supabaseConfigured();

  useEffect(() => {
    if (!configured) { setReady(true); return; }
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [configured]);

  if (!ready) return <div className="p-10 text-muted">Loading…</div>;
  if (!configured) {
    return (
      <Center>
        <h1 className="text-xl font-semibold">Connect {APP_NAME} to Supabase</h1>
        <p className="mt-2 text-muted">
          Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY as environment variables
          (in Vercel, or in .env.local when running locally), then reload.
        </p>
      </Center>
    );
  }
  if (!session) return <SignIn />;
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

function Center({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <div className="rounded-lg border border-line bg-card p-6">{children}</div>
    </main>
  );
}

function SignIn() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg("");
    const sb = getSupabase();
    if (mode === "in") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) setMsg(error.message);
    } else {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) setMsg(error.message);
      else if (!data.session) setMsg("Account created. Check your email to confirm it, then sign in.");
    }
    setBusy(false);
  }

  return (
    <Center>
      <div className="text-4xl font-black tracking-tight">{APP_NAME}</div>
      <p className="mb-5 text-muted">{APP_TAGLINE}</p>
      <form onSubmit={submit} className="space-y-3">
        <input className="w-full rounded-md border border-line px-3 py-2" type="email" required
          placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="w-full rounded-md border border-line px-3 py-2" type="password" required minLength={6}
          placeholder="Password (6+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button disabled={busy} className="w-full rounded-md bg-ink py-2 font-semibold text-white disabled:opacity-60">
          {mode === "in" ? "Sign in" : "Create account"}
        </button>
      </form>
      {msg && <p className="mt-3 text-sm text-beet">{msg}</p>}
      <button className="mt-4 text-sm text-muted underline" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(""); }}>
        {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
      </button>
    </Center>
  );
}
