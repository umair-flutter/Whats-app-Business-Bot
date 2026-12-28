import type { Lang } from '../types.js';

/**
 * All customer-facing bot text in English, Urdu and Arabic.
 * Button titles must stay ≤ 20 chars, list rows ≤ 24 chars (Meta limits).
 */
const S = {
  welcome: {
    en: 'Hi {name}! 👋 Welcome to *{business}*.\nHow can we help you today?',
    ur: 'السلام علیکم {name}! 👋 *{business}* میں خوش آمدید۔\nہم آپ کی کیا مدد کر سکتے ہیں؟',
    ar: 'مرحباً {name}! 👋 أهلاً بك في *{business}*.\nكيف يمكننا مساعدتك اليوم؟',
  },
  menu_button: { en: 'Open menu', ur: 'مینو کھولیں', ar: 'فتح القائمة' },
  menu_section: { en: 'What would you like?', ur: 'آپ کیا چاہیں گے؟', ar: 'ماذا تريد؟' },
  m_order: { en: '🛒 Order now', ur: '🛒 آرڈر کریں', ar: '🛒 اطلب الآن' },
  m_order_d: { en: 'Browse the menu and order', ur: 'مینو دیکھیں اور آرڈر کریں', ar: 'تصفح القائمة واطلب' },
  m_shop: { en: '🛍️ Shop', ur: '🛍️ خریداری', ar: '🛍️ تسوق' },
  m_shop_d: { en: 'Browse products and order', ur: 'مصنوعات دیکھیں اور آرڈر کریں', ar: 'تصفح المنتجات واطلب' },
  m_listings: { en: '🏠 Browse listings', ur: '🏠 پراپرٹیز دیکھیں', ar: '🏠 تصفح العقارات' },
  m_listings_d: { en: 'See available properties', ur: 'دستیاب پراپرٹیز', ar: 'العقارات المتاحة' },
  m_book: { en: '📅 Book appointment', ur: '📅 اپائنٹمنٹ بک کریں', ar: '📅 حجز موعد' },
  m_book_table: { en: '📅 Reserve a table', ur: '📅 ٹیبل بک کریں', ar: '📅 حجز طاولة' },
  m_book_viewing: { en: '📅 Book a viewing', ur: '📅 وزٹ بک کریں', ar: '📅 حجز معاينة' },
  m_book_d: { en: 'Pick a date and time', ur: 'تاریخ اور وقت منتخب کریں', ar: 'اختر التاريخ والوقت' },
  m_track: { en: '📦 Track my order', ur: '📦 آرڈر ٹریک کریں', ar: '📦 تتبع طلبي' },
  m_track_d: { en: 'Status of your orders', ur: 'آپ کے آرڈر کی صورتحال', ar: 'حالة طلباتك' },
  m_reorder: { en: '🔁 Reorder last', ur: '🔁 پچھلا آرڈر دوبارہ', ar: '🔁 كرر آخر طلب' },
  m_reorder_d: { en: 'Same as your last order', ur: 'پچھلے آرڈر جیسا', ar: 'مثل طلبك السابق' },
  m_my_bookings: { en: '🗓️ My bookings', ur: '🗓️ میری بکنگز', ar: '🗓️ حجوزاتي' },
  m_my_bookings_d: { en: 'View, cancel or reschedule', ur: 'دیکھیں، منسوخ یا تبدیل کریں', ar: 'عرض أو إلغاء أو تغيير' },
  m_ask: { en: '💬 Ask a question', ur: '💬 سوال پوچھیں', ar: '💬 اطرح سؤالاً' },
  m_ask_d: { en: 'Prices, timings, location…', ur: 'قیمتیں، اوقات، پتہ…', ar: 'الأسعار، المواعيد، الموقع…' },
  m_staff: { en: '🙋 Talk to staff', ur: '🙋 عملے سے بات کریں', ar: '🙋 تحدث مع موظف' },
  m_staff_d: { en: 'Chat with a real person', ur: 'کسی انسان سے بات کریں', ar: 'تحدث مع شخص حقيقي' },
  m_language: { en: '🌐 Language / زبان', ur: '🌐 زبان / Language', ar: '🌐 اللغة / Language' },
  m_language_d: { en: 'English · اردو · العربية', ur: 'English · اردو · العربية', ar: 'English · اردو · العربية' },

  choose_category: { en: 'Pick a category 👇', ur: 'زمرہ منتخب کریں 👇', ar: 'اختر فئة 👇' },
  categories: { en: 'Categories', ur: 'زمرے', ar: 'الفئات' },
  view: { en: 'View', ur: 'دیکھیں', ar: 'عرض' },
  choose_item: { en: '*{category}* — tap an item to add it to your cart.', ur: '*{category}* — کارٹ میں شامل کرنے کے لیے آئٹم منتخب کریں۔', ar: '*{category}* — اختر منتجاً لإضافته إلى السلة.' },
  more_items: { en: '➡️ More items', ur: '➡️ مزید آئٹمز', ar: '➡️ المزيد' },
  back_categories: { en: '⬅️ Categories', ur: '⬅️ زمرے', ar: '⬅️ الفئات' },
  empty_catalog: { en: 'Our catalog is being updated. Please check back soon, or ask us anything!', ur: 'ہمارا کیٹلاگ اپ ڈیٹ ہو رہا ہے۔ تھوڑی دیر بعد دوبارہ دیکھیں یا ہم سے پوچھیں!', ar: 'يتم تحديث القائمة. يرجى المحاولة لاحقاً أو اسألنا!' },
  out_of_stock: { en: 'Sorry, *{name}* is out of stock right now.', ur: 'معذرت، *{name}* ابھی دستیاب نہیں۔', ar: 'عذراً، *{name}* غير متوفر حالياً.' },
  ask_qty: { en: 'How many *{name}*? ({price} each)\nTap a number or type any quantity.', ur: 'کتنے *{name}*؟ ({price} فی عدد)\nنمبر منتخب کریں یا لکھیں۔', ar: 'كم عدد *{name}*؟ ({price} للواحد)\nاختر رقماً أو اكتب الكمية.' },
  bad_qty: { en: 'Please send a quantity between 1 and 50.', ur: 'براہ کرم 1 سے 50 کے درمیان تعداد بھیجیں۔', ar: 'يرجى إرسال كمية بين 1 و 50.' },
  added: { en: '✅ Added {qty} × {name}.', ur: '✅ {qty} × {name} شامل کر دیا گیا۔', ar: '✅ تمت إضافة {qty} × {name}.' },

  cart_title: { en: '🛒 *Your cart*', ur: '🛒 *آپ کا کارٹ*', ar: '🛒 *سلتك*' },
  cart_empty: { en: 'Your cart is empty.', ur: 'آپ کا کارٹ خالی ہے۔', ar: 'سلتك فارغة.' },
  subtotal: { en: 'Subtotal', ur: 'ذیلی کل', ar: 'المجموع الفرعي' },
  delivery: { en: 'Delivery', ur: 'ڈیلیوری', ar: 'التوصيل' },
  free: { en: 'FREE', ur: 'مفت', ar: 'مجاني' },
  total: { en: 'Total', ur: 'کل', ar: 'الإجمالي' },
  free_delivery_hint: { en: '💡 Add {amount} more for free delivery!', ur: '💡 مفت ڈیلیوری کے لیے مزید {amount} کا آرڈر کریں!', ar: '💡 أضف {amount} للحصول على توصيل مجاني!' },
  btn_checkout: { en: '✅ Checkout', ur: '✅ چیک آؤٹ', ar: '✅ إتمام الطلب' },
  btn_add_more: { en: '➕ Add more', ur: '➕ مزید شامل کریں', ar: '➕ أضف المزيد' },
  btn_clear: { en: '🗑️ Clear cart', ur: '🗑️ کارٹ خالی کریں', ar: '🗑️ إفراغ السلة' },
  cart_cleared: { en: 'Cart cleared.', ur: 'کارٹ خالی کر دیا گیا۔', ar: 'تم إفراغ السلة.' },

  fulfil_q: { en: 'Delivery or pickup?', ur: 'ڈیلیوری یا پک اپ؟', ar: 'توصيل أم استلام؟' },
  btn_delivery: { en: '🛵 Delivery', ur: '🛵 ڈیلیوری', ar: '🛵 توصيل' },
  btn_pickup: { en: '🏪 Pickup', ur: '🏪 پک اپ', ar: '🏪 استلام' },
  min_order: { en: 'Minimum order for delivery is {min}. Please add a bit more 🙂', ur: 'ڈیلیوری کے لیے کم از کم آرڈر {min} ہے۔ تھوڑا اور شامل کریں 🙂', ar: 'الحد الأدنى للتوصيل {min}. يرجى إضافة المزيد 🙂' },
  ask_address: { en: '📍 Please *share your location* or type your full delivery address.', ur: '📍 براہ کرم *اپنی لوکیشن بھیجیں* یا مکمل پتہ لکھیں۔', ar: '📍 يرجى *مشاركة موقعك* أو كتابة عنوان التوصيل كاملاً.' },
  use_last_address: { en: 'Deliver to your last address?\n_{address}_', ur: 'پچھلے پتے پر ڈیلیور کریں؟\n_{address}_', ar: 'التوصيل إلى عنوانك السابق؟\n_{address}_' },
  btn_yes_address: { en: '✅ Yes, same address', ur: '✅ جی، یہی پتہ', ar: '✅ نعم، نفس العنوان' },
  btn_new_address: { en: '📍 New address', ur: '📍 نیا پتہ', ar: '📍 عنوان جديد' },
  bad_address: { en: 'That address looks too short. Please include house/street and area.', ur: 'پتہ بہت مختصر ہے۔ گھر/گلی اور علاقہ شامل کریں۔', ar: 'العنوان قصير جداً. يرجى ذكر المنزل/الشارع والمنطقة.' },

  pay_q: { en: 'How would you like to pay?', ur: 'آپ ادائیگی کیسے کریں گے؟', ar: 'كيف تريد الدفع؟' },
  pay_cod: { en: '💵 Cash on delivery', ur: '💵 کیش آن ڈیلیوری', ar: '💵 الدفع عند الاستلام' },
  pay_cash_pickup: { en: '💵 Pay at counter', ur: '💵 کاؤنٹر پر ادائیگی', ar: '💵 الدفع عند الاستلام' },
  pay_stripe: { en: '💳 Card (online)', ur: '💳 کارڈ (آن لائن)', ar: '💳 بطاقة (أونلاين)' },
  pay_jazzcash: { en: '📱 JazzCash', ur: '📱 جاز کیش', ar: '📱 JazzCash' },
  pay_easypaisa: { en: '📱 Easypaisa', ur: '📱 ایزی پیسہ', ar: '📱 Easypaisa' },
  pay_methods: { en: 'Payment methods', ur: 'ادائیگی کے طریقے', ar: 'طرق الدفع' },
  choose: { en: 'Choose', ur: 'منتخب کریں', ar: 'اختر' },

  summary_title: { en: '🧾 *Order summary*', ur: '🧾 *آرڈر کا خلاصہ*', ar: '🧾 *ملخص الطلب*' },
  summary_deliver_to: { en: 'Deliver to', ur: 'ڈیلیوری کا پتہ', ar: 'التوصيل إلى' },
  summary_pickup: { en: 'Pickup from store', ur: 'دکان سے پک اپ', ar: 'استلام من المتجر' },
  summary_payment: { en: 'Payment', ur: 'ادائیگی', ar: 'الدفع' },
  closed_note: { en: '⏰ We are closed right now — your order will be prepared as soon as we open.', ur: '⏰ ہم ابھی بند ہیں — کھلتے ہی آپ کا آرڈر تیار کیا جائے گا۔', ar: '⏰ نحن مغلقون الآن — سيتم تجهيز طلبك فور الافتتاح.' },
  btn_confirm: { en: '✅ Confirm order', ur: '✅ آرڈر کنفرم کریں', ar: '✅ تأكيد الطلب' },
  btn_edit_cart: { en: '✏️ Edit cart', ur: '✏️ کارٹ تبدیل کریں', ar: '✏️ تعديل السلة' },
  btn_cancel: { en: '❌ Cancel', ur: '❌ منسوخ', ar: '❌ إلغاء' },
  order_cancelled_flow: { en: 'No problem — nothing was ordered. Your cart is saved.', ur: 'کوئی بات نہیں — کوئی آرڈر نہیں ہوا۔ آپ کا کارٹ محفوظ ہے۔', ar: 'لا مشكلة — لم يتم الطلب. سلتك محفوظة.' },
  order_placed: { en: '🎉 Order *#{num}* placed! Total *{total}*.\nWe’ll send you updates right here.', ur: '🎉 آرڈر *#{num}* موصول ہو گیا! کل *{total}*۔\nہم آپ کو یہیں اپ ڈیٹ کریں گے۔', ar: '🎉 تم استلام الطلب *#{num}*! الإجمالي *{total}*.\nسنرسل لك التحديثات هنا.' },
  order_duplicate: { en: 'This order (#{num}) is already placed ✅', ur: 'یہ آرڈر (#{num}) پہلے ہی ہو چکا ہے ✅', ar: 'هذا الطلب (#{num}) تم بالفعل ✅' },
  pay_link_text: { en: 'Tap below to pay *{total}* securely for order #{num}.', ur: 'آرڈر #{num} کے لیے *{total}* محفوظ طریقے سے ادا کرنے کے لیے نیچے ٹیپ کریں۔', ar: 'اضغط أدناه لدفع *{total}* بأمان للطلب #{num}.' },
  btn_pay_now: { en: 'Pay now', ur: 'ابھی ادا کریں', ar: 'ادفع الآن' },
  pay_link_failed: { en: 'We could not create the payment link — please pay on delivery, our team has been notified.', ur: 'ادائیگی کا لنک نہیں بن سکا — براہ کرم ڈیلیوری پر ادا کریں، ٹیم کو مطلع کر دیا گیا ہے۔', ar: 'تعذر إنشاء رابط الدفع — يرجى الدفع عند الاستلام، تم إبلاغ الفريق.' },
  payment_received: { en: '✅ Payment of *{total}* received for order #{num}. Thank you!', ur: '✅ آرڈر #{num} کے لیے *{total}* کی ادائیگی موصول ہو گئی۔ شکریہ!', ar: '✅ تم استلام دفعة *{total}* للطلب #{num}. شكراً!' },
  payment_failed: { en: '⚠️ Payment for order #{num} did not go through. Reply *pay* to try again or choose cash on delivery.', ur: '⚠️ آرڈر #{num} کی ادائیگی نہیں ہو سکی۔ دوبارہ کوشش کے لیے *pay* لکھیں۔', ar: '⚠️ لم تتم عملية الدفع للطلب #{num}. أرسل *pay* للمحاولة مرة أخرى.' },

  status_pending: { en: '🕐 Received', ur: '🕐 موصول', ar: '🕐 تم الاستلام' },
  status_confirmed: { en: '✅ Confirmed', ur: '✅ کنفرم', ar: '✅ مؤكد' },
  status_preparing: { en: '👨‍🍳 Being prepared', ur: '👨‍🍳 تیار ہو رہا ہے', ar: '👨‍🍳 قيد التحضير' },
  status_ready: { en: '🛍️ Ready for pickup', ur: '🛍️ پک اپ کے لیے تیار', ar: '🛍️ جاهز للاستلام' },
  status_out_for_delivery: { en: '🛵 Out for delivery', ur: '🛵 ڈیلیوری کے لیے روانہ', ar: '🛵 في الطريق إليك' },
  status_delivered: { en: '📦 Delivered', ur: '📦 ڈیلیور ہو گیا', ar: '📦 تم التوصيل' },
  status_cancelled: { en: '❌ Cancelled', ur: '❌ منسوخ', ar: '❌ ملغي' },
  order_update: { en: 'Order *#{num}* update: *{status}*{note}', ur: 'آرڈر *#{num}* اپ ڈیٹ: *{status}*{note}', ar: 'تحديث الطلب *#{num}*: *{status}*{note}' },
  track_none: { en: 'You have no orders yet. Want to place one?', ur: 'آپ کا ابھی کوئی آرڈر نہیں۔ آرڈر کرنا چاہیں گے؟', ar: 'ليس لديك طلبات بعد. هل تريد الطلب؟' },
  track_title: { en: '📦 *Your recent orders*', ur: '📦 *آپ کے حالیہ آرڈرز*', ar: '📦 *طلباتك الأخيرة*' },
  track_ref_q: { en: 'Send your order / tracking number (e.g. 1042).', ur: 'اپنا آرڈر / ٹریکنگ نمبر بھیجیں (مثلاً 1042)۔', ar: 'أرسل رقم الطلب / التتبع (مثلاً 1042).' },
  track_not_found: { en: 'No order found with number {ref}.', ur: 'نمبر {ref} کا کوئی آرڈر نہیں ملا۔', ar: 'لم يتم العثور على طلب برقم {ref}.' },
  reorder_none: { en: 'No previous order to repeat yet.', ur: 'دوبارہ کرنے کے لیے کوئی پچھلا آرڈر نہیں۔', ar: 'لا يوجد طلب سابق لتكراره.' },
  reorder_partial: { en: 'Some items are no longer available and were skipped.', ur: 'کچھ آئٹمز دستیاب نہیں تھے اس لیے شامل نہیں کیے گئے۔', ar: 'بعض المنتجات لم تعد متوفرة وتم تخطيها.' },

  book_service_q: { en: 'Which service would you like to book?', ur: 'آپ کون سی سروس بک کرنا چاہیں گے؟', ar: 'ما الخدمة التي تريد حجزها؟' },
  services: { en: 'Services', ur: 'سروسز', ar: 'الخدمات' },
  book_date_q: { en: '📅 Pick a date{service}:', ur: '📅 تاریخ منتخب کریں{service}:', ar: '📅 اختر التاريخ{service}:' },
  dates: { en: 'Dates', ur: 'تاریخیں', ar: 'التواريخ' },
  today: { en: 'Today', ur: 'آج', ar: 'اليوم' },
  tomorrow: { en: 'Tomorrow', ur: 'کل', ar: 'غداً' },
  slots_left: { en: '{n} slots free', ur: '{n} وقت دستیاب', ar: '{n} مواعيد متاحة' },
  fully_booked: { en: 'Fully booked', ur: 'مکمل بک', ar: 'محجوز بالكامل' },
  book_slot_q: { en: '🕐 Pick a time on *{date}*:', ur: '🕐 *{date}* کے لیے وقت منتخب کریں:', ar: '🕐 اختر الوقت يوم *{date}*:' },
  times: { en: 'Times', ur: 'اوقات', ar: 'الأوقات' },
  later_times: { en: '➡️ Later times', ur: '➡️ بعد کے اوقات', ar: '➡️ أوقات لاحقة' },
  other_date: { en: '⬅️ Other date', ur: '⬅️ دوسری تاریخ', ar: '⬅️ تاريخ آخر' },
  no_slots: { en: 'Sorry, no free times on that day. Please pick another date.', ur: 'معذرت، اس دن کوئی وقت خالی نہیں۔ دوسری تاریخ منتخب کریں۔', ar: 'عذراً، لا توجد أوقات متاحة في ذلك اليوم. اختر تاريخاً آخر.' },
  no_days: { en: 'Sorry, there are no bookable days right now. Please talk to our staff.', ur: 'معذرت، ابھی بکنگ کے لیے کوئی دن دستیاب نہیں۔', ar: 'عذراً، لا توجد أيام متاحة للحجز حالياً.' },
  slot_taken: { en: 'Oops — that time was just taken. Here are the remaining times:', ur: 'معذرت — یہ وقت ابھی بک ہو گیا۔ باقی اوقات یہ ہیں:', ar: 'عذراً — تم حجز هذا الوقت للتو. إليك الأوقات المتبقية:' },
  ask_name: { en: 'What name should we put the booking under?', ur: 'بکنگ کس نام پر کریں؟', ar: 'باسم من نسجل الحجز؟' },
  btn_use_name: { en: 'Use "{name}"', ur: '"{name}" استعمال کریں', ar: 'استخدم "{name}"' },
  booking_summary: { en: '📋 *Booking summary*\n{service}📅 {date}\n🕐 {time}\n👤 {name}\n\nConfirm?', ur: '📋 *بکنگ کا خلاصہ*\n{service}📅 {date}\n🕐 {time}\n👤 {name}\n\nکنفرم کریں؟', ar: '📋 *ملخص الحجز*\n{service}📅 {date}\n🕐 {time}\n👤 {name}\n\nتأكيد؟' },
  btn_confirm_booking: { en: '✅ Confirm', ur: '✅ کنفرم', ar: '✅ تأكيد' },
  btn_change_time: { en: '🔄 Change time', ur: '🔄 وقت تبدیل کریں', ar: '🔄 تغيير الوقت' },
  booking_confirmed: { en: '✅ You’re booked for *{date}* at *{time}*. We’ll remind you before your appointment. See you!', ur: '✅ آپ کی بکنگ *{date}* کو *{time}* بجے کنفرم ہے۔ ہم آپ کو یاد دہانی کرائیں گے!', ar: '✅ تم تأكيد حجزك يوم *{date}* الساعة *{time}*. سنذكرك قبل الموعد!' },
  booking_rescheduled: { en: '🔄 Rescheduled to *{date}* at *{time}*.', ur: '🔄 نیا وقت: *{date}*، *{time}*۔', ar: '🔄 تم تغيير الموعد إلى *{date}* الساعة *{time}*.' },
  bookings_none: { en: 'You have no upcoming bookings.', ur: 'آپ کی کوئی آنے والی بکنگ نہیں۔', ar: 'ليس لديك حجوزات قادمة.' },
  bookings_title: { en: 'Your upcoming bookings — pick one to manage:', ur: 'آپ کی آنے والی بکنگز — منتخب کریں:', ar: 'حجوزاتك القادمة — اختر واحداً:' },
  booking_manage: { en: '{service}📅 {date} at {time}\nWhat would you like to do?', ur: '{service}📅 {date}، {time}\nآپ کیا کرنا چاہیں گے؟', ar: '{service}📅 {date} الساعة {time}\nماذا تريد أن تفعل؟' },
  btn_reschedule: { en: '🔄 Reschedule', ur: '🔄 وقت تبدیل', ar: '🔄 تغيير الموعد' },
  btn_cancel_booking: { en: '❌ Cancel booking', ur: '❌ بکنگ منسوخ', ar: '❌ إلغاء الحجز' },
  booking_cancelled: { en: 'Your booking on {date} at {time} is cancelled.', ur: '{date} کو {time} بجے کی بکنگ منسوخ کر دی گئی۔', ar: 'تم إلغاء حجزك يوم {date} الساعة {time}.' },
  booking_reminder: { en: '⏰ Reminder: your appointment{service} is on *{date}* at *{time}*.', ur: '⏰ یاد دہانی: آپ کی اپائنٹمنٹ{service} *{date}* کو *{time}* بجے ہے۔', ar: '⏰ تذكير: موعدك{service} يوم *{date}* الساعة *{time}*.' },
  btn_ok: { en: '👍 I’ll be there', ur: '👍 میں آؤں گا', ar: '👍 سأحضر' },

  handoff_open: { en: '🙋 Connecting you to our team — someone will reply here shortly.', ur: '🙋 آپ کو ہماری ٹیم سے ملا رہے ہیں — جلد ہی کوئی جواب دے گا۔', ar: '🙋 جارٍ توصيلك بفريقنا — سيرد عليك أحدهم قريباً.' },
  handoff_closed: { en: '🙋 Our team is offline right now, but your message is saved and we’ll reply as soon as we open.', ur: '🙋 ہماری ٹیم ابھی آف لائن ہے، آپ کا پیغام محفوظ ہے، کھلتے ہی جواب دیں گے۔', ar: '🙋 فريقنا غير متصل الآن، لكن رسالتك محفوظة وسنرد فور عودتنا.' },
  bot_back: { en: '🤖 I’m back! Type *menu* anytime to see options.', ur: '🤖 میں واپس آ گیا! آپشنز کے لیے *menu* لکھیں۔', ar: '🤖 عدت! اكتب *menu* في أي وقت لرؤية الخيارات.' },

  resume_q: { en: 'Welcome back! 👋 You were in the middle of *{what}*. Continue where you left off?', ur: 'خوش آمدید! 👋 آپ *{what}* کر رہے تھے۔ وہیں سے جاری رکھیں؟', ar: 'مرحباً بعودتك! 👋 كنت في منتصف *{what}*. هل تريد المتابعة؟' },
  resume_cart: { en: 'Welcome back! 👋 You still have {n} item(s) in your cart.', ur: 'خوش آمدید! 👋 آپ کے کارٹ میں ابھی بھی {n} آئٹم ہیں۔', ar: 'مرحباً بعودتك! 👋 لا يزال لديك {n} منتج في السلة.' },
  what_order: { en: 'your order', ur: 'آرڈر', ar: 'طلبك' },
  what_booking: { en: 'a booking', ur: 'بکنگ', ar: 'حجز' },
  btn_continue: { en: '▶️ Continue', ur: '▶️ جاری رکھیں', ar: '▶️ متابعة' },
  btn_restart: { en: '🏠 Start over', ur: '🏠 نئے سرے سے', ar: '🏠 البدء من جديد' },
  btn_menu: { en: '🏠 Main menu', ur: '🏠 مین مینو', ar: '🏠 القائمة الرئيسية' },
  btn_view_cart: { en: '🛒 View cart', ur: '🛒 کارٹ دیکھیں', ar: '🛒 عرض السلة' },

  ask_prompt: { en: 'Sure! Type your question and I’ll answer right away. 💬', ur: 'ضرور! اپنا سوال لکھیں، میں فوراً جواب دوں گا۔ 💬', ar: 'بالتأكيد! اكتب سؤالك وسأجيب فوراً. 💬' },
  ai_unavailable: { en: 'I’m not sure about that one. Would you like to talk to our team?', ur: 'مجھے اس کا یقین نہیں۔ کیا آپ ہماری ٹیم سے بات کرنا چاہیں گے؟', ar: 'لست متأكداً من ذلك. هل تريد التحدث مع فريقنا؟' },
  not_understood: { en: 'Sorry, I didn’t get that. Please use the buttons below, or type *menu*.', ur: 'معذرت، سمجھ نہیں آیا۔ نیچے دیے بٹن استعمال کریں یا *menu* لکھیں۔', ar: 'عذراً، لم أفهم. استخدم الأزرار أدناه أو اكتب *menu*.' },
  unsupported_media: { en: 'Thanks! I can read text, voice notes and locations. Type *menu* to see what I can do.', ur: 'شکریہ! میں ٹیکسٹ، وائس نوٹ اور لوکیشن سمجھ سکتا ہوں۔ *menu* لکھیں۔', ar: 'شكراً! أستطيع قراءة النصوص والرسائل الصوتية والمواقع. اكتب *menu*.' },
  voice_failed: { en: 'Sorry, I couldn’t understand the voice note. Could you type it?', ur: 'معذرت، وائس نوٹ سمجھ نہیں آیا۔ براہ کرم لکھ دیں۔', ar: 'عذراً، لم أفهم الرسالة الصوتية. هل يمكنك كتابتها؟' },
  heard: { en: '🎙️ _“{text}”_', ur: '🎙️ _“{text}”_', ar: '🎙️ _“{text}”_' },

  opted_out: { en: 'You’re unsubscribed from promotions. You’ll still get updates about your orders. Reply *START* to subscribe again.', ur: 'آپ پروموشنز سے ان سبسکرائب ہو گئے۔ آرڈر اپ ڈیٹس ملتی رہیں گی۔ دوبارہ کے لیے *START* لکھیں۔', ar: 'تم إلغاء اشتراكك في العروض. ستستمر تحديثات الطلبات. أرسل *START* للاشتراك مجدداً.' },
  opted_in: { en: 'You’re subscribed to offers again 🎉', ur: 'آپ دوبارہ آفرز کے لیے سبسکرائب ہو گئے 🎉', ar: 'تم الاشتراك في العروض مجدداً 🎉' },

  feedback_q: { en: 'How was your order #{num}? Your feedback helps us improve 🙏', ur: 'آپ کا آرڈر #{num} کیسا تھا؟ آپ کی رائے ہمارے لیے اہم ہے 🙏', ar: 'كيف كان طلبك #{num}؟ رأيك يساعدنا على التحسن 🙏' },
  fb_great: { en: '😍 Great', ur: '😍 زبردست', ar: '😍 ممتاز' },
  fb_ok: { en: '🙂 Okay', ur: '🙂 ٹھیک', ar: '🙂 جيد' },
  fb_bad: { en: '😞 Not good', ur: '😞 اچھا نہیں', ar: '😞 سيئ' },
  feedback_thanks: { en: 'Thank you for your feedback! ❤️', ur: 'آپ کی رائے کا شکریہ! ❤️', ar: 'شكراً على رأيك! ❤️' },
  feedback_sorry: { en: 'We’re sorry about that 😔 A manager will contact you. Anything you’d like to add?', ur: 'ہمیں افسوس ہے 😔 مینیجر آپ سے رابطہ کرے گا۔ کچھ اور بتانا چاہیں گے؟', ar: 'نأسف لذلك 😔 سيتواصل معك المدير. هل تريد إضافة شيء؟' },

  cart_reminder: { en: '👋 You left {n} item(s) in your cart ({total}). Ready to finish your order?', ur: '👋 آپ کے کارٹ میں {n} آئٹم ({total}) باقی ہیں۔ آرڈر مکمل کریں؟', ar: '👋 تركت {n} منتج في سلتك ({total}). هل تريد إكمال الطلب؟' },

  lang_q: { en: 'Choose your language:', ur: 'اپنی زبان منتخب کریں:', ar: 'اختر لغتك:' },
  lang_set: { en: '✅ Language set to English.', ur: '✅ زبان اردو کر دی گئی۔', ar: '✅ تم تعيين اللغة إلى العربية.' },
} as const satisfies Record<string, Record<Lang, string>>;

export type StringKey = keyof typeof S;

export function t(lang: Lang, key: StringKey, vars: Record<string, string | number> = {}): string {
  const s: string = S[key][lang] ?? S[key].en;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
}

// ───────────── Language detection ─────────────
const URDU_ONLY = /[ٹڈڑںےھگکیۓ]/; // letters used in Urdu but not (standard) Arabic
const ARABIC_SCRIPT = /[؀-ۿ]/;

/** Detect language from free text. Roman Urdu stays 'en' for menus (the AI replies in Roman Urdu itself). */
export function detectLanguage(text: string): Lang | null {
  if (!text || text.length < 2) return null;
  if (ARABIC_SCRIPT.test(text)) return URDU_ONLY.test(text) ? 'ur' : 'ar';
  if (/[a-z]/i.test(text)) return 'en';
  return null;
}

/** Keyword intents that work in any language and from any step. */
const KW = {
  menu: /^(menu|main menu|start|hi+|hello|hey|salam|assalam.*|aoa|slam|مینو|السلام.*|سلام|مرحبا|القائمة|ابدأ|hola)$/i,
  human: /\b(agent|human|staff|person|representative|operator|insaan|banda|bande se baat|talk to (a |someone|staff|human))\b|عملہ|انسان|موظف|خدمة العملاء|نمائندہ/i,
  cancel: /^(cancel|stop flow|exit|منسوخ|إلغاء|khatam)$/i,
  stop: /^(stop|unsubscribe|opt ?out|بند کریں|إيقاف)$/i,
  start: /^(start|subscribe|opt ?in)$/i,
  cart: /^(cart|basket|کارٹ|السلة)$/i,
  pay: /^(pay|payment|ادائیگی|دفع)$/i,
  track: /^(track|status|where is my order|order status|ٹریک|تتبع)$/i,
} as const;

export function keywordIntent(text: string): keyof typeof KW | null {
  const s = text.trim().toLowerCase().replace(/[!.?،؟]+$/g, '');
  if (!s) return null;
  if (KW.stop.test(s)) return 'stop';
  if (KW.start.test(s)) return 'start'; // opt back in (also shows the menu)
  for (const k of ['menu', 'cancel', 'cart', 'pay', 'track'] as const) if (KW[k].test(s)) return k;
  if (KW.human.test(s)) return 'human';
  return null;
}
