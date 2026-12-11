# CU Library

A password-gated B.Com study library with an interactive Three.js bookshelf, semester and subject browsing, chapter PDFs, and an independently password-gated admin area at `/admin`. The six built-in starter guides are original study material, not official University of Calcutta publications or a complete syllabus.

## Run locally

Use Node 24 and npm. Run the commands from the existing checkout.

```sh
npm ci
cp -n .env.example .env
chmod 600 .env
${EDITOR:-nano} .env
npm run build
npm start
```

Set two different passwords of at least 12 characters. Set `COOKIE_SECURE=false` for local HTTP and use `http://localhost:3000`. For frontend development, use `npm run server` in one shell and `npm run dev` in another. The Vite development proxy expects port 3000.

Leave all R2 settings blank to use the built-in guides without uploads. The student password unlocks the library only. The admin password also grants library access. The lock button in the library ends both sessions if you are signed in as an admin.

## Connect Cloudflare R2

1. Revoke any R2 credential pasted in chat. Create a replacement **Object Read & Write** token scoped to the bucket you want to use.
2. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in the server's `.env`. Paste the values as issued by Cloudflare.
3. Generate `R2_ENCRYPTION_KEY` once with `openssl rand -hex 32`. Keep a secure backup of this key and the SQLite catalog. Replacing the encryption key without migrating existing objects makes those PDFs unreadable.
4. Restart the app, sign in at `/admin`, add a book, then upload each chapter PDF in reading order. The upload limit is 24 MiB per chapter.

The app uses the S3-compatible R2 endpoint and stores authenticated AES-256-GCM ciphertext under `cu-bcom-library/v1/` by default. It never uses the bucket's public URL. A dedicated private bucket is preferable, but the app does not change any existing bucket settings or touch objects outside its configured prefix. Restrict the token to the chosen bucket. Upload only material you have permission to distribute.

## Deploy alongside existing VPS projects

Requires Docker with Compose. These commands create one distinct Compose project, a named catalog volume, and a listener bound only to localhost. Keep the current web server and other projects running.

```sh
cd ~
git clone https://github.com/shonkuweb/CALCUTTA-UNIVERSITY-BCOM-BOOKS.git cu-bcom-library
cd cu-bcom-library
cp -n .env.example .env
chmod 600 .env
${EDITOR:-nano} .env
ss -ltn '( sport = :43172 )'
docker compose up -d --build --wait
curl --fail http://127.0.0.1:43172/api/health
```

If the port check shows a listener, pick an unused port, set `CU_HOST_PORT` in `.env`, and use that port in the health check and reverse proxy. Configure a dedicated hostname using your existing HTTPS reverse proxy. For Nginx, use [the example location](deploy/nginx.conf.example) in that hostname's HTTPS virtual host. Validate and gracefully reload Nginx with `sudo nginx -t && sudo systemctl reload nginx`. Keep the app port bound to loopback. Compose enables trust for one reverse-proxy hop. Configure that proxy to overwrite `X-Forwarded-For` with the client's IP and keep HTTPS cookies enabled. Give students the library password and reserve the separate admin password for staff.

### Update an existing deployment

```sh
cd ~/cu-bcom-library
git pull --ff-only origin main
docker compose up -d --build --wait
docker compose ps
curl --fail http://127.0.0.1:43172/api/health
```

These commands target only the library project. They preserve the catalog volume and `.env`. Back up SQLite using an online SQLite backup or with the library stopped. A database copy taken during writes needs its corresponding WAL. Never remove the catalog volume during upgrades.

### Tests

Run `npm test` for the API integration test, including a chapter round trip through the actual encryption adapter with an in-memory S3 substitute. Run `npm run test:browser` after building to test the student and admin workflows in Chromium. Install Playwright's browser with `npx playwright install chromium` or set `CU_TEST_CHROMIUM` to a compatible Chromium executable. The tests do not use live R2 credentials.
