# AeroSim

AeroSim is the community add-on catalogue for Aerofly FS. The original single-page website is kept in `index.html`; the backend is Appwrite and large mod packages are delivered through the Cloudflare Worker and GitHub Releases.

## Architecture

- **Website:** Cloudflare Pages project `simaddons` (`simaddons.pages.dev`).
- **Authentication:** Appwrite email/password accounts, email verification and password recovery.
- **Database:** Appwrite TablesDB database `aerosim`.
- **Small assets:** Appwrite Storage bucket `aerosim-assets` for screenshots, avatars and profile banners.
- **Large packages:** Cloudflare Worker `aerosim-large-files-test` stores PC and Android package chunks as private GitHub Release assets and serves approved downloads.
- **Moderation:** New submissions are unpublished and remain in the owner review queue until an owner approves them.

## Repository files

- `index.html` — AeroSim website and original UI.
- `appwrite-bridge.js` — browser-side Appwrite client and compatibility adapter.
- `worker.js` — Cloudflare Worker for large-file upload, download and cleanup.

## Deployment notes

- Cloudflare Pages serves the repository root; no build command is required.
- The Appwrite Web platform must include the deployed website hostname.
- The Worker requires a Cloudflare secret named `GITHUB_TOKEN` with permission to create and manage releases/assets in this repository.
- Do not commit API keys, GitHub tokens, Appwrite secrets, or private user data.
- Appwrite function `aerosim-api` performs authenticated database operations and owner-only moderation.
