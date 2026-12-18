import { createHash, randomBytes } from "node:crypto"
import { z } from "zod"
import { Problem, reconnect, unavailable } from "./errors.js"

export const base = "https://mcp.swiggy.com"
export const randomId = () => randomBytes(32).toString("base64url")
const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.int().positive(),
})
export interface Tokens {
  access_token: string
  refresh_token: string
  expires_at: number
}

async function post(path: string, body: object) {
  const res = await fetch(base + "/auth/" + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    await res.body?.cancel()
    if (path === "token" && [400, 401, 403].includes(res.status)) reconnect()
    unavailable()
  }
  return res.json() as Promise<unknown>
}

async function issue(body: object): Promise<Tokens> {
  const response = tokenResponse.parse(await post("token", body))
  return {
    access_token: response.access_token,
    refresh_token: response.refresh_token,
    expires_at: Date.now() + response.expires_in * 1000,
  }
}

export async function authorize(redirect_uri: string) {
  const registration = z.object({ client_id: z.string().min(1) }).parse(
    await post("register", {
      client_name: "MessSync",
      redirect_uris: [redirect_uri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp:tools",
    }),
  )
  const verifier = randomId()
  const state = randomId()
  const url = new URL("/auth/authorize", base)
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: registration.client_id,
    redirect_uri,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state,
    scope: "mcp:tools",
  }).toString()
  return { verifier, state, url: url.href }
}

export function exchange(code: string, code_verifier: string, redirect_uri: string) {
  return issue({ grant_type: "authorization_code", code, code_verifier, redirect_uri })
}

export class Access {
  private refreshing?: Promise<Tokens>
  private active = true
  constructor(private tokens: Tokens) {}
  revoke() {
    this.active = false
  }
  async get(rejected?: Tokens) {
    if (!this.active) reconnect()
    if (this.refreshing) return this.refreshing
    if (this.tokens !== rejected && this.tokens.expires_at - Date.now() > 60000) return this.tokens
    this.refreshing = issue({
      grant_type: "refresh_token",
      refresh_token: this.tokens.refresh_token,
    })
      .then((tokens) => {
        if (!this.active) reconnect()
        this.tokens = tokens
        return tokens
      })
      .catch((error: unknown) => {
        if (error instanceof Problem && error.status === 401) this.revoke()
        throw error
      })
      .finally(() => {
        this.refreshing = undefined
      })
    return this.refreshing
  }
}
