# WhatsApp Business Bot

A multi-tenant WhatsApp bot for restaurants, shops, clinics, salons, real-estate agents and couriers. It takes orders, books appointments, answers questions with AI, takes payments and sends order updates. Staff use a web inbox to read and reply to chats.

Built on the official **WhatsApp Cloud API (Meta)**, **Node.js + Express (TypeScript)**, **Postgres (Supabase or Docker)**, **OpenAI or Claude**, and a **Next.js staff inbox**.

```
Customer ──WhatsApp──► Meta Cloud API ──POST /webhook──► Bot server (Express)
                                                        │  verify X-Hub-Signature-256
                                                        │  dedupe by message id
                                                        │  per-customer queue (in order, no races)
                                                        ▼
                                            Session state machine ──► AI fallback
                                            (menu → catalog → cart → address → pay → confirm,
                                             menu → service → date → slot → name → confirm)
                                                        │
                       Postgres ◄── orders, bookings, messages ──► Staff alerts (email + WhatsApp)
                                                        │                Google Sheets sync
                                                        ▼
                                     Staff inbox (Next.js, live over Server-Sent Events)
```

---

## Features

### MVP (from the brief)
| | |
|---|---|
| **Greeting menu** | List menu: Order, Book, Track, Ask, Talk to staff, Language. The wording follows the business type ("Reserve a table", "Book a viewing", "Shop"…) |
| **Product catalog** | Categories → products (paged past WhatsApp's 10-row limit) → quantity → cart → delivery or pickup → address / 📍 location pin → payment → confirm |
| **Appointment booking** | Services → dates that still have free slots → time slots (in the business's timezone) → name → confirm. Supports capacity per slot (tables, chairs, doctors) and services that take more than one slot |
| **AI answers** | Uses the client's FAQ, live catalog, prices and opening hours. Can also call the **Project 1 support agent** (`ai_engine = project1`) so its document search is reused |
| **Staff inbox** | Live chat list, full history, take over or give back to the bot, reply, assign, resolve |

### Pro add-ons (all included)
- **Payment links:** Stripe Checkout, JazzCash and Easypaisa hosted checkout, or cash on delivery. Payment is confirmed through a webhook or return page, then the customer and staff are told.
- **Broadcasts** with approved templates. Audience filters: tags, language, "ordered in the last N days", and win-back ("no order in N days"). Can be scheduled, shows live progress, and is rate-limited. **Opted-out customers are always excluded.**
- **Order status notifications:** free text inside the 24-hour window, and the approved `order_update` template outside it.
- **Urdu and Arabic:** every bot message is in English, اردو and العربية. Language is detected automatically (Urdu and Arabic are told apart by script) and the customer can change it. Product names can be translated. The AI replies in Roman Urdu when the customer writes that way.
- **Google Sheets sync:** each order is added as a row, and later status or payment changes update that same row.

### Extra features added
| Feature | Why it matters |
|---|---|
| 🎙️ **Voice notes are transcribed** and handled like typed text | Many customers in Pakistan and the Gulf send voice notes instead of typing |
| 🧠 **Ordering in plain language:** "2 large pepperoni and garlic bread" goes straight into the cart | Faster than tapping through menus |
| 🔁 **Reorder last order** in one tap | Brings repeat customers back |
| 📦 **Order tracking** in the bot, plus lookup by tracking number for couriers | Fewer "where is my order?" chats for staff |
| 🗓️ **My bookings:** customers can reschedule or cancel themselves | Fewer no-shows and less staff work |
| ⏰ **Booking reminders** 24h and 2h before the appointment, with Reschedule and Cancel buttons | Fewer no-shows |
| 🛒 **Abandoned-cart nudge** after 60 minutes, once, inside the 24-hour window | Recovers lost sales |
| ⭐ **Feedback after delivery** (😍 / 🙂 / 😞). A bad rating alerts the manager | Catches unhappy customers before they post a review |
| ↩️ **Resume after silence:** "You were in the middle of your order, continue?" The cart is kept | Required by the testing checklist |
| 🛡️ **Three layers against duplicate orders:** message-id dedupe, a per-customer serial queue, and a one-time confirm-button key that is unique in the database | Required by the testing checklist |
| 🔒 **No double-booking:** an advisory lock and a capacity re-check inside a transaction | Two people can't take the last slot at once |
| 📉 **Stock tracking:** stock is reserved when the order is placed and returned on cancel, and items show "Sold out" automatically | Nobody can order what isn't there |
| 💲 **Prices re-checked from the database at checkout** | Prices in an old session are never trusted |
| 🕐 **Opening hours** (ranges can run past midnight). Messages say "we're closed, your order will be prepared when we open" | Honest expectations |
| 🚚 **Delivery rules:** fee, minimum order, free delivery above a set amount (with an "add X more for free delivery" hint), pickup option | Raises the average order |
| 🙋 **Human handoff** in any language ("agent", "insaan", "موظف"…) or when the AI decides it should. The bot pauses, staff get an email and a WhatsApp ping, and the inbox plays a sound and shows a desktop notification | Customers reach a person quickly |
| ⏳ **Auto-release:** a chat goes back to the bot after N hours of staff silence | Chats don't get stuck |
| 🪟 **24-hour window aware:** the inbox shows the time left and switches to template sending when the window closes | Prevents Meta errors (code 131047) |
| 🚫 **STOP / START opt-out** | WhatsApp policy compliance |
| 📝 **Internal notes, quick replies** (`/eta`, `{{name}}`), **tags, customer notes, assignment** | Real helpdesk features |
| 📊 **Analytics:** revenue, chat-to-order conversion, share handled by the bot, top products, bookings, ratings | Shows the client the return on the setup fee |
| 📱 **Built-in phone simulator** that tests the full flow without Meta | Lets you demo to clients on day one |
| ✓✓ **Delivery and read ticks** from Meta status webhooks | Staff can see whether the customer read the message |
| 💸 **Monthly AI quota per client** | Caps your OpenAI or Claude bill |
| 🏢 **Multi-tenant:** many businesses on one server, sent to the right one by `phone_number_id`; tokens and payment keys are per client | One server for all clients ($80–300/month each) |

---

## Screenshots

| | |
|---|---|
| **Staff inbox:** live chats, take over from the bot, customer profile | **Phone simulator:** test the whole flow without Meta |
| ![Inbox chat](docs/screenshots/11-inbox-chat.png) | ![Simulator](docs/screenshots/10-simulator-chat.png) |
| **Orders** | **Bookings** |
| ![Orders](docs/screenshots/03-orders.png) | ![Bookings](docs/screenshots/04-bookings.png) |
| **Catalog** | **Broadcasts** |
| ![Catalog](docs/screenshots/05-catalog.png) | ![Broadcasts](docs/screenshots/06-broadcasts.png) |
| **Analytics** | **Settings** |
| ![Analytics](docs/screenshots/07-analytics.png) | ![Settings](docs/screenshots/09-settings.png) |

---

## Project layout

```
db/schema.sql            Full SQL schema (idempotent — safe to re-run)
bot/                     Express webhook server + API (TypeScript)
  src/webhook/           GET/POST /webhook, signature check, processing queue
  src/bot/               state machine (machine.ts), order & booking flows, i18n (en/ur/ar)
  src/services/          AI, payments, Sheets, broadcasts, scheduler, notifications, slots
  src/api/               staff inbox REST API + SSE, public payment pages
  src/scripts/           migrate, seed (pizza-shop demo), create-client
inbox/                   Next.js staff inbox (Inbox, Orders, Bookings, Catalog, Broadcasts, Analytics, Simulator, Settings)
docker-compose.yml       Postgres + bot + inbox (+ Caddy HTTPS with --profile prod)
```

---

## Quick start (local, about 5 minutes, no Meta account needed)

```powershell
docker run -d --name wabot-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=wabot -p 55432:5432 postgres:16-alpine
```

```powershell
cd bot; npm install; Copy-Item ..\.env.example .env
```

Edit `bot/.env` and set:
```
NODE_ENV=development
DATABASE_URL=postgres://postgres:postgres@localhost:55432/wabot
JWT_SECRET=any-long-random-string-here
WA_DRY_RUN=true
PUBLIC_URL=http://localhost:4000
CORS_ORIGINS=http://localhost:3000
OPENAI_API_KEY=sk-...        # optional; enables AI answers and voice notes
```

```powershell
npm run db:migrate; npm run db:seed; npm run dev
```

In a second terminal:
```powershell
cd inbox; npm install; Copy-Item .env.example .env.local; npm run dev
```

Open **http://localhost:3000** and log in with `owner@pizzapoint.test` / `pizza1234`. Go to **📱 Simulator**, say "hi", and order a pizza. Open the Inbox in another tab to watch the chat arrive live and take over from the bot.

Or run everything with Docker: `Copy-Item .env.example .env`, edit it, then `docker compose up -d --build`, then `docker compose exec bot node dist/scripts/seed.js`.

---

## Meta setup (step by step)

1. **Create the app.** Go to [developers.facebook.com](https://developers.facebook.com) → *My Apps* → *Create app* → type **Business** → add the **WhatsApp** product.
2. **Test number.** Under *WhatsApp → API Setup* you get a free test number. Copy the **Phone number ID** and the **WhatsApp Business Account ID**. Add your own phone under "To" as a test recipient.
3. **Permanent token.** The token on that page expires after 24 hours. For production, go to *Business Settings → Users → System users → Add* (Admin) → *Add assets* (your app and your WhatsApp account, full control) → *Generate token* with `whatsapp_business_messaging` and `whatsapp_business_management`. Put it in `WA_ACCESS_TOKEN`, or per client in **Settings → Access token**.
4. **App secret.** Copy it from *App settings → Basic → App secret* into `META_APP_SECRET`. The bot uses it to verify `X-Hub-Signature-256`.
5. **Deploy with HTTPS** (see below). Meta only calls HTTPS URLs.
6. **Webhook.** In *WhatsApp → Configuration → Webhook → Edit*, set:
   - Callback URL: `https://api.yourdomain.com/webhook`
   - Verify token: the same value as `WA_VERIFY_TOKEN`
   - Click **Verify and save**, then **Manage** and subscribe to the **messages** field.
7. **Connect the client.** In the inbox go to **Settings → WhatsApp connection** and paste the Phone number ID, WABA ID and token. Send "hi" from your phone. 🎉
8. **Templates** (for broadcasts, and for messages outside the 24-hour window). Create them in *WhatsApp Manager → Message templates*, for example:
   - `order_update` (Utility): `Your order #{{1}} is now: {{2}}.`
   - `booking_reminder` (Utility): `Hi {{1}}, reminder of your appointment on {{2}}.`
   - a Marketing template for promotions.

   Then click **Broadcasts → Sync templates from Meta** and enter the names in **Settings → Templates**.
9. **Go live.** Add a real phone number in WhatsApp Manager, verify the business, and add a payment method. Meta charges per conversation, and the client pays that.

## Deploy on a VPS (HTTPS)

1. Use an Ubuntu VPS with 1–2 GB RAM and Docker installed. Point `api.yourdomain.com` and `inbox.yourdomain.com` (A records) at it.
2. `git clone …`, then `cp .env.example .env` and fill in `PUBLIC_URL`, `INBOX_URL`, `CORS_ORIGINS`, `NEXT_PUBLIC_API_URL`, `API_DOMAIN`, `INBOX_DOMAIN`, `META_APP_SECRET`, `WA_VERIFY_TOKEN`, `JWT_SECRET`, an AI key and SMTP.
3. Run `docker compose --profile prod up -d --build`. Caddy gets the HTTPS certificates automatically.
4. Run `docker compose exec bot node dist/scripts/createClient.js --name "Pizza Point" --slug pizza-point --type restaurant --email owner@client.com --password '<strong password>' --phone-id <PHONE_NUMBER_ID>`
5. Verify the webhook in Meta (step 6 above).

**Using Supabase instead of the Docker database:** set `DATABASE_URL` to the Supabase *Session pooler* string and `DATABASE_SSL=true`, then remove the `db` service. The schema turns on row-level security, so Supabase's public API can't read the tables. Only the bot's server connection can.

## Payments setup
- **Stripe:** in Settings → Payments, add the secret key. In the Stripe dashboard, add a webhook to the URL shown there (event `checkout.session.completed`) and paste its signing secret.
- **JazzCash:** add the Merchant ID, password and integrity salt. The return URL is `PUBLIC_URL/payments/jazzcash/return`. Test in sandbox (`JAZZCASH_SANDBOX=true`) first.
- **Easypaisa:** add the Store ID and hash key, and register `PUBLIC_URL/payments/easypaisa/return` as the postback URL. Test in staging (`EASYPAISA_SANDBOX=true`) first.

> ⚠️ JazzCash and Easypaisa change their field names between integration-guide versions. Check against the guide your merchant account was given, and do a sandbox payment before going live.

## Google Sheets sync
1. In Google Cloud, create a service account, enable the **Google Sheets API**, and download its JSON key. Put the JSON in `GOOGLE_SERVICE_ACCOUNT_JSON` (raw or base64).
2. Share the client's sheet with the service account's email address (Editor).
3. Paste the sheet ID into **Settings → Google Sheet ID**. The bot creates an **Orders** tab with headers. Failed syncs are retried every minute.

## Using the Project 1 AI engine
In **Settings → Bot & AI**, choose *Project 1 support agent* and enter its API URL and the widget public key for that client. Free-text questions then go to its `/chat` endpoint, which searches the documents you uploaded there. If that agent hands off to a human, the WhatsApp chat is handed to staff too.

---

## Testing

```powershell
cd bot; npm test
```

These are unit tests for signature checks, timezones and slots, language detection, Meta message-size limits and webhook parsing.

The testing checklist from the brief was checked end to end against a real Postgres through the webhook pipeline:

| Checklist item | Result |
|---|---|
| Full order flow works from start to end | ✅ menu → catalog → qty → cart → delivery → address → summary → confirm → order #1001 |
| Bot resumes the correct step after the customer goes quiet | ✅ "Welcome back… Continue?" → back to the cart |
| Staff takeover stops the bot replying | ✅ a staff reply pauses the bot; "Give back to bot" turns it on again |
| Duplicate webhook events do not create duplicate orders | ✅ the same event sent 3 times in parallel plus a double tap gave exactly 1 order and 1 stored message |

Also checked: the booking flow, the status-update notification, the "human" keyword handoff, STOP opt-out, the Urdu menu, and analytics.

To record the demo: open the **Simulator** page (or your phone with the test number), go through a full pizza order, and screen-record it.

## Pricing tip
Charge a $400–1,500 setup fee plus $80–300 a month. Payments, broadcasts, Urdu/Arabic and Sheets sync work well as paid upgrades. Meta's per-conversation fees are billed to the client's own WhatsApp Business Account.
