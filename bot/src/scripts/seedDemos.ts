/**
 * Extra demo businesses for sales visits: a pharmacy, a laundry and a salon (Rawalpindi).
 * Each has its own inbox login, so the Simulator shows that business. Safe to re-run.
 *   npm run db:seed-demos
 * Prices are demo estimates, not real quotes. "Ask a question" is off (ai: false) until an AI key is set in .env.
 * DEMO_PASSWORD (env) replaces the built-in passwords for all three logins; it is required in production,
 * because the built-in ones are public in this repository.
 */
import { hashPassword } from '../api/auth.js';
import { exec, one, pool } from '../db.js';

const demoPassword = process.env.DEMO_PASSWORD?.trim() || '';
if (process.env.NODE_ENV === 'production' && demoPassword.length < 8) {
  console.error('❌ Set DEMO_PASSWORD (8+ characters) before seeding demo shops in production.');
  process.exit(1);
}

const ALL_DAY = JSON.stringify(
  Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '23:59']]])),
);

type Product = [category: string, name: string, description: string, price: number, ur: string];
type Service = [name: string, description: string, minutes: number, price: number];

interface Demo {
  name: string;
  slug: string;
  type: 'shop' | 'salon' | 'other';
  phoneId: string;
  email: string;
  password: string;
  owner: string;
  features: Record<string, boolean>;
  welcome: string;
  faq: string;
  delivery: Record<string, unknown>;
  booking: Record<string, unknown>;
  products: Product[];
  services: Service[];
  quickReplies: [string, string][];
}

const demos: Demo[] = [
  {
    name: 'Al-Shifa Pharmacy',
    slug: 'demo-pharmacy',
    type: 'shop',
    phoneId: 'DEMO_PHARMACY',
    email: 'owner@pharmacy.test',
    password: 'pharmacy1234',
    owner: 'Bilal (Owner)',
    features: { ordering: true, booking: false, tracking: true, ai: false, voice_notes: true },
    welcome: 'Hi {name}! 👋 Welcome to *{business}*. Order medicines and baby care for home delivery, 24/7.',
    faq: `ABOUT: Al-Shifa Pharmacy, Commercial Market, Satellite Town, Rawalpindi. Open 24 hours, 7 days a week.
DELIVERY: Satellite Town, Saidpur Road, Chandni Chowk and Murree Road within 45 minutes. Delivery fee PKR 100, free over PKR 3,000.
PRESCRIPTION MEDICINES: Send a clear photo of your prescription here and our pharmacist will confirm availability and price. Prescription-only medicines are delivered only against a valid prescription.
PAYMENT: Cash on delivery, JazzCash and Easypaisa.
RETURNS: Sealed, unopened items can be returned within 3 days with the receipt. Fridge items cannot be returned.`,
    delivery: { fee: 100, min_order: 300, free_over: 3000, pickup_enabled: true },
    booking: { slot_minutes: 30, capacity: 2, days_ahead: 7, min_notice_minutes: 60, hours: null },
    products: [
      ['Pain & Fever', 'Panadol 500mg (10 tablets)', 'Paracetamol, fever and pain', 60, 'پیناڈول 500 ملی گرام (10 گولیاں)'],
      ['Pain & Fever', 'Panadol Extra (10 tablets)', 'Paracetamol + caffeine', 90, 'پیناڈول ایکسٹرا (10 گولیاں)'],
      ['Pain & Fever', 'Brufen 400mg (10 tablets)', 'Ibuprofen, pain and swelling', 70, 'بروفن 400 ملی گرام (10 گولیاں)'],
      ['Cold & Flu', 'Arinac Forte (10 tablets)', 'Cold and flu relief', 180, 'ارینیک فورٹ (10 گولیاں)'],
      ['Cold & Flu', 'Hydryllin Syrup 120ml', 'Cough syrup', 160, 'ہائیڈریلن سیرپ 120 ملی لیٹر'],
      ['Cold & Flu', 'Strepsils (24 lozenges)', 'Sore throat', 350, 'اسٹریپسلز (24)'],
      ['Baby Care', 'Baby Diapers Size 4 (40 pcs)', 'Soft, 12-hour dry', 2600, 'بچوں کے پیمپر سائز 4 (40)'],
      ['Baby Care', 'Baby Shampoo 200ml', 'No tears formula', 650, 'بے بی شیمپو 200 ملی لیٹر'],
      ['Baby Care', 'ORS Sachets (10)', 'Oral rehydration salts', 200, 'او آر ایس (10 ساشے)'],
      ['Vitamins', 'Surbex-Z (30 tablets)', 'Multivitamin with zinc', 750, 'سربیکس زیڈ (30 گولیاں)'],
      ['Vitamins', 'Vitamin D3 Drops 15ml', 'Daily vitamin D', 450, 'وٹامن ڈی 3 قطرے'],
      ['Diabetes Care', 'Glucose Test Strips (50)', 'For home glucometers', 2400, 'شوگر ٹیسٹ اسٹرپس (50)'],
      ['Personal Care', 'Dettol Antiseptic 250ml', 'Antiseptic liquid', 550, 'ڈیٹول 250 ملی لیٹر'],
      ['Personal Care', 'Face Masks (50 pcs)', '3-ply disposable', 400, 'فیس ماسک (50)'],
    ],
    services: [],
    quickReplies: [
      ['hi', 'Assalam o Alaikum! This is {{agent}} from Al-Shifa Pharmacy. How can I help you?'],
      ['rx', 'Please send a clear photo of the prescription. Our pharmacist will confirm the price in a few minutes.'],
      ['eta', 'Your medicines are on the way and should reach you in about 30 minutes. 🛵'],
    ],
  },
  {
    name: 'FreshPress Laundry',
    slug: 'demo-laundry',
    type: 'other',
    phoneId: 'DEMO_LAUNDRY',
    email: 'owner@laundry.test',
    password: 'laundry1234',
    owner: 'Usman (Owner)',
    features: { ordering: true, booking: false, tracking: true, ai: false, voice_notes: true },
    welcome: 'Hi {name}! 👋 Welcome to *{business}*. Pick your clothes, we collect them from your door and bring them back washed and pressed in 48 hours.',
    faq: `ABOUT: FreshPress Laundry & Dry Cleaners, Fifth Road, Satellite Town, Rawalpindi.
PICKUP & DELIVERY: We collect from your door and deliver back. Fee PKR 100, free on orders over PKR 1,500. Pickups 10am to 8pm.
TURNAROUND: Standard 48 hours. Express 24 hours costs 50% extra (write "express" in your order note or tell staff).
DRY CLEANING: Suits, sherwanis, formal and bridal dresses. Bridal wear needs 5 days.
STAINS: Tell us about stains when you order. Some stains cannot be fully removed; we will tell you before washing.
PAYMENT: Cash on delivery, JazzCash and Easypaisa.`,
    delivery: { fee: 100, min_order: 500, free_over: 1500, pickup_enabled: false },
    booking: { slot_minutes: 60, capacity: 4, days_ahead: 7, min_notice_minutes: 60, hours: null },
    products: [
      ['Wash & Press', 'Shalwar Kameez', 'Washed and pressed', 250, 'شلوار قمیض (دھلائی اور استری)'],
      ['Wash & Press', 'Shirt', 'Washed and pressed', 150, 'شرٹ (دھلائی اور استری)'],
      ['Wash & Press', 'Trouser / Jeans', 'Washed and pressed', 150, 'پینٹ / جینز (دھلائی اور استری)'],
      ['Wash & Press', 'Ladies Suit (3-piece)', 'Washed and pressed', 350, 'لیڈیز سوٹ 3 پیس'],
      ['Dry Cleaning', 'Gents Suit (2-piece)', 'Dry cleaned and pressed', 900, 'جینٹس سوٹ (ڈرائی کلین)'],
      ['Dry Cleaning', 'Sherwani', 'Dry cleaned and pressed', 2000, 'شیروانی (ڈرائی کلین)'],
      ['Dry Cleaning', 'Formal Dress', 'Dry cleaned and pressed', 1200, 'فارمل ڈریس (ڈرائی کلین)'],
      ['Press Only', 'Shalwar Kameez (press)', 'Steam press only', 80, 'شلوار قمیض (صرف استری)'],
      ['Press Only', 'Shirt (press)', 'Steam press only', 50, 'شرٹ (صرف استری)'],
      ['Household', 'Bedsheet (double)', 'Washed and pressed', 300, 'ڈبل بیڈ شیٹ'],
      ['Household', 'Blanket (double)', 'Deep wash', 1200, 'ڈبل کمبل'],
      ['Household', 'Curtain (per panel)', 'Washed and pressed', 400, 'پردہ (فی پینل)'],
    ],
    services: [],
    quickReplies: [
      ['hi', 'Assalam o Alaikum! This is {{agent}} from FreshPress Laundry. How can I help you?'],
      ['pickup', 'Our rider will collect your clothes today between 5 and 7 pm. 🧺'],
      ['ready', 'Good news! Your clothes are washed, pressed and ready. We will deliver them today. ✨'],
    ],
  },
  {
    name: 'Glow Studio Salon',
    slug: 'demo-salon',
    type: 'salon',
    phoneId: 'DEMO_SALON',
    email: 'owner@salon.test',
    password: 'salon1234',
    owner: 'Sana (Owner)',
    features: { ordering: false, booking: true, tracking: false, ai: false, voice_notes: true },
    welcome: 'Hi {name}! 👋 Welcome to *{business}*. Book your appointment in a few taps, any time.',
    faq: `ABOUT: Glow Studio, ladies salon, Commercial Market, Satellite Town, Rawalpindi. Open 11am to 8pm, every day.
SERVICES & PRICES: Haircut PKR 1,500. Blow-dry PKR 1,000. Root touch-up colour PKR 4,500. Whitening facial PKR 3,500. Mani-pedi PKR 2,800. Eyebrow threading PKR 300. Party makeup PKR 8,000.
BRIDAL: Bridal packages start at PKR 45,000. Book a free consultation first. A PKR 10,000 advance confirms the date.
LATE ARRIVAL: Please arrive 10 minutes early. After 15 minutes late we may need to move your slot.
CANCELLATION: Cancel or move your booking at least 3 hours before, here on WhatsApp.
PAYMENT: Cash, card, JazzCash and Easypaisa.`,
    delivery: { fee: 0, min_order: 0, free_over: 0, pickup_enabled: false },
    booking: {
      slot_minutes: 30,
      capacity: 3,
      days_ahead: 14,
      min_notice_minutes: 60,
      hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['11:00', '20:00']]])),
    },
    products: [],
    services: [
      ['Haircut', 'Cut and style', 45, 1500],
      ['Blow-dry', 'Wash and blow-dry', 30, 1000],
      ['Root touch-up colour', 'Hair colour, roots', 90, 4500],
      ['Whitening facial', 'Cleansing and whitening facial', 60, 3500],
      ['Mani-pedi', 'Manicure and pedicure', 75, 2800],
      ['Eyebrow threading', 'Shape and clean-up', 15, 300],
      ['Party makeup', 'Makeup and hair styling', 90, 8000],
      ['Bridal consultation', 'Free bridal package consultation', 30, 0],
    ],
    quickReplies: [
      ['hi', 'Assalam o Alaikum! This is {{agent}} from Glow Studio. How can I help you?'],
      ['location', '📍 Glow Studio, Commercial Market, Satellite Town, Rawalpindi.'],
      ['bridal', 'Bridal packages start at PKR 45,000. Shall I book you a free consultation?'],
    ],
  },
];

for (const d of demos) {
  const client = await one(
    `insert into clients (name, slug, business_type, phone_number_id, currency, timezone, default_language, features,
                          welcome_message, faq_text, business_hours, booking_config, delivery_config, staff_emails)
     values ($1, $2, $3, $4, 'PKR', 'Asia/Karachi', 'en', $5, $6, $7, $8, $9, $10, $11)
     on conflict (slug) do update set name = excluded.name, business_type = excluded.business_type, features = excluded.features,
       welcome_message = excluded.welcome_message, faq_text = excluded.faq_text, business_hours = excluded.business_hours,
       booking_config = excluded.booking_config, delivery_config = excluded.delivery_config
     returning id`,
    [d.name, d.slug, d.type, d.phoneId, JSON.stringify(d.features), d.welcome, d.faq, ALL_DAY, JSON.stringify(d.booking),
     JSON.stringify(d.delivery), [d.email]],
  );
  const cid = client.id as string;

  await exec(
    `insert into staff_users (client_id, email, name, password_hash, role) values ($1, $2, $3, $4, 'owner')
     on conflict (email) do update set password_hash = excluded.password_hash, client_id = excluded.client_id`,
    [cid, d.email, d.owner, await hashPassword(demoPassword || d.password)],
  );

  const existing = await one(
    `select (select count(*) from products where client_id=$1)::int + (select count(*) from services where client_id=$1)::int as n`,
    [cid],
  );
  if (!existing.n) {
    let sort = 0;
    for (const [category, name, description, price, ur] of d.products) {
      await exec(
        `insert into products (client_id, category, name, description, price, sort_order, name_i18n) values ($1,$2,$3,$4,$5,$6,$7)`,
        [cid, category, name, description, price, ++sort, JSON.stringify({ ur })],
      );
    }
    sort = 0;
    for (const [name, description, minutes, price] of d.services) {
      await exec(
        `insert into services (client_id, name, description, duration_min, price, sort_order) values ($1,$2,$3,$4,$5,$6)`,
        [cid, name, description, minutes, price, ++sort],
      );
    }
    for (const [shortcut, body] of d.quickReplies) {
      await exec(`insert into quick_replies (client_id, shortcut, body) values ($1,$2,$3) on conflict do nothing`, [cid, shortcut, body]);
    }
  }

  console.log(`✅ ${d.name}: login ${d.email}${demoPassword ? ' (password from DEMO_PASSWORD)' : ` / ${d.password}`} (Simulator only)`);
}

await pool.end();
