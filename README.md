# Washi

A place to post pictures and videos, find more like them, and keep the good ones on boards.
Every board has its own patterned tape, and a saved pin shows the tape of the board it's on.

React and TypeScript on Vite, Supabase for the database, sign-in and file storage, hosted on Vercel.
Installs as an app on phones and desktops.

## Run it

```sh
npm install
cp .env.example .env.local   # then fill in the two Supabase values
npm run dev
```

`npm run build` type-checks and builds to `dist/`.

## How it's put together

| Path | What's there |
| --- | --- |
| `supabase/migrations/` | Tables, access rules, triggers, feeds and storage buckets |
| `src/lib/api.ts` | Every database call |
| `src/lib/media.ts` | Resizes images, takes a cover frame from videos, uploads |
| `src/lib/session.tsx` | Who's signed in, their boards and what they've saved |
| `src/components/Wall.tsx` | The packed, endless wall of pins |
| `vite.config.ts` | App manifest and offline caching |

Row level security decides who can read and write each table. Like, save, comment and follow counts
are kept by database triggers and can't be changed from the browser. Secret boards, and what's on
them, are visible only to their owner.

Images are resized to 1600 px in the browser before upload. Videos go up as they are, to a limit of 50 MB.

## Settings outside the code

- **Vercel**: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Pushes to `main` go live.
- **Supabase, Authentication, URL Configuration**: set the Site URL to the live address, so
  confirmation links open the app.
- **Supabase, Authentication, Emails**: the built-in mailer only delivers to members of the Supabase
  organization. Add an SMTP provider so anyone can confirm an account.
- If you move to another Supabase project, update its address in the `Content-Security-Policy` in `vercel.json`.

Reported pins are stored in the `reports` table. Review them in the Supabase table editor.
