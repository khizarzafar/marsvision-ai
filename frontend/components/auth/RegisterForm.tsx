"use client";

// Register form (client-side rendered): controlled inputs, a live password checklist and
// the same rules the backend enforces. On success the user is logged in straight away.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import Button from "@/components/Button";
import FormInput from "@/components/FormInput";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/lib/api";
import { PASSWORD_RULES, safeNext, validateRegister, type Errors } from "@/lib/validation";

type Field = "email" | "username" | "password" | "confirm";

export default function RegisterForm() {
  const { register, status } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  // One state object for the whole form; update(field) returns a change handler for it.
  const [values, setValues] = useState({ email: "", username: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<Errors<Field>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const update = (field: Field) => (value: string) => setValues((v) => ({ ...v, [field]: value }));

  useEffect(() => {
    if (status === "authenticated" && !submitting) router.replace(next);
  }, [status, submitting, next, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validateRegister(values);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    try {
      await register(values.email.trim(), values.username.trim().toLowerCase(), values.password);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ email: err.message });
      } else {
        setFormError(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
      }
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      {formError && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: "1rem" }}>{formError}</div>
      )}
      <FormInput label="Email" type="email" value={values.email} onChange={update("email")}
        error={errors.email} autoComplete="email" autoFocus required />
      <FormInput label="Username" value={values.username} onChange={update("username")}
        error={errors.username} autoComplete="username" required
        hint="3–30 lowercase letters, numbers or _" />
      <FormInput label="Password" type="password" value={values.password} onChange={update("password")}
        error={errors.password} autoComplete="new-password" required
        hint={
          <ul className="checklist" aria-label="Password rules">
            {PASSWORD_RULES.map((rule) => {
              const ok = !!values.password && rule.test(values.password, values.username);
              return (
                <li key={rule.label} className={ok ? "ok" : undefined}>
                  {rule.label}
                  <span className="sr-only">{ok ? " (done)" : " (not yet)"}</span>
                </li>
              );
            })}
          </ul>
        } />
      <FormInput label="Confirm password" type="password" value={values.confirm} onChange={update("confirm")}
        error={errors.confirm} autoComplete="new-password" required />
      <Button type="submit" variant="primary" loading={submitting}>
        {submitting ? "Creating account…" : "Create account"}
      </Button>
      <p className="small muted center" style={{ marginTop: "1.25rem" }}>
        Already have an account? <Link href="/login">Log in</Link>
      </p>
    </form>
  );
}
