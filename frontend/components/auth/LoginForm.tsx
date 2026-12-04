"use client";

// Login form (client-side rendered): a controlled form — React state holds every field.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import Button from "@/components/Button";
import FormInput from "@/components/FormInput";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/lib/api";
import { safeNext, validateLogin, type Errors } from "@/lib/validation";

export default function LoginForm() {
  const { login, status } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors<"username" | "password">>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Already logged in (e.g. the refresh cookie restored the session)? Go straight on.
  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, next, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault(); // stop the browser's full-page form post; we send it with fetch
    const found = validateLogin({ username, password });
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      router.replace(next);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Login failed. Please try again.");
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-describedby={formError ? "login-error" : undefined}>
      {formError && (
        <div id="login-error" className="alert alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {formError}
        </div>
      )}
      <FormInput label="Username or email" value={username} onChange={setUsername}
        error={errors.username} autoComplete="username" autoFocus required />
      <FormInput label="Password" type="password" value={password} onChange={setPassword}
        error={errors.password} autoComplete="current-password" required />
      <Button type="submit" variant="primary" loading={submitting}>
        {submitting ? "Logging in…" : "Log in"}
      </Button>
      <p className="small muted center" style={{ marginTop: "1.25rem" }}>
        New here?{" "}
        <Link href={next === "/dashboard" ? "/register" : `/register?next=${encodeURIComponent(next)}`}>
          Create an account
        </Link>
      </p>
    </form>
  );
}
