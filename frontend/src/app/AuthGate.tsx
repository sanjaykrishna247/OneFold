import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { api, SIGNED_OUT } from "../api/client";
import type { AuthState } from "../api/types";
import { SignIn } from "../pages/SignIn";

const authQuery = { queryKey: ["auth"], queryFn: api.me, retry: false, staleTime: Infinity } as const;

export const useAuth = () => useQuery(authQuery).data;

/** Shows the sign-in page until the server says this browser is signed in. When sign-in is off
 * (no LOGIN_EMAIL in .env) the app opens as before. A 401 from any call brings the sign-in page back. */
export function AuthGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { data, isPending } = useQuery(authQuery);

  useEffect(() => {
    const out = () => client.setQueryData<AuthState>(["auth"], (a) => a && { ...a, signed_in: false, email: null });
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, [client]);

  if (isPending) return null; // one quick call; nothing flashes
  if (data?.auth_required && !data.signed_in) {
    return <SignIn onSignedIn={(email) => {
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" }); // nothing from the last session stays
      client.setQueryData<AuthState>(["auth"], { auth_required: true, signed_in: true, email });
    }} />;
  }
  return <>{children}</>; // server down: the app shows its own "server is not answering" page
}
