"use client";

import { useState } from "react";
import { Eye, EyeOff } from "@/components/ui/icons";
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
    <div>
      <label className="mb-1.5 block text-sm font-medium" htmlFor="new-password">
        {label}
      </label>
      <div className="relative">
        <input
          aria-describedby="password-feedback"
          aria-invalid={Boolean(error)}
          autoComplete="new-password"
          className="field pr-14"
          id="new-password"
          name="password"
          onChange={(event) => onChange(event.target.value)}
          required
          type={visible ? "text" : "password"}
          value={value}
        />
        <button
          aria-controls="new-password"
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded"
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          {visible ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      </div>
      <p aria-live="polite" className={`mt-1.5 text-sm ${error ? "text-tomato" : "text-muted"}`} id="password-feedback">
        {error ?? passwordHint}
      </p>
    </div>
  );
}
