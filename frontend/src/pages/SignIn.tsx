import { useRef, useState } from "react";
import { api } from "../api/client";
import { Logo } from "../components/Brand";

/** The closed company file on the reception desk: it opens only for invited founders. */
function ClosedFile() {
  return (
    <div className="cover relative mt-7 flex min-h-[440px] flex-col p-6 pl-14 sm:min-h-[500px] sm:p-9 sm:pl-20">
      <p><Logo size={30} tone="inherit" /></p>
      <div className="relative my-auto mr-3 rounded-[2px] bg-sheet p-5 text-ink sm:p-7">
        <p className="text-27 font-semibold leading-[1.1] tracking-tight sm:text-36">Company files</p>
        <dl className="mt-4 border-t border-rule">
          {[["Kept by", "OneFold"], ["Open to", "Invited founders"], ["Inside", "Plans, registrations, pitch kit"]].map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-3 border-b border-rule py-2">
              <dt className="w-20 shrink-0 text-13 text-soft">{label}</dt>
              <dd className="font-doc text-17 leading-snug">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="signin-stamp" aria-hidden="true">By invitation</p>
      </div>
      {/* The lace that ties the file shut, as on the onboarding cover. */}
      <svg aria-hidden="true" viewBox="0 0 60 130" className="absolute -right-3 bottom-10 w-14 sm:-right-7">
        <path d="M2 26C30 18 44 30 38 52S24 92 34 122" fill="none" stroke="var(--stamp)" strokeWidth="4.5" strokeLinecap="round" />
        <path d="m32.5 114 3 12" stroke="var(--rule)" strokeWidth="6" strokeLinecap="round" />
        <circle cx="4" cy="26" r="6" fill="var(--paper)" stroke="var(--rule-strong)" strokeWidth="2" />
      </svg>
    </div>
  );
}

/** Sign-in with the invited account (backend/app/auth.py). Google sign-in will sit under this form later. */
export function SignIn({ onSignedIn }: { onSignedIn: (email: string | null) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordBox = useRef<HTMLInputElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    setError(null);
    try {
      onSignedIn((await api.signIn(email.trim(), password)).email);
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
      passwordBox.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <div className="w-full max-w-[560px] px-5 py-10 sm:px-12 lg:justify-self-end lg:py-14">
        <Logo size={34} className="mb-12 text-ink" />
        <h1 className="text-36 sm:text-48">Sign in to your company file</h1>
        <p className="mt-4 max-w-[46ch] text-17 text-soft">
          OneFold is open to invited founders while it is a prototype. Use the email and password you were given.
        </p>

        <form className="mt-9 grid max-w-[420px] gap-5" onSubmit={submit} noValidate>
          <label className="block font-semibold">Email
            <input className="field" type="email" inputMode="email" autoComplete="username" autoFocus maxLength={254}
              placeholder="name@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }}
              aria-invalid={Boolean(error)} aria-describedby={error ? "signin-error" : undefined} />
          </label>
          <div>
            <label htmlFor="signin-password" className="block font-semibold">Password</label>
            <div className="relative mt-1.5">
              <input id="signin-password" ref={passwordBox} className="field !mt-0 pr-20" type={shown ? "text" : "password"}
                autoComplete="current-password" maxLength={200} value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }}
                aria-invalid={Boolean(error)} aria-describedby={error ? "signin-error" : undefined} />
              <button type="button" className="signin-show" aria-pressed={shown} onClick={() => setShown(!shown)}>
                {shown ? "Hide" : "Show"}<span className="sr-only"> password</span>
              </button>
            </div>
          </div>
          <p id="signin-error" role="alert" className="min-h-[1.5em] text-15 font-semibold text-flag">{error}</p>
          <button className="btn btn-stamp -mt-3 w-full justify-center py-3 text-17 sm:w-auto sm:justify-self-start sm:px-9" disabled={busy}>
            {busy ? "Signing in" : "Sign in"}
          </button>
        </form>

        <p className="mt-10 max-w-[46ch] border-t border-rule pt-5 text-13 text-soft">
          Forgot the password? Ask the person who invited you. Your session stays signed in on this browser for a week.
        </p>
      </div>
      <div className="on-frame hidden items-center px-6 py-10 sm:px-14 lg:flex lg:py-14">
        <div className="mx-auto w-full max-w-[440px]" aria-hidden="true"><ClosedFile /></div>
      </div>
    </main>
  );
}
