# Propown FastAPI backend

FastAPI serves the public property catalog, verified accounts, seller listings, buyer interest requests, and private chat. PostgreSQL stores profiles, listings, processed photographs, requests, messages, read receipts, and in-app notifications. PostGIS handles radius searches and stores private listing geometry. Alembic manages the schema.

## Production deployment

The [production runbook](../deploy/README.md) covers HTTPS, PostGIS, Firebase, private photo storage, payments and backups.

## Connect Propown to Supabase

Create a dedicated Supabase project for Propown. Disable the project's **Data API** because the browser uses FastAPI for application data. Copy the **Session pooler** URL from **Connect** in the Supabase dashboard. It uses port `5432` and works over IPv4. A direct connection on port `5432` is also supported on a network that can reach it. Keep the project reference and pooler host exactly as shown in the dashboard. [Supabase Postgres connections](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Data API settings](https://supabase.com/docs/guides/api/securing-your-api#disable-the-data-api)

Use Python 3.12. From the workspace root in PowerShell, create the virtual environment and install the backend dependencies if needed.

```powershell
python -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
Set-Location backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Set `MIGRATION_DATABASE_URL` in the local `backend/.env` to the login that owns the private `propown` schema. In the existing Propown project this is `propown_migrator`. The migration and API logins both need `USAGE` on the `extensions` schema for PostGIS. To initialize a fresh project, use its owner connection and pass a generated password for `propown_app` as `PROPOWN_APP_DB_PASSWORD`. Run `python -m app.deploy_db` from `backend` using the virtual environment. The command applies Alembic and grants the restricted API role access to the application tables. Keep all database credentials out of Git and the browser.

Set `DATABASE_URL` in `backend/.env` to the session pooler connection for the `propown_app` role. Use the same project reference, host, and port as the owner URL. Use the new app password and keep both URI values private.

```dotenv
DATABASE_URL=postgresql://propown_app.PROJECT_REF:APP_PASSWORD@POOLER_HOST:5432/postgres?sslmode=require
```

Start FastAPI from `backend` and open the [readiness check](http://127.0.0.1:8000/api/v1/ready). It reports ready once FastAPI can reach the current database schema and PostGIS. A new project starts with an empty catalog. The seed command `python -m app.seed_catalog` is for a separate development database with fictional listings.

```powershell
& ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws-max-size 16384
```

Run the frontend from the repository root in a separate terminal.

```powershell
Set-Location frontend
$env:VITE_USE_MOCK_API = "false"
$env:VITE_API_BASE_URL = "http://127.0.0.1:8000/api/v1"
bun run dev --host 127.0.0.1 --port 5175 --strictPort
```

Open [Buy Land](http://127.0.0.1:5175/buy) or the [interactive API docs](http://127.0.0.1:8000/docs). The environment example allows frontend origins on port 5175. Set `CORS_ORIGINS` to the exact origins you use.

## Move an existing Propown database to Supabase

Prepare Supabase with `python -m app.deploy_db` before starting the API on it. Keep a backup of the old database and pause application writes before importing. Set `SOURCE_DATABASE_URL` in the terminal to the local database's connection string and run `python -m app.import_local_database` from `backend`. The importer copies the existing application rows, checks table row counts, preserves allocated identity values, and refuses to overwrite a populated target. Keep the old database available until the readiness check, catalog, and account smoke checks pass on Supabase. Existing account records reference their original Firebase project and UIDs.

For FastAPI on Render, put the restricted Supabase session pooler `DATABASE_URL` in the service's environment settings. Run the owner migration separately before deploying the updated API. [Render environment variables](https://render.com/docs/configure-environment-variables)

## Run Google and mobile sign-in

For a local test, install the [Firebase CLI](https://firebase.google.com/docs/cli) and run the Auth emulator from `backend`.

```powershell
firebase emulators:start --only auth --project demo-propown
```

Set these variables in the terminal that launches Uvicorn.

```powershell
$env:FIREBASE_PROJECT_ID = "demo-propown"
$env:FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
$env:ALLOW_FIREBASE_EMULATOR = "true"
```

Set these variables in the terminal that launches Vite, alongside `VITE_USE_MOCK_API=false`.

```powershell
$env:VITE_FIREBASE_API_KEY = "fake-firebase-emulator-key"
$env:VITE_FIREBASE_AUTH_DOMAIN = "demo-propown.firebaseapp.com"
$env:VITE_FIREBASE_PROJECT_ID = "demo-propown"
$env:VITE_FIREBASE_APP_ID = "1:123456789:web:123456789"
$env:VITE_FIREBASE_AUTH_EMULATOR_URL = "http://127.0.0.1:9099"
```

Use a fictional Indian mobile number such as `6000000001`. Click **Send OTP**. When the frontend and emulator both run on loopback with a `demo-` project, Propown fills in the test code on the same page. If needed, copy it from the Firebase CLI or the [local verification-code endpoint](http://127.0.0.1:9099/emulator/v1/projects/demo-propown/verificationCodes). Click **Verify OTP**, then complete your profile if prompted.

To test interest requests and chat, publish a listing with one account and open its public link with a second account in a separate browser profile or private window. Send an interest request as the second account. Return to the seller account, open **Notifications**, and accept the request in **Received Requests**. Both accounts can open the same private conversation in **Messages** and exchange texts. Seeded sample listings have no seller account and cannot receive requests.

Use **Continue with Google** in the Auth emulator to test with a fictional Google account. On a hosted build, enable Google in Firebase Authentication, set the provider support email, and authorize your frontend hostname. For real SMS, enable the Phone provider, configure SMS for India, and set up Firebase billing. Supply the Firebase web app's public configuration through `VITE_FIREBASE_*`, and set `FIREBASE_PROJECT_ID` and Google Application Default Credentials for FastAPI. The backend identity needs permission to look up Firebase users for revocation checks. Remove the emulator host variables and leave `ALLOW_FIREBASE_EMULATOR=false`. Firebase is used for authentication. For configuration details, see the [Firebase Google setup](https://firebase.google.com/docs/auth/web/google-signin), [Firebase phone setup](https://firebase.google.com/docs/auth/web/phone-auth) and [Firebase Admin setup](https://firebase.google.com/docs/admin/setup).

Accounts use the Firebase UID. Users can add the other sign-in method from **My Profile** to keep their existing listings and deals. Propown shares the verified mobile number, or the verified Google email when there is no verified phone, only after the existing mutual payment checks.

## Test commission payments

Use a development database and fictional accounts in the loopback Firebase Auth emulator with a `demo-` project ID. Payment testing is disabled by default.

- Set `PAYMENT_MODE=local_test` for an entirely local simulation. Both participants open the confirmed agreement in **My Deals** and choose **Simulate Test Payment** on their own accounts.
- Set `PAYMENT_MODE=razorpay_test` on FastAPI to exercise Razorpay Checkout. Set `RAZORPAY_KEY_ID` to a test key and supply `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` through the server environment or the ignored `backend/.env` file. Configure automatic capture in Razorpay Test Mode. Add a test webhook at an HTTPS endpoint that routes to `/api/v1/payments/razorpay/webhook`, with `payment.captured`, `payment.failed`, and `order.paid` events. [Razorpay test checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook verification](https://razorpay.com/docs/webhooks/validate-test/)

Use a fresh agreement when switching providers. Commissions below the checkout minimum of ₹1 stay locked. Razorpay orders use the amount recorded in the deal snapshot, and FastAPI verifies the stored order, payment signature, currency, amount, and capture before marking a payment verified. It can reconcile a payment from Razorpay if the browser callback was interrupted. Both verified payments authorize private contact and property geometry for the two participants and reserve the listing. The public catalog omits reserved listings. A seller can mark the listing sold explicitly from **My Listings**. [Razorpay Orders API minimum](https://razorpay.com/docs/api/orders/create/)

## Seller availability reminders

FastAPI runs a background availability job every minute while the server is running. PostgreSQL stores each reminder and its response. Overdue work resumes on startup. Multiple API workers can share the queue. Owners receive in-app notifications for their published listings and reservations. In **My Listings**, **Check availability** opens a check immediately. The same check also appears in **Notifications** with the plot name, district, area and unit.

The default first check is 30 days after confirmation for an available listing and 7 days for a reservation or negotiation. The seller receives another reminder every 7 days while a check is open. An available listing disappears from public search after 7 days from the first unanswered reminder and shows **Awaiting Confirmation** in My Listings. Reading a notification leaves the check open. The backend settings `AVAILABILITY_ACTIVE_DAYS`, `AVAILABILITY_RESERVED_DAYS`, `AVAILABILITY_REPEAT_DAYS`, and `AVAILABILITY_GRACE_DAYS` accept positive numbers of days.

**Yes, sold** requires seller confirmation and ends reminders. **Transaction in progress** hides the plot and schedules a follow-up. An existing agreement awaiting commission payments can continue checkout. **No, still available** renews an eligible listing. An active deal with unlocked contacts keeps its reservation until the participants resolve it. After mutual cancellation the seller can republish from My Listings. The owner's availability history records seller responses and status changes with their times. Earlier listings begin with their status at migration.

## Cancellations, refunds and live checkout

Open **My Deals**, choose **View Deal**, then **Cancellation and refunds**. An unpaid deal can close immediately. Before contacts unlock, cancellation refunds the sole payer in full. After unlock, each participant files their own ticket. The second ticket closes the deal and queues a refund of each commission less a 10% deduction rounded to the nearest paisa. A reserved listing becomes inactive until its seller confirms availability. A sold or withdrawn listing keeps its status. A single ticket creates an in-app notification with a link for the other participant.

FastAPI commits eligibility and each refund obligation before calling the provider. Its background worker checks durable queued and pending records when the server is running and resumes after restart. It matches the payment, amount, currency and receipt and reuses the same refund idempotency key across retries. The refund page shows the payer's deduction, amount, gateway status and reference. Configure `REFUND_DEADLINE_DAYS` to count from contact authorization when a standard window is agreed. The default has no cutoff. Payments from both sides without contact authorization, a previous external refund, and requests outside the configured window require individual review. Monitor `deal_resolutions` for REVIEW or AWAITING_OTHER_PARTY and `commission_refunds` for FAILED or REVIEW using the deal or refund reference. Reconcile the payment and refund in the merchant dashboard before any manual adjustment. [Razorpay refunds](https://razorpay.com/docs/api/refunds/create-normal)

For real-money integration, use a separate production database, run `alembic upgrade head`, configure production Firebase phone authentication as described above, and set `PAYMENT_MODE=razorpay_live` **only on the production backend**. Set the activated merchant's `rzp_live_` key ID, key secret and live webhook signing secret in the server environment. Set the allowed web origin and frontend API URL to the deployed HTTPS origins and enable automatic capture. In the matching Razorpay mode, subscribe the public HTTPS `/api/v1/payments/razorpay/webhook` to `order.paid`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, and `refund.failed`. Keep the API running for background refund reconciliation. The local OTP emulator and simulated payments are for the separate development database. [Razorpay keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/) · [Refund webhooks](https://razorpay.com/docs/webhooks/refunds/)

## Administration

The protected **Administration** page is at `/admin`. Sign in and complete the account profile first. A database operator can grant the role using the exact Firebase UID from the matching Firebase project. Run the command from `backend` with its configured PostgreSQL connection.

```powershell
& ..\.venv\Scripts\python.exe -m app.admin.roles grant FIREBASE_UID
```

Use `revoke` to remove access. FastAPI checks the role on every admin request. Role changes, account suspension and restoration, listing moderation, report and dispute decisions, and access to reported messages go into the append-only audit log. An administrator role must be revoked before the account can be suspended.

Signed-in users can report a public listing or a participant from an accepted conversation. Chat message reports can attach only the counterpart's message in that conversation. An admin can open the specific evidence and remove it from the participant chat. The contact-sharing queue records the attempted sender, conversation and timestamp. Listing review includes photos and flags other listings whose drawn boundaries overlap by at least 65%. A listing hold applies independently of seller availability. Suspending an account hides its public listings while the suspension is active.

Participants can open and follow their own disputes from a deal's cancellation and refund page. Administrators can review deals, commission orders, refund tickets, gateway refund status and payout references, and record case outcomes. Case decisions do not initiate money movement. Financial totals appear per provider. The notification view shows delivery to the in-app inbox, read status and availability responses.

## API and data

| Route | Behavior |
| --- | --- |
| `GET /api/v1/health` | Checks that the API process is responding. |
| `GET /api/v1/ready` | Confirms that PostgreSQL has the required migrations and PostGIS. |
| `GET /api/v1/properties` | Lists available properties. Accepts location, category, price, area, measurement unit, radius, sorting and pagination parameters. |
| `GET /api/v1/properties/filters/districts?state=…` | Lists districts with available properties in the state, including seller-entered district names. |
| `GET /api/v1/properties/{property_id}` | Returns one available property. Missing and non-public properties return 404. |
| `GET/PUT /api/v1/users/me` | Creates or retrieves the verified account and saves its profile. |
| `GET /api/v1/seller/properties` | Lists the signed-in seller’s properties. |
| `GET/POST/PUT /api/v1/seller/properties/{listing_id}` | Reads, creates, or updates a seller-owned listing. Writes accept multipart form data with a JSON `listing` part and optional `photos` parts. |
| `PATCH /api/v1/seller/properties/{listing_id}/status` | Applies explicit seller actions such as availability confirmation, withdrawal, and marking sold. |
| `GET /api/v1/property-photos/{photo_id}` | Serves a processed image while the listing is publicly available. |
| `GET/POST /api/v1/interest-requests` | Lists the authenticated user's sent or received requests, or submits a new request with a retry key. |
| `GET /api/v1/interest-requests/by-property/{property_id}` | Returns the current user's eligibility and latest request for a property. |
| `PATCH /api/v1/interest-requests/{request_id}` | Lets a seller accept or reject a pending request, or lets its buyer withdraw it. |
| `GET /api/v1/conversations/{conversation_id}` | Returns a private conversation summary to the buyer or seller. |
| `GET /api/v1/conversations` | Lists the signed-in user's conversations with unread counts. |
| `GET /api/v1/conversations/unread-count` | Returns the signed-in user's unread message count. |
| `GET/POST /api/v1/conversations/{conversation_id}/messages` | Pages through private history or sends a text message with a submission key for safe retries. |
| `PATCH /api/v1/conversations/{conversation_id}/read` | Advances that participant's read receipt through a message in the conversation. |
| `GET /api/v1/conversations/{conversation_id}/negotiation` | Reads the active offer, offer history, and confirmed deal for a conversation. |
| `POST /api/v1/conversations/{conversation_id}/offers` | Makes an offer or counters the other participant's pending offer. |
| `PATCH /api/v1/conversations/{conversation_id}/offers/{offer_id}` | Accepts, rejects, withdraws, or confirms the specified offer. |
| `GET /api/v1/deals` and `GET /api/v1/deals/{deal_id}` | Read confirmed agreements as a participant. |
| `GET /api/v1/deals/{deal_id}/payments` | Reads both commission statuses and contact-access eligibility as a participant. |
| `POST /api/v1/deals/{deal_id}/payments/order`, `/verify`, `/refresh` | Opens checkout with the configured provider, verifies its callback, and reconciles the caller's commission. |
| `POST /api/v1/deals/{deal_id}/payments/simulate` | Simulates the caller's commission in local test mode. |
| `POST /api/v1/payments/razorpay/webhook` | Authenticates and reconciles Razorpay events for the configured provider. |
| `GET/POST /api/v1/deals/{deal_id}/refunds` | Reads participant-specific eligibility and tracking, or submits the caller’s cancellation, ticket or review request. |
| `GET /api/v1/deals/{deal_id}/contact` | Returns the counterpart's contact details and exact property geometry after authorization. |
| `WS /api/v1/conversations/{conversation_id}/ws` | Signals new activity to an authenticated participant. |
| `POST /api/v1/seller/properties/{id}/availability-check` | Opens or returns the seller's current availability check. |
| `POST /api/v1/notifications/{id}/availability` | Records the owner's `sold`, `in_progress`, or `available` response. |
| `GET /api/v1/seller/properties/{id}/availability-history` | Lists the owner's property status changes and responses, newest first. |
| `GET /api/v1/notifications` | Lists the current user's notifications. The adjacent `/unread-count` endpoint returns the unread count. |
| `PATCH /api/v1/notifications/{notification_id}/read` | Marks one owned notification as read. The `/notifications/read-all` endpoint marks all owned notifications as read. |

The catalog list response contains `items`, `total`, `next_offset` and an approximate search `origin` when available. Listing points use latitude followed by longitude. GeoJSON polygon coordinates follow longitude then latitude. Public points have one decimal degree of precision. Exact points, boundaries, and draft photos are available through the seller’s authenticated routes. The backend accepts up to five JPG, PNG, or WebP images per listing, each up to 5 MB. Images are normalized to WebP with metadata removed. Katha and Bigha use their original units while regional conversion values are pending.

Only one pending or accepted request can exist for a buyer and listing. Withdrawal and rejection allow a new request. Retries with the same submission key preserve the original request. Acceptance creates the private conversation and buyer notification in one transaction. Marking a listing sold or withdrawing it closes outstanding pending requests. Participant responses use anonymous roles and omit identity, contact details, and exact property coordinates.

Chat clients send the Firebase ID token in the first WebSocket JSON frame as `{"token":"…"}`. FastAPI checks the frontend origin and conversation membership. It sends `ready` and `changed` events, and the client fetches the latest messages, read receipts, and negotiation state over authenticated REST. Updates come from PostgreSQL and work across Uvicorn workers. WebSocket sessions reconnect periodically to reverify the token.

After an offer is accepted, the buyer and seller confirm the same terms independently. The second confirmation writes an immutable preliminary agreement with the area, unit, conversion basis, and price quoted in the offer. FastAPI multiplies area by price per unit using Decimal arithmetic and rounds the total to the nearest paisa, with ties rounded up. It applies 0.05% to that total for each party and rounds each commission the same way. Katha and Bigha offers use the existing listing unit and retain the district and state without a square metre factor. The current workflow permits one active confirmed agreement per listing and retains the snapshots of cancelled agreements.

## Verification and remaining modules

Run `python -m pytest -q` from `backend` with the virtual environment active. Set `TEST_DATABASE_URL` to a migrated local PostgreSQL/PostGIS database to include integration checks, which use temporary tables. Leave it unset for the basic API checks.

Phase 14 verifies sign-in, participant isolation, admin roles, PostGIS discovery, real-time chat, listing availability, and the commission and refund rules. Run the frontend suite with `npm test` from `frontend`. Run `npm run build` for the client and server build. The local browser flow uses Firebase Auth Emulator and simulated commission payments. The backend suite verifies Razorpay requests and signed events using a mocked provider. Production SMS, HTTPS and real Razorpay settlement require deployment configuration.

FastAPI limits requests per client and worker. It also enforces shared PostgreSQL limits per verified account for chat, reports and disputes, checkout, and listing writes. Signed Razorpay webhooks use their signature, body size and idempotency checks. Configure proxy-level throttling and trusted forwarded addresses when deploying behind a load balancer. Firebase Auth Emulator works with a loopback host, explicit opt-in, and a `demo-` Firebase project.

FastAPI checks anonymous chat before storing or delivering a message. Chat accepts only text. The filter covers multilingual phone numbers, common digit substitutions and simple arithmetic, disguised or split email addresses and URLs, social handoffs, common encodings, and explicit identity or off-site meeting cues. It checks up to twelve messages from the same sender within ten minutes for split numbers, and up to five short neighboring messages for split links and handoffs. The browser demo uses the same rule data and test cases. The rules run locally and will miss ambiguous names, unstated intent, and arbitrary codes.

The multilingual vocabulary combines Propown spellings with number words from 84 Unicode CLDR 48 locale files. Bare domain detection uses a bundled IANA suffix snapshot with Unicode and Punycode forms. [Unicode CLDR data](https://github.com/unicode-org/cldr/tree/release-48/common/rbnf) · [Data license](../frontend/public/third-party/cldr-license.txt) · [IANA root zone files](https://www.iana.org/domains/root/files)

Refresh the vocabulary from a CLDR core archive with `python backend/scripts/build_contact_lexicon.py path/to/core.zip --release 48` from the repository root. The generated vocabulary loads locally at runtime.

Automated photo OCR and QR detection are pending. See the [project specification](../PROJECT_SPEC.md) for the full business rules.
