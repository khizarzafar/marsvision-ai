// /register — static shell + client-side form (CSR), same pattern as /login.

import type { Metadata } from "next";
import { Suspense } from "react";
import RegisterForm from "@/components/auth/RegisterForm";
import NeuCard from "@/components/NeuCard";
import { Loader } from "@/components/StateViews";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <div className="auth-page">
      <NeuCard className="auth-card">
        <h1>Create your account</h1>
        <p className="muted">Free, and takes a few seconds. Your password is stored only as an Argon2 hash.</p>
        <Suspense fallback={<Loader compact />}>
          <RegisterForm />
        </Suspense>
      </NeuCard>
    </div>
  );
}
