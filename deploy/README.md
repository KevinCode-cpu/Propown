# Propown production deployment

## Free Render preview

The root [Render Blueprint](../render.yaml) runs a single Docker web service in Singapore. Caddy sends `/api/v1/` and chat WebSockets to FastAPI and serves the TanStack Start frontend at the same HTTPS origin. Supabase holds the data and photographs. Render can spin down the free service when it has no inbound traffic. The API's availability worker runs while the service is up and picks up due work after startup. [Render free instances](https://render.com/docs/free)

1. Push the project to its private Git repository and connect that repository in **New → Blueprint** on Render. Confirm the `free` plan before creating the service. The Blueprint leaves automatic deploys off so an operator can review and trigger each release. [Render Blueprints](https://render.com/docs/infrastructure-as-code)
2. Set `DATABASE_URL` to the restricted `propown_app` connection for the existing Supabase project. Use the **Session pooler** host from the project's Connect dialog and the username `propown_app.PROJECT_REF` with port `5432`. Append `?sslmode=verify-full&sslrootcert=/app/supabase-ca.crt` to use the Supabase CA certificate included in the Render image. Keep the migration login outside the Render service. Supabase must already be at the repository's Alembic head before the release starts. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Copy the Firebase web app's `apiKey`, `authDomain`, `projectId` and `appId` into the corresponding `VITE_FIREBASE_*` settings. Enable Google sign-in in Firebase, then add the actual Render hostname to **Authentication → Settings → Authorized domains**. [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin)
4. In the Render service's **Environment → Secret Files**, add `firebase-admin.json` using the Firebase Admin SDK credential with permission to look up Firebase users. Render mounts this file as `/etc/secrets/firebase-admin.json`. After saving, rebuild and deploy so the frontend receives the public Firebase configuration. Add a JSON array to `CORS_ORIGINS` only if there are additional approved origins. [Render secret files](https://render.com/docs/configure-environment-variables#secret-files) · [Firebase Admin setup](https://firebase.google.com/docs/admin/setup)
5. Check `/api/v1/ready`, open **Buy Land**, then verify Google sign-in, a listing photo, and private chat with two accounts. Enable Firebase Phone and SMS billing when phone sign-in is ready. Checkout starts disabled. Enable live Razorpay only after its production account and webhook are ready.

### Razorpay UPI

Use an activated merchant account with UPI enabled and automatic capture configured. Razorpay Checkout presents UPI and its available app or QR flow. Test checkout and payment verification with test credentials against a separate development database before enabling live payments. On Render, add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in **Propown → Environment**, configure the signed webhook events in [Deploy and verify](#deploy-and-verify), and set `PAYMENT_MODE=razorpay_live` when the account is ready. A fresh service defaults to disabled checkout. [Razorpay UPI](https://razorpay.com/docs/payments/payment-methods/upi/)

### Manual UPI

Apply Alembic revision `0014_manual_upi` before deploying. Check that the bank-issued QR opens the intended receiving UPI account. In **Propown → Environment**, set `UPI_PAYEE_ID` to that account and `UPI_QR_PNG_BASE64` to the PNG bytes encoded as a single Base64 line. Use a PNG between 64 and 1,600 pixels in each dimension and keep the encoded value under 100,000 characters. Set `PAYMENT_MODE=manual_upi` to allow collection when an assigned administrator is ready to reconcile transfers.

Each participant opens **My Deals → Commission payment**, pays the displayed amount, and submits the 12-digit bank reference from their UPI app. In **Administration → Payments and refunds → UPI receipts awaiting review**, match the incoming credit, amount, and reference against the bank record before approving it. Propown unlocks contact details once both commissions are verified. For an approved refund, return the money to the original payer through the bank or UPI app and record the outgoing reference from the admin payment record. Avoid switching providers for deals with existing payment records.

## Vercel frontend

Import the same GitHub repository in Vercel and set the project root to `frontend`. Enable **Include source files outside of the Root Directory** because the frontend imports the shared contact-moderation rules from `backend`. Use `main` as the Vercel production branch and attach the chosen public domain to the Production environment so future `main` builds update the same URL. [Vercel monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq) · [Vercel and GitHub](https://vercel.com/docs/git/vercel-for-github)

### Live Vercel frontend

Use a [Vercel plan that allows commercial use](https://vercel.com/legal/terms#4-hobby-plan) for the commission-collecting marketplace.

For the standalone sign-in deployment, set `VITE_SIGN_IN_ONLY=true` and supply the four public `VITE_FIREBASE_*` web app settings. Add the exact deployment hostname in Firebase Authentication's **Authorized domains**. The sign-in page does not require an API URL. Remove the legacy `VITE_HOSTED_DEMO` setting when switching to the new variable.

Set `VITE_API_BASE_URL=https://propown.onrender.com/api/v1`, `VITE_USE_MOCK_API=false`, and the four public `VITE_FIREBASE_*` web app settings in Vercel's Production environment. The API URL also supplies the WebSocket host for chat. Keep the Firebase Admin credential, database connection string, and payment secrets on Render.

Once Vercel assigns the public domain, add that exact hostname in Firebase Authentication's **Authorized domains**. On Render, set `CORS_ORIGINS` to a JSON list containing the existing published origin and the new verified Vercel origin, then deploy. Use the same exact origins for HTTPS API requests and chat. To publish backend changes after a push, set the Render service's **Auto-Deploy** to **On Commit** for `main`. Apply any required Supabase migration before pushing a backend change that needs it. [Firebase authorized domains](https://firebase.google.com/docs/auth/web/google-signin) · [Render automatic deploys](https://render.com/docs/deploys#automatic-deploys)

## Docker Compose on Linux

The Compose stack runs on a Linux host with Docker Engine and the Compose plugin. Caddy terminates HTTPS and routes the TanStack Start frontend, FastAPI, and chat WebSockets under one hostname. Supabase hosts PostgreSQL and PostGIS. The migration job uses the Supabase owner URL. The API connects using the restricted `propown_app` role.

## Configure the host

1. Set a DNS record for the chosen app hostname. Allow inbound TCP 80 and 443 to reach Caddy for HTTPS. Keep SSH access restricted to your operator account. If the host already has a proxy or uses the `172.29.91.0/24` network, coordinate the ports and the trusted Caddy address before starting. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)
2. In your Firebase project, enable the Google provider and authorize the hostname. Enable the Phone provider and SMS for India when you are ready to send verification texts. Copy the web app configuration to the matching `FIREBASE_*` entries. Create a server credential that can look up Firebase users for revoked-token checks. Store its ADC configuration outside the source checkout and set `FIREBASE_ADC_FILE` to its absolute host path. Make the file readable by the API container's group 10001 and restrict it to its owner and that group. [Firebase phone sign-in](https://firebase.google.com/docs/auth/web/phone-auth) · [Firebase Admin setup](https://firebase.google.com/docs/admin/setup)
3. Set up the [Supabase project](../backend/README.md#connect-propown-to-supabase). Copy `deploy/.env.example` to `deploy/.env.production` on the host and restrict access with `chmod 600 deploy/.env.production`. Use the migration role's URL for `MIGRATION_DATABASE_URL` and the restricted `propown_app` URL for `DATABASE_URL`. Leave `PROPOWN_APP_DB_PASSWORD` unset when the API role is already provisioned. Keep the secret file outside Git.
4. Use `PHOTO_STORAGE=database` for a release whose database backups include photographs. To store new photos in S3, choose a private bucket in your region, enable Block Public Access, encryption and versioning, and set `PHOTO_STORAGE=s3`, `PHOTO_S3_BUCKET` and `PHOTO_S3_REGION`. Give the API identity `s3:GetObject` and `s3:PutObject` on the bucket's `listing-photos/*` prefix. The API serves all objects through the same listing visibility and account permission checks. Existing database-backed photos stay readable. [Amazon S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html)

## Deploy and verify

Run from the repository root:

```sh
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml config --quiet
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml build migrate web
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml up -d --wait
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml ps --all
```

The migration job finishes before the API starts. The API readiness check requires the migration head and PostGIS. The service also starts the scheduled availability worker. With live checkout configured, the same service starts the refund reconciliation worker.

Check that the site redirects HTTP to HTTPS and serves `/api/v1/ready`. Confirm sign-in on the real web hostname, upload a draft photo, publish the listing and verify that its photo becomes public. Use a second account to verify interest acceptance and the secure WebSocket for chat. Sign in with the chosen administrator and grant that Firebase UID from the host after the account exists:

```sh
docker compose --env-file deploy/.env.production -f deploy/compose.production.yaml exec api python -m app.admin.roles grant FIREBASE_UID
```

Keep checkout disabled through the initial HTTPS, OTP, and photo checks. In the activated Razorpay merchant account, enable automatic capture and set the public HTTPS `/api/v1/payments/razorpay/webhook` endpoint. Subscribe to `order.paid`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, and `refund.failed`. Set the live merchant credentials and live webhook signing secret on the host, set `PAYMENT_MODE=razorpay_live`, then recreate the API service. Verify a separately authorized controlled payment and refund against the merchant ledger before inviting users to pay. [Razorpay webhook verification](https://razorpay.com/docs/webhooks/validate-test/) · [Razorpay live API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/)

## Operations and recovery

- Monitor the public HTTPS homepage and `/api/v1/ready` from outside the host. Alert on failed readiness, sustained HTTP 5xx responses, disk warnings and repeated worker exceptions. Rotate container logs with the Compose settings and forward them to your monitoring service when available.
- Use the [Supabase backup and restore options](https://supabase.com/docs/guides/platform/backups) available for your project. If you manage your own logical backups, `sh deploy/backup.sh /private/propown-backups` uses `pg_dump` and a protected `PGSERVICE` connection to back up the `propown` schema. Keep verified copies in encrypted storage and test restores in a separate Supabase project with PostGIS enabled in `extensions`. Record the deployed release alongside the backup.
- Keep the S3 bucket or a versioned copy with the database backups if using object storage. Database restores may refer to keys from an earlier snapshot. Retain unreferenced objects through the applicable recovery window and reconcile against retained backups before deleting them.
- Before an update, take a backup, review the migration, and stop the proxy and API for schema changes. Build the replacement images and repeat the deployment checks. Restore a compatible backup in a separate database if the schema change cannot be reversed safely.

Run the development fixtures and seed script against a separate database. Production starts with the migrated schema and the data you import or create there.
