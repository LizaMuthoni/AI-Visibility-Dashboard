"use client";

import { createContext, useContext } from "react";

const SignedInContext = createContext(true);

/** Lets client components hide actions that need an account (drafting, asking
 *  questions) for signed-out sample-report visitors. */
export function SignedInProvider({ signedIn, children }: { signedIn: boolean; children: React.ReactNode }) {
  return <SignedInContext.Provider value={signedIn}>{children}</SignedInContext.Provider>;
}

export function useSignedIn(): boolean {
  return useContext(SignedInContext);
}
