# De Rhymes Loyalty Console

A customer loyalty management platform for De Rhymes Nigeria Limited — members,
purchases, points, customer classes, QR/barcode identification, redemptions,
and notifications. Plain HTML/CSS/JS on the frontend, Firebase (Auth +
Firestore) as the backend. No build step — open it, or host it as static files.

## 1. Set up Firebase

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. **Build → Authentication → Sign-in method** → enable **Email/Password**.
3. **Build → Firestore Database** → Create database (start in production mode).
4. **Build → Storage** → create/enable the project's default bucket.
5. **Project settings → Your apps → Web app** → copy the config object into
   `js/firebase-config.js` (replace the `YOUR_...` placeholders).
6. Install the Firebase CLI (`npm install -g firebase-tools`), then from this
   folder:
   ```
   firebase login
   firebase init firestore   # point it at this same project, keep the default rules file
   firebase deploy --only firestore:rules,storage
   ```
   This deploys Firestore and Storage rules for staff/customer access and
   announcement uploads. If upgrading an existing project, review the
   first-staff setup in §3 before deploying: staff accounts can no longer
   provision themselves.

## 2. Run it

Any static file server works, e.g.:
```
npx serve .
```
or just open `index.html` directly in a browser (camera scanning requires
`https://` or `localhost`, so use a local server rather than a bare `file://`
URL if you want to test QR/barcode scanning).

## 3. Set up staff access

Create the first staff user under **Authentication → Users → Add user** in
the Firebase console. Copy that user's UID, then create `staff/{uid}` in
Firestore with `name`, `email`, `role: "superadmin"`, `active: true`, and
`deactivated: false`. This one-time console step is required because staff
roles must not be self-assigned. After that, Super Admins can create staff
accounts from **Staff & Roles**.

Then, as Super Admin:
1. **Loyalty Settings** — set the base earning rule (₦ per point) and point value.
2. **Customer Classes** — create your tiers (Standard, Silver, Gold, VIP, or
   your own) with multipliers and spend thresholds.
3. Start adding members from the **Members** page.

## 4. What's implemented

- Email/password auth with three roles (Super Admin / Manager / Staff) and
  role-gated navigation + Firestore rules
- Member registration with auto-generated Member ID (`DRL-000001`), QR code
  and barcode, digital membership card (viewable + printable)
- Universal search by name, phone, email, Member ID, or scan
- Fast 4-step checkout flow: identify → profile → amount → confirm, with the
  exact `basePoints = floor(amount / baseAmount) * basePoints` then
  `finalPoints = basePoints * classMultiplier` formula from the spec
- Every purchase transaction stores a **rule snapshot** (base rule,
  multiplier, point value at that moment) so editing rules later never
  rewrites history
- Redemption, manual adjustment (with mandatory reason), and refund
  (reverses points, keeps both transactions) flows
- Optional automatic class upgrade/downgrade by total spend, with class
  history kept per member
- Append-only transaction ledger, notification log, and audit log
  (Firestore rules make transactions/classHistory/auditLog un-editable
  after creation)
- Dashboard with the stat cards from the spec and a 7-day purchase chart
- Camera-based QR/barcode scanning (`html5-qrcode`) for the till and for
  member lookup
- Customer portal accounts with email verification, points/value, membership
  QR and barcode, transaction history, installment plans, and announcements
- Staff announcement publishing page; published posts appear in the customer
  portal with images, videos, files, external links, and generated QR codes

Announcements support up to 10 links/files combined. Per-file limits are
10 MB for images, 50 MB for videos, and 20 MB for documents. QR codes are
generated from the optional URL or text field. Uploaded media is stored in
Firebase Storage and only readable through the portal when its announcement
is published.

### Customer accounts

Customers choose **Customer** on the sign-in screen and create an account
using the same email address saved on their existing member record. They must
verify that email, sign in, and enter their member ID to connect the account.
Firestore rules allow that one-time link only when the verified email matches
the member record; linked customer accounts can read only their own member
record and related history. Staff can publish announcements from the
**Announcements** page.

## 5. What needs one more step: sending WhatsApp/email

A browser can't call the WhatsApp Business Cloud API or an email provider
directly — those need a secret API key, which must live on a server, not in
client-side JS. So the app **queues** a notification (writes a `Pending` row
to `/notifications` after every purchase, redemption, and class upgrade) and
that's as far as pure client-side code can safely go.

`functions/index.js` is a ready-to-deploy Cloud Function that watches that
collection and actually sends the message, using Meta's WhatsApp Cloud API
and SendGrid as concrete examples (swap for Twilio, Termii, or your own
provider — the shape stays the same). To turn it on:

```
cd functions
npm install
firebase functions:config:set \
  whatsapp.token="..." whatsapp.phone_id="..." \
  sendgrid.key="..."
firebase deploy --only functions
```

Until you deploy this, notifications will sit in the **Notification Log**
page as "Pending" — which is honest, not broken: the UI, data model, and
per-member/global on-off toggles are all fully wired, only the last-mile
delivery needs your provider credentials.

### Birthday messages

`functions/index.js` also includes `sendBirthdayMessages`, a scheduled
function that runs once a day (default 8am `Africa/Lagos`, edit the
`.schedule(...)`/`.timeZone(...)` calls to change it). It messages every
active member whose date of birth matches today, using the editable
**Birthday** template under Loyalty Settings → Notification templates, and
stamps `lastBirthdayYear` on the member so nobody gets it twice in one year.
Turn it off any time with the **Birthday messages enabled** checkbox in
Loyalty Settings.

Scheduled functions need the **Blaze (pay-as-you-go)** plan and the Cloud
Scheduler API enabled — `firebase deploy --only functions` will prompt you
to enable it the first time. A staff member can also send one member a
birthday message immediately from their profile page ("🎂 Send birthday
message"), independent of the daily schedule.

## 6. Roles

| Action | Staff | Manager | Super Admin |
|---|---|---|---|
| Search, scan, record purchases | ✅ | ✅ | ✅ |
| Redeem points | ✅ | ✅ | ✅ |
| Manual point adjustment / refunds | – | ✅ | ✅ |
| Manage customer classes, loyalty rules | – | – | ✅ |
| Manage staff roles | – | – | ✅ |
| View audit log | – | – | ✅ |
| Publish customer announcements | ✅ | ✅ | ✅ |

Enforced both in the UI (`js/auth.js` → `PERMISSIONS`) and in
`firestore.rules`, so a Staff account can't bypass this by calling Firestore
directly from the browser console.

## 7. Data model (Firestore collections)

- `staff/{uid}` — name, email, role
- `members/{memberId}` — profile fields, optional `customerUid`,
  `points`, `totalSpent`, `classId`,
  `qrValue`/`barcodeValue` (both equal the Member ID), notification prefs
- `classes/{id}` — name, multiplier, min/max spend, benefits, status
- `settings/loyalty` — `baseSpendAmount`, `basePointsAwarded`, `pointValue`,
  `autoClassAssignment`, `whatsappEnabled`, `emailEnabled`
- `transactions/{id}` — every Purchase / Points Redeemed / Manual Adjustment
  / Refund / Class Upgrade, append-only, with the rule snapshot on purchases
- `installments/{id}` and `installmentPayments/{id}` — customer plans,
  balances, due dates, and payment history
- `classHistory/{id}` — previous → new class, reason, date
- `notifications/{id}` — channel, message, status, deliveryStatus
- `announcements/{id}` — published customer-facing title, body, author and date
- `announcements/{id}/attachments/{attachmentId}` — validated link or uploaded
  media metadata; uploaded files live under `announcements/{id}/` in Firebase Storage
- `auditLog/{id}` — every settings/class/staff change, append-only
- `counters/memberId` — the running sequence used to mint `DRL-000001` etc.

## 8. Designed to grow into

The data model already carries a `memberId`-keyed structure that a `branchId`
field can be added to without restructuring anything, and the class/settings
model is fully dynamic (no hard-coded tiers) — so birthday rewards, referral
points, promotional multipliers, points expiration, and multi-branch support
(spec §31) are additive, not rewrites.