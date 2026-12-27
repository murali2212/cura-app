# Google sign-in for the private Reanderly demo

The API implements Google OpenID Connect authorization-code sign-in. The app
opens the system browser. A registered callback trades the short-lived code for
a Google ID token on the server using PKCE, then verifies the signature,
issuer, audience, expiry, nonce, subject and verified email. The app polls for
completion with a separate high-entropy one-time secret. No Google credentials
or Google tokens are sent to the renderer, saved in the application database or
passed in the callback page URL. The app's own expiring bearer token is stored
with the current desktop UI's localStorage mechanism; harden session storage
before a public rollout.

## Owner setup (Google Cloud Console)

1. Use a project controlled by the operator. Configure the OAuth consent
   screen/branding, app name, authorized domains as applicable, support contact
   and test users. Keep the first pilot private/testing.
2. Create a **Web application** OAuth client, not an installed-app client.
   The API performs the token exchange server-side, rather than in the client.
3. Add the exact API callback URI to its authorized redirect URIs. For the
   local Windows API on the default port, use
   `http://localhost:8787/auth/google/callback`.
   For a hosted staging API, use a real HTTPS callback on an operator-controlled
   domain and configure API CORS/network/auth transport appropriately.
4. Secret values must stay in server configuration, never repository files,
   renderer variables, screenshots, logs or chat. See the root `.env.example`.
   Set `AUTH_MODE=google`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and
   `GOOGLE_REDIRECT_URI` (exactly matching the allowed URI) in the server process.
5. Restart the API. The UI obtains sign-in availability from `GET /auth/options`.
   In Google mode it will not offer demo email/OTP account creation or fallback
   to simulated identity. The user completes the browser sign-in and then
   returns to Reanderly.

For new accounts, the existing 18+ eligibility check and required service
privacy consent occur before choosing a Google account. Date of birth is not
retained. An existing demo email account is not silently linked to a Google
account; authorized migration requires a separate reviewed ownership process.
Sign out removes the application's local session; no Google refresh token is
requested or retained. The user may have to sign in again when the session
expires or when the API restarts during an OAuth exchange.

## Verification

`npm test -w services/api` exercises a deterministic local fixture, including
age, consent, secure provider subject binding, state/PKCE/nonce, ID-token
verification, cancellation, expiry, replay and logout. It does not prove live
Google integration: a real operator-controlled OAuth client, exact callback URI
and an approved test account are required for a live test.

For public rollout, review Google OAuth requirements, verified branding,
public operator privacy/terms pages, support and secure hosted API configuration.

Official references:
- https://developers.google.com/identity/openid-connect/openid-connect
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/identity/protocols/oauth2/policies
