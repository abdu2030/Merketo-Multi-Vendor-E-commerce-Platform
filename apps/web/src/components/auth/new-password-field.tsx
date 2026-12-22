"use client";

import { useState } from "react";
import { Eye, EyeOff } from "@/components/imported/design-icons";
import { passwordHint } from "@/lib/password";

export function NewPasswordField({
  error,
  label,
  onChange,
  value,
}: {
  error?: string;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="grid min-w-0 gap-2">
      <label htmlFor="new-password" className="text-sm font-bold text-stone-700">
        {label}
      </label>
      <div className="relative">
        <input
          id="new-password"
          autoComplete="new-password"
          aria-describedby="password-feedback"
          aria-invalid={Boolean(error)}
          required
          className="h-12 w-full min-w-0 rounded-2xl border border-stone-200 bg-stone-50 pl-4 pr-12 text-sm text-stone-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10 [&::-ms-reveal]:hidden"
          name="password"
          onChange={(event) => onChange(event.target.value)}
          type={visible ? "text" : "password"}
          value={value}
        />
        <button
          type="button"
          aria-controls="new-password"
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-2xl text-stone-600 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <p
        id="password-feedback"
        aria-live="polite"
        className={error ? "text-sm font-medium text-red-700" : "text-xs leading-relaxed text-stone-600"}
      >
        {error ?? passwordHint}
      </p>
    </div>
  );
}
