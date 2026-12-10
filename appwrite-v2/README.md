# AeroSim V2 — Appwrite rebuild

This is an isolated rebuild branch: `appwrite-v2-rebuild`. Its root `index.html` now serves the V2 app for branch previews. It does not replace the live `main` branch.

## New backend resources already created

- Appwrite project: `6b1ac868003de61e6b8a`
- Endpoint: `https://nyc.cloud.appwrite.io/v1`
- Database: `aerosim` (the existing database had reached the free-plan database limit, so the new tables are namespaced with `v2_`; no legacy rows were copied into them)
- Tables: `v2_profiles`, `v2_mods`, `v2_comments`, `v2_ratings`
- Private owner team: `aerosim-owners`
- Storage bucket: `aerosim-mods` (the existing empty bucket had reached the free-plan bucket limit; V2 uses it for new uploads only)

The old tables and legacy records are left untouched. V2 tables start empty. No Supabase calls are made by this V2 page.

## Before deploying

1. In Appwrite Console, open the project and add the website platform domains:
   - `simaddons.pages.dev`
   - your custom AeroSim domain, if used
   - `localhost` for local testing
2. In Appwrite Console → Auth → Settings, enable Email/Password authentication and configure email delivery for verification and recovery.
3. In Appwrite Console → Teams → AeroSim Owners, add the new Appwrite account that should own AeroSim and give it the `owner` role. The project-owner account has now been added as the sole team owner. Do not give this role to ordinary users.
4. Confirm the existing bucket `aerosim-mods` is enabled. All PC/Android packages, regardless of size, use the existing `aerosim-large-files-test` Cloudflare Worker and private GitHub Releases, chunked into 10 MB parts. The bridge uses the existing `GITHUB_TOKEN` secret and Appwrite JWT authentication. Packages are capped at 1 GB. Screenshots, avatars, and banners remain in Appwrite Storage.
5. Deploy the `appwrite-v2` directory as a Cloudflare Pages project/preview (build command empty; output directory `appwrite-v2`) or preview the branch with a Pages branch deployment.

## Included in the current V2 build

- Appwrite email/password registration, login, logout and password recovery.
- New profile creation plus profile editing, bio, accent colour, avatar and banner images.
- Public browsing, search, category filtering and sorting of approved add-ons.
- Mod detail view with screenshots, package downloads and creator links.
- All PC/Android packages use private GitHub Release assets through the Cloudflare Worker, regardless of file size; the website serves them through the Worker so GitHub links are not shown to visitors. Screenshots, avatars, and banners upload to Appwrite Storage.
- A deployed Appwrite Function, `aerosim-submit-mod`, handles mod submissions, comments, ratings and signed-in download counts. It derives identity from the authenticated Appwrite session, validates inputs, resets new upload permissions to private, and creates each mod as `pending_review` with `published=false`. Its source is stored in `appwrite-v2/functions/submit-mod/`.
- The `v2_mods`, `v2_comments` and `v2_ratings` tables restrict direct writes to the owner team; normal users write through the authenticated function. Pending mods are not publicly readable or editable by their submitter.
- Owner-only pending queue with approve/publish and reject actions.
- Public comments and one rating per user per mod, with rating averages shown in browse cards.
- Signed-in downloads are counted through the Appwrite Function.
- The existing Cloudflare Pages hostname and localhost are registered as Appwrite web platforms.

## Remaining operational limits

- All PC/Android packages are chunked to GitHub Releases (10 MB parts, up to 1 GB per file) and streamed back through the Cloudflare Worker. Appwrite Storage is reserved for images. The Worker requires its existing `GITHUB_TOKEN` secret.
- Guests can download approved files, but download counts are only incremented for signed-in users.
- Email delivery, including password recovery, depends on the project's Appwrite email provider being configured.
- A custom domain must also be added as an Appwrite web platform if the site uses one.
- This is a V2 replacement foundation, not a restoration of the old Supabase data. No old users, profiles, mods, comments, ratings or files are imported.

## Data policy

No old users, profiles, mods, comments, ratings, or files are imported. Do not delete the original Supabase project as part of this build; this V2 frontend simply does not call it.
