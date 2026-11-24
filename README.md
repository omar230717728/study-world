# Study World

An interactive study world built with React, TypeScript, Vite, Express, and Supabase. Class rooms include shared PDF materials, AI summaries and quizzes, room chat, study timers, and shared progress.

## Sharing the project with your team

Push the repository to GitHub, then invite teammates as repository collaborators or share the repository link if it is public. Each teammate clones the repository and creates their own local environment files; `.env.local` and `server/.env` are intentionally excluded from Git.

Everyone must connect to the same Supabase project to see the same accounts, rooms, invitations, PDFs, summaries, and quizzes. Give teammates the project URL and publishable key through a secure team channel. A Supabase project owner can invite teammates from the Supabase organization/project access settings. App users do not need Supabase dashboard access just to use Study World.

For shared AI, the Express AI server must also be reachable by each browser. The current server CORS policy accepts only localhost origins. If teammates open the frontend from another computer or a hosted URL, host the AI server and allow that exact frontend origin before expecting summaries, quizzes, room deletion, or room-key setup to work. Do not expose the server's Supabase secret key or encryption secret in the frontend or GitHub. For a quick same-computer test, run both servers locally as described below.

Each class-room owner adds their own Gemini API key inside that room. It is checked against the configured model before saving, then encrypted by the AI server. Room members can use the room's AI tools; usage counts toward that room owner's Gemini account.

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
```

Get these values from the team's Supabase project. The publishable key is intended for the browser; database Row Level Security policies protect app data.

### 3. Set up Supabase

Apply every SQL file in `supabase/migrations/` to the team's Supabase project once, in filename order from oldest to newest. The project owner or assigned database admin does this setup one time; teammates should not rerun migrations that have already been applied. In Supabase, open **SQL Editor**, create a query, paste the contents of one migration file, and run it. Repeat for each unapplied file. Do not use the snippets or logs-query menu for migrations.

**Authentication (required for the current app):**

1. **Authentication → Providers → Email:** enable Email. Turn **Confirm email** **ON** so new accounts cannot enter the world until they confirm.
2. **Authentication → URL Configuration:** add `http://localhost:5173/auth/callback` (and your hosted URL callback if any) to Redirect URLs.
3. **Optional Google:** enable the Google provider and set Client ID / Secret from Google Cloud. Redirect URL must include `/auth/callback`.

The migrations create the app tables and permissions, private PDF storage, room and friend features, project rooms, progress tracking, room AI-key storage, and room deletion cleanup. Migration `202611210008_finish_shared_room_focus_session.sql` is required for the room finish dialog to report saved focus time and XP. Migration `202611210009_room_gemini_keys.sql` sets room owners and encrypted-key storage. Migration `202611210010_delete_class_rooms.sql` enables owner-only room deletion and safe cleanup of room PDFs. Migration `202611240001_get_study_room_members.sql` is required so Study Together shows other students’ avatars (not empty desks).

### 4. Configure the AI server

Copy `server/.env.example` to `server/.env` and fill in:

```env
GEMINI_MODEL=gemini-3.5-flash-lite
PORT=5001
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
GEMINI_KEY_ENCRYPTION_SECRET=your-own-random-secret-at-least-32-characters-long
```

Keep `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_KEY_ENCRYPTION_SECRET` only in the server environment. The service key has elevated database access. Keep the encryption secret unchanged while encrypted room Gemini keys need to remain readable; changing it prevents the server from decrypting previously saved keys. Never commit real secrets or paste them into the frontend `.env.local`.

The AI server reads the Supabase URL and publishable key from the root `.env.local`. Each room owner supplies the Gemini key inside the room. The server validates the key before saving it and does not put the room owner's Gemini key in the repository.

### 5. Run the app

Open two terminals in the project folder:

```sh
npm run dev
```

```sh
npm run dev:ai
```

Open the local Vite URL printed by the first terminal, usually `http://localhost:5173`. Keep both terminals running. The frontend serves the app; the AI server handles Gemini requests and room-file cleanup.

## Notes

- To collaborate on code, push changes to a branch and open a pull request. Do not commit `.env.local`, `server/.env`, or any API keys.
- If every teammate runs their own backend against the shared Supabase project, they need server-only values configured locally, including the same `GEMINI_KEY_ENCRYPTION_SECRET` so each backend can read room keys saved by another. Share secrets only through a trusted secret manager; a hosted shared backend is safer and simpler for testing together.
- The AI server extracts selectable text from PDFs in memory and sends it to Gemini. Scanned PDFs without selectable text are not supported yet.
- Summaries and quizzes are shared within their room. Quiz generation supports easy, medium, and hard levels, with 5, 10, or 15 questions, and considers previous questions for the selected PDF.
- Room owners can delete their rooms. Deletion removes the room and its shared database content for all members; stored PDF files are cleaned up by the AI server.
