# where2buy

where2buy helps shoppers find physical stores near a chosen location. It shows how closely the business matches the product, which sources support the result, and whether a comparable listed price is available. Customers contact or visit the business to purchase.

## Run the local demo

Requires Node.js 22.12+ and MongoDB running as a replica set. The API uses MongoDB transactions for operations such as account deletion, moderation and XP awards.

```sh
npm ci
cp .env.example .env
docker compose up -d --wait
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Try **USB-C charger**, **Office chair**, **5 kg rice bag** or **Yoga mat** in **Bengaluru**. Choose a location suggestion before submitting. Demo stores, addresses and product evidence are synthetic. The browser asks for permission before using device location. The default demo has six supported Indian cities. Device-location searches return matches only when the device is near a fixture city.

### Using an existing local MongoDB install

You can run a local replica set in place of Docker. From the repository root, start MongoDB in one terminal:

```sh
mkdir -p .local/mongo
mongod --dbpath .local/mongo --bind_ip 127.0.0.1 --port 27017 --replSet rs0
```

Initialize it once from a second terminal, then wait for a primary before starting the app:

```sh
mongosh 'mongodb://localhost:27017/?directConnection=true' --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
mongosh 'mongodb://localhost:27017/?replicaSet=rs0' --eval 'db.hello().isWritablePrimary'
```

A managed replica set also works. Set `MONGODB_URI` to its authenticated connection string.

### Shopper accounts and shared admin login

- Sign up from the shopper UI to create a standard account. With email settings empty in local development, verification and recovery emails are written to `.local/mail/` as owner-readable JSON files. Open the `url` in the relevant file. Remove expired local mail when testing is finished.
- Set `ADMIN_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` in your ignored local `.env`. Use a unique local passphrase of 12 or more characters. Run `npm run seed:admin`. The command requires demo mode and a non-production environment, and preserves existing admin credentials.
- Use the same [sign-in route](http://localhost:5173/login) for both roles. The authenticated admin lands at `/admin`. Shoppers return to the safe shopper page they came from or the home page.
- To test moderation, verify a shopper email, submit a store review, then open the admin queue in another browser profile. Approve the review to publish it and award XP. Hiding or rejecting an approved contribution reverses its points with an audit entry.

## Configuration

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `CLIENT_ORIGIN` | Development defaults use API port 5000 and exact browser origin `http://localhost:5173`. The Vite development proxy targets port 5000. |
| `MONGODB_URI` | Replica set or managed MongoDB cluster with transaction support. |
| `SESSION_SECRET` | At least 32 random characters in production. Used for CSRF binding and encryption of provisioned TOTP secrets. Keep stable across processes. |
| `DEMO_MODE` | Use `true` only for local synthetic results. Production refuses demo mode. |
| `SEARCH_DAILY_LIMIT` | Per-account search quota. Guests have a smaller browser quota and all requests share a per-IP ceiling. |
| `PLACES_API_KEY` | Required for live location and business discovery. Enable Places API (New), billing and restrictions appropriate to server use. |
| `SEARCH_API_KEY`, `WEB_SEARCH_DAILY_LIMIT` | Optional Brave Search web key and application request cap for merchant site references. |
| `AI_API_KEY`, `AI_MODEL`, `AI_DAILY_LIMIT` | Optional Gemini structured-output model and application request cap. Model access depends on your account. |
| `CATALOG_PATH` | Optional server-side JSON array of trusted, licensed merchant records. Restart the API after updating it. |
| `MAP_PUBLIC_KEY` | Optional browser key restricted by origin and API to Maps Embed. Without it, live map view uses outbound Google Maps links. |
| `EMAIL_API_KEY`, `EMAIL_FROM` | Optional Resend transactional email key and verified sender address. |
| `ADMIN_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `ADMIN_TOTP_SECRET` | Operator-only admin provisioning inputs. Base32 TOTP secret is required in production. |
| `TRUST_PROXY_HOPS` | Defaults to zero. Set the exact hop count for a controlled reverse proxy. |

### Live provider behavior

Set `DEMO_MODE=false` and configure Google Places to test live results. Discovery uses place selection or consented device location, searches for category candidates and checks straight-line distance. Google place IDs are stored for saved stores and searches. Live business names, addresses, coordinates and search cards are fetched for display. Google attribution is displayed alongside business data. Confirm terms for your billing region, field masks, and budget before enabling production traffic. [Places API reference](https://developers.google.com/maps/documentation/places/web-service/quick-reference) · [Places data and attribution policy](https://developers.google.com/maps/documentation/places/web-service/policies) · [Maps Embed setup](https://developers.google.com/maps/documentation/embed/embedding-map) · [Google Maps pricing](https://mapsplatform.google.com/pricing/)

Brave Search checks a bounded set of merchant websites and returns linked, chain-wide references when a merchant-domain page title mentions the product. References are used in the current response and are excluded from MongoDB and Gemini input. Title matches establish related product evidence. A merchant title alone supplies no SKU-level price, sales classification or stock. [Brave Search API](https://api-dashboard.search.brave.com/documentation/services/web-search) · [Retention and pricing FAQ](https://api-dashboard.search.brave.com/documentation/resources/help-feedback)

Gemini receives a product query for category interpretation and, where available, a short list of operator-supplied evidence notes for ranking highlights. Structured outputs are locally validated. Unknown candidate IDs and additional model fields are discarded. Provider metadata, price and stock remain under server control. Google business metadata and Brave result text are excluded from model prompts. [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output) · [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

Resend delivers verification and password reset links through the configured sender. Without Resend in production, account signup and sign-in still work. Verification emails and password recovery links are unavailable. Public contributions require a verified email. The local file mail adapter is available outside production. [Resend send email API](https://resend.com/docs/api-reference/emails/send-email)

### Trusted merchant catalog

Provide a JSON array of licensed, reviewed entries. Each record matches one provider place ID and normalized product string. Example values below only illustrate the contract.

```json
[
  {
    "providerId": "replace_with_verified_place_id",
    "product": "USB-C 65W charger",
    "type": "retail",
    "match": "exact",
    "title": "Merchant product catalog",
    "sourceUrl": "https://merchant.example/products/65w",
    "observedAt": "2026-01-01T09:00:00.000Z",
    "scope": "chain",
    "note": "The seller lists one 65W charger at this price.",
    "amount": 109900,
    "currency": "INR",
    "unit": "unit",
    "tax": true,
    "stock": "unknown"
  }
]
```

Amounts use integer minor units. Optional `maximum` describes a sourced range and `moq` is the minimum number of listed units. Sales type follows the evidence and defaults to Unknown. A price requires an exact match, currency, unit and a source. Stock claims require branch-specific evidence for the exact item. Entries older than seven days are excluded. Compare listed INR prices per unit and leave ranges, different packages and unknown prices outside that comparison. Displayed prices and stock can change.

## Tests

```sh
npm run typecheck
npm run lint
npm run build
npm test
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

- Integration tests use two freshly named databases which the tests drop on exit. Set `W2B_TEST_MONGODB_URI` to use a different replica set.
- Browser tests build and start the app on port 5188, and seed a dedicated demo database. Stop any other process using that port first. Set `W2B_E2E_MONGODB_URI` for an isolated test replica set or a different test database. Set `W2B_CHROME_PATH` to use an installed Chromium executable.
- The demo and mocked provider tests exercise the outage, no-result and partial-result paths. Live smoke testing requires real provider keys. In a non-production environment with demo mode off, select an Indian location, search, open a cited result and directions, verify provider attribution, and test a catalog record whose source and branch scope you can verify.

## Production deployment

1. Install locked dependencies, run the tests and build with `npm run build`. Run `npm start` from the repository root. Express serves the built SPA and `/api/v1` on one origin. Keep the TCP listener behind HTTPS and health-check `/api/v1/health`.
2. Set `NODE_ENV=production`, `DEMO_MODE=false`, `CLIENT_ORIGIN` to the exact HTTPS origin, and inject the database connection and session secret through your secret manager. Add email credentials when you want verification and account recovery emails. Enable the live providers you have reviewed.
3. From a privileged operator environment, set a dedicated admin email, a random temporary passphrase of at least 24 characters and a strong Base32 TOTP secret. Enroll the same secret in the operator’s authenticator with a 30-second period and six digits, then run `npm run provision:admin`. The first sign-in requires a TOTP code and forces password rotation. IP-restrict operator access where supported. Production admin recovery is an operator procedure.
4. Use managed MongoDB backups or scheduled encrypted snapshots. Before public launch, restore a snapshot into an isolated replica set and run the integration tests against that deployment. Monitor provider error rates, budget usage, auth failure rates and backup age. Run `npm audit` when updating dependencies.
5. Review the privacy and terms pages for your deployment and jurisdiction. Use the exact provider attribution, caching permissions, terms and costs for your region and contract.

### Netlify frontend and Render API

Connect Netlify to the GitHub repository and leave the base directory at the repository root. The committed `netlify.toml` publishes `dist/client` and runs the script that sets up SPA routes. In Netlify, set `RENDER_API_URL` to your Render service origin, such as `https://your-api.onrender.com`, with the Builds scope. Netlify uses it to proxy `/api/*` before the SPA fallback. Keep database credentials and API keys on Render.

Set Render's `CLIENT_ORIGIN` to the exact HTTPS URL visitors use on Netlify. The app also accepts requests from its own Render URL, which Render provides in `RENDER_EXTERNAL_URL`. For a custom domain served directly by Render, set `CLIENT_ORIGIN` to that domain. After deployment, open `/api/v1/health` on the Netlify URL and look for `{"status":"ok"}`. Also reload `/search` directly to verify the SPA fallback. [Netlify rewrites and proxies](https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/)

## Implementation decisions and limits

- The React and Express applications share TypeScript/Zod contracts. MongoDB indexes and collections are initialized through Mongoose. Data access uses typed MongoDB collections, and write routes enforce application schemas. Search results and evidence for the demo expire after one day. The production integration treats Places and Brave display data as transient. Stored live history retains a product, an exempt location ID when selected, radius and redacted run statistics. Precise device coordinates are kept in browser memory during the search and omitted from share links and MongoDB.
- Achievements are derived from the idempotent XP ledger. Saves award up to three distinct-store bonuses per local day. Each moderation approval/reversal is paired with an append-only audit event. Account deletion removes the shopper’s ledger, history, contributions and sessions. Redacted administrative audits remain for operator accountability.
- Bars and badges use a fixed five-level progression. Currency preference is stored for future presentation, while source prices retain their actual currency. The local-day quota uses the preferred time zone. Optional notification preference is stored for future notifications.
- Brand, model and package are entered in the product field. Bulk minimum order is displayed when evidence supports it. Separate brand, package and MOQ filters and asynchronous search jobs are outside this implementation.
- Regional live search analytics, provider-derived place photos and live business response caching are omitted. Demo results can be re-filtered from a saved snapshot during its retention window. Live refreshes pull from providers again. Production operations and provider billing require operator configuration.
- No live API keys were supplied with the project. Google Places, Gemini, Brave Search, Maps Embed and Resend require a credentialed smoke test before release.

## Verification report

- The production build, TypeScript checks and ESLint passed.
- Seven unit tests and two MongoDB integration suites passed. Coverage includes recovery token expiry and reuse, role checks, moderation and XP reversal, private search ownership, and a mocked live provider outage.
- Desktop browser checks passed for demo search, wholesale filtering, map and evidence details, signup, saving and reload, shopper admin denial, and shared admin login. The results page fit a 390 px mobile viewport without horizontal overflow.
- Two Playwright test cases are included. The macOS execution sandbox blocked the headless browser at startup, so these cases did not run to assertions here. The interactive browser covered the main flows in their place.
