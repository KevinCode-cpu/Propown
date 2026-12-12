# Propown

An Indian land marketplace frontend built with React 19, TypeScript, TanStack Start, Tailwind CSS, shadcn/ui, React Hook Form, Zod, Leaflet and Sonner.

## Run locally

Follow the [FastAPI and PostgreSQL setup](../backend/README.md), install frontend dependencies with `bun install`, then run `bun run dev`. Run tests with `bunx vitest run --maxWorkers=2`.

This Lovable template uses TanStack Router, not React Router DOM. File-based routes support dedicated pages, direct URLs and browser navigation.

## Demonstration mode

The [hosted ProPown demo](https://propown-0.vercel.app/) uses sample data stored in your browser and simulates payments.

Set `VITE_USE_MOCK_API=true` in the Vite development environment to opt in. Demonstration mode simulates authentication, negotiation, payments and support. It stores fictional data under `propown-demo-v1` in this browser. Clear that browser-storage key to reset the demonstration.

Sign in with **Demo Buyer** or **Demo Seller** on `/login`. These represent two separate fictional people. Each individual account can buy and sell; Buying/Selling dashboard tabs do not create separate registrations. The top-right account menu switches between the two demonstration participants.

The optional demo phone flow uses number `9999999999` and code `123456`, explicitly without SMS verification.

### Connected journey

1. Buyer: browse `/buy`, open a listing, save it or send interest.
2. Switch to Demo Seller; accept the request on `/requests`.
3. Open the conversation, send messages and create a structured offer.
4. Switch to the other party and accept the offer.
5. Both parties independently confirm the deal on `/deals/:dealId`.
6. Each party independently simulates their commission payment.
7. Contacts unlock only after both payments. Fictional, non-callable identities are shown. Land becomes Reserved, never automatically Sold.
8. Seller confirms availability or explicitly marks Sold through `/notifications` or `/my-listings`.
9. Cancellation before unlocking refunds the only payer 100%. After unlocking both independent refund tickets are required, with a 10% commission deduction and 90% refund. The first ticket notifies the other participant. The demo rounds the commission and deduction to the nearest paise and refunds the remaining balance.

## Pages

Public: `/`, `/buy`, `/properties/:propertyId`, `/how-it-works`, `/commission`, `/about`, `/privacy`, `/terms`, `/safety`, `/help`.

Sign-in: `/login`, `/register`, `/verify-otp`; profile completion: `/complete-profile`.

Account: `/dashboard`, `/sell`, `/my-listings`, `/my-listings/:propertyId/edit`, `/saved`, `/requests`, `/messages`, `/messages/:conversationId`, `/deals`, `/deals/:dealId`, `/deals/:dealId/payment`, `/deals/:dealId/contact`, `/deals/:dealId/refund`, `/payments`, `/notifications`, `/profile`, `/settings`.

Advanced administration is intentionally deferred by the extension brief. Legal text is provisional.

## FastAPI mode

Propown uses FastAPI in development and production by default. Use `VITE_API_BASE_URL` to point to your API. The home page, Buy Land and property detail pages load catalog data from FastAPI through the shared Axios client and TanStack Query.

Replace the named frontend services with agreed REST contracts, retaining shared types and query invalidation across pages. The real backend must enforce authorization, chat moderation, deal snapshots, commission calculation, payment verification, refund eligibility, private contact/boundary disclosure and property status. Frontend guards and moderation are demonstration conveniences, not security controls.

FastAPI verifies Firebase ID tokens from Google or mobile sign-in and enforces listing ownership. Account profiles and listings are stored in PostgreSQL. See the [backend setup](../backend/README.md#run-google-and-mobile-sign-in) to connect a real Firebase project or use the emulator for local testing.

On a seller-published listing, a signed-in buyer can send an interest request. Both parties can track it in **Interest Requests** and see updates in **Notifications**. Acceptance opens a private chat under **Messages** with history, read receipts, and unread counts. The front end uses the API origin for the WebSocket by default. Set `VITE_WS_BASE_URL` when the WebSocket is served from a different origin or path.

FastAPI blocks common contact details in chat, including phone numbers written in words or split across recent messages. The browser-local demo uses the same multilingual rules file from the repository. Keep `backend/app/chat/contact-rules.json` available when building the frontend.

Razorpay orders and real payment verification must be handled by FastAPI, not the browser.

## Maps and imagery

Leaflet loads only in the browser and uses OpenStreetMap tiles with attribution. Public maps and distance filters use approximate listing coordinates. Search can use a coarse device location, a state centre, or the approximate centre of matching listings. A seller can draw, save and reopen a GeoJSON-compatible boundary in the listing editor. The demo stores boundaries separately in this browser. Live storage and authorized disclosure remain part of the backend integration.

The six built-in sample listings use generated plot photographs from `public/sample-plots`. Each sample photo is labeled on cards and listing pages. Seller-uploaded photos are shown where available, and listings without photos use the shared placeholder. [Image generation prompts](sample-plot-prompts.md)

## Current limitations

Real SMS awaits the project's Firebase configuration. Structured offers, Razorpay, authorized disclosure after payment, advanced moderation, and support delivery are pending. Regional Katha/Bigha conversions depend on regional conversion values. Notification permission controls do not imply push delivery. Original homepage/photo preservation is waiting on source assets.
