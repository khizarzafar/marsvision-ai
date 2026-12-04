// Form validation shared by the login and register pages.
// These mirror the backend rules in backend/app/schemas/auth.py. The browser check gives
// instant feedback; the server checks again, because a browser check can be bypassed.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

export type Errors<K extends string> = Partial<Record<K, string>>;

/** The password rules, each with a test, so the form can show a live checklist. */
export const PASSWORD_RULES: { label: string; test: (pw: string, username: string) => boolean }[] = [
  { label: "8 or more characters", test: (pw) => pw.length >= 8 },
  { label: "a lowercase letter", test: (pw) => /[a-z]/.test(pw) },
  { label: "an uppercase letter", test: (pw) => /[A-Z]/.test(pw) },
  { label: "a number", test: (pw) => /\d/.test(pw) },
  { label: "a symbol (e.g. ! ? # @)", test: (pw) => /[^A-Za-z0-9]/.test(pw) },
  {
    label: "does not contain your username",
    test: (pw, u) => !u.trim() || !pw.toLowerCase().includes(u.trim().toLowerCase()),
  },
];

export function validateLogin(v: { username: string; password: string }): Errors<"username" | "password"> {
  const e: Errors<"username" | "password"> = {};
  if (!v.username.trim()) e.username = "Enter your username or email.";
  if (!v.password) e.password = "Enter your password.";
  return e;
}

export function validateRegister(v: {
  email: string;
  username: string;
  password: string;
  confirm: string;
}): Errors<"email" | "username" | "password" | "confirm"> {
  const e: Errors<"email" | "username" | "password" | "confirm"> = {};
  const email = v.email.trim();
  const username = v.username.trim().toLowerCase();
  if (!email) e.email = "Email is required.";
  else if (!EMAIL_RE.test(email)) e.email = "Enter a valid email address, like name@example.com.";
  if (!username) e.username = "Username is required.";
  else if (!USERNAME_RE.test(username)) e.username = "Use 3–30 lowercase letters, numbers or _.";
  if (!v.password) e.password = "Password is required.";
  else {
    const missing = PASSWORD_RULES.filter((r) => !r.test(v.password, username)).map((r) => r.label);
    if (missing.length) e.password = `Password needs: ${missing.join(", ")}.`;
  }
  if (!v.confirm) e.confirm = "Type the password again.";
  else if (v.confirm !== v.password) e.confirm = "The two passwords do not match.";
  return e;
}

/** Only allow redirects to our own pages (blocks ?next=https://evil.example). */
export function safeNext(next: string | null, fallback = "/dashboard"): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
