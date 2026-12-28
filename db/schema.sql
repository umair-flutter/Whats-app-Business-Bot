-- ════════════════════════════════════════════════════════════════════
-- WhatsApp Business Bot — multi-tenant schema (Supabase / Postgres 15+)
-- Safe to run more than once (idempotent).
-- Every tenant-owned row carries client_id; every query filters on it.
-- ════════════════════════════════════════════════════════════════════
create extension if not exists pgcrypto;

-- ───────────── Tenants (one row per business / WhatsApp number) ─────────────
create table if not exists clients (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  slug                text not null unique,
  business_type       text not null default 'restaurant'
                      check (business_type in ('restaurant','shop','clinic','salon','real_estate','courier','other')),
  -- WhatsApp Cloud API
  phone_number_id     text unique,               -- Meta "Phone number ID"
  waba_id             text,                      -- WhatsApp Business Account ID (for templates)
  access_token        text,                      -- permanent System User token (falls back to WA_ACCESS_TOKEN env)
  display_phone       text,
  -- Locale
  currency            text not null default 'PKR',
  timezone            text not null default 'Asia/Karachi',
  default_language    text not null default 'en' check (default_language in ('en','ur','ar')),
  -- Feature flags: which menu items exist
  features            jsonb not null default '{"ordering":true,"booking":true,"tracking":true,"ai":true,"voice_notes":true}',
  -- Bot content
  welcome_message     text,
  faq_text            text not null default '',
  ai_engine           text not null default 'builtin' check (ai_engine in ('builtin','project1','off')),
  project1_url        text,                      -- e.g. https://support-api.yourdomain.com
  project1_public_key text,                      -- Project 1 widget public key for this client
  -- Business hours: {"mon":[["09:00","22:00"]], ...}; empty day = closed
  business_hours      jsonb not null default '{"mon":[["10:00","23:00"]],"tue":[["10:00","23:00"]],"wed":[["10:00","23:00"]],"thu":[["10:00","23:00"]],"fri":[["14:00","23:59"]],"sat":[["10:00","23:59"]],"sun":[["10:00","23:59"]]}',
  -- Booking: slot length, how many parallel bookings per slot, how far ahead, min notice
  booking_config      jsonb not null default '{"slot_minutes":30,"capacity":2,"days_ahead":7,"min_notice_minutes":60,"hours":null}',
  -- Delivery: fee, minimum order, free-delivery threshold
  delivery_config     jsonb not null default '{"fee":150,"min_order":500,"free_over":2000,"pickup_enabled":true}',
  -- Payments: which methods are offered + per-tenant merchant credentials
  payment_config      jsonb not null default '{"cod":true,"stripe":{"enabled":false},"jazzcash":{"enabled":false},"easypaisa":{"enabled":false}}',
  -- Approved template names used outside the 24h window
  template_config     jsonb not null default '{"order_update":null,"booking_reminder":null,"cart_reminder":null,"language":"en"}',
  -- Notifications
  staff_emails        text[] not null default '{}',
  staff_whatsapp      text[] not null default '{}',   -- staff numbers that get a WhatsApp ping on new orders
  google_sheet_id     text,                            -- Google Sheets sync target
  auto_release_hours  int not null default 12,          -- hand chat back to bot after N hours of staff silence
  monthly_ai_limit    int not null default 5000,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now()
);

-- ───────────── Staff users (inbox logins) ─────────────
create table if not exists staff_users (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references clients(id) on delete cascade,
  email          text not null,
  name           text not null default '',
  password_hash  text not null,
  role           text not null default 'agent' check (role in ('owner','agent')),
  is_active      boolean not null default true,
  last_seen_at   timestamptz,
  created_at     timestamptz not null default now(),
  unique (email)
);

-- ───────────── Customers (one per WhatsApp number per tenant) ─────────────
create table if not exists customers (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references clients(id) on delete cascade,
  wa_id            text not null,                 -- E.164 without "+", as Meta sends it
  name             text,
  language         text check (language in ('en','ur','ar')),
  tags             text[] not null default '{}',
  notes            text not null default '',
  opted_out        boolean not null default false, -- replied STOP → no broadcasts
  opted_out_at     timestamptz,
  last_inbound_at  timestamptz,                   -- drives the 24h customer-service window
  last_address     text,
  total_orders     int not null default 0,
  total_spent      numeric(12,2) not null default 0,
  created_at       timestamptz not null default now(),
  unique (client_id, wa_id)
);
create index if not exists customers_client_idx on customers (client_id, created_at desc);
create index if not exists customers_tags_idx on customers using gin (tags);

-- ───────────── Sessions = conversation state + inbox thread ─────────────
create table if not exists sessions (
  id                    uuid primary key default gen_random_uuid(),
  client_id             uuid not null references clients(id) on delete cascade,
  customer_id           uuid not null references customers(id) on delete cascade,
  state                 text not null default 'START',
  data                  jsonb not null default '{}',   -- cart, chosen date/slot, address, nonces…
  bot_enabled           boolean not null default true, -- false = staff has taken over
  needs_human           boolean not null default false,
  handoff_reason        text,
  handoff_at            timestamptz,
  assigned_to           uuid references staff_users(id) on delete set null,
  status                text not null default 'open' check (status in ('open','closed')),
  unread_count          int not null default 0,
  last_message_at       timestamptz not null default now(),
  last_message_preview  text,
  last_staff_reply_at   timestamptz,
  cart_reminder_sent_at timestamptz,
  updated_at            timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  unique (customer_id)
);
create index if not exists sessions_inbox_idx on sessions (client_id, last_message_at desc);

-- ───────────── Catalog ─────────────
create table if not exists products (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references clients(id) on delete cascade,
  category      text not null default 'General',
  name          text not null,
  name_i18n     jsonb not null default '{}',   -- {"ur":"…","ar":"…"}
  description   text not null default '',
  price         numeric(12,2) not null check (price >= 0),
  image_url     text,
  is_available  boolean not null default true,
  stock         int,                            -- null = unlimited
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists products_client_idx on products (client_id, category, sort_order);

create table if not exists services (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references clients(id) on delete cascade,
  name          text not null,
  description   text not null default '',
  duration_min  int not null default 30,
  price         numeric(12,2),
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);

-- ───────────── Orders ─────────────
create sequence if not exists order_number_seq start 1001;
create table if not exists orders (
  id                 uuid primary key default gen_random_uuid(),
  client_id          uuid not null references clients(id) on delete cascade,
  customer_id        uuid not null references customers(id) on delete cascade,
  order_number       bigint not null default nextval('order_number_seq') unique,
  items              jsonb not null,            -- [{product_id,name,price,qty}]
  subtotal           numeric(12,2) not null,
  delivery_fee       numeric(12,2) not null default 0,
  total              numeric(12,2) not null,
  currency           text not null,
  fulfilment         text not null default 'delivery' check (fulfilment in ('delivery','pickup')),
  address            text,
  location           jsonb,                     -- {latitude, longitude, name, address}
  notes              text,
  status             text not null default 'pending'
                     check (status in ('pending','confirmed','preparing','out_for_delivery','ready','delivered','cancelled')),
  payment_method     text not null default 'cod' check (payment_method in ('cod','stripe','jazzcash','easypaisa')),
  payment_status     text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','failed','refunded')),
  payment_ref        text,
  payment_url        text,
  idempotency_key    text not null,             -- confirm-button nonce → no duplicate orders
  rating             int check (rating between 1 and 5),
  feedback           text,
  feedback_requested boolean not null default false,
  sheet_row          int,
  sheet_synced_at    timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (client_id, idempotency_key)
);
create index if not exists orders_client_idx on orders (client_id, created_at desc);
create index if not exists orders_customer_idx on orders (customer_id, created_at desc);

create table if not exists order_events (
  id          bigserial primary key,
  order_id    uuid not null references orders(id) on delete cascade,
  client_id   uuid not null references clients(id) on delete cascade,
  status      text not null,
  note        text,
  actor       text not null default 'system',
  created_at  timestamptz not null default now()
);

-- ───────────── Bookings ─────────────
create table if not exists bookings (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references clients(id) on delete cascade,
  customer_id      uuid not null references customers(id) on delete cascade,
  service_id       uuid references services(id) on delete set null,
  service_name     text,
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  customer_name    text,
  notes            text,
  status           text not null default 'confirmed' check (status in ('confirmed','cancelled','completed','no_show')),
  idempotency_key  text not null,
  reminder_24h_at  timestamptz,
  reminder_2h_at   timestamptz,
  created_at       timestamptz not null default now(),
  unique (client_id, idempotency_key)
);
create index if not exists bookings_slot_idx on bookings (client_id, starts_at) where status = 'confirmed';

-- ───────────── Messages (full chat history) ─────────────
create table if not exists messages (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references clients(id) on delete cascade,
  session_id     uuid not null references sessions(id) on delete cascade,
  customer_id    uuid not null references customers(id) on delete cascade,
  direction      text not null check (direction in ('in','out','note')),
  sender         text not null check (sender in ('customer','bot','staff','system')),
  staff_id       uuid references staff_users(id) on delete set null,
  type           text not null default 'text',  -- text | interactive | image | audio | location | template | reply | note
  body           text,
  payload        jsonb,                         -- raw interactive/template body (rendered in the inbox + simulator)
  wa_message_id  text,
  status         text not null default 'sent'
                 check (status in ('received','queued','sent','delivered','read','failed','simulated')),
  error          text,
  created_at     timestamptz not null default now()
);
-- Meta retries webhooks: the unique id makes inbound processing idempotent.
create unique index if not exists messages_wa_id_uniq on messages (wa_message_id) where wa_message_id is not null;
create index if not exists messages_session_idx on messages (session_id, created_at);

-- ───────────── Inbox helpers ─────────────
create table if not exists quick_replies (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references clients(id) on delete cascade,
  shortcut   text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  unique (client_id, shortcut)
);

-- ───────────── Templates & broadcasts ─────────────
create table if not exists wa_templates (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references clients(id) on delete cascade,
  name        text not null,
  language    text not null,
  category    text,
  status      text not null,
  body        text,
  param_count int not null default 0,
  synced_at   timestamptz not null default now(),
  unique (client_id, name, language)
);

create table if not exists broadcasts (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references clients(id) on delete cascade,
  name              text not null,
  template_name     text not null,
  template_language text not null,
  params            jsonb not null default '[]',   -- ["{{name}}","20% off"] — {{name}} is replaced per customer
  audience          jsonb not null default '{}',   -- {"tags":["vip"],"ordered_within_days":30}
  status            text not null default 'draft' check (status in ('draft','scheduled','sending','done','cancelled')),
  scheduled_at      timestamptz,
  total             int not null default 0,
  sent              int not null default 0,
  failed            int not null default 0,
  created_by        uuid references staff_users(id) on delete set null,
  created_at        timestamptz not null default now()
);

create table if not exists broadcast_recipients (
  broadcast_id  uuid not null references broadcasts(id) on delete cascade,
  customer_id   uuid not null references customers(id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  wa_message_id text,
  error         text,
  sent_at       timestamptz,
  primary key (broadcast_id, customer_id)
);

-- ───────────── AI usage (quota guard) ─────────────
create table if not exists ai_usage (
  id          bigserial primary key,
  client_id   uuid not null references clients(id) on delete cascade,
  engine      text not null,
  tokens_in   int not null default 0,
  tokens_out  int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists ai_usage_month_idx on ai_usage (client_id, created_at);

-- Supabase: the bot uses the service connection string, so lock tables from the public anon API.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'alter table clients enable row level security';
    execute 'alter table staff_users enable row level security';
    execute 'alter table customers enable row level security';
    execute 'alter table sessions enable row level security';
    execute 'alter table products enable row level security';
    execute 'alter table services enable row level security';
    execute 'alter table orders enable row level security';
    execute 'alter table order_events enable row level security';
    execute 'alter table bookings enable row level security';
    execute 'alter table messages enable row level security';
    execute 'alter table quick_replies enable row level security';
    execute 'alter table wa_templates enable row level security';
    execute 'alter table broadcasts enable row level security';
    execute 'alter table broadcast_recipients enable row level security';
    execute 'alter table ai_usage enable row level security';
  end if;
end $$;
