# Veode

Next.js + TypeScript + Supabase login + Recharts. Free to host on Vercel.

## Run it on your PC
1. Open this folder in a terminal.
2. `npm install`
3. `npm run dev`
4. Open http://localhost:3000

Without Supabase keys the site runs in demo mode (no login needed).

## Turn on real logins
1. Make a free project at supabase.com.
2. Project Settings -> API: copy the Project URL and the anon public key.
3. Copy `.env.local.example` to `.env.local` and paste both values in.
4. Stop and restart `npm run dev`.
(For quick testing, in Supabase go to Authentication -> Providers -> Email and turn off "Confirm email".)

## Enable editor workspaces
1. In Supabase SQL Editor, run `supabase/migrations/20261219_team_access.sql`, then `supabase/migrations/20261220_team_invite_links.sql`, then `supabase/migrations/20261220_remove_signup_workspace_trigger.sql`. If earlier migrations were already applied, run only the migrations you have not applied yet.
2. Copy the `service_role` secret from Supabase Project Settings -> API into `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` and your hosting provider's server environment variables. Keep it private; do not use a `NEXT_PUBLIC_` prefix.
3. In Supabase Authentication -> URL Configuration, allow `http://localhost:3000/auth/callback` and your deployed site's `/auth/callback` URL.
4. Configure Supabase Auth email delivery/SMTP before sending invitations in production.
5. Sign in as the workspace owner and use **Team** in the sidebar to create a shareable editor invite link and set its page access.

## Enable phone notifications
1. Run `supabase/migrations/20261222_push_notifications.sql` in the Supabase SQL Editor.
2. Generate VAPID keys with `npx web-push generate-vapid-keys`. Add the public key as `WEB_PUSH_PUBLIC_KEY`, the private key as `WEB_PUSH_PRIVATE_KEY`, and a contact such as `mailto:you@example.com` as `WEB_PUSH_CONTACT`. Add a long random value as `CRON_SECRET`. Set these in `.env.local` and your deployment environment; never expose the private key or cron secret to the browser.
3. Redeploy after setting the environment variables. On a phone, sign in as the workspace owner, open **Settings → Phone notifications**, and enable push on that device. On iPhone, add the site to the Home Screen and open it from there before enabling notifications.
4. Vercel's daily UTC cron jobs invoke the protected daily-reminder route throughout the day so it can match each workspace's local reminder hour. The reminder defaults to 9:00 AM in the phone's time zone and can be changed in Settings. On Vercel Hobby, a job may run at any point within its scheduled UTC hour. The route only sends when there are scheduled, unpublished posts for that date.

Editor production-stage changes notify the owner's subscribed devices. The daily reminder lists scheduled videos that have not been marked published. Browsers must allow notifications, and push delivery requires HTTPS outside local development.

The migrations create a private workspace and thumbnail bucket. On the owner's first visit after deployment, existing browser-local calendar entries are imported into the shared workspace. Invite links expire after 7 days and can be accepted once; anyone who has the link can use it, so share it only with the intended editor. Editors can view enabled Overview, Tracker, and Calendar sections, and can optionally add finished-edit links; calendar contents cannot be edited by editors. YouTube data and video metrics remain owner-only.

## Put it online (Vercel, free)
1. Upload this folder to a GitHub repository (the `.env.local` file is ignored on purpose).
2. On vercel.com choose "Add New Project" and pick the repository.
3. Under Environment Variables add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
4. Click Deploy. Then add your own domain under Project Settings -> Domains.

## Connect YouTube (free)
1. Go to console.cloud.google.com and create a project (any name).
2. APIs & Services -> Library: enable "YouTube Data API v3" and "YouTube Analytics API".
3. APIs & Services -> OAuth consent screen: choose External, fill in the app name (Veode) and your email.
   Under "Test users", add the Google account that owns your channel. Add these scopes:
   youtube.readonly, youtube.force-ssl, yt-analytics.readonly, yt-analytics-monetary.readonly.
4. Credentials -> Create credentials -> OAuth client ID -> Web application.
   Authorized redirect URIs (add both):
   - http://localhost:3000/api/youtube/callback
   - https://YOUR-VERCEL-DOMAIN/api/youtube/callback
5. Copy the Client ID and Client secret into `.env.local` (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).
   On Vercel, add the same two as Environment Variables.
6. Restart `npm run dev`, open Settings and press Connect on YouTube.

While the Google app is in "Testing" mode, Google makes the connection expire after 7 days, so you press Connect again.
Making it permanent for other people means publishing the app and passing Google's review.

The Content page lists uploads from the connected channel and loads older uploads in pages. Average view duration and engagement analytics use the last 30 complete days. Uploads shorter than 60 seconds are classified as Shorts. YouTube's public Analytics API does not expose video thumbnail impressions or thumbnail CTR, so Veode marks those metrics as unavailable rather than showing unrelated ad-impression data.
Reconnect YouTube in Settings after granting new Google scopes. The `youtube.force-ssl` scope is needed to edit video titles, descriptions, and tags from Veode.

## Use the local whiteboard
Open a scheduled video in Calendar and choose **Whiteboard**. Paste or upload images, add and format text, draw freehand or use rectangles, circles, lines, triangles, diamonds, and three arrow styles. Select objects to resize or rotate them. The board is kept only in the open browser editor; it is not uploaded, cached, or attached to the video. Choose **Save board** to save a portable `.veode-board.json` file on your computer, then use **Open board** to continue later. Images are embedded in that file.
