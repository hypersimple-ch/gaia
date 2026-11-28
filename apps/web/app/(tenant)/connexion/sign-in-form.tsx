"use client";

import { TwoStepSignIn } from "@gaia/ui";
import { postAuth } from "../../../lib/auth";

const signInPath = "/api/auth/sign-in/email";

function authenticate(credentials: { email: string; password: string }) {
  return postAuth(signInPath, credentials);
}

export function SignInForm() {
  return <TwoStepSignIn action={signInPath} authenticate={authenticate} />;
}
