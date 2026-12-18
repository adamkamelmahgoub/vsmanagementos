"use client";

import { useActionState, useState } from "react";
import { requestCode, verifyCode, type LoginState } from "./actions";

const start: LoginState = { step: "email", email: "" };

export function LoginForm({ notice }: { notice?: string }) {
  const [sent, send, sending] = useActionState(requestCode, start);
  const [checked, check, checking] = useActionState(verifyCode, start);
  const [again, setAgain] = useState(false);

  const onCode = sent.step === "code" && !again;
  const error = onCode ? checked.error : sent.error;

  return (
    <div className="glass flex w-full max-w-[420px] flex-col gap-5 !rounded-[32px] px-6 py-8">
      <div
        aria-hidden="true"
        className="flex h-14 w-14 items-center justify-center rounded-2xl text-[19px] font-bold text-white"
        style={{ background: "linear-gradient(180deg,#6B57F5,#4F3BE0)" }}
      >
        VS
      </div>

      {!onCode ? (
        <form action={(f) => { setAgain(false); send(f); }} className="flex flex-col gap-5">
          <div>
            <h1 className="m-0 text-[30px] font-bold tracking-[-0.025em]">Welcome back</h1>
            <p className="mt-1.5 mb-0 text-base leading-[1.45] text-ink-2">Log in to Victory Sync.</p>
          </div>
          {notice && !error ? <div className="notice" role="status">{notice}</div> : null}
          {error ? <div className="notice notice-bad" role="alert">{error}</div> : null}
          <div className="flex flex-col gap-2">
            <label htmlFor="email" className="label">Email</label>
            <input
              id="email" name="email" type="email" required autoFocus autoComplete="email"
              inputMode="email" placeholder="name@email.com" defaultValue={sent.email} className="field"
            />
          </div>
          <button className="btn btn-primary btn-lg" disabled={sending}>
            {sending ? "Sending…" : "Send login code"}
          </button>
          <p className="hint m-0 text-center">We email you a 6 digit code. No password.</p>
        </form>
      ) : (
        <form action={check} className="flex flex-col gap-5">
          <div>
            <h1 className="m-0 text-[30px] font-bold tracking-[-0.025em]">Check your email</h1>
            <p className="mt-1.5 mb-0 text-base leading-[1.45] text-ink-2">
              If <strong className="text-ink">{sent.email}</strong> has a login, we sent it a 6 digit code.
            </p>
          </div>
          {error ? <div className="notice notice-bad" role="alert">{error}</div> : null}
          <input type="hidden" name="email" value={sent.email} />
          <div className="flex flex-col gap-2">
            <label htmlFor="code" className="label">Login code</label>
            <input
              id="code" name="code" required autoFocus inputMode="numeric" pattern="[0-9 ]*"
              autoComplete="one-time-code" maxLength={7} placeholder="000000"
              className="field text-center !text-2xl font-semibold tracking-[0.3em]"
            />
          </div>
          <button className="btn btn-primary btn-lg" disabled={checking}>
            {checking ? "Checking…" : "Log in"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setAgain(true)}>
            Use a different email or send a new code
          </button>
        </form>
      )}
    </div>
  );
}
