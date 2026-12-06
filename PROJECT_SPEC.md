# PROPOWN — Complete Project Specification

## 1. Project Introduction

**Project Name:** Propown

**Project Type:** Full-stack, location-based, commission-driven land buying and selling marketplace.

**Target Market:** India, initially focusing on regions such as Ramgarh, Ranchi, Hazaribagh, Bokaro and other districts of Jharkhand, with the architecture designed to support nationwide expansion.

**Core Objective:** Eliminate the dependency on traditional local land brokers for discovering land and connecting buyers with sellers.

Propown provides a digital marketplace where landowners can advertise their properties, buyers can discover suitable land, both parties can negotiate anonymously, and after mutually confirming a preliminary deal value and paying a small platform commission, they can unlock each other's contact information.

Propown does not purchase or sell land itself. It acts as a digital connection and negotiation platform.

---

## 2. Problem Statement

In India, particularly in smaller cities, towns and rural areas, land buying and selling is largely dependent on local mediators and property brokers.

A person willing to sell land often struggles to find suitable buyers. Similarly, a buyer searching for land in a particular location may not know which landowners are willing to sell.

Traditional mediators solve this connectivity problem but may charge significant commissions.

### Example

A landowner in Ramgarh wants to sell 15 Dismil of residential land for ₹22.5 lakh.

A buyer living in Ranchi wants to purchase land in Ramgarh but does not know about this landowner.

A traditional mediator connects both parties and charges a commission.

Propown digitizes this connection process and facilitates direct communication at a transparent, comparatively small platform fee.

---

## 3. Proposed Solution

Develop a full-stack web application that allows users to:

- Automatically detect their geographical location with permission.
- Manually select a preferred location.
- Discover nearby available land.
- Browse properties according to budget, area, category and distance.
- Select preferred land measurement units.
- Advertise land with photographs, prices, descriptions and geographical boundaries.
- Send and receive interest requests.
- Communicate anonymously through in-app text chat.
- Negotiate land prices through structured offers.
- Mutually confirm a preliminary deal value.
- Pay a transparent platform commission.
- Unlock contact information after successful payment from both parties.
- Request refunds if transactions are cancelled.
- Confirm land availability through actionable notifications.

The remaining physical and legal transaction takes place independently between the buyer and seller.

---

## 4. Finalized Technology Stack

### Frontend

- React.js — frontend UI library.
- TypeScript — typed JavaScript for maintainable frontend development.
- Vite — frontend build and development tool.
- Tailwind CSS — styling framework.
- shadcn/ui — reusable UI components.
- React Router DOM — page navigation.
- Axios — HTTP API communication.
- TanStack Query — server state and API data management.
- React Hook Form — form management.
- Zod — frontend input validation.
- React Leaflet — interactive geographical maps.
- Leaflet Draw or compatible library — polygon boundary drawing.
- Lucide React — icons.
- Recharts — dashboard visualizations.

The frontend may initially be generated using Lovable. Inspect the existing frontend before making changes. Preserve working components and integrate the backend without unnecessarily rebuilding the UI.

### Backend

- Python.
- FastAPI — REST API and backend framework.
- Uvicorn — ASGI application server.
- Pydantic — request and response validation.
- SQLAlchemy — object-relational mapping.
- Alembic — database migrations.
- Firebase Admin SDK — authentication token verification.
- WebSockets — real-time messaging.
- Razorpay — proposed payment gateway for platform commissions and refunds.

### Database

- PostgreSQL — primary relational database.
- PostGIS — geographical data, distance searches and polygon operations.
- GeoAlchemy2 — proposed SQLAlchemy integration with PostGIS.

### Authentication

- Firebase Authentication.
- Mobile number and SMS OTP verification.
- Firebase JavaScript SDK on the frontend.
- Firebase Admin Python SDK on the backend.

### AI and security

- Python Regular Expressions.
- Text normalization.
- Natural Language Processing.
- Pretrained language models, if required.
- Conversation-level contact-sharing detection.
- Image text and QR code detection for listing moderation.
- Backend role-based authorization.

### Additional infrastructure

- Git and GitHub for version control.
- Swagger UI and Postman for API testing.
- Object storage for uploaded land photographs.
- Scheduled background jobs for availability reminders.
- Web Push and in-app notifications.
- Redis and Celery may be introduced if necessary for background processing and scaling.
- Docker may be introduced for deployment consistency.

Do not introduce unnecessary infrastructure during the initial MVP.

---

## 5. Mandatory Architectural Restrictions

The application must use FastAPI as the primary backend and PostgreSQL as the primary database.

Do not introduce:

- Supabase.
- Lovable Cloud backend.
- Firebase Firestore.
- Firebase Realtime Database.
- Firebase Cloud Functions.
- An additional application database without explicit approval.

Firebase must be used only for authentication.

All application data, authorization, business rules, geographical operations, payment management and refund management must be controlled by FastAPI and PostgreSQL.

The frontend must not be trusted to make security-sensitive or financial decisions.

---

## 6. User Registration and Authentication

Originally, Aadhaar-based registration was considered. However, direct Aadhaar API access requires additional approvals and compliance, making it unsuitable for the initial MVP.

The finalized authentication approach is Firebase Phone Authentication.

### Registration workflow

1. User enters their Indian mobile number.
2. Firebase sends an OTP.
3. User verifies the OTP.
4. Firebase authenticates the user.
5. Firebase generates an ID token.
6. React sends the Firebase ID token to FastAPI.
7. FastAPI verifies the token using Firebase Admin SDK.
8. FastAPI creates or retrieves the corresponding PostgreSQL user account.
9. New users complete their profile.

### User profile information

- Unique application user ID.
- Firebase UID.
- Full name.
- Verified mobile number.
- State.
- District.
- City or locality.
- Preferred land measurement unit.
- Account status.
- Registration timestamp.

A single account must support both buying and selling.

Do not create separate mandatory buyer and seller accounts.

Administrator privileges must be managed independently through backend authorization.

### Authentication limitations

Firebase OTP verification confirms access to a mobile number. It does not establish Aadhaar identity or land ownership.

Display the verification label:

**Mobile Number Verified**

Do not display misleading labels such as Government Verified, Aadhaar Verified or Ownership Verified.

---

## 7. Homepage and Location Management

When a user opens Propown:

1. Request permission to access the device's location.
2. If permission is granted, retrieve the geographical coordinates.
3. Convert coordinates into a suitable locality using reverse geocoding.
4. Display nearby available properties.
5. Allow manual location selection at any time.

If location permission is denied, users must still be able to browse by manually selecting a location.

The homepage should provide two primary actions:

- BUY LAND
- SELL LAND

Additional homepage features:

- Nearby land listings.
- Recently published listings.
- Popular locations.
- Property categories.
- Preferred measurement unit selector.
- Explanation of platform commission.
- How Propown works.
- Trust and safety information.

The selected search location does not necessarily need to match the user's physical location.

For example, a buyer physically located in Ranchi can search for properties in Ramgarh.

---

## 8. Land Measurement System

India uses different traditional land measurement units across regions.

Support:

- Dismil or Decimal.
- Katha.
- Bigha.
- Acre.
- Square Feet.
- Square Metre.
- Hectare.

Store land area internally using a standardized canonical unit, preferably square metres, while also preserving the original seller-entered area and unit.

Convert the stored area into the buyer's preferred measurement unit when displaying properties.

Important:

- Dismil has a standardized relationship with acres.
- Katha and Bigha may vary between states, districts and regions.
- Do not assume one universal conversion value for Katha or Bigha.
- Maintain region-specific conversion definitions.
- Preserve the conversion definition used in each confirmed deal.

Price per unit must also be converted consistently with land area so that the total property value remains unchanged.

---

## 9. Sell Land Workflow

An authenticated user can create a land listing.

### Property information

The seller provides:

- Property title.
- Land description.
- Property category.
- Land area.
- Measurement unit.
- Asking price per unit.
- Total asking price.
- Road access information.
- Additional property features.
- Land photographs.
- State, district and locality.
- Exact geographical coordinates.
- Approximate polygon boundaries.

### Property categories

- Residential.
- Agricultural.
- Commercial.
- Industrial.
- Mixed-use.
- Other.

### Interactive boundary mapping

The seller should be able to:

- Open an interactive map.
- Search for the land location.
- Select the exact land location.
- Place a geographical marker.
- Select multiple boundary points.
- Draw a polygon.
- Edit or delete the polygon.
- Review the approximate geographical area.

Use GeoJSON-compatible polygon data and PostGIS for backend storage and geographical operations.

Polygon boundaries are approximate and must not be represented as legally surveyed boundaries.

### Ownership declaration

Before publishing, require the seller to declare that:

- They own the land or are legally authorized to advertise it.
- The provided details are accurate.
- They understand Propown does not legally verify ownership.
- They will update the property status when it becomes unavailable or sold.

Propown does not require land ownership documents to be uploaded for the MVP.

### Example listing

Property: Residential Plot in Ramgarh

Area: 15 Dismil

Price per Dismil: ₹1,50,000

Total asking price: ₹22,50,000

Location: Ramgarh, Jharkhand

Seller type: Self-declared owner

Status: Available

---

## 10. Buy Land Workflow

A buyer selects the desired location and measurement unit.

The application retrieves suitable available properties from PostgreSQL using geographical and ordinary search filters.

### Search filters

- Location.
- Search radius.
- Minimum and maximum budget.
- Minimum and maximum land area.
- Price per measurement unit.
- Land category.
- Distance from selected location.

### Sorting

- Nearest first.
- Recently listed.
- Price low to high.
- Price high to low.
- Land area low to high.
- Land area high to low.

### Property card information

- Primary photograph.
- Property title.
- Approximate location.
- Area in the preferred measurement unit.
- Price per unit.
- Total asking price.
- Land category.
- Distance.
- Last seller-confirmed availability date.
- Mobile number verified indicator.
- Save property option.
- View details option.

### Property details page

Display photographs, description, prices, property features, approximate map location and anonymous seller information.

The buyer can send an interest request to the seller.

For contact-sharing protection, the recommended design is to display only an approximate land location before commission payment. Exact coordinates and boundaries are unlocked for authorized participants afterward.

Never return precise private coordinates through public listing APIs merely because the frontend visually hides them.

---

## 11. Interest Request System

A buyer sends an interest request for a particular land listing.

The seller receives a notification and can accept or reject the request.

Request statuses:

- PENDING
- ACCEPTED
- REJECTED
- WITHDRAWN
- CLOSED

When accepted, create or activate a private buyer-seller conversation associated with that property.

Accepting an interest request must not reveal personal contact information.

Prevent unnecessary duplicate requests and duplicate conversations for the same buyer and listing.

---

## 12. Anonymous In-App Chat

The buyer and seller communicate through private text messaging.

Before commission payment, display anonymous identities such as:

- Buyer #2056.
- Seller #1024.

Do not reveal:

- Actual full name.
- Phone number.
- Email address.
- Personal profile photograph.
- Social media account.
- Residential address.
- Other identifying contact information.

### Chat features

- Real-time messaging.
- Message timestamps.
- Conversation history.
- Unread message counts.
- Delivery status.
- Property reference.
- Structured offers.
- Counteroffers.
- Deal confirmation.
- End Chat option.
- Report User option.

Use FastAPI WebSockets for real-time communication and PostgreSQL for persistent message history.

Authenticate WebSocket connections and verify that users are authorized participants in each conversation.

Before contact unlocking, ordinary chat should be text-only.

---

## 13. AI-Based Contact Information Protection

One of the most important challenges is preventing users from exchanging contact details privately and bypassing Propown's commission.

Build a multi-layer contact-sharing protection mechanism.

### Layer 1 — Anonymous identity

Hide real user identities and personal details until contact unlocking is authorized.

### Layer 2 — Text normalization

Normalize suspicious text representations before detection.

Handle:

- Unicode variations.
- Unusual spacing.
- Separators.
- Mixed scripts.
- Number words.
- English, Hindi and Hinglish expressions.

### Layer 3 — Regex-based detection

Detect:

- Phone numbers.
- Email addresses.
- External links.
- Recognizable social media contact patterns.

### Layer 4 — NLP and AI moderation

Analyse contextual meaning to identify indirect contact-sharing attempts.

Use pretrained models or suitable lightweight classifiers if necessary. Do not train an unnecessarily complex model before establishing a rule-based baseline.

### Layer 5 — Conversation-level analysis

Users may distribute contact information across multiple messages.

Analyse relevant recent conversation history rather than treating every message as completely independent.

### Layer 6 — Listing moderation

Check property titles, descriptions and uploaded photographs for contact information.

Potential techniques:

- Text filtering.
- OCR for detecting text embedded in images.
- QR code detection.
- Image metadata removal.

### Layer 7 — Backend authorization

Private contact information must never be returned by backend APIs unless the requesting user is authorized to access it.

Frontend hiding alone is not sufficient.

### Message processing pipeline

User sends message → Backend authentication → Conversation authorization → Text normalization → Regex detection → Contextual moderation → Safe message stored and delivered, or restricted message blocked.

If a message is blocked, notify the sender that sharing contact information is restricted before commission payment.

Legitimate land prices, area measurements and numerical property details should not be unnecessarily blocked.

Provide structured price offers to distinguish valid financial information from suspicious contact information.

The system should reduce commission bypass but must not claim to prevent it completely.

---

## 14. Price Negotiation and Structured Deal Confirmation

Both users can negotiate through text chat.

In addition to ordinary messages, provide a structured Make Offer feature.

### Offer information

- Property ID.
- Buyer ID.
- Seller ID.
- Land measurement unit.
- Land area.
- Proposed price per unit.
- Total proposed land value.
- Offer creator.
- Offer status.
- Timestamp.

### Supported actions

- Make offer.
- Accept offer.
- Reject offer.
- Counteroffer.
- Withdraw offer.
- Confirm deal.

The final negotiated price must be officially recorded within the in-app conversation.

Both parties must explicitly confirm the same offer before commission payment becomes available.

Once confirmed, create an immutable deal snapshot containing the agreed area, unit, conversion definition, price per unit and total deal value.

Subsequent changes to a property listing must not silently modify an existing confirmed deal.

The confirmed deal is a preliminary negotiated agreement for platform purposes, not proof of a legally completed land sale.

---

## 15. Revenue and Commission Model

Propown charges 0.05% of the mutually agreed total land value from each party.

### Commission formula

Total agreed land value = Agreed land area × Agreed price per unit

Buyer commission = Total agreed land value × 0.0005

Seller commission = Total agreed land value × 0.0005

Combined platform commission = Total agreed land value × 0.001

### Example

Agreed area: 20 Dismil

Agreed price: ₹1,00,000 per Dismil

Total deal value: ₹20,00,000

Buyer commission: ₹1,000

Seller commission: ₹1,000

Total gross platform commission: ₹2,000

The commission must be calculated authoritatively by FastAPI.

Do not trust commission amounts submitted by the frontend.

Use Decimal arithmetic or integer minor currency units rather than floating-point arithmetic for financial calculations.

Define a consistent financial rounding policy before production payment integration.

Propown collects only its platform commission, not the principal amount paid for purchasing the land.

---

## 16. Payment System

Use Razorpay as the proposed payment gateway.

Each confirmed deal has two independent commission payment obligations:

- Buyer payment.
- Seller payment.

### Payment statuses

- UNPAID
- PROCESSING
- PAID
- FAILED
- CANCELLED
- REFUND_PENDING
- PARTIALLY_REFUNDED
- REFUNDED

### Payment workflow

1. Both parties confirm the same deal value.
2. FastAPI calculates the individual commission.
3. FastAPI creates the appropriate payment order.
4. The frontend opens the payment interface.
5. The user completes payment.
6. FastAPI verifies the payment through trusted gateway information.
7. The database records the verified payment.
8. The system evaluates whether both parties have successfully paid.
9. Contact unlocking is authorized only when both payments are verified and the deal remains valid.

Do not trust a frontend payment success message as proof of payment.

Use signature verification, webhook processing and idempotent payment operations.

Duplicate webhook events must not generate duplicate payments, refunds or contact-unlocking operations.

Test mode must be used during development.

---

## 17. Contact Unlocking

This is a critical business rule.

Contact information must remain locked until:

1. Both parties confirm the same negotiated deal.
2. The buyer successfully pays their commission.
3. The seller successfully pays their commission.
4. FastAPI verifies both payments.
5. The deal remains valid and contact disclosure is authorized.

If only one party pays, contact information must remain locked.

Once successfully unlocked, the authorized buyer and seller can access:

- Each other's full name.
- Each other's verified mobile number.
- Exact land location, under the proposed location-protection design.
- Exact approximate polygon information recorded by the seller.

Contact details must not become publicly accessible.

Maintain a record of when contact unlocking was authorized.

After unlocking, the parties independently arrange physical inspection, document verification, further negotiation where necessary, purchase payment and legal registration.

---

## 18. Cancellation and Refund Rules

These business rules are finalized and must be implemented carefully.

### Scenario A — Neither party has paid

If the deal is cancelled:

- Cancel the deal.
- Close the associated negotiation or chat as appropriate.
- No refund is required.
- Restore property availability if no other restriction applies.

### Scenario B — Only one party has paid

Suppose the buyer pays ₹1,000 but the seller has not paid.

If the deal is cancelled and the chat is ended before contact details are unlocked:

- Refund 100% of the paid commission to the payer.
- Do not deduct any penalty.
- Keep contact details locked.
- Close the deal.
- Record the refund transaction.
- Resolve property availability independently.

Example:

Buyer paid: ₹1,000

Seller paid: ₹0

Buyer refund: ₹1,000

Platform commission retained: ₹0

The same rule applies if the seller is the only payer.

### Scenario C — Both parties have paid and contacts are unlocked

If the land transaction is unsuccessful, both buyer and seller must independently raise refund tickets.

Only when both refund tickets are received does the deal become eligible for the normal mutual refund process.

Deduct 10% of the commission paid by each party.

Refund the remaining 90%.

Example:

Buyer commission paid: ₹1,000

Seller commission paid: ₹1,000

Buyer deduction: ₹100

Seller deduction: ₹100

Buyer refund: ₹900

Seller refund: ₹900

Total refunded: ₹1,800

Gross platform amount retained: ₹200

The 10% deduction applies to the paid platform commission, not the total land value.

### Scenario D — Only one party requests a refund after contact unlocking

Do not automatically process the normal mutual refund.

Set the refund status to:

AWAITING_OTHER_PARTY

Notify the other party about the refund request.

Provide administrative support for disputed or exceptional situations.

Do not invent an automatic exceptional refund approval policy. This requires a separate business decision.

### Scenario E — Neither party requests a refund

The platform may retain the full commission according to its applicable refund policy.

However, this does not mean the land has been sold.

Never use the absence of refund requests as proof of a successful property sale.

### Additional refund requirements

- Refund tickets must belong to the relevant deal.
- Each party can submit only their own refund request.
- Prevent duplicate refund execution.
- Record original payments, deductions, refund amounts and transaction references.
- Separate refund eligibility from gateway refund execution.
- Handle failed and delayed refunds.
- Keep refund deadlines configurable until the business policy is finalized.
- Handle concurrent payment and cancellation requests safely.

If both payments succeed but contact disclosure has not yet been authorized, the exact cancellation/refund policy must be finalized separately rather than silently applying an incorrect rule.

---

## 19. Land Availability and Sold Status

This is another critical business rule.

**Never automatically mark land as sold.**

A property must not be marked sold merely because:

- A buyer and seller confirmed a price.
- Both parties paid commission.
- Contact information was unlocked.
- Neither party raised a refund ticket.
- A particular time period expired.

Only explicit confirmation from the seller can mark the property as sold.

### Proposed property statuses

- DRAFT
- AVAILABLE
- NEGOTIATING
- RESERVED
- AWAITING_CONFIRMATION
- UNDER_REVIEW
- SOLD
- INACTIVE
- WITHDRAWN

### Property lifecycle

When a property is published, it becomes AVAILABLE.

When negotiations occur, it may remain publicly visible.

After both parties pay and contact information is unlocked, the proposed design is to temporarily reserve the property and remove it from new public search results.

The property remains accessible to its owner and relevant authorized participants.

The seller is then periodically asked whether the land has been sold.

If the seller confirms that it is sold, update its status to SOLD and remove it from available listings.

If the seller confirms it is still available, restore availability after appropriately resolving the previous deal.

If the seller does not respond, the property can remain hidden or inactive pending confirmation.

Never interpret silence as a sale.

Maintain an audit history of property status changes.

---

## 20. Actionable Seller Notification System

The actual land transaction occurs outside Propown, so the platform cannot independently know whether the property has been sold.

To solve the database freshness problem, implement periodic actionable notifications.

### Example notification

Propown — Property Status Confirmation

Has your Residential Plot #P1024 in Ramgarh been sold?

Land area: 20 Dismil

Provide direct response actions:

- Yes, Sold
- Transaction in Progress
- No, Still Available

### Response handling

**Yes, Sold**

- Verify that the responding user owns the listing.
- Record explicit seller confirmation.
- Mark the listing SOLD.
- Remove it from active public search results.
- Stop further availability reminders for that sold listing.

**Transaction in Progress**

- Maintain the appropriate reserved status.
- Schedule another reminder.

**No, Still Available**

- Record the response.
- Resolve any existing deal restrictions.
- Restore availability when eligible.

**No response**

- Continue periodic reminders.
- Keep stale properties hidden or inactive when appropriate.
- Do not mark the property sold.

### Regular availability verification

Apply periodic availability confirmation to ordinary active listings as well.

A property may be sold outside Propown without any in-app deal.

Sellers must periodically reconfirm that their active properties remain available.

Notification frequency must be configurable through the backend.

Do not rely on frontend timers for persistent scheduled operations.

Use scheduled backend jobs and in-app notifications. Web Push with direct actions can be added where supported by the user's browser and device.

---

## 21. Buyer Dashboard

Provide a dashboard containing:

- Saved properties.
- Recently viewed properties.
- Sent interest requests.
- Active conversations.
- Current offers.
- Active negotiations.
- Confirmed deals.
- Commission payment history.
- Unlocked contacts.
- Refund requests.
- Cancelled and completed deals.
- Notifications.
- Profile settings.

---

## 22. Seller Dashboard

Provide a dashboard containing:

- Total listings.
- Available listings.
- Reserved listings.
- Sold listings.
- Inactive listings.
- Received interest requests.
- Active conversations.
- Current offers.
- Confirmed deals.
- Commission payments.
- Refund requests.
- Availability confirmation notifications.

Seller actions:

- Create listing.
- Edit listing.
- Save draft.
- Withdraw listing.
- Accept or reject requests.
- Respond to offers.
- Confirm deals.
- Pay commission.
- Request refunds.
- Reconfirm availability.
- Mark property as sold.

All actions must be authorized by FastAPI.

---

## 23. Administration Dashboard

Create an administrator interface for:

- User management.
- Listing management.
- Reported properties.
- Reported users.
- Suspected duplicate listings.
- Chat moderation.
- Contact-sharing violations.
- Deal monitoring.
- Payment management.
- Refund tracking.
- Dispute management.
- Account suspension.
- Notification monitoring.

Administrative analytics can include:

- Total registered users.
- Active property listings.
- Reserved properties.
- Sold properties.
- Confirmed deals.
- Gross commissions collected.
- Refund amounts issued.
- Commission deductions retained.
- Pending reports.

Access must be protected by backend role-based authorization.

Maintain administrative audit logs.

---

## 24. Database Architecture

Design a normalized PostgreSQL relational database with appropriate primary keys, foreign keys, unique constraints, indexes and timestamps.

Suggested tables:

### User management

- users
- user_preferences
- user_roles

### Property management

- land_listings
- land_images
- land_categories
- measurement_units
- regional_unit_conversions
- saved_properties
- listing_status_history
- listing_verifications

### Communication

- interest_requests
- conversations
- conversation_participants
- messages
- moderation_events

### Negotiation

- deal_offers
- offer_confirmations
- deals
- deal_status_history

### Financial management

- payments
- payment_events
- refunds
- refund_requests
- contact_unlocks

### Notifications and safety

- notifications
- notification_responses
- notification_subscriptions
- reports
- disputes
- admin_audit_logs

These are proposed logical entities. Refine the final schema according to the existing frontend, domain relationships and actual implementation requirements.

### Important database principle

Do not combine property availability, negotiation status, payment status, refund status and contact-unlock status into a single field.

They represent different parts of the business workflow.

For example:

A deal can have successful commission payments while the land remains unsold.

A refund can be pending while a property is unavailable.

A property can be sold independently without any successful Propown deal.

Use PostgreSQL transactions, database constraints and concurrency protection for critical operations such as deal confirmation, payment verification, contact unlocking and refunds.

Use PostGIS spatial indexes for geographical searches and potential duplicate polygon detection.

---

## 25. Backend Architecture

Use a modular FastAPI project architecture.

Suggested structure:

    backend/
      app/
        main.py
        core/
          config.py
          security.py
          firebase.py
          database.py
        models/
        schemas/
        api/
          v1/
            routers/
        services/
        repositories/
        moderation/
        websocket/
        workers/
        utils/
      migrations/
      tests/
      requirements.txt
      .env.example
      README.md

Separate:

- API routes.
- Request and response schemas.
- Database models.
- Database access operations.
- Business logic.
- Authentication and authorization.
- Payment gateway integration.
- Chat moderation.
- Scheduled jobs.
- WebSocket connection management.

Avoid putting all business logic inside API route functions.

Use a modular monolithic backend for the MVP rather than introducing microservices prematurely.

---

## 26. API Integration

Use versioned REST APIs.

Suggested API prefix:

    /api/v1

Suggested API modules:

- /auth
- /users
- /properties
- /locations
- /measurement-units
- /saved-properties
- /interest-requests
- /conversations
- /messages
- /offers
- /deals
- /payments
- /refunds
- /notifications
- /reports
- /admin

Use WebSockets for real-time chat.

Use JSON for normal REST API data exchange.

Use multipart file uploads for property photographs.

Create consistent:

- Request schemas.
- Response schemas.
- HTTP status codes.
- Error responses.
- Pagination.
- Filtering.
- Authentication dependencies.

Inspect the generated frontend service layer before finalizing endpoint contracts.

Avoid changing functional frontend components unnecessarily. Adapt the API contracts or service layer in a controlled manner.

---

## 27. Frontend and Backend Authentication Integration

Firebase handles phone authentication.

The React application retrieves the authenticated user's Firebase ID token and includes it in requests:

    Authorization: Bearer <firebase_id_token>

FastAPI verifies the token using Firebase Admin SDK.

FastAPI then maps the Firebase UID to the corresponding PostgreSQL user.

The backend must independently enforce:

- Authentication.
- User account status.
- Listing ownership.
- Conversation participation.
- Deal participation.
- Payment access.
- Refund eligibility.
- Contact disclosure authorization.
- Administrator permissions.

Firebase authentication does not replace application-level authorization.

Do not store Firebase Admin credentials in the frontend.

Do not expose database credentials, payment secrets or AI API keys to browser code.

---

## 28. Frontend Integration Requirements

The frontend should have a centralized Axios service and separate service modules for properties, authentication, messaging, deals, payments, refunds and notifications.

Environment variables may include:

    VITE_API_BASE_URL=http://localhost:8000/api/v1
    VITE_WS_BASE_URL=ws://localhost:8000
    VITE_USE_MOCK_API=true
    VITE_USE_MOCK_AUTH=true

Also include the necessary Firebase public web configuration variables.

Use mock mode only during development.

Production mode must not permit fake authentication, simulated payments or bypassed authorization.

Replace mock services with actual FastAPI integrations progressively.

Use TanStack Query for API data fetching, caching and invalidation.

Configure CORS appropriately for the frontend's development and production origins.

---

## 29. Security Requirements

Implement:

- Firebase token verification.
- Role-based access control.
- Resource-level authorization.
- Input validation.
- Secure file upload validation.
- Rate limiting.
- Payment signature verification.
- Idempotent webhook processing.
- Secure environment variables.
- Private contact protection.
- Geographical location protection.
- Chat moderation.
- Report and suspension mechanisms.
- Database constraints.
- Transactional financial operations.
- Audit logging.
- HTTPS in production.

Prevent users from retrieving another user's private information by manipulating API URLs, request bodies or frontend code.

Prevent users from modifying commission values, payment status, refund amounts or property ownership through client-side requests.

Do not rely exclusively on frontend validation.

Minimize personal information collection and disclose the use of automated chat and listing moderation in the applicable privacy policy.

---

## 30. Project Scope and Limitations

### Included in Propown

- Land advertisement.
- Location-based discovery.
- Interactive mapping.
- Land measurement conversion.
- Mobile OTP authentication.
- Anonymous communication.
- Price negotiation.
- Mutual deal confirmation.
- Commission collection.
- Contact unlocking.
- Refund management.
- Availability confirmation.
- Listing moderation.
- Administrative management.

### Not included in Propown

- Legal ownership certification.
- Government land record verification.
- Mandatory Aadhaar verification.
- Official land surveying.
- Actual land purchase payment processing.
- Escrow for the property purchase amount.
- Property registration.
- Legal ownership transfer.
- Physical land inspection.
- Legal guarantees regarding property ownership.

The buyer and seller independently handle the physical and legal transaction.

Mobile verification and ownership declarations can reduce fraudulent activity but cannot guarantee genuine property ownership.

---

## 31. Genuine Challenges and Proposed Solutions

### Contact information sharing

Solution: Anonymous profiles, Regex, NLP, AI moderation, conversation analysis and backend authorization.

### False or fraudulent listings

Solution: Mobile verification, seller ownership declaration, user reporting and administrative review.

### Already-sold land appearing in searches

Solution: Periodic actionable notifications, seller-confirmed sold status and stale listing deactivation.

### One-sided commission payment

Solution: Full refund to the payer when the deal is cancelled before contact unlocking.

### Mutual cancellation

Solution: Independent refund tickets from both parties and a 10% deduction from each paid commission.

### Incorrect measurement conversion

Solution: Standardized internal area storage and region-specific conversion definitions.

### Duplicate listings

Solution: Geographical proximity, polygon overlap, image similarity and administrative review.

### Exact location being used to bypass Propown

Proposed solution: Approximate public location and authorized exact location disclosure.

### Fraudulent mutual refund claims

Mitigation: Audit history, cancellation patterns, suspicious activity monitoring and administrative review.

This challenge cannot be completely eliminated because actual property transactions occur outside Propown.

### Concurrent deals for the same property

Proposed solution: Enforce reservation and deal-state constraints through the backend.

The exact point at which a property becomes exclusive to a particular buyer requires finalization.

### Deliberately undervalued deals

Mitigation: Compare negotiated values with listing prices and flag suspicious discrepancies.

Propown cannot independently guarantee the correctness of an offline final sale price.

---

## 32. Recommended Development Roadmap

### Phase 0 — Existing project inspection

- Inspect the repository.
- Identify frontend and backend directories.
- Read package.json and existing README files.
- Identify installed dependencies.
- Inspect existing routes, components and API services.
- Determine which modules are implemented and which use mock data.
- Identify unwanted dependencies.
- Produce an implementation plan.

### Phase 1 — Backend initialization

- Create FastAPI project structure.
- Configure Python virtual environment.
- Install dependencies.
- Configure environment variables.
- Create health-check endpoint.
- Configure CORS.

### Phase 2 — Database initialization

- Configure PostgreSQL.
- Enable PostGIS.
- Configure SQLAlchemy.
- Configure Alembic.
- Design database models.
- Create initial migrations.

### Phase 3 — Authentication

- Configure Firebase Authentication.
- Integrate Firebase Admin SDK.
- Verify Firebase tokens.
- Synchronize users with PostgreSQL.
- Implement profile APIs.
- Protect backend routes.

### Phase 4 — Property management

- Create property CRUD APIs.
- Implement seller ownership authorization.
- Integrate image uploads.
- Implement listing statuses.
- Connect the seller dashboard.

### Phase 5 — Geographical discovery

- Store geographical coordinates.
- Store polygon boundaries.
- Implement nearby property queries.
- Implement filters and sorting.
- Implement measurement conversion.
- Connect the buyer interface.

### Phase 6 — Interest requests

- Send interest requests.
- Accept and reject requests.
- Create conversations.
- Generate notifications.

### Phase 7 — Real-time chat

- Implement WebSocket connections.
- Authenticate chat participants.
- Store message history.
- Implement anonymous identities.
- Connect the frontend messaging system.

### Phase 8 — Contact protection

- Implement text normalization.
- Implement Regex-based detection.
- Add conversation-level detection.
- Add NLP or AI moderation where justified.
- Implement listing moderation.

### Phase 9 — Deal negotiation

- Implement structured offers.
- Implement counteroffers.
- Implement mutual confirmation.
- Create immutable deal snapshots.
- Calculate commission.

### Phase 10 — Payments and contact unlocking

- Integrate Razorpay test mode.
- Create payment orders.
- Verify gateway signatures and webhooks.
- Maintain independent buyer and seller payments.
- Implement secure contact unlocking.

### Phase 11 — Cancellation and refunds

- Implement unpaid deal cancellation.
- Implement one-sided payment cancellation and full refund.
- Implement mutual refund tickets.
- Implement 10% deductions and 90% refunds.
- Implement refund tracking and concurrency protection.

### Phase 12 — Notifications and property availability

- Create notification APIs.
- Implement actionable seller responses.
- Configure scheduled reminders.
- Implement seller-confirmed sold status.
- Implement stale listing deactivation.

### Phase 13 — Administration

- Implement administrator authorization.
- Implement user and property management.
- Implement reports and moderation.
- Implement dispute and refund monitoring.

### Phase 14 — Testing and security

- Unit testing.
- API integration testing.
- Authentication testing.
- Payment and refund testing.
- Database transaction testing.
- Geographical query testing.
- WebSocket testing.
- Authorization and security testing.
- End-to-end workflow testing.

### Phase 15 — Deployment

- Configure production PostgreSQL and PostGIS.
- Configure image storage.
- Deploy FastAPI backend.
- Deploy React frontend.
- Configure HTTPS.
- Configure Firebase production settings.
- Configure payment gateway webhooks.
- Configure scheduled jobs.
- Set up logging, backups and monitoring.

---

## 33. Mandatory Acceptance Tests

The completed application must correctly handle the following scenarios.

### Test 1 — Successful connection

Buyer discovers land → Sends request → Seller accepts → Anonymous chat → Negotiates price → Both confirm → Both pay → Contact details unlock.

Expected: Contacts are available only to authorized participants.

### Test 2 — Single payment

Buyer pays commission but seller does not.

Expected: Contact information remains locked.

### Test 3 — Single payment cancellation

Buyer pays ₹1,000, seller does not pay, deal is cancelled and chat is ended.

Expected: Buyer receives a full ₹1,000 refund.

### Test 4 — Mutual cancellation

Both pay ₹1,000 and unlock contacts. Both independently request refunds.

Expected: Each receives ₹900, with ₹100 deducted from each commission.

### Test 5 — One-sided refund request

Both parties pay and unlock contacts. Only the buyer requests a refund.

Expected: Normal mutual refund remains pending.

### Test 6 — No refund and no seller confirmation

Both pay and unlock contacts. Neither requests a refund. The seller has not confirmed a sale.

Expected: Land must not be marked sold.

### Test 7 — Seller confirms sale

Seller responds Yes, Sold to an availability notification.

Expected: Listing becomes SOLD and disappears from available search results.

### Test 8 — Seller ignores reminders

Seller does not respond to availability notifications.

Expected: Listing may become hidden or inactive, but never automatically SOLD.

### Test 9 — Unauthorized contact access

An unrelated user attempts to retrieve a seller's mobile number.

Expected: Backend denies access.

### Test 10 — Contact sharing before payment

A user attempts to share restricted contact information through anonymous chat.

Expected: Backend moderation blocks or flags the message according to the moderation policy.

### Test 11 — Duplicate payment webhook

The payment gateway delivers the same successful payment event multiple times.

Expected: Only one verified financial operation is recorded.

### Test 12 — Payment manipulation

The frontend submits a lower commission amount than the actual calculated amount.

Expected: Backend rejects or ignores the manipulated value.

### Test 13 — Measurement conversion

Buyer changes the preferred land measurement unit.

Expected: Displayed area and price per unit change consistently without changing the total property value.

---

## 34. Instructions for Codex

Act as a senior full-stack software engineer and system architect assisting in developing Propown.

Follow these instructions throughout development:

1. Understand the existing repository before generating code.
2. Do not assume that a feature is implemented merely because its frontend page exists.
3. Preserve working code and existing frontend design.
4. Develop the project incrementally, module by module.
5. Follow the finalized business rules strictly.
6. Do not silently change commission or refund calculations.
7. Never automatically mark a property as sold.
8. Keep Firebase restricted to authentication.
9. Use FastAPI and PostgreSQL as the application's backend and database.
10. Do not introduce Supabase or unrelated backend services.
11. Use proper database transactions for financial operations.
12. Keep private contact information protected at the backend.
13. Use secure, reusable and maintainable code.
14. Explain important architectural decisions.
15. Identify existing bugs or security issues before extending affected modules.
16. Avoid unnecessary overengineering.
17. Write tests for critical business rules.
18. Maintain documentation and environment configuration examples.
19. Never commit passwords, private keys, payment secrets or service account credentials.
20. Clearly distinguish mock integrations from working production integrations.
21. Do not delete working features or perform destructive database operations without explicit approval.
22. Do not invent business policies where requirements are unresolved.

Maintain a PROJECT_SPEC.md or equivalent documentation file containing the finalized project requirements.

Maintain implementation documentation containing:

- Completed modules.
- Pending modules.
- Database models.
- API contracts.
- Known issues.
- Test results.
- Required configuration.
- Future improvements.

Before modifying the codebase, first inspect it and provide:

- Current project architecture.
- Existing technology stack.
- Implemented functionality.
- Missing functionality.
- Mock integrations that require replacement.
- Potential integration or security issues.
- Recommended next development phase.

Then proceed with implementation according to the agreed development phase.

---

## 35. Decisions That Must Not Be Assumed

The following implementation or business decisions have not been completely finalized:

- Refund eligibility deadline.
- Exact notification reminder intervals.
- Maximum property reservation duration.
- Handling of exceptional one-sided refund disputes.
- Cancellation when both payments succeed but contact information has not been disclosed.
- Commission adjustment if the final offline land price changes.
- Multiple simultaneous confirmed deals for the same listing.
- Partial land purchases.
- Minimum platform commission, if any.
- Final payment gateway and deployment providers.
- Exact AI moderation model.
- Final map and geocoding provider.
- Final image storage provider.
- Legally reviewed terms, privacy policy and refund policy.

Use configurable or modular implementations where appropriate.

Do not treat proposed implementation details as confirmed business policies.

---

## 36. Final Project Vision

Propown is a modern, scalable, location-based direct land marketplace that combines full-stack web development, geographical information systems, real-time communication, AI-powered contact information protection, secure payments, refund management and automated property availability monitoring.

Its primary objective is to make land discovery and buyer-seller connectivity more accessible, transparent and affordable without taking responsibility for the actual legal property transaction.

Build Propown as a serious, production-oriented application with a practical MVP architecture that can evolve into a commercial platform.