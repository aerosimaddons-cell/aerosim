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
4. Confirm the existing bucket `aerosim-mods` is enabled. Its current maximum file size is 50 MB; the V2 upload form enforces that limit.
5. Deploy the `appwrite-v2` directory as a Cloudflare Pages project/preview (build command empty; output directory `appwrite-v2`) or preview the branch with a Pages branch deployment.

## Included in this first V2 build

- Appwrite email/password registration, login, logout and password recovery.
- Fresh profile creation on signup.
- Public browsing/search/filter/sort of approved add-ons.
- Mod package and screenshot uploads to Appwrite Storage.
- Every new submission is created with `status=pending_review` and `published=false`.
- Owner-only pending queue, approve/publish and reject actions.
- File permissions are widened to public read only after approval.
- Table-level read access is not public; row-level permissions keep pending submissions private.

## Not yet finished

- The V2 page is a functional foundation, not a feature-for-feature replacement of the old 294 KB page.
- Comments and ratings tables are provisioned but their UI/actions still need to be wired.
- Profile editing/avatar/banner UI, detailed mod pages, download-count atomicity, upload progress, and large-file (>50 MB) chunked upload support are not included yet.
- The owner team must be populated with the correct new account before moderation can work.
- Do not switch the live Pages production branch to this build until the remaining features and security checks are completed.

## Data policy

No old users, profiles, mods, comments, ratings, or files are imported. Do not delete the original Supabase project as part of this build; this V2 frontend simply does not call it.
