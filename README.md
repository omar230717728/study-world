# Study World

An interactive study world built with React, TypeScript, Vite, Express, and Supabase. It includes shared class rooms, AI summaries and quizzes, collaborative project rooms, study progress, and timed friend challenges.

## Sharing the project with your team

Push the repository to GitHub, then invite teammates as repository collaborators or share the repository link if it is public. Each teammate clones the repository and creates their own local environment files; `.env.local` and `server/.env` are intentionally excluded from Git.

Everyone must connect to the same Supabase project to see the same accounts, rooms, invitations, PDFs, summaries, and quizzes. Give teammates the project URL and publishable key through a secure team channel. A Supabase project owner can invite teammates from the Supabase organization/project access settings. App users do not need Supabase dashboard access just to use Study World.

For shared AI, the Express AI server must also be reachable by each browser. Localhost origins are allowed by default. For a hosted frontend, host the AI server and set `AI_ALLOWED_ORIGINS` to the exact frontend origin(s), separated by commas. Set `VITE_AI_API_URL` in the frontend environment to the reachable AI server URL. Do not expose the server's Supabase secret key or encryption secret in the frontend or GitHub. For a quick same-computer test, run both servers locally as described below.

Each class-room owner adds their own Gemini API key inside that room. It is checked against the configured model before saving, then encrypted by the AI server. Room members can use the room's AI tools; usage counts toward that room owner's Gemini account.

## Host Study World for your team

The web app and AI service are separate deployments. Vercel serves the React/Vite website; Render runs the persistent Express AI service. Supabase remains the shared database, authentication, and PDF storage. The included `vercel.json` keeps direct links to app pages working, and `render.yaml` defines the AI service.

### 1. Deploy the AI service on Render

1. In Render, choose **New → Blueprint** and connect this GitHub repository. Render reads `render.yaml` from the repository root and uses `server/` as the service directory.
2. When prompted, add the following environment values. Use the Supabase **Project URL**, the browser-safe **publishable key**, and the server-only **secret key** from the same Supabase project:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GEMINI_KEY_ENCRYPTION_SECRET`
   - `AI_ALLOWED_ORIGINS` (fill this in after Vercel gives you the website URL)
3. Keep the existing `GEMINI_KEY_ENCRYPTION_SECRET` from `server/.env` if room Gemini keys have already been saved. Changing it makes those saved keys unreadable. If no keys have been saved yet, use a new random value with at least 32 characters.
4. Deploy the service. Copy its public URL, such as `https://study-world-ai.example.onrender.com`; do not add a trailing slash. Render's free service may sleep when idle, so its first request after inactivity can take longer.

### 2. Deploy the website on Vercel

1. In Vercel, choose **Add New → Project**, import `ranashehada/study-world`, and deploy the `main` branch. Keep the project root as the Root Directory. Vercel detects Vite; the build command is `npm run build` and the output directory is `dist`.
2. Add these environment variables for **Production** (and Preview too if teammates will test preview deployments):
   - `VITE_SUPABASE_URL` — the same Supabase project URL used by Render.
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — the same public publishable key used by Render.
   - `VITE_AI_API_URL` — the Render AI service URL, without a trailing slash.
3. Redeploy after saving environment variables. Vite reads these values when it builds the site.
4. Copy the Vercel production URL and set `AI_ALLOWED_ORIGINS` in Render to that exact origin, for example `https://study-world.vercel.app` (no path and no trailing slash). Save and redeploy the Render service.

### 3. Allow sign-in redirects in Supabase

In **Authentication → URL Configuration**, set the Site URL to the Vercel production URL and add this Redirect URL:

```text
https://YOUR-VERCEL-DOMAIN/auth/callback
```

Keep `http://localhost:5173/auth/callback` in the allowed Redirect URLs for local development. Do not add secret keys to Vercel's `VITE_` variables; only the publishable key belongs in the browser.

### 4. Confirm the hosted services

- Open the Vercel URL and sign in or continue as a guest.
- Open `https://YOUR-RENDER-SERVICE.onrender.com/health`. A healthy response is `{"status":"ok"}`. If it reports setup is missing, check the Render secrets and confirm the required Supabase migrations have already been applied.
- Try a room PDF upload, summary or quiz, and a challenge with a small PDF. AI features need the Render service; rooms, profiles, friends, and other database features use Supabase directly.

No new Supabase migration is required for hosting. The deployed app uses the existing Supabase project and its already-applied migrations.

## Local setup

### Requirements

- **Node.js 22+** and npm (Vite 8 needs a current Node; Node 20.13 can fail to start)
- Access to the team's Supabase project
- A Gemini API key for each room owner who wants to use AI tools

### 1. Install dependencies

From the project folder:

```sh
npm ci
npm ci --prefix server
```

### 2. Configure the frontend

Create `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# Optional when the AI server is hosted or uses a non-default address:
VITE_AI_API_URL=http://localhost:5001
```

Get these values from the team's Supabase project. The publishable key is intended for the browser; database Row Level Security policies protect app data.

### 3. Set up Supabase

Apply every SQL file in `supabase/migrations/` to the team's Supabase project once, in filename order from oldest to newest. The project owner or assigned database admin does this setup one time; teammates should not rerun migrations that have already been applied. In Supabase, open **SQL Editor**, create a query, paste the contents of one migration file, and run it. Repeat for each unapplied file. Do not use the snippets or logs-query menu for migrations.

**Authentication (required for the current app):**

1. **Authentication → Providers → Email:** enable Email. Turn **Confirm email** **ON** so new accounts cannot enter the world until they confirm.
2. **Authentication → URL Configuration:** add `http://localhost:5173/auth/callback` (and your hosted URL callback if any) to Redirect URLs.
3. **Optional Google:** enable the Google provider and set Client ID / Secret from Google Cloud. Redirect URL must include `/auth/callback`.

The migrations create the app tables and permissions, private PDF storage, room and friend features, project rooms, progress tracking, room AI-key storage, and room deletion cleanup. Migration `202612040001_create_challenge_rooms.sql` adds Challenge Room data, invitations, private exam answer keys, timed scoring, XP awards, and PDF storage cleanup. Migration `202612040002_recover_stuck_challenges.sql` is also required; it recovers preparations interrupted by a lost AI-server connection. The AI server must be running for Gemini question generation and temporary source/key cleanup. Migration `202611210008_finish_shared_room_focus_session.sql` supports the room finish dialog; `202611210009_room_gemini_keys.sql` sets up encrypted room keys; `202611210010_delete_class_rooms.sql` enables owner-only room deletion; and `202611240001_get_study_room_members.sql` provides Study Together avatars.

### 4. Configure the AI server

Copy `server/.env.example` to `server/.env` and fill in:

```env
GEMINI_MODEL=gemini-3.5-flash-lite
PORT=5001
AI_ALLOWED_ORIGINS=https://your-study-world.example
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
GEMINI_KEY_ENCRYPTION_SECRET=your-own-random-secret-at-least-32-characters-long
```

Keep `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_KEY_ENCRYPTION_SECRET` only in the server environment. The service key has elevated database access. Keep the encryption secret unchanged while encrypted room Gemini keys need to remain readable; changing it prevents the server from decrypting previously saved keys. Never commit real secrets or paste them into the frontend `.env.local`.

The AI server reads the Supabase URL and publishable key from the root `.env.local`. Class-room owners provide their Gemini key in the room. Challenge creators provide their key when creating a challenge; the AI server validates and encrypts it, then removes it with the temporary source PDF after the result. Keep `AI_ALLOWED_ORIGINS` empty for local testing; for a hosted frontend, set it to the exact origin, without a path or trailing slash.

### 5. Run the app

Open two terminals in the project folder:

```sh
npm run dev
```

```sh
npm run dev:ai
```

Open the local Vite URL printed by the first terminal, usually `http://localhost:5173`. Keep both terminals running. The frontend serves the app; the AI server handles Gemini requests and cleans up room and challenge files.

## Notes

- To collaborate on code, push changes to a branch and open a pull request. Do not commit `.env.local`, `server/.env`, or any API keys.
- If every teammate runs their own backend against the shared Supabase project, they need server-only values configured locally, including the same `GEMINI_KEY_ENCRYPTION_SECRET` so each backend can read room keys saved by another. Share secrets only through a trusted secret manager; a hosted shared backend is safer and simpler for testing together.
- The AI server extracts selectable text from PDFs in memory and sends it to Gemini. Scanned PDFs without selectable text are not supported yet.
- Summaries and quizzes are shared within their room. Quiz generation supports easy, medium, and hard levels, with 5, 10, or 15 questions, and considers previous questions for the selected PDF.
- Room owners can delete their rooms. Deletion removes the room and its shared database content for all members; stored PDF files are cleaned up by the AI server.
