export type Lang = 'en' | 'ur' | 'ar';

export interface Client {
  id: string;
  name: string;
  slug: string;
  business_type: 'restaurant' | 'shop' | 'clinic' | 'salon' | 'real_estate' | 'courier' | 'other';
  phone_number_id: string | null;
  waba_id: string | null;
  access_token: string | null;
  display_phone: string | null;
  currency: string;
  timezone: string;
  default_language: Lang;
  features: { ordering?: boolean; booking?: boolean; tracking?: boolean; ai?: boolean; voice_notes?: boolean };
  welcome_message: string | null;
  faq_text: string;
  ai_engine: 'builtin' | 'project1' | 'off';
  project1_url: string | null;
  project1_public_key: string | null;
  business_hours: Record<string, [string, string][]>;
  booking_config: {
    slot_minutes: number;
    capacity: number;
    days_ahead: number;
    min_notice_minutes: number;
    hours?: Record<string, [string, string][]> | null; // booking hours; null → business_hours
  };
  delivery_config: { fee: number; min_order: number; free_over: number | null; pickup_enabled: boolean };
  payment_config: PaymentConfig;
  template_config: {
    order_update: string | null;
    booking_reminder: string | null;
    cart_reminder: string | null;
    language: string;
  };
  staff_emails: string[];
  staff_whatsapp: string[];
  google_sheet_id: string | null;
  auto_release_hours: number;
  monthly_ai_limit: number;
  is_active: boolean;
}

export interface PaymentConfig {
  cod: boolean;
  stripe?: { enabled: boolean; secret_key?: string; webhook_secret?: string };
  jazzcash?: { enabled: boolean; merchant_id?: string; password?: string; integrity_salt?: string };
  easypaisa?: { enabled: boolean; store_id?: string; hash_key?: string };
}

export interface Customer {
  id: string;
  client_id: string;
  wa_id: string;
  name: string | null;
  language: Lang | null;
  tags: string[];
  opted_out: boolean;
  last_inbound_at: string | null;
  last_address: string | null;
  total_orders: number;
}

export interface CartItem {
  product_id: string;
  name: string;
  price: number;
  qty: number;
}

export interface SessionData {
  cart?: CartItem[];
  category?: string;
  page?: number;
  pendingProductId?: string;
  fulfilment?: 'delivery' | 'pickup';
  address?: string;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  paymentMethod?: 'cod' | 'stripe' | 'jazzcash' | 'easypaisa';
  orderNonce?: string;
  serviceId?: string | null;
  serviceName?: string | null;
  date?: string; // YYYY-MM-DD (client tz)
  slot?: string; // ISO start time
  bookingName?: string;
  bookingNonce?: string;
  rescheduleBookingId?: string;
  feedbackOrderId?: string;
  resumeState?: string;
  aiTurns?: number;
}

export interface Session {
  id: string;
  client_id: string;
  customer_id: string;
  state: string;
  data: SessionData;
  bot_enabled: boolean;
  needs_human: boolean;
  last_message_at: string;
  status: 'open' | 'closed';
}

/** What a customer sent, normalised from the many webhook message shapes. */
export interface Inbound {
  waMessageId: string;
  from: string;
  profileName?: string;
  timestamp: number;
  type: 'text' | 'reply' | 'location' | 'audio' | 'image' | 'other';
  text?: string; // text body, caption, or transcription
  replyId?: string; // interactive button/list id
  replyTitle?: string;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  mediaId?: string;
  raw: unknown;
}

/** Outbound message description — rendered by the Cloud API client and by the inbox/simulator. */
export type Outbound =
  | { kind: 'text'; text: string; previewUrl?: boolean }
  | { kind: 'buttons'; text: string; header?: string; footer?: string; buttons: { id: string; title: string }[] }
  | {
      kind: 'list';
      text: string;
      header?: string;
      footer?: string;
      button: string;
      sections: { title: string; rows: { id: string; title: string; description?: string }[] }[];
    }
  | { kind: 'image'; url: string; caption?: string }
  | { kind: 'cta_url'; text: string; buttonText: string; url: string; footer?: string }
  | { kind: 'location_request'; text: string }
  | { kind: 'template'; name: string; language: string; params: string[] };
