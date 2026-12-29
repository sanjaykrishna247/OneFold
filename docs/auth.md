# Sign-in

OneFold opens only for the invited account in `.env`. With `LOGIN_EMAIL` empty, the app stays open, as it was
for local work.

## Set or change the account
    make password
It asks for the email and the password (typed twice, not shown) and writes to `.env`:
`LOGIN_EMAIL`, `LOGIN_PASSWORD_HASH` (salted PBKDF2-SHA256, 600,000 rounds; the password itself is never
stored) and a random `SESSION_SECRET`. Restart the server afterwards.

## How it works (backend/app/auth.py)
- `POST /api/auth/login` checks the email and the password hash in constant time. Five wrong tries from one
  address lock it for 5 minutes.
- A good login sets `onefold_session`: the email and an expiry, signed with HMAC-SHA256. The cookie is
  HttpOnly (scripts can't read it), SameSite=Lax, and lasts `SESSION_DAYS` (7).
- A middleware answers 401 to every `/api` call without a valid session, except `/api/auth/*` and `/api/health`.
- The frontend (`app/AuthGate.tsx`) shows `pages/SignIn.tsx` until signed in; any 401 brings it back.
  "Sign out" is in the sidebar under "Start a new file".

## Going live
Set `LOGIN_EMAIL`, `LOGIN_PASSWORD_HASH`, `SESSION_SECRET` and `COOKIE_SECURE=true` in the host's variables.

## Next: Google sign-in
After Google confirms the email, call `make_session(email)` and set the same cookie. The account check in
`read_session` then becomes a list of allowed emails.
