import {
  pgTable,
  text,
  varchar,
  integer,
  timestamp,
  boolean,
  decimal,
  serial,
  uuid,
  jsonb,
  index,
  customType,
} from "drizzle-orm/pg-core";

// ─── Contacts / Leads ─────────────────────────────────────────────────────────
export const contacts = pgTable("contacts", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 50 }),
  service: varchar("service", { length: 255 }),
  message: text("message"),
  status: varchar("status", { length: 50 }).default("new"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── Bookings ─────────────────────────────────────────────────────────────────
export const bookings = pgTable("bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientName: varchar("client_name", { length: 255 }).notNull(),
  clientEmail: varchar("client_email", { length: 255 }).notNull(),
  clientPhone: varchar("client_phone", { length: 50 }),
  service: varchar("service", { length: 255 }).notNull(),
  date: varchar("date", { length: 50 }).notNull(),
  time: varchar("time", { length: 50 }).notNull(),
  timezone: varchar("timezone", { length: 100 }),
  notes: text("notes"),
  status: varchar("status", { length: 50 }).default("pending"),
  paymentStatus: varchar("payment_status", { length: 50 }).default("unpaid"),
  amount: decimal("amount", { precision: 10, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ─── Testimonials ─────────────────────────────────────────────────────────────
export const testimonials = pgTable("testimonials", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  role: varchar("role", { length: 255 }),
  university: varchar("university", { length: 255 }),
  content: text("content").notNull(),
  rating: integer("rating").default(5),
  service: varchar("service", { length: 255 }),
  avatar: varchar("avatar", { length: 500 }),
  featured: boolean("featured").default(false),
  approved: boolean("approved").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── Blog Posts ───────────────────────────────────────────────────────────────
export const posts = pgTable("posts", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 500 }).notNull().unique(),
  title: varchar("title", { length: 500 }).notNull(),
  excerpt: text("excerpt"),
  content: text("content"),
  coverImage: varchar("cover_image", { length: 500 }),
  category: varchar("category", { length: 100 }),
  tags: jsonb("tags").$type<string[]>().default([]),
  readTime: integer("read_time"),
  published: boolean("published").default(false),
  featuredAt: timestamp("featured_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/* ==========================================================================
   Uploaded media
   --------------------------------------------------------------------------
   Blog thumbnails uploaded through /admin/posts, stored as bytes in Postgres
   and served by `/api/media/[id]`.

   WHY IN THE DATABASE AND NOT ON DISK
   The site runs on Vercel, where the filesystem is read-only at runtime —
   `fs.writeFile("public/images/…")` cannot work there, and the failure would
   only appear in production. The alternatives were a blob service (a new
   dependency, a new token, a new bill) or this. For thumbnails that are
   compressed client-side to a couple of hundred kilobytes before they are
   ever sent, the database is the simpler correct answer: one storage system,
   one backup, one access-control model, and it works identically on XAMPP and
   on Vercel.

   `bytea` rather than base64 text: base64 is 33% larger on the wire and in
   storage, and `pg` already round-trips Buffers natively.

   WHAT STOPS THIS BECOMING A PROBLEM
   Uploads are staff-only, capped server-side, and compressed before upload —
   see `src/lib/image-compress.ts` and the route. If the library ever outgrows
   Postgres, `url` is the only thing the rest of the app knows about, so moving
   to object storage means changing this table and the one route that serves
   it.
   ========================================================================== */
export const media = pgTable("media", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** Original filename, for the admin library listing only. Never used in a path. */
  filename: varchar("filename", { length: 255 }).notNull(),
  /** Always the post-compression type — "image/webp" in practice. */
  mimeType: varchar("mime_type", { length: 64 }).notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  /** Byte length of `data`. Stored so the library can be listed without reading blobs. */
  size: integer("size").notNull(),
  /** Size before client-side compression, so the admin UI can show what it saved. */
  originalSize: integer("original_size"),
  /**
   * A tiny blurred preview, inlined as a data URL.
   *
   * Generated during compression from a ~16px render of the same image, so
   * uploaded covers get the same `placeholder="blur"` treatment as the curated
   * photographs in `/public/images` — without which an uploaded thumbnail pops
   * in against an empty grey box while every bundled one fades up.
   */
  blurDataUrl: text("blur_data_url"),
  data: customType<{ data: Buffer; driverData: Buffer }>({
    dataType: () => "bytea",
  })("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── FAQ ──────────────────────────────────────────────────────────────────────
export const faqs = pgTable("faqs", {
  id: serial("id").primaryKey(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: varchar("category", { length: 100 }),
  order: integer("order").default(0),
  published: boolean("published").default(true),
});

// ─── Services ─────────────────────────────────────────────────────────────────
export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  shortDescription: text("short_description"),
  fullDescription: text("full_description"),
  icon: varchar("icon", { length: 100 }),
  category: varchar("category", { length: 100 }),
  price: decimal("price", { precision: 10, scale: 2 }),
  priceLabel: varchar("price_label", { length: 100 }),
  featured: boolean("featured").default(false),
  order: integer("order").default(0),
});

// ─── Newsletter Subscribers ────────────────────────────────────────────────────
export const subscribers = pgTable("subscribers", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  subscribedAt: timestamp("subscribed_at").defaultNow(),
  active: boolean("active").default(true),
});

/* ==========================================================================
   Admin / staff area
   --------------------------------------------------------------------------
   Accounts, sessions, and the three interaction surfaces: client message
   threads, blog comments, and testimonial moderation.

   Roles are deliberately a plain varchar rather than a pg enum. Enums require
   a migration to add a value, and role lists grow; the allowed set is enforced
   in `src/lib/auth.ts` where it can be changed without a schema change.
   ========================================================================== */

// ─── Staff accounts ───────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  /** scrypt hash, stored as `salt:derivedKey` hex. Never a plaintext password. */
  passwordHash: text("password_hash").notNull(),
  /** "admin" | "consultant" */
  role: varchar("role", { length: 32 }).notNull().default("consultant"),
  title: varchar("title", { length: 255 }),
  avatarInitials: varchar("avatar_initials", { length: 4 }),
  /** Suspended accounts keep their history but cannot sign in. */
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── Sessions ─────────────────────────────────────────────────────────────────
// Server-side sessions rather than a self-contained JWT: an admin suspending a
// consultant must take effect immediately, and a stateless token cannot be
// revoked before it expires.
export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** SHA-256 of the cookie value. A leaked DB must not yield usable cookies. */
  tokenHash: text("token_hash").notNull().unique(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

// ─── Staff activity log ───────────────────────────────────────────────────────
// Backs the "admin can monitor each consultant account" requirement: who did
// what, when, against which record.
export const activityLog = pgTable("activity_log", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: varchar("action", { length: 100 }).notNull(),
  entityType: varchar("entity_type", { length: 50 }),
  entityId: varchar("entity_id", { length: 100 }),
  detail: text("detail"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── Client accounts ──────────────────────────────────────────────────────────
// Separate table from `users`. Staff and clients have different lifecycles and
// permissions, and merging them behind a role flag is how a client eventually
// ends up one bad query away from the admin area.
export const clients = pgTable("clients", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  phone: varchar("phone", { length: 50 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const clientSessions = pgTable("client_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

// ─── Message threads ──────────────────────────────────────────────────────────
export const threads = pgTable("threads", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  /** Consultant currently handling this thread. Null = unassigned queue. */
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  subject: varchar("subject", { length: 500 }).notNull(),
  service: varchar("service", { length: 255 }),
  /** "open" | "waiting" | "closed" */
  status: varchar("status", { length: 32 }).notNull().default("open"),
  lastMessageAt: timestamp("last_message_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const messages = pgTable("messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  threadId: uuid("thread_id")
    .notNull()
    .references(() => threads.id, { onDelete: "cascade" }),
  /** Exactly one of these is set — enforced in the query layer. */
  authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
  authorClientId: uuid("author_client_id").references(() => clients.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  /** Staff-only note, never shown to the client. */
  internal: boolean("internal").notNull().default(false),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ─── Blog comments ────────────────────────────────────────────────────────────
// Moderated by admins only, per the brief. Held at `pending` until approved so
// nothing publishes unreviewed.
export const comments = pgTable("comments", {
  id: serial("id").primaryKey(),
  postId: integer("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  authorName: varchar("author_name", { length: 255 }).notNull(),
  authorEmail: varchar("author_email", { length: 255 }).notNull(),
  body: text("body").notNull(),
  /** "pending" | "approved" | "rejected" */
  status: varchar("status", { length: 32 }).notNull().default("pending"),
  moderatedBy: uuid("moderated_by").references(() => users.id, { onDelete: "set null" }),
  moderatedAt: timestamp("moderated_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

/* ==========================================================================
   Payments
   --------------------------------------------------------------------------
   Paystack is the only gateway. `provider` is still recorded per row so a
   future second gateway, or a manually-reconciled bank transfer, does not
   need a schema change to sit alongside Paystack history.
   ========================================================================== */
export const payments = pgTable("payments", {
  id: uuid("id").defaultRandom().primaryKey(),

  /**
   * The gateway transaction reference, generated by us before checkout starts
   * (see `newReference()` in `src/lib/payments/paystack.ts`). Unique, because
   * it is the idempotency key: the callback page and the webhook both settle
   * the same transaction and must converge on one row.
   */
  reference: varchar("reference", { length: 100 }).notNull().unique(),

  /** "paystack" today. See the block comment above. */
  provider: varchar("provider", { length: 32 }).notNull().default("paystack"),

  /** Set when the payment settles a booked consultation. */
  bookingId: uuid("booking_id").references(() => bookings.id, {
    onDelete: "set null",
  }),

  customerName: varchar("customer_name", { length: 255 }).notNull(),
  customerEmail: varchar("customer_email", { length: 255 }).notNull(),
  customerPhone: varchar("customer_phone", { length: 50 }),

  /** What the money is for, from the public service list. */
  service: varchar("service", { length: 255 }),

  /**
   * Which instalment this is, against the published 50 / 30 / 20 terms:
   * "deposit" | "draft" | "final" | "full" | "part".
   * A varchar rather than a pg enum for the same reason as `users.role` —
   * adding a value should not need a migration.
   */
  milestone: varchar("milestone", { length: 32 }).notNull().default("full"),

  /** The quote or project reference the consultant gave the client. */
  quoteRef: varchar("quote_ref", { length: 100 }),
  note: text("note"),

  /**
   * Amount in the currency's subunit — kobo — as an integer.
   *
   * Deliberately NOT `decimal`, and never a float. Paystack charges and
   * reports in kobo, so storing kobo means the figure in this column is
   * byte-identical to the figure on the Paystack dashboard, with no
   * conversion to disagree about during a chargeback.
   */
  amountSubunit: integer("amount_subunit").notNull(),
  currency: varchar("currency", { length: 8 }).notNull().default("NGN"),

  /**
   * "pending" | "success" | "failed" | "abandoned".
   * Only ever moved to "success" by a verified gateway response.
   */
  status: varchar("status", { length: 32 }).notNull().default("pending"),

  /** Card, bank transfer, USSD, mobile money — whatever the customer used. */
  channel: varchar("channel", { length: 50 }),
  gatewayResponse: text("gateway_response"),

  /** Paystack's own transaction id, for reconciliation in their dashboard. */
  providerTransactionId: varchar("provider_transaction_id", { length: 64 }),

  /**
   * The full verification payload. Kept verbatim: when a customer disputes a
   * charge months later, the authorisation details and timestamps as the
   * gateway reported them are the evidence, and a summarised row is not.
   */
  providerPayload: jsonb("provider_payload"),

  /** True only when the gateway itself confirmed the money moved. */
  paidAt: timestamp("paid_at"),

  /* ------------------------------------------------------------------------
     Affiliate attribution and offline settlement.
     ------------------------------------------------------------------------
     Added by the affiliate programme. Every column here is NULLABLE with no
     default, so the existing checkout writes exactly the rows it always wrote
     and every historic payment stays valid unchanged.

     Attribution is stamped onto the payment at initialise time rather than
     looked up when a commission is calculated. The referral cookie exists in
     the browser that started the checkout; by the time Paystack's webhook
     arrives there is no browser and no cookie, so the link has to be captured
     while it is still observable.
     ------------------------------------------------------------------------ */

  /** The affiliate credited with this payment, if any. */
  affiliateId: uuid("affiliate_id").references(() => affiliates.id, {
    onDelete: "set null",
  }),
  /** Which attribution window produced that credit. */
  referralAttributionId: uuid("referral_attribution_id"),
  /** "cookie" | "email" | "admin" — how the link was established. */
  attributionSource: varchar("attribution_source", { length: 32 }),

  /**
   * Offline payments: money that arrived by bank transfer after a WhatsApp
   * conversation. `provider` is "offline" for these, and they are the one
   * class of payment the gateway cannot vouch for — so a human does, and the
   * two staff ids below record which human.
   */
  offlineMethod: varchar("offline_method", { length: 32 }),
  /** The teller number, transfer reference or screenshot id the client gave. */
  evidenceRef: varchar("evidence_ref", { length: 255 }),
  recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
  /**
   * Set only by an admin confirming the money is genuinely in the bank.
   * Until this is set an offline payment stays `pending` and earns nothing —
   * this column IS the "require administrator verification" rule.
   */
  verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
  verifiedAt: timestamp("verified_at"),

  /** Set when the money goes back out: a refund, chargeback or reversal. */
  refundedAt: timestamp("refunded_at"),
  refundedAmountSubunit: integer("refunded_amount_subunit"),
  refundReason: text("refund_reason"),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/* ==========================================================================
   Affiliate programme
   --------------------------------------------------------------------------
   A referral partner introduces a prospective client, and earns a percentage
   of what that client actually pays. Everything below exists to answer one
   question defensibly: "which verified payment earned this commission?"

   Four principles run through the whole module.

   1. MONEY IS INTEGER KOBO, never a float and never `decimal`. The same rule
      the `payments` table above already follows, for the same reason: the
      figure stored here has to agree with Paystack's figure byte for byte.

   2. RATES ARE BASIS POINTS. 10% is `1000`, not `0.1`. A percentage held as a
      float accumulates error the moment it is multiplied, and the whole point
      of a commission ledger is that it reconciles exactly.

   3. ONE COMMISSION PER PAYMENT, enforced by a UNIQUE constraint on
      `affiliate_commissions.payment_id` rather than by an application check.
      Two concurrent webhook deliveries for the same reference is the normal
      case, not the exotic one; only the database can actually serialise that.

   4. THE LEDGER IS APPEND-ONLY and is the single source of truth for a
      balance. No column anywhere caches "current balance" — a cached balance
      and a ledger that disagree is unauditable, and the ledger is the half you
      can prove.
   ========================================================================== */

// ─── Affiliates ───────────────────────────────────────────────────────────────
// A separate table from `users` and from `clients`, for the reason stated on
// `clients` above: three different lifecycles behind one role flag is how an
// affiliate eventually ends up one bad query away from the admin area.
export const affiliates = pgTable(
  "affiliates",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    /** scrypt hash as `salt:derivedKey` hex — the same format as `users`. */
    passwordHash: text("password_hash").notNull(),
    phone: varchar("phone", { length: 50 }),

    /**
     * The public referral code, e.g. `ALT1025`. Unique and immutable once
     * issued: it is printed in bios and pasted into WhatsApp statuses, so
     * reissuing one would silently break links already in circulation.
     */
    referralCode: varchar("referral_code", { length: 32 }).notNull().unique(),

    /** "pending" | "approved" | "rejected" | "suspended" */
    status: varchar("status", { length: 32 }).notNull().default("pending"),

    /**
     * Per-affiliate commission rate in basis points. Null means "use the
     * programme default" (see `affiliate_settings`), so raising the default
     * lifts everyone who was never given a bespoke rate, which is the
     * behaviour an operator expects.
     */
    commissionRateBps: integer("commission_rate_bps"),

    /* Application answers — what the admin reviews before approving. */
    audience: text("audience"),
    promotionPlan: text("promotion_plan"),
    website: varchar("website", { length: 500 }),

    /* Payout destination. Nigerian bank accounts; manual transfers for now. */
    bankName: varchar("bank_name", { length: 255 }),
    bankAccountName: varchar("bank_account_name", { length: 255 }),
    bankAccountNumber: varchar("bank_account_number", { length: 32 }),

    /** Staff-only. Never shown to the affiliate. */
    adminNote: text("admin_note"),
    /** Shown to the affiliate on a rejection or suspension, so they know why. */
    statusReason: text("status_reason"),

    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),

    /** Acceptance of the programme terms, recorded at registration. */
    termsAcceptedAt: timestamp("terms_accepted_at"),

    /**
     * The network the application arrived from, salted and hashed — never the
     * IP itself, exactly as `referral_clicks.ip_hash`.
     *
     * The automated screen reads it to notice a burst of applications from one
     * connection, which is the shape of a commission farm and the one signal
     * the application text cannot carry. Never displayed.
     */
    signupIpHash: varchar("signup_ip_hash", { length: 64 }),

    lastLoginAt: timestamp("last_login_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("affiliates_status_idx").on(t.status),
    index("affiliates_referral_code_idx").on(t.referralCode),
    // Backs the automated screen's velocity check and the pending sweep.
    index("affiliates_signup_ip_idx").on(t.signupIpHash, t.createdAt),
    index("affiliates_status_created_idx").on(t.status, t.createdAt),
  ],
);

// ─── Affiliate sessions ───────────────────────────────────────────────────────
// Server-side, like staff sessions: suspending an affiliate has to lock them
// out on their very next request, which a self-contained token cannot do.
export const affiliateSessions = pgTable(
  "affiliate_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** SHA-256 of the cookie value. A DB dump must not yield live cookies. */
    tokenHash: text("token_hash").notNull().unique(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [index("affiliate_sessions_affiliate_idx").on(t.affiliateId)],
);

// ─── Referral clicks ──────────────────────────────────────────────────────────
// One row per arrival on a referral link. Deliberately NOT the attribution
// record: a click is traffic, an attribution is a relationship, and conflating
// them makes "clicks" and "referred people" the same number, which they are not.
export const referralClicks = pgTable(
  "referral_clicks",
  {
    id: serial("id").primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** Recorded verbatim, so a click on a since-changed code still reconciles. */
    referralCode: varchar("referral_code", { length: 32 }).notNull(),
    /** The attribution this click belongs to, once one exists. */
    attributionId: uuid("attribution_id"),
    landingPath: varchar("landing_path", { length: 500 }),
    /** Host only, never the full referring URL — that can carry private data. */
    referrerHost: varchar("referrer_host", { length: 255 }),
    /**
     * SHA-256 of the IP with a server-side salt, never the IP itself.
     * Enough to spot one machine inflating a click count; not personal data
     * sitting in a table the whole admin team can read.
     */
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgent: text("user_agent"),
    /** False when the click was folded into an existing visitor's attribution. */
    isUnique: boolean("is_unique").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("referral_clicks_affiliate_idx").on(t.affiliateId, t.createdAt),
    index("referral_clicks_attribution_idx").on(t.attributionId),
  ],
);

// ─── Referral attributions ────────────────────────────────────────────────────
// The relationship between one visitor and one affiliate, for a bounded window.
export const referralAttributions = pgTable(
  "referral_attributions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),

    /**
     * The opaque id held in the visitor's HTTP-only cookie. Random, so it
     * reveals nothing; unique, so a cookie identifies exactly one attribution.
     */
    visitorToken: varchar("visitor_token", { length: 64 }).notNull().unique(),

    /**
     * The human-quotable reference, e.g. `ENQ-7K3QB9`. This is what goes into
     * the prefilled WhatsApp message, which is how a conversation that happens
     * entirely off-site still lands against the right affiliate.
     */
    enquiryRef: varchar("enquiry_ref", { length: 32 }).notNull().unique(),

    /**
     * End of the attribution window — 30 days from the most recent click.
     * Stored rather than computed so the window length can change without
     * retroactively re-attributing or un-attributing historic conversions.
     */
    expiresAt: timestamp("expires_at").notNull(),

    landingPath: varchar("landing_path", { length: 500 }),
    referrerHost: varchar("referrer_host", { length: 255 }),
    clickCount: integer("click_count").notNull().default(1),

    /* How the lead identified themselves. Any of these links later payments. */
    clientName: varchar("client_name", { length: 255 }),
    clientEmail: varchar("client_email", { length: 255 }),
    clientPhone: varchar("client_phone", { length: 50 }),

    /** Set when an admin ties this enquiry to a real client record. */
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    linkedBy: uuid("linked_by").references(() => users.id, { onDelete: "set null" }),
    linkedAt: timestamp("linked_at"),

    whatsappClicks: integer("whatsapp_clicks").notNull().default(0),
    lastEnquiryAt: timestamp("last_enquiry_at"),
    /** "whatsapp" | "contact" | "booking" | "payment" — the latest touch. */
    lastEnquiryChannel: varchar("last_enquiry_channel", { length: 32 }),

    /** "active" | "converted" — set once a verified payment lands against it. */
    status: varchar("status", { length: 32 }).notNull().default("active"),
    convertedAt: timestamp("converted_at"),

    adminNote: text("admin_note"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("referral_attributions_affiliate_idx").on(t.affiliateId, t.createdAt),
    // Drives the email fallback match in `attributeByEmail()` — a client who
    // arrived via a referral weeks ago and pays from a different device.
    index("referral_attributions_client_email_idx").on(t.clientEmail),
    index("referral_attributions_status_idx").on(t.status),
  ],
);

// ─── Commissions ──────────────────────────────────────────────────────────────
export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),

    /**
     * UNIQUE — this is the duplicate-commission guard, and it is a database
     * constraint on purpose. Paystack retries webhooks; the callback page and
     * the webhook both settle the same reference; an admin can re-verify an
     * offline payment. Every one of those paths calls the same insert, and the
     * constraint is what makes the second one a no-op instead of a second
     * payout. An `if (already exists)` check in application code loses that
     * race, because two requests can both pass the check before either writes.
     */
    paymentId: uuid("payment_id")
      .notNull()
      .unique()
      .references(() => payments.id, { onDelete: "cascade" }),

    attributionId: uuid("attribution_id").references(() => referralAttributions.id, {
      onDelete: "set null",
    }),

    /**
     * The rate actually applied, snapshotted. Reading the affiliate's current
     * rate when displaying an old commission would silently restate history
     * every time the rate changed.
     */
    rateBps: integer("rate_bps").notNull(),

    /** The verified payment amount this was calculated from, in kobo. */
    eligibleAmountSubunit: integer("eligible_amount_subunit").notNull(),
    /** The commission itself, in kobo: floor(eligible × rateBps / 10000). */
    amountSubunit: integer("amount_subunit").notNull(),
    currency: varchar("currency", { length: 8 }).notNull().default("NGN"),

    /**
     * "pending" | "approved" | "paid" | "reversed".
     *
     * `pending` on creation even though the payment is already verified: the
     * payment being real and the commission being *owed* are two different
     * claims, and a human signs off the second one. Only `approved` credits
     * the ledger.
     */
    status: varchar("status", { length: 32 }).notNull().default("pending"),

    /** "paystack" | "offline" — which rail the underlying money arrived on. */
    source: varchar("source", { length: 32 }).notNull().default("paystack"),
    /** Copied from the payment so a commission row reads on its own. */
    paymentReference: varchar("payment_reference", { length: 100 }),
    milestone: varchar("milestone", { length: 32 }),

    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at"),

    /** Set when the commission is settled by a withdrawal. */
    withdrawalId: uuid("withdrawal_id"),

    reversedBy: uuid("reversed_by").references(() => users.id, { onDelete: "set null" }),
    reversedAt: timestamp("reversed_at"),
    reversalReason: text("reversal_reason"),

    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("affiliate_commissions_affiliate_idx").on(t.affiliateId, t.createdAt),
    index("affiliate_commissions_status_idx").on(t.status),
    index("affiliate_commissions_withdrawal_idx").on(t.withdrawalId),
  ],
);

// ─── Withdrawals ──────────────────────────────────────────────────────────────
export const affiliateWithdrawals = pgTable(
  "affiliate_withdrawals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),

    amountSubunit: integer("amount_subunit").notNull(),
    currency: varchar("currency", { length: 8 }).notNull().default("NGN"),

    /** "requested" | "approved" | "rejected" | "paid" | "cancelled" */
    status: varchar("status", { length: 32 }).notNull().default("requested"),

    /**
     * The bank details AS THEY WERE when the request was made. Joining to the
     * affiliate's current details would rewrite the record of where money was
     * actually sent as soon as they edited their account — exactly the field a
     * payout dispute turns on.
     */
    bankName: varchar("bank_name", { length: 255 }).notNull(),
    bankAccountName: varchar("bank_account_name", { length: 255 }).notNull(),
    bankAccountNumber: varchar("bank_account_number", { length: 32 }).notNull(),

    requestedAt: timestamp("requested_at").defaultNow(),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    rejectionReason: text("rejection_reason"),

    /** The bank's own transfer reference, typed in by the admin who sent it. */
    transferReference: varchar("transfer_reference", { length: 100 }),
    paidBy: uuid("paid_by").references(() => users.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at"),
    adminNote: text("admin_note"),

    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("affiliate_withdrawals_affiliate_idx").on(t.affiliateId, t.requestedAt),
    index("affiliate_withdrawals_status_idx").on(t.status),
  ],
);

// ─── Ledger ───────────────────────────────────────────────────────────────────
// Append-only. The ONLY source of truth for an affiliate's balance.
//
// Nothing updates or deletes a row here; a correction is another row with the
// opposite sign. `SUM(amount_subunit)` is therefore both the current balance
// and a complete explanation of how it got there, which is what makes the
// programme auditable without a reconciliation script.
export const affiliateLedger = pgTable(
  "affiliate_ledger",
  {
    id: serial("id").primaryKey(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),

    /**
     * "commission"           credit, when a commission is approved
     * "commission-reversal"  debit, when an approved commission is reversed
     * "withdrawal-hold"      debit, the moment a withdrawal is requested
     * "withdrawal-release"   credit, when that request is rejected or cancelled
     * "adjustment"           either, a manual correction by an admin
     */
    entryType: varchar("entry_type", { length: 32 }).notNull(),

    /**
     * SIGNED kobo: positive credits the affiliate, negative debits them.
     * A withdrawal is debited at *request* time, not at payout time — that is
     * what stops two simultaneous requests from spending the same balance.
     */
    amountSubunit: integer("amount_subunit").notNull(),
    currency: varchar("currency", { length: 8 }).notNull().default("NGN"),

    /** "commission" | "withdrawal" | "manual" */
    sourceType: varchar("source_type", { length: 32 }).notNull(),
    sourceId: varchar("source_id", { length: 100 }),

    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("affiliate_ledger_affiliate_idx").on(t.affiliateId, t.createdAt),
    index("affiliate_ledger_source_idx").on(t.sourceType, t.sourceId),
  ],
);

// ─── Programme settings ───────────────────────────────────────────────────────
// A key/value table rather than columns, because these are *programme* knobs
// with no natural owning row, and adding the next one should not be a
// migration. Values are text and parsed at the read site; the set of keys and
// their types live in `src/lib/affiliate/settings.ts`.
export const affiliateSettings = pgTable("affiliate_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: text("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").defaultNow(),
});
