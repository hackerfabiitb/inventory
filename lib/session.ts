import { createRemoteJWKSet, importJWK, jwtVerify, type JWK, type JWTPayload } from "jose";

// Logins come from the shared hackerfab login at auth.hackerfabiitb.org (served by
// the finances app). It sets `hf_auth` on .hackerfabiitb.org: an ES256 token that
// names the user and their role in each app. This app only reads it, with the
// public key (HF_AUTH_PUBLIC_JWK, or else fetched from the auth host's JWKS).
//
// Accounts and passwords live there too: `npm run users` in the finances repo.
// inventory role: "admin" or "user"; none means no access to the inventory.

export interface SessionPayload {
  id: string;
  name: string;
  userId: string;
  isAdmin: boolean;
}

export const SESSION_COOKIE = "hf_auth";
export const AUTH_ORIGIN = process.env.HF_AUTH_ORIGIN ?? "https://auth.hackerfabiitb.org";
const ISSUER = "https://auth.hackerfabiitb.org";

type Verify = (token: string) => Promise<JWTPayload>;
let verifier: Verify | null = null;

function verify(token: string): Promise<JWTPayload> {
  if (!verifier) {
    const options = { algorithms: ["ES256"], issuer: ISSUER };
    const jwk = process.env.HF_AUTH_PUBLIC_JWK;
    if (jwk) {
      const key = importJWK(JSON.parse(jwk) as JWK, "ES256");
      verifier = async (t) => (await jwtVerify(t, await key, options)).payload;
    } else {
      const keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", AUTH_ORIGIN));
      verifier = async (t) => (await jwtVerify(t, keys, options)).payload;
    }
  }
  return verifier(token);
}

export type AuthState =
  | { kind: "none" } // no valid login: go log in
  | { kind: "no-access"; username: string } // logged in, but no inventory role
  | { kind: "ok"; session: SessionPayload };

export async function readAuth(token: string | undefined): Promise<AuthState> {
  if (!token) return { kind: "none" };
  try {
    const payload = await verify(token);
    if (typeof payload.sub !== "string") return { kind: "none" };
    const role = (payload.roles as Record<string, unknown> | undefined)?.inventory;
    if (role !== "admin" && role !== "user") return { kind: "no-access", username: payload.sub };
    const name = typeof payload.name === "string" && payload.name ? payload.name : payload.sub;
    return { kind: "ok", session: { id: payload.sub, userId: payload.sub, name, isAdmin: role === "admin" } };
  } catch {
    return { kind: "none" };
  }
}

export async function decryptToken(token: string | undefined): Promise<SessionPayload | null> {
  const state = await readAuth(token);
  return state.kind === "ok" ? state.session : null;
}

// Where to send someone to log in, coming back to `returnTo` (a full URL) after
export function loginUrl(returnTo: string, noAccess = false): string {
  const url = new URL("/login", AUTH_ORIGIN);
  url.searchParams.set("next", returnTo);
  if (noAccess) url.searchParams.set("error", "no-access");
  return url.toString();
}

export const LOGOUT_URL = `${AUTH_ORIGIN}/logout`;

// Logging out happens on the auth host (it ends the login in every app); this
// only clears the old cookie of this app's own login, if a browser still has one
export async function deleteSession(): Promise<void> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  store.delete("sra_session");
}

export async function getSession(): Promise<SessionPayload | null> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  return decryptToken(store.get(SESSION_COOKIE)?.value);
}
