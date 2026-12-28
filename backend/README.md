# Food Ordering Platform API

A multi-restaurant food delivery backend: customers order from restaurant
branches, restaurant owners run their kitchens, drivers deliver, and platform
administrators run the whole thing.

Node.js 22 · Express 4 · TypeScript (strict) · MongoDB / Mongoose 8 · Joi ·
Stripe Checkout · Cloudinary · Nodemailer

## Contents

- [Getting started](#getting-started)
- [Roles](#roles)
- [How an order flows](#how-an-order-flows)
- [Modules and endpoints](#modules-and-endpoints)
- [Conventions](#conventions)
- [Commission, earnings and cash (Finance)](#commission-earnings-and-cash-finance)
- [Wallet, loyalty points and invitations](#wallet-loyalty-points-and-invitations)
- [Complaints and support](#complaints-and-support)
- [Dispatch, driver pay and ratings](#dispatch-driver-pay-and-ratings)
- [Sign-in options, phone verification and account deletion](#sign-in-options-phone-verification-and-account-deletion)
- [Menu sections](#menu-sections)
- [Restaurant teams, joining and owners' coupons](#restaurant-teams-joining-and-owners-coupons)
- [After checkout: changes, chat, tips, refunds](#after-checkout-changes-chat-tips-refunds)
- [Several restaurants in one basket](#several-restaurants-in-one-basket)
- [Map-drawn delivery zones](#map-drawn-delivery-zones)
- [Running several instances (Redis)](#running-several-instances-redis)
- [Background jobs](#background-jobs)
- [Arabic and English](#arabic-and-english)
- [Live updates and push notifications](#live-updates-and-push-notifications)
- [Payments (Stripe)](#payments-stripe)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Tests and verification](#tests-and-verification)
- [Docker](#docker)
- [Migrating from the single-restaurant version](#migrating-from-the-single-restaurant-version)

## Getting started

```bash
npm install
cp .env.example .env                 # fill in real values
npm run dev                          # http://localhost:3000, docs at /api-docs

# the first administrator (no HTTP route can create one)
ADMIN_EMAIL=ops@example.com ADMIN_PASSWORD='Str0ngPassw0rd' npm run seed:admin
```

The whole configuration is validated at start-up (`src/config/env.ts`). A
missing or malformed variable stops the process with a list of the variable
names at fault (never their values). It also refuses to start without MongoDB.

Interactive API documentation (OpenAPI 3) is served at **`/api-docs`**. Every
mounted route is documented; a test fails if one is not.

The frontend specification is in `docs/frontend/SCREEN_SPEC.md`: it describes 76
screens in 19 groups of four and maps each one to the API.

## Roles

| Role       | Who                        | Can                                                                                             |
| ---------- | -------------------------- | ----------------------------------------------------------------------------------------------- |
| `customer` | Anyone who registers (email, Google or Apple) | Browse, search (English/Arabic), favourites, addresses (map pin), basket (up to 3 restaurants), checkout (delivery/pickup, scheduled, tip, card/cash/part of each, wallet), change a pending order, live tracking, chat with the driver, cancel, reorder, tip after delivery, rate the restaurant and the driver, review dishes, report a problem (with photos), wallet & points, invite friends, verify phone, change email, SMS updates, delete account |
| `vendor`   | A restaurant **owner**, or a member of its **staff** | Owner: everything for their restaurants - branches, hours, menus and sections, order queue, drivers and dispatch, complaints, reviews, reports, earnings statement, own coupons, the team. Staff (invited by the owner): the day-to-day part only - orders, menu, branch details and hours, complaints, reviews; never money or the team (`403 OWNER_ONLY`) |
| `driver`   | A courier                  | Go on/off shift; share position; see assigned deliveries; decline one; mark picked up / delivered; cash, tips and per-delivery pay statement; rating |
| `admin`    | Platform operator          | Everything: restaurants, owners, commission, zones, settings (dispatch, driver pay, loyalty, referrals, cash rule), coupons, categories, banners, users & wallets, complaints settlement, moderation, payouts & collections, background jobs, audit |

Administrators change roles (`PATCH /auth/users/:id/role`; `admin` itself cannot
be granted over HTTP). A vendor's reach is resolved on every request from
ownership (`Restaurant.ownerId → Branch.restaurantId`) and team membership,
never from an id the client sends: another restaurant's branch, product or order
answers **404**, exactly like one that does not exist. Leaving the vendor role
ends every staff membership.

## How an order flows

```
customer                     restaurant (vendor/admin)                driver
────────                     ─────────────────────────                ──────
browse → basket → checkout (delivery or pickup; now or scheduled; tip)
   cash: order placed ──────▶ pending ──accept──▶ processing ──▶ ready ──assign driver──▶
   card: pay on Stripe ─▶ webhook confirms ─▶ pending                   picks up ──▶ out_for_delivery
                                                                         delivers ─▶ delivered (cash collected)
   pickup: ready ──customer collects──▶ delivered
cancel while pending ◀──────── reject (reason) ──────────────────────────────────── cancelled
live: Socket.IO order.updated / notification.created / driver.location · push via FCM
```

- **Basket** — one branch, or up to three with `addToGroup` (one order each at
  checkout - see below). Lines carry option picks (size, extras)
  and are priced live. A line that can no longer be ordered (product removed,
  off the menu, sold out, options changed) is kept and flagged, not dropped.
  `GET /cart?addressId=…` adds delivery terms and lists every **blocker** that
  would stop a checkout.
- **Checkout** (`POST /order/checkout`) — checks everything before taking
  anything: ordering open, branch open now, zone served, prices current,
  coupon still valid, zone minimum reached. Cash orders reserve stock and redeem
  the coupon atomically and are placed at once; card orders get a Stripe
  Checkout session for exactly the snapshot total. A basket lock turns a
  double-tap into one checkout; an `Idempotency-Key` makes a retried cash order
  answer the order already placed.
- **Lifecycle** — `pending → processing → ready → out_for_delivery → delivered`
  (`ready` is optional; a pickup goes `ready → delivered` when collected, and a
  restaurant may hand a delivery over itself from `processing`/`ready`, which
  takes any assigned driver off it), and cancellation until delivery. Every move is conditional on the state the caller saw
  (concurrent moves: one wins, the other gets `409 CONCURRENT_MODIFICATION`),
  appended to the order's `timeline`, audited and notified. Cancelling returns
  stock and the coupon use and refunds a paid card order.
- **Snapshots** — an order stores names (English and Arabic), option picks,
  prices, address, zone, branch and restaurant, and its commission split, as
  they were. Renaming a product or editing an address never rewrites history.
- **Afterwards** — track it on a map (`GET /order/:id/tracking`), rate what was
  ordered, or order it again (`POST /order/:id/reorder`).

## Modules and endpoints

| Area            | Base path                     | Highlights                                                                                  |
| --------------- | ----------------------------- | ------------------------------------------------------------------------------------------- |
| Auth & accounts | `/auth`                       | register (with an invitation code)/confirm, login, Google & Apple sign-in and linking, reset (5-attempt limit), profile, phone verification by SMS, change or set password, sign-out (this device / all), account deletion (app and web), users directory, roles |
| Settings        | `/settings`                   | currency, ordering switch, time zone, commission, acceptance timeout, dispatch, driver pay, loyalty, referrals, cash-needs-verified-phone |
| Delivery        | `/delivery`                   | zones (fee, minimum, ETA, optional map boundary), public zone list, which zone a pin is in, quote for branch → zone |
| Restaurants     | `/restaurants`                | cuisines, browse (by zone / cuisine / rating), branches, opening hours, menu (laid out by the restaurant's own sections), menu sections, management |
| Products        | `/products`                   | menu items with option groups, vendor-scoped management                                     |
| Categories      | `/categories`                 | menu sections (`/categoryies` kept as a deprecated alias)                                   |
| Search          | `/search`                     | everything, restaurants, dishes, type-ahead                                                 |
| Addresses       | `/addresses`                  | address book (zone-bound, one default, max 10)                                              |
| Favourites      | `/favorites`                  | hearts on restaurants and dishes                                                            |
| Cart            | `/cart`                       | lines, picks, notes, coupon, live view with blockers                                        |
| Orders          | `/order`                      | checkout (split card + cash, several restaurants), my orders, change a pending order, cancel, reorder, tracking, rating, tip after delivery; `/order/manage/*` for restaurants (incl. dispatch now) and administrators (partial refunds); `/order/driver/*` for drivers (incl. decline); `/order/webhook` for Stripe |
| Chat            | `/chat`                       | customer ↔ driver messages per order; the restaurant and support read them                  |
| Coupons         | `/coupon`                     | platform-wide (administrators) or restaurant-specific (administrators and the restaurant's owner), usage caps enforced atomically |
| Team            | `/team`                       | a restaurant's owner and staff: email invitations (link, digest only), accept, remove / leave, owner handover |
| Join requests   | `/join-requests`              | the public "partner with us" form; approve (restaurant created unlisted + owner invitation) or decline |
| Reviews         | `/reviews`                    | one per customer per product, ratings folded into product and restaurant, moderation       |
| Drivers         | `/driver`                     | profile & shift, rota with live load, activation                                            |
| Notifications   | `/notifications`              | in-app feed, unread badge, push device registration; live over Socket.IO at `/realtime`     |
| Reports         | `/reports`                    | dashboard, sales over time, best sellers, restaurant leaderboard                           |
| Banners         | `/banners`                    | home-screen banners: image, link (restaurant / dish / category / cuisine / https), zones, run dates |
| Finance         | `/finance`                    | commission, restaurant earnings & payouts, driver cash & tips, ledger statements, platform summary |
| Wallet          | `/wallet`                     | balance, loyalty points, redeem, history, invitation code; administrators' view and adjustments |
| Complaints      | `/issues`                     | report a problem with an order (up to 3 photos), conversation (photos too), settlement by wallet credit or card refund, charged to the restaurant or the platform |
| Jobs            | `/jobs`                       | background jobs and running one now                                                         |
| Audit           | `/audit`                      | operator actions, field names only (never values)                                           |

181 operations in total (plus 5 deprecated category aliases), and the
realtime protocol at `/realtime`; `/api-docs` has every request and response,
every error code each one can return, and the socket events.

## Conventions

- **Success** — `{ "success": true, ...payload }`.
- **Failure** — `{ "success": false, "error": { "message", "code", "details?" } }`
  with a stable, machine-readable `code` to branch on (`BRANCH_CLOSED`,
  `CART_BRANCH_MISMATCH`, `INSUFFICIENT_STOCK`, `DRIVER_NOT_ASSIGNED`, …).
  `details` lists each rejected field on a `422`.
- **Status codes** — `400` bad request · `401` unauthenticated · `403`
  forbidden · `404` not found (also: not yours) · `409` conflict · `413` file too
  large · `415` not an image · `422` validation · `429` rate limited · `502`
  payment provider unavailable · `500` unexpected.
- **Lists** — `?page=&limit=` (max 100) and a `pagination` block.
- **Money** — every amount is in the platform currency (`GET /settings`), two
  decimals. `totalPrice = totalBefore − discount + deliveryFee + tip`; coupons
  never discount the delivery fee or the tip. The currency is fixed once the
  finance ledger holds money.
- **Time** — opening hours and report days are read in the platform time zone
  (default `Africa/Cairo`).
- **Auth** — `Authorization: Bearer <jwt>` from `POST /auth/login`. Sessions are
  stored server-side as SHA-256 digests, so logout, a password change and a
  reset revoke tokens immediately.

## Commission, earnings and cash (Finance)

Every order freezes its money split at checkout (`commission` on the order;
`earnings` on the operator view):

```
base             = items − the discount the RESTAURANT funds (its own coupon)
commission       = base × rate            (restaurant's rate, else the platform's; default 15%)
vendorEarnings   = base − commission
platformEarnings = commission + deliveryFee − the discount the PLATFORM funds
tip              → whoever delivered, in full
```

When an order is delivered it is booked into a ledger: the restaurant's
**earning**; for a cash order the **cash collected** by whoever took it (the
driver, or the restaurant for a pickup or its own delivery) as a negative
amount; and the **tip**. Administrators record **payouts** they send and
**collections** of cash handed in (never more than the balance; a transfer
reference is recorded once). A balance is the sum of its entries: positive =
the platform owes the party, negative = the party owes the platform.
`POST /finance/reconcile` books anything a crash left out, and never books
twice. Orders imported from the single-restaurant version carry no commission
and are not booked.

## Wallet, loyalty points and invitations

Every customer has a **wallet** (money in the platform currency) and **loyalty
points**. Each movement is a ledger-style entry with a unique key, so nothing
is booked twice, and a balance can never go below zero (a spend that would is
taken back and refused).

- **Paying with it**: `POST /order/checkout { useWallet: true }` pays as much of
  the total as the balance covers (`walletApplied`); the rest (`amountDue`) is
  charged to the card or collected in cash (`cashToCollect`). A wallet that
  covers everything needs `cash` (nothing is collected). Cash takes the wallet
  part at once; card takes it when Stripe confirms the payment (and a wallet
  spent meanwhile cancels and refunds the card). A cancelled order returns the
  wallet part once; the card part is refunded through Stripe.
- **Money in**: refunds of wallet payments, complaint credits, invitation
  rewards, redeemed points and administrators' adjustments
  (`POST /wallet/users/:id/adjust`, audited, customer notified).
- **Points**: earned on delivered orders (`loyaltyPointsPerUnit` per unit of
  item sales after discounts) and redeemed into money at `loyaltyPointValue`
  (`POST /wallet/points/redeem`, at least `loyaltyMinRedeem`).
- **Invitations**: each customer gets a code (`GET /wallet`); a new account
  registers with `referralCode`. The invitation applies when that
  registration is activated, and both people are credited once the new
  customer's first order is delivered (an inviter is paid for up to 50).
- **Ledger**: the driver's cash entry is only what was due; the finance summary
  reports `walletUsed`. An account deletion forfeits what is left.

## Complaints and support

A customer reports a problem with an order delivered or cancelled in the last
7 days (`POST /issues`: category, description, the items concerned) - one
report per order. The restaurant is notified; customer, restaurant and support
talk in its thread (`POST /issues/:id/messages`; the first answer puts it
`in_review`). An administrator settles it (`POST /issues/:id/resolve`):

- `wallet_credit` - credited at once; `card_refund` - a (partial) Stripe refund
  whose later state arrives by webhook; `none` - closed without money;
- never more than the customer paid and has not had back;
- `chargeTo: restaurant` books the amount against the restaurant as a
  negative **adjustment** (only for a delivered order) and tells it;
  `platform` absorbs it. Customers never see who bore the cost;
- a card refund that later fails reverses the restaurant's charge, tells the
  customer and puts the issue back in review; every money step has a key per
  settlement attempt, so a retry can never pay twice.

`POST /issues/:id/reject` closes it with a note. Everything is audited.

## Dispatch, driver pay and ratings

- **Automatic dispatch** (`autoDispatch` in settings): when a restaurant
  accepts a delivery (or marks it ready), the nearest free driver - on shift,
  active, seen in the last 5 minutes, within `dispatchRadiusKm`, carrying fewer
  than `maxDeliveriesPerDriver` - is put on it. A driver may decline before
  picking up (`POST /order/driver/:id/decline`) and is never offered it again;
  the `dispatch.retry` job keeps trying for waiting deliveries. Staff can ask
  for a driver at any time (`POST /order/manage/:id/dispatch`).
- **Driver pay**: `driverPayPerDelivery` + `driverPayPerKm` × distance (branch
  pin → address pin, as the crow flies) is frozen on each delivery at checkout
  (`driverPay`, shown to drivers and administrators) and booked as
  `delivery_pay` to the driver who actually carried it. The finance summary
  shows `driverPay` and `platformNet`.
- **Ratings**: within 14 days of delivery a customer rates the restaurant's
  service and, when one carried it, the driver (`POST /order/:id/rating`).
  Restaurants show `serviceRating`, drivers `rating`.

## Sign-in options, phone verification and account deletion

- **Google / Apple**: `POST /auth/social/{google|apple} { idToken, nonce? }`.
  The ID token is verified against the provider's published keys (cached,
  RS256 only), our client ids (`GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`), expiry
  and the nonce. A linked profile signs in; otherwise an account with the same
  provider-verified email is linked (an unconfirmed registration of it is
  taken over by its proven owner); otherwise a customer account is created
  without a password (`hasPassword: false` - it sets its first password
  without a current one). Administrators never sign in this way. Link and
  unlink from the account (never the last way in).
- **Phone verification**: `POST /auth/phone/send-code` texts a 6-digit code
  (only its digest is stored; 10 minutes; 5 guesses counted before they are
  checked; a new code after 60 s, 5 an hour); `POST /auth/phone/verify` marks
  the number verified. One verified number per account. With
  `requireVerifiedPhoneForCash` on, cash on delivery needs a verified phone.
  SMS goes through Twilio or any HTTPS gateway (`SMS_PROVIDER`); codes are
  never logged.
- **Account deletion**: `DELETE /auth/me` (password, or `confirmation:
  "DELETE"` without one) and, for the stores' web requirement,
  `POST /auth/account-deletion/request|confirm` (an emailed code). Refused
  while an order or delivery is in progress, a vendor still owns restaurants,
  or a driver's balance is not settled. Personal data is erased, sessions,
  devices, addresses, favourites, basket and notifications removed, the
  wallet forfeited, open complaints closed (their photos removed), team
  memberships ended, chat messages blanked; orders stay, anonymised.
  Emails (activation, reset, deletion) are written in the account's language.
- **Email change**: `POST /auth/email/change` (current password, unless the
  account signs in only with Google/Apple) sends a 10-minute code to the NEW
  address; `POST /auth/email/confirm` moves the account, signs other devices
  out and tells the old address.
- **Order updates by SMS**: the statuses in `smsOrderEvents` (platform setting)
  are also texted to a customer's verified phone, unless they switched it off
  (`PATCH /auth/me { smsNotifications: false }`).

## Menu sections

A restaurant lays out its own menu: `POST /restaurants/:id/sections` ("Offers",
"Burgers", "Drinks"; Arabic names too), `PUT /restaurants/:id/sections/order`
to reorder, `PATCH`/`DELETE /restaurants/sections/:sectionId` (a deleted
section's dishes stay, in no section). A dish joins one with `sectionId`. The
branch menu (`GET /restaurants/branches/:branchId/menu`) follows the sections
when the restaurant uses them (`layout: "sections"`; dishes in no section
last), and platform categories otherwise (`layout: "categories"`).

## Restaurant teams, joining and owners' coupons

- **Team** (`/team`). A restaurant has one **owner** (`ownerId`) and up to 20
  **staff** (invitations included). The owner (or an administrator) invites by
  email: the address gets a one-time link `${CLIENT_URL}/team/join?token=…`
  valid 7 days; only its SHA-256 digest is stored. Signed in with that address,
  the person accepts (`POST /team/invitations/accept`); a customer account
  becomes a vendor account only when the client confirms it
  (`switchAccount: true`), and not with an order in progress or a wallet
  balance. Staff run orders, the menu, branch details and hours, complaints and
  reviews; money (finance, reports, coupons, commission and the earnings split
  on orders), the restaurant's profile, opening/closing branches and the team
  are the owner's (`403 OWNER_ONLY`). Removing or leaving closes the person's
  live connections. Notifications and live order events reach the whole team;
  news about money reaches the owner.
- **Joining** (`/join-requests`). The public form (5 an hour per client, one
  open request per email; the receipt repeats nothing the sender typed). An
  administrator approves - the restaurant is created **unlisted** and its owner
  invited - or declines with a reason that is emailed.
- **Owners' coupons.** A restaurant's owner manages coupons limited to their
  own restaurants through the same `/coupon` routes; they are funded by the
  restaurant and the per-customer redemption ledger is not shown to them.

## After checkout: changes, chat, tips, refunds

- **Changing an order** (`PATCH /order/:id`) while it is `pending`, at most 5
  times: lines (priced again, counting the stock the order holds), notes, phone,
  address (the fee follows the zone). The coupon keeps its checkout terms but
  its minimum still applies. A cheaper card order gets the difference back -
  first off a split order's cash part, then refunded to the card for that exact
  amount, then to the wallet; a dearer one is paid from the wallet or in cash
  (`payDifferenceWith`). Saved only if the restaurant has not accepted meanwhile.
- **Chat** (`/chat/orders/:orderId`) between the customer and the assigned
  driver while the order is active; the restaurant's team and administrators
  can read it. Live as `chat.message`; the other side is notified at most once a
  minute per order.
- **Tip after delivery** (`POST /order/:id/tip`), once, within 7 days: from the
  wallet, or by card through a Stripe session of its own (`metadata.kind: tip`),
  booked to whoever delivered. A tip paid on a session no order holds any more
  is refunded in full.
- **Part card, part cash** (`cashAmount` with `paymentMethod: card`): the card
  is charged the rest; the cash part is collected at the hand-over and booked to
  whoever collected it.
- **Refunds are always for an explicit amount**, and Stripe's list of refunds on
  a payment is the record of what went back: a cancellation refunds what the
  card still holds; administrators refund part of a card payment
  (`POST /order/manage/:id/refunds`, charged to the restaurant or the platform,
  never more than the customer still has not had back in any way); a refund
  failing at the bank reverses the restaurant's charge.
- **Complaint photos**: up to 3 per report and per message (multipart `photos`).

## Several restaurants in one basket

Adding a dish from another restaurant with `addToGroup: true` keeps the basket
(up to 3 branches; `GET /cart` shows one part per branch in `cart.groups`, each
with its own delivery terms and minimum). Checkout places **one order per
branch** sharing a `group`: the coupon applies to its restaurant's order (a
platform-wide one to the first), the tip is shared out, the wallet pays the
orders in basket order. Cash is all or nothing - if one order cannot be placed,
the ones already written are taken back (stock, coupon use, wallet) before
anyone hears of them. Card is ONE Stripe session for the sum; when it is paid,
each order is settled on its own, and one that can no longer be honoured is
cancelled and only its part refunded.

## Map-drawn delivery zones

A zone may carry a `boundary` (3-200 `{ lat, lng }` corners). Then an address
pin must fall inside its zone (`OUTSIDE_ZONE`), a pin alone finds its zone
(`GET /delivery/zones/locate`; the smallest wins where zones overlap), and
saved addresses whose pin falls outside after a redraw become undeliverable
until edited. Zones without a boundary are matched by name as before.

## Running several instances (Redis)

Set `REDIS_URL` (`redis://` or `rediss://`) when more than one instance runs
behind a load balancer. Socket.IO then uses the Redis adapter (an order event or
a sign-out on one instance reaches sockets held by another), every rate limiter
counts in Redis, and short throttles (a driver's position, chat notifications)
are shared. Without it everything stays in process memory, which is right for
a single instance. `npm run verify:multi-instance` proves it with two real
instances.

## Background jobs

Every instance ticks every 15 s; a lease in the database makes sure only one
runs each job at a time (`JOBS_ENABLED=false` switches the clock off on an
instance). Jobs: `orders.expire-unaccepted` (cancel and refund orders no
restaurant accepted within `acceptanceTimeoutMinutes`), `orders.remind-scheduled`
(remind a restaurant before an order placed ahead is due), `dispatch.retry`,
`finance.reconcile` (hourly) and `devices.forget-stale` (daily).
`GET /jobs` shows how each last ran; `POST /jobs/:name/run` runs one now.

## Arabic and English

Restaurants, branches, products, option groups and options, categories and
delivery zones take optional Arabic twins — `nameAr` (and `descriptionAr`
for restaurants and products) — written by the same create/update routes (an
empty string clears one). Every response carries them (`null` until written),
so an app shows whichever its user reads and falls back to English. Orders
freeze the Arabic names alongside the English ones. Search matches both
languages, and Arabic however it was spelled (any alef, ي/ى, ة/ه, with or
without harakat); Arabic cuisine words work too ("بيتزا", "حلويات"), and
`GET /restaurants/cuisines` returns Arabic labels. Each account has a
`language` (`en` | `ar`, `PATCH /auth/me`): notifications and pushes are
written in it. Error `message`s stay English — apps translate by `code`.

## Live updates and push notifications

**Realtime (Socket.IO 4)** runs on the API's own port at path `/realtime`.
Connect with the session token — `io(API_URL, { path: "/realtime", auth: { token } })`
— and the socket is let in on exactly the terms an HTTP request is. It then
receives `notification.created` (everything that lands in the in-app feed),
`order.updated` for every order the account is part of (customer, the
restaurant's owner and staff, the driver; administrators hear all - event
`changed` when a customer edits a pending order), `chat.message` for the
customer-driver chat, and
`session.ended` just before the server closes it (sign-out, password or role
change, token expiry). A tracking screen emits `order:subscribe` with an
order id and gets the current state in the acknowledgement. The full protocol
is at the top of `/api-docs`.

**Driver tracking**: the driver's app reports its position every 5–10 s
while on shift (`PUT /driver/me/location`, or `driver:location` over the
socket). Only the latest fix is kept, and it is forgotten when the driver goes
off shift or is switched off. It reaches, live as `driver.location`, the
restaurant for every order the driver carries, the customer only once their
order is out for delivery, and administrators. `GET /order/:id/tracking`
(customer) and `GET /order/manage/:id/tracking` (restaurant, admin) give a map
screen everything at once: branch pin, delivery pin, driver and position. The
administrators' rota (`GET /driver`) shows each on-shift driver's last
position for dispatch; vendors see positions only on their own orders.
Branches take an optional `address.location: { lat, lng }` pin.

**Push (FCM)**: apps register their Firebase token with
`POST /notifications/devices` and remove it with `DELETE /notifications/devices`
(token in the body, so it never reaches access logs). A device is tied to the
sign-in that registered it: signing that session out removes it, and a
password change removes every other session's devices. Every in-app
notification is then pushed to the recipient's devices in the background
(never slowing or failing the request); tokens Firebase reports gone are
forgotten. Push is off until the three `FCM_*` variables are set.

> Running more than one API instance? Set `REDIS_URL` - see
> [Running several instances](#running-several-instances-redis).

## Payments (Stripe)

Card checkout creates the order snapshot first, then a Stripe Checkout session
for exactly its total (delivery as its own line, discounts as a Stripe coupon),
with an idempotency key per order. The customer is sent to the session `url`;
`success_url` is `CLIENT_URL/checkout/success?session_id={CHECKOUT_SESSION_ID}&order=<id>`.

`POST /order/webhook` must receive the **raw** body: `express.raw` is mounted
for that path in `src/app.ts` before `express.json()` and before the rate
limiter. Handled events:

| Event                                                            | Effect                                                                                           |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | Amount and currency must match the order to the minor unit (else `400 PAYMENT_INTEGRITY_FAILED`). One delivery settles it (a short lease); stock and coupon are taken before the order becomes visible; basket emptied if unchanged since checkout. If stock or coupon can no longer be honoured, the order is cancelled and **refunded**. A transient failure undoes the claim and answers 500 so Stripe retries. |
| `checkout.session.expired`, `checkout.session.async_payment_failed` | The unpaid checkout is cancelled (it never appeared in any list).                               |
| `refund.updated`, `refund.failed`, `charge.refund.updated`       | The order's refund, an administrator's or a change's partial refund, and a complaint's refund follow Stripe (pending → succeeded / failed); a failed partial refund reverses the restaurant's charge. |

Sessions carrying `metadata.kind: tip` settle a tip after delivery; sessions
carrying `metadata.groupId` pay every order of a multi-restaurant basket (the
sum must match to the minor unit; each order is then settled on its own).

Configure the endpoint in the Stripe dashboard (or `stripe listen --forward-to
localhost:3000/order/webhook`) and put its signing secret in
`STRIPE_WEBHOOK_SECRET`. A failed refund is recorded on the order and can be
retried by an administrator (`POST /order/manage/:id/refund`).

## Configuration

`.env.example` is the reference. The essentials:

| Variable                                   | Notes                                                                 |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `NODE_ENV`, `PORT`                         |                                                                       |
| `MONGO_URI`                                |                                                                       |
| `JWT_SECRET`, `JWT_EXPIRES_IN`             | secret ≥ 32 chars (`openssl rand -hex 32`)                            |
| `APP_URL`, `CLIENT_URL`, `ALLOWED_ORIGINS` | `ALLOWED_ORIGINS` (comma-separated) is required in production (CORS)  |
| `MAIL_TRANSPORT`                           | `smtp`, `brevo` or `auto` (default: `brevo` when `BREVO_API_KEY` is set, else `smtp`) |
| `EMAIL`, `PASS`                            | SMTP account for activation and reset codes (`PASS` not needed with `brevo`) |
| `MAIL_FROM`                                | optional sender address (defaults to `EMAIL`; on Brevo it must be verified there) |
| `BREVO_API_KEY`                            | optional; Brevo API key - sends mail over HTTPS/443 on hosts that block SMTP |
| `CLOUD_NAME`, `API_KEY`, `API_SECRET`, `FOLDER_CLOUD_NAME` | Cloudinary, for product, category and restaurant images |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |                                                                     |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | optional, all three or none: push notifications through Firebase |
| `SMS_PROVIDER` (+ `TWILIO_*` or `SMS_WEBHOOK_*`) | phone verification texts: `twilio`, `webhook`, `none` (default in production), `log` (development only) |
| `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`    | optional, comma-separated OAuth client ids; a provider is off while unset |
| `JOBS_ENABLED`                             | background jobs on this instance (default `true`)                     |
| `REDIS_URL`                                | optional; several instances share Socket.IO, rate limits and throttles |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`    | mail server (defaults to Gmail on 465)                                |
| `BREVO_API_URL`                            | optional; defaults to Brevo's transactional endpoint                   |
| `SALT_ROUNDS`                              | bcrypt cost, 10–15 in production                                      |
| `ADMIN_*`                                  | only for `npm run seed:admin`                                         |

### Mail on hosts that block SMTP

Free hosts (Render, Railway, Fly) close outbound ports 25/465/587, so activation
and reset mail never leaves over SMTP. Set `BREVO_API_KEY` (Brevo, free tier:
300 messages a day, no card) and mail goes out over HTTPS on port 443 instead;
`MAIL_TRANSPORT=smtp` forces the old path back. Every message - activation,
reset code, deletion code, email change, team invitation, join request - uses
the same transport. Brevo refuses to send from an address it has not verified:
verify a sender under *Senders, Domains & Dedicated IPs*, or a whole domain for
anything beyond a single address.

Platform-level settings (currency, ordering switch, time zone, commission,
acceptance timeout, dispatch, driver pay, loyalty, referrals, the cash rule)
live in the database and are changed by an administrator at `PATCH /settings`
(`GET /settings/manage` shows them all). Commission and driver pay are frozen
on each order at checkout, so a change applies to new orders only.

## Scripts

| Script                        | What it does                                                        |
| ----------------------------- | ------------------------------------------------------------------- |
| `npm run dev`                 | ts-node-dev with reload                                             |
| `npm run build` / `npm start` | compile to `dist/` / run the compiled server                        |
| `npm run typecheck`           | `tsc --noEmit` for the app; `typecheck:tests` for the test program  |
| `npm test`                    | unit + integration suites (`test:unit`, `test:integration`)         |
| `npm run verify:runtime`      | builds, then walks a full order through the compiled server over HTTP |
| `npm run verify:multi-instance` | builds, then runs two instances against one database and one Redis (needs `redis-server`) |
| `npm run seed:admin`          | creates or promotes the first administrator                         |
| `npm run migrate:legacy`      | upgrades a single-restaurant database (see below)                   |

## Tests and verification

```bash
npm run typecheck && npm run typecheck:tests
npm test
npm run verify:runtime
```

The integration suite needs a MongoDB and picks one in this order:

1. `MONGO_TEST_URI` — a server you point it at (preferred: the production engine);
2. `mongodb-memory-server` — downloads and runs a real `mongod` (use in CI);
3. an in-process MongoDB wire-protocol server, used automatically when no
   `mongod` can be downloaded. Real driver and models, not the production
   engine; the run says which backend was used.

Only Stripe's, Cloudinary's and FCM's outbound calls are replaced in tests;
Stripe webhook signatures are generated and verified by the real library, and
the realtime tests connect real Socket.IO clients to a real HTTP server.
Currently 940 tests (200 unit, 740 integration) in 90 suites, 77 runtime
checks against the compiled build, and 10 checks across two instances sharing
Redis (`npm run verify:multi-instance`).

## Docker

```bash
cp .env.example .env       # fill it in
docker compose up --build
```

The image is multi-stage (`node:22-alpine`), installs production dependencies
only, runs as the unprivileged `node` user, starts `node` directly so stop
signals shut it down gracefully, and has a health check on `/health` (200 when
the database is connected, 503 otherwise). Compose reads secrets from `.env`;
MongoDB is not published to the host unless you uncomment its port.

## Migrating from the single-restaurant version

```bash
npm run migrate:legacy -- --dry-run     # report only
npm run migrate:legacy                  # apply (idempotent)
```

Old `user` accounts become `customer`; products without a branch, and old
orders, are given a default restaurant, branch and delivery zone
(`LEGACY_RESTAURANT_NAME`, `LEGACY_CITY`); orders are rewritten into the new
snapshot shape keeping their status, totals and payment state; old baskets are
emptied; ratings are recomputed from reviews.
