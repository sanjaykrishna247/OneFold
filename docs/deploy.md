# Deploying OneFold: Supabase + Render + Vercel

```
Browser ──► Vercel (React site)  ── /api/* forwarded ──►  Render (FastAPI)  ──►  Supabase (Postgres)
   └──────── live Boardroom stream, straight to Render, with a 12-hour pass ──┘
```

- Every `/api` call goes through Vercel, so the browser sees one site and the sign-in cookie works.
- The live stream connects to Render directly, because Vercel's forwarding may hold a stream back.
  It carries a pass for that one company's stream (`backend/app/auth.py`).
- Generated images are stored in Postgres, so nothing is lost when Render restarts.

Do the parts in this order: each one needs an address from the one before.

## 1. Supabase (database)
1. supabase.com, then **New project**:
   - **GitHub:** leave it unlinked. The backend makes its own tables; that option is for Supabase migration files.
   - **Database password:** "Generate a password", then save it in a password manager. Never put it in chat.
   - **Region:** this project uses **South Asia (Mumbai)**. Render has no Mumbai region, so the backend runs in
     its closest one, Singapore (`render.yaml`). Each query crosses about 60 ms; pages feel a little slower,
     but nothing else changes.
   - **Data access:** untick **Enable Data API**. The backend connects to Postgres directly, so a public API
     for the tables is not needed. Leave "Grant API access" unticked, and tick **Enable RLS** as an extra lock.
     The backend owns its tables, so RLS doesn't block it.
   - **Advanced configuration:** leave as it is.
2. When it is ready, click **Connect** and copy the **Session pooler** URI (port **5432**). It looks like
   `postgresql://postgres.abcd:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`.
   - Use the Session pooler. The "Direct connection" address is IPv6-only, and Render can't reach it.
   - Put your password in place of `[YOUR-PASSWORD]`. If the password has `@ : / # ?` or `%`, encode
     those characters (`@` becomes `%40`), or choose a password without them.
3. You don't need to create any tables: the backend makes them on first start.

## 2. Render (backend)
1. render.com, sign in with GitHub, then **New > Blueprint**. Pick the **OneFold** repo. Render reads
   `render.yaml` and creates `onefold-api`.
2. Render asks for the secret values. Fill them in from your `.env`, except:
   - `DATABASE_URL`: the Supabase URI from step 1.2.
   - `APP_URL` and `FRONTEND_ORIGINS`: type `https://example.com` for now. You'll change them in step 4.
   - `SESSION_SECRET`: Render generates this. `COOKIE_SECURE` is already `true`.
3. **Apply**. The first build takes about 3 minutes. Your address is `https://onefold-api.onrender.com`,
   or something similar if that name is taken.
4. Open `https://<render-address>/api/health`. It should show `"status":"ok"` and `"mode":"ai"`.

If the address is not `onefold-api.onrender.com`, change it in `frontend/vercel.json` and push.

## 3. Vercel (frontend)
1. vercel.com, sign in with GitHub, then **Add New > Project**. Import **OneFold**.
2. Set **Root Directory** to `frontend`. Vercel detects Vite. Build command `npm run build`, output `dist`.
3. **Environment Variables**: `VITE_STREAM_ORIGIN` = `https://<render-address>` (no slash at the end).
4. **Deploy**. Your address will be something like `https://onefold.vercel.app`.

## 4. Connect them
1. In Render, open **onefold-api**, then **Environment**. Set `APP_URL` and `FRONTEND_ORIGINS` to your Vercel
   address, then **Save, rebuild and deploy**.
2. Open the Vercel address and sign in. Click "Look at a sample file first". Send `@Planner hello` in the
   Boardroom: the reply should appear without a page refresh.

## Updating
`git push` to `main` redeploys both Render and Vercel on their own.

## Know before the demo
- **Render free sleeps after 15 minutes idle.** The first visit then takes about a minute. Open the site
  5 minutes before a demo. While it sleeps, scheduled calls wait. Render Starter ($7/month) never sleeps.
- **Data starts empty.** Your Mac's companies stay on your Mac. Knowledge files load on first start, with word
  search. For embedding search, run `make ingest` once with `DATABASE_URL` set to the Supabase URI.
- **Supabase free pauses after 7 days with no use.** Press **Restore** in its dashboard if that happens.
- **Costs to watch:** Bolna calls are real calls. Firecrawl stops at 30 credits a day. Only your login can
  use either.

## Check on your Mac before pushing
```
cd backend && TEST_DATABASE_URL=postgresql://...  .venv/bin/pytest -q
```
This runs every test on Postgres. Use an empty database, never the live one.
