/**
 * Demo data: "Pizza Point" (Karachi) — the pizza-shop demo from the project brief.
 * Login: SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD (defaults below). Safe to re-run.
 */
import { hashPassword } from '../api/auth.js';
import { exec, one, pool } from '../db.js';

const email = process.env.SEED_OWNER_EMAIL ?? 'owner@pizzapoint.test';
const password = process.env.SEED_OWNER_PASSWORD?.trim() || 'pizza1234';
if (process.env.NODE_ENV === 'production' && password === 'pizza1234') {
  // The default is public in this repository, so a hosted demo must set its own.
  console.error('❌ Set SEED_OWNER_PASSWORD (not the default) before seeding in production.');
  process.exit(1);
}
const phoneId = process.env.SEED_PHONE_NUMBER_ID || 'DEMO_PIZZA_POINT';

const faq = `ABOUT: Pizza Point is a family pizza restaurant in DHA Phase 6, Karachi (Bukhari Commercial, Lane 4). Founded 2019.
DELIVERY: We deliver across DHA, Clifton, PECHS and Gulshan within 30–45 minutes. Delivery fee PKR 150, free over PKR 2,000. Minimum order PKR 500.
PAYMENT: Cash on delivery, card (online link), JazzCash and Easypaisa.
HALAL: All our meat is 100% halal certified.
DEALS: Weekday lunch deal (12–4pm Mon–Thu): any medium pizza + drink for PKR 1,199. Family Deal: 2 large pizzas + garlic bread + 1.5L drink for PKR 3,999.
SIZES: Small 7", Medium 10", Large 13". Thin crust available on request (write it in the order note / tell staff).
TABLE RESERVATIONS: Up to 8 people per table, reserve via WhatsApp. Larger parties: talk to staff.
REFUNDS: Wrong or cold order? Send a photo within 1 hour and we will replace it or refund you.
PARKING: Free parking in front of the restaurant.`;

const client = await one(
  `insert into clients (name, slug, business_type, phone_number_id, display_phone, currency, timezone, default_language, faq_text,
                        staff_emails, booking_config, delivery_config, payment_config)
   values ('Pizza Point', 'pizza-point', 'restaurant', $1, $2, 'PKR', 'Asia/Karachi', 'en', $3, $4,
           '{"slot_minutes":30,"capacity":4,"days_ahead":7,"min_notice_minutes":60,"hours":{"mon":[["12:00","23:00"]],"tue":[["12:00","23:00"]],"wed":[["12:00","23:00"]],"thu":[["12:00","23:00"]],"fri":[["15:00","23:30"]],"sat":[["12:00","23:30"]],"sun":[["12:00","23:30"]]}}',
           '{"fee":150,"min_order":500,"free_over":2000,"pickup_enabled":true}',
           '{"cod":true,"stripe":{"enabled":false},"jazzcash":{"enabled":false},"easypaisa":{"enabled":false}}')
   on conflict (slug) do update set faq_text = excluded.faq_text
   returning id`,
  [phoneId, process.env.SEED_DISPLAY_PHONE ?? null, faq, [email]],
);
const cid = client.id as string;

await exec(
  `insert into staff_users (client_id, email, name, password_hash, role) values ($1, $2, 'Ayesha (Owner)', $3, 'owner')
   on conflict (email) do update set password_hash = excluded.password_hash`,
  [cid, email, await hashPassword(password)],
);

const existing = await one(`select count(*)::int as n from products where client_id=$1`, [cid]);
if (!existing.n) {
  const products: [string, string, string, number, number, Record<string, string>][] = [
    ['Pizzas', 'Chicken Tikka (M)', 'Spicy tikka, onions, green chilli', 1299, 1, { ur: 'چکن تکہ (میڈیم)', ar: 'دجاج تكا (وسط)' }],
    ['Pizzas', 'Chicken Tikka (L)', 'Spicy tikka, onions, green chilli', 1899, 2, { ur: 'چکن تکہ (لارج)', ar: 'دجاج تكا (كبير)' }],
    ['Pizzas', 'Pepperoni (M)', 'Beef pepperoni, mozzarella', 1399, 3, { ur: 'پیپرونی (میڈیم)', ar: 'بيبروني (وسط)' }],
    ['Pizzas', 'Pepperoni (L)', 'Beef pepperoni, mozzarella', 1999, 4, { ur: 'پیپرونی (لارج)', ar: 'بيبروني (كبير)' }],
    ['Pizzas', 'Fajita (M)', 'Chicken fajita, capsicum, onion', 1299, 5, { ur: 'فجیتا (میڈیم)', ar: 'فاهيتا (وسط)' }],
    ['Pizzas', 'Veggie Supreme (M)', 'Olives, mushrooms, capsicum, corn', 1099, 6, { ur: 'ویجی سپریم', ar: 'خضار سوبريم' }],
    ['Pizzas', 'Malai Boti (L)', 'Creamy malai boti, jalapeños', 2099, 7, { ur: 'ملائی بوٹی (لارج)', ar: 'ملاي بوتي (كبير)' }],
    ['Deals', 'Family Deal', '2 large pizzas + garlic bread + 1.5L drink', 3999, 1, { ur: 'فیملی ڈیل', ar: 'عرض العائلة' }],
    ['Deals', 'Lunch Deal', 'Medium pizza + drink (Mon–Thu 12–4pm)', 1199, 2, { ur: 'لنچ ڈیل', ar: 'عرض الغداء' }],
    ['Sides', 'Garlic Bread', '4 pieces with cheese dip', 399, 1, { ur: 'گارلک بریڈ', ar: 'خبز بالثوم' }],
    ['Sides', 'Chicken Wings (8)', 'Hot & spicy or BBQ', 799, 2, { ur: 'چکن ونگز', ar: 'أجنحة دجاج' }],
    ['Sides', 'Loaded Fries', 'Cheese, jalapeños, sauce', 549, 3, { ur: 'لوڈڈ فرائز', ar: 'بطاطس محملة' }],
    ['Drinks', 'Soft Drink 1.5L', 'Coke / Sprite / Fanta', 299, 1, { ur: 'کولڈ ڈرنک 1.5 لیٹر', ar: 'مشروب غازي 1.5 لتر' }],
    ['Drinks', 'Mint Margarita', 'Fresh & icy', 349, 2, { ur: 'منٹ مارگریٹا', ar: 'ليمون بالنعناع' }],
    ['Desserts', 'Molten Lava Cake', 'Warm chocolate cake', 499, 1, { ur: 'لاوا کیک', ar: 'كيك الحمم' }],
  ];
  for (const [category, name, description, price, sort, i18n] of products) {
    await exec(
      `insert into products (client_id, category, name, description, price, sort_order, name_i18n) values ($1,$2,$3,$4,$5,$6,$7)`,
      [cid, category, name, description, price, sort, JSON.stringify(i18n)],
    );
  }
  await exec(
    `insert into services (client_id, name, description, duration_min, sort_order) values
       ($1, 'Table for 2', 'Indoor seating', 60, 1),
       ($1, 'Table for 4', 'Indoor seating', 90, 2),
       ($1, 'Family table (6–8)', 'Booth seating', 90, 3)`,
    [cid],
  );
  await exec(
    `insert into quick_replies (client_id, shortcut, body) values
       ($1,'hi','Assalam o Alaikum! This is {{agent}} from Pizza Point. How can I help you?'),
       ($1,'eta','Your order is on its way and should reach you in about 20–30 minutes. 🛵'),
       ($1,'sorry','We are really sorry about that. Let me fix this for you right away.'),
       ($1,'location','📍 Pizza Point, Bukhari Commercial Lane 4, DHA Phase 6, Karachi — https://maps.google.com/?q=24.7953,67.0646')
     on conflict do nothing`,
    [cid],
  );
}

console.log(`✅ Demo business "Pizza Point" ready (client ${cid})
   Inbox login: ${email}${password === 'pizza1234' ? ` / ${password}` : ' (password from SEED_OWNER_PASSWORD)'}
   Phone number ID: ${phoneId}${phoneId.startsWith('DEMO') ? ' (simulator only — set your real one in Settings)' : ''}`);
await pool.end();
