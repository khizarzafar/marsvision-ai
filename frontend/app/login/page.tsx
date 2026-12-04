// /login — the page shell is a Server Component (static); the form inside is a Client
// Component, because it needs state, events and the browser's fetch (CSR).

import type { Metadata } from "next";
import { Suspense } from "react";
import LoginForm from "@/components/auth/LoginForm";
import NeuCard from "@/components/NeuCard";
import { Loader } from "@/components/StateViews";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <div className="auth-page">
      <NeuCard className="auth-card">
        <h1>Welcome back</h1>
        <p className="muted">Log in to analyse rover images and see your history.</p>
        {/* useSearchParams (for ?next=) must sit inside Suspense so the shell can prerender */}
        <Suspense fallback={<Loader compact />}>
          <LoginForm />
        </Suspense>
      </NeuCard>
    </div>
  );
}
