# FRONTEND SCREEN SPECIFICATION

_Multi-restaurant food ordering platform · version 4 (adds restaurant teams and staff, partner sign-up, owners' coupons, map-drawn zones, email change and SMS order updates, changing an order before acceptance, customer-driver chat, tips after delivery, part card / part cash, baskets from several restaurants, administrators' partial refunds and complaint photos). Written against the backend's live API (186 documented operations)._

## Contents

1. Project Overview
2. Global Design System
3. App Shells
4. RTL / Arabic Rules
5. Screen Inventory
6. Screen Briefs (EXACTLY 4 screens each) - 19 groups
7. Screen Specifications (15 fields per screen)
8. Coverage Audit (every API operation → screens)
9. Unsupported / Deferred Features
10. Final Screen Count

## 1. Project Overview

**Product.** One platform where customers order from many restaurants (each with several branches), restaurants run their kitchens and menus, drivers deliver, and the platform team operates everything. Delivery or pickup, now or scheduled up to 7 days ahead, card (Stripe Checkout) or cash, with a wallet that can pay part or all of an order.

**Apps and audiences.**

| App | Platform | Audience | Screens |
|---|---|---|---|
| Customer app | iOS/Android (Flutter or React Native), responsive web | Customers, guests browsing | Auth (A01-A10) + Customer (C01-C29) |
| Driver app | iOS/Android | Drivers | D01-D05 (+ shared A, C21, C23, C29) |
| Restaurant back office | Web ≥1024px | Restaurant owners and their staff (role `vendor`) | V01-V14 |
| Admin console | Web ≥1024px | Platform staff (role `admin`) | M01-M18 (+ V02/V03/V07/V08/V12/V13 with admin powers) |

**What is new in version 4.**

- Restaurant teams: owners invite staff by email; staff run orders, menu, branches and complaints but never money or the team (A10, V13, V01-V12 notes).
- Partner sign-up: restaurants ask to join; admins approve (restaurant created unlisted + owner invitation) or decline (A09, M17).
- Owners' own coupons, funded by their restaurant (V14, M11).
- Map-drawn delivery zones: a pin finds its zone; pins outside are refused (C19, M10, M18).
- Email change by a code to the new address; order updates by SMS with an opt-out switch (C22, C29).
- Changing an order before the restaurant accepts it, with the money following the new total (C25).
- Customer-driver chat, readable by the restaurant and support (C26, D05, V03).
- Tips after delivery from the wallet or by card (C27, C11, D03).
- Paying part by card and part in cash (C07, C11, D02).
- Baskets from up to 3 restaurants: one order per restaurant, placed and paid together (C04-C07, C28).
- Administrators' partial card refunds, charged to the restaurant or the platform (M06); every refund is for an explicit amount.
- Photos on complaints and replies (C13, C15, V09).

**Added in version 3.**

- Wallet with credit and loyalty points, redeeming points, paying part or all of an order from the wallet (C07, C16, C17, M04).
- Invitations with rewards for both people (A03, C18).
- Complaints: report a problem, conversation with the restaurant and support, settlement by wallet credit or card refund charged to the restaurant or the platform (C13-C15, V09, M07).
- Rating the restaurant's service and the driver (C12, V11).
- Automatic dispatch of the nearest driver, a driver can decline, and staff can ask for a driver on demand (D01, D02, V02, M05, M09).
- Per-delivery driver pay, shown to drivers and admins (D02, D03, M08, M09).
- Phone verification by SMS code, with an optional "cash needs a verified phone" rule (A07, C07, M09).
- Google and Apple sign-in, linking and unlinking, and setting a first password (A01, A02, C23).
- Account deletion, both in the app and on the web (A08, C24).
- Restaurant-defined menu sections, which change how menus are laid out (C04, V05, V06).
- Background jobs monitor (M16).

**How to use this file.**

1. Section 6 holds one brief per group of four screens; every brief repeats the compact design system.
2. Lay out the four screens in a group, then check each one against its spec in section 7 (layout, components, states).
3. Keep the groups in order. Group 01 fixes the visual language and the later groups reuse it.

**Backend facts every screen relies on.** JSON over HTTPS with a Bearer token. Every response is `{ success, ... }`. Errors carry a stable `error.code`, which screens branch on (codes are listed per screen). Realtime updates use Socket.IO on `/realtime` (`order.updated` - including event `changed` when a customer edits a pending order -, `driver.location`, `chat.message`, `notification.created`, `session.ended`). Text for notifications and pushes is produced server-side in the user's language (`en` or `ar`). Money is in the single platform currency from `GET /settings`.

## 2. Global Design System

```text
GLOBAL DESIGN SYSTEM ([Brand] - multi-restaurant food ordering; replace [Brand] with the product name)

Personality: warm, appetising, quick to scan. Food photography does the talking; the chrome stays quiet. One bold colour (Paprika) used only for the single most important action on a screen and for live states.

Colour tokens - light theme:
- Paprika #E4572E (primary buttons, active tab, live badges, selected chips) / Paprika Deep #B8401F (pressed, brand text on white)
- Ink #1C1B1A (primary text) / Ink-2 #5B5853 (secondary text) / Ink-3 #8C877F (hints, disabled text)
- Canvas #F7F6F3 (app background) / Surface #FFFFFF (cards, sheets) / Surface-2 #F0EEEA (inputs, grouped rows) / Line #E6E3DE (1px borders, dividers)
- Mint #1E8A62 (success, open, paid, verified, delivered) / Amber #C98A12 (pending, scheduled, warnings) / Crimson #C0392B (errors, cancelled, destructive) / Indigo #3559C7 (info, links, live driver)
- Tints for pills and banners: each semantic colour at 12% on Surface, text in the full colour.
Colour tokens - dark theme (same names): Canvas #121110, Surface #1C1A18, Surface-2 #252220, Line #34302C, Ink #F2EFEA, Ink-2 #A9A39B, Ink-3 #7A746C, Paprika #F06A43, Mint #3BB98A, Amber #E0A631, Crimson #E0574A, Indigo #6F8CF0. Photos keep full colour; never invert them.

Typography: Readex Pro (Google Fonts - one family for Latin AND Arabic, so both scripts share weights and rhythm). Numbers use tabular figures.
- Display 28/34 SemiBold (screen heroes only) - Title 22/28 SemiBold - Heading 18/24 SemiBold - Body 15/22 Regular - Label 13/18 Medium (+2% tracking when uppercase) - Caption 12/16 Regular - Price 16/20 SemiBold tabular.
Spacing: 4-pt grid (4, 8, 12, 16, 20, 24, 32, 48). Screen side gutter 16 (mobile), 24 (tablet), 32 (desktop).
Radius: 8 inputs/chips, 14 cards and photos, 20 bottom sheets and dialogs, full for pills and the FAB. Borders over shadows: cards are Surface + 1px Line; only sheets, menus and the floating basket bar cast a shadow (0 8 24 rgba(0,0,0,0.12)).
Icons: rounded 2px-stroke outline set (e.g. Material Symbols Rounded, weight 400), 24px; filled variant only for the active tab.
Imagery: product photos 4:3, restaurant covers 16:9, logos in 56px circles with a 1px Line ring; skeleton shimmer in Surface-2 while loading.

Core components:
- Buttons: Primary (Paprika fill, white label, 52px tall on mobile / 44px on web, radius 14), Secondary (Surface + Line border, Ink label), Tertiary (text, Paprika Deep), Destructive (Crimson fill). One primary per screen. Loading = spinner inside the button, label kept.
- Inputs: 52px, Surface-2 fill, 8 radius, label above, helper/error text below in Caption (error in Crimson with a leading icon). OTP input = 6 separate 48px boxes, auto-advance.
- Chips: filter chips (Surface-2, selected = Paprika tint + Paprika text), cuisine chips with a small icon.
- Status pills (order): pending = Amber, processing ("Preparing") = Indigo, ready = Indigo outline, out_for_delivery ("On the way") = Paprika, delivered = Mint, cancelled = Crimson. Issue pills: open = Amber, in_review = Indigo, resolved = Mint, rejected = Ink-2. Payment pills: unpaid = Ink-2, paid = Mint, refunded = Indigo.
- Money: always "{amount} {currency}" from the platform currency (e.g. "476 EGP"; Arabic "٤٧٦ ج.م" when the locale formats it), 2 decimals only when not whole, tabular numerals, right-aligned in tables (left in RTL).
- Cards: restaurant card (cover, logo, name, cuisines, rating + count, open/closed pill, delivery fee + ETA), product row (photo right in LTR, name, description 2 lines, price, "Sold out" overlay), order card (restaurant, order number, status pill, total, date).
- Feedback: toasts at the top (mobile) / bottom-right (web), 4 s, one line; inline banners for page-level states; confirmation dialogs only for destructive or money-moving actions.
- Empty states: a simple line illustration (single colour Ink-3), one sentence, one action.
- Motion: 200 ms ease-out for sheets and pills changing state; live order status steps animate once; respect "reduce motion".

API conventions (all screens): base URL from config; JSON; header Authorization: Bearer <token> on signed-in calls; success = { success: true, ...payload }; failure = { success: false, error: { message, code, details?[] } } - show `message`, branch on `code`, map 422 `details[].field` onto the matching input. Lists paginate with page/limit and answer { pagination: { page, limit, total, totalPages, hasNextPage, hasPrevPage } } - use infinite scroll on mobile, numbered pages on web. Realtime: Socket.IO at path "/realtime" with auth { token } - events notification.created, order.updated, driver.location, session.ended (sign the user out).
Accessibility: 4.5:1 contrast for text, 44px minimum touch targets, visible focus ring (2px Indigo, 2px offset), every icon button has a label, status is never colour-only (pill text + icon).
```

## 3. App Shells

```text
APP SHELLS

1. Auth shell (mobile first, centred 440px column on web): no tab bar. Top bar with a back arrow (when not the first screen) and an EN / ع language toggle on the opposite side. Logo mark top-left of the content, one screen title (Title), content, primary button pinned above the keyboard / bottom safe area.

2. Customer shell (mobile app; web/tablet uses the same content in a 720px column): top app bar with the delivery chip "Deliver to · Home ▾" (opens the address switcher sheet) and a bell with the unread badge. Bottom tab bar, 5 tabs: Home, Search, Orders, Wallet, Account. When the basket has items, a floating basket bar sits above the tab bar: item count bubble, restaurant name, total, "View basket" - Paprika, radius 14, shadow.

3. Driver shell (mobile, one-handed use): top bar with a large shift switch ("On shift" Mint / "Off shift" Ink-2) and the live-location dot (pulsing Indigo while sharing). Bottom tab bar, 3 tabs: Deliveries, Earnings, Profile. Map-first layouts; primary actions are full-width 56px buttons in the bottom third of the screen.

4. Back-office shell (web, ≥1024px; restaurant owners = "vendor", platform staff = "admin"): 248px left sidebar (collapsible to 72px icons), top bar with page title, a global search, the bell with the unread badge and the account menu. Vendors get a restaurant/branch switcher at the top of the sidebar. Content max 1280px, 32px gutters, tables with sticky headers, filters in a row above the table, detail opens in a right-side drawer (560px) unless it is a full page.
   - Vendor nav: Dashboard · Orders · Menu · Menu sections · Restaurant & branches · Complaints · Finance · Reviews · Reports.
   - Admin nav (grouped): Overview (Dashboard, Reports) · Operations (Orders, Drivers, Complaints) · Catalogue (Restaurants, Categories, Banners, Coupons, Delivery zones) · People (Users & wallets) · Money (Finance) · Moderation (Reviews) · Platform (Settings, Background jobs, Audit log).
```

## 4. RTL / Arabic Rules

```text
RTL / ARABIC RULES (every screen)
- The whole layout mirrors in Arabic (dir="rtl"): navigation, back arrows, progress, sliders, swipe directions, chevrons. Do NOT mirror: logos, photos, media controls, maps, phone numbers, order numbers, currency amounts inside a number.
- Use each record's Arabic field when present (nameAr, descriptionAr, groupNameAr, titleAr, subtitleAr) and fall back to the English one - never show an empty Arabic slot.
- Readex Pro covers both scripts; Arabic body text gets +2px line height. Never letter-space Arabic, never set it in all caps or italics.
- Numbers and dates are formatted with Intl for the chosen locale (ar-EG / en-GB); times in the platform time zone from GET /settings.
- The language chosen on the device is saved to the account (PATCH /auth/me { language }) so notifications and push messages arrive in it.
```

## 5. Screen Inventory

| # | ID | Screen | Role | Platform | Route | Group |
|---|---|---|---|---|---|---|
| 1 | A01 | Welcome & language | Guest | Mobile 390x844 | `/welcome` | 01 |
| 2 | A02 | Sign in | Guest | Mobile 390x844 | `/sign-in` | 01 |
| 3 | A03 | Create account | Guest | Mobile 390x844 | `/sign-up` | 01 |
| 4 | A04 | Check your email / Activated | Guest | Mobile 390x844 | `/activate` | 01 |
| 5 | A05 | Forgot password | Guest | Mobile 390x844 | `/forgot-password` | 02 |
| 6 | A06 | Reset password | Guest | Mobile 390x844 | `/reset-password` | 02 |
| 7 | A07 | Verify phone number | Signed-in customer | Mobile 390x844 | `/verify-phone` | 02 |
| 8 | A08 | Delete my account (web page) | Anyone with the account's email | Web 1280x800 | `https://<site>/delete-account` | 02 |
| 9 | C01 | Home | Customer | Mobile 390x844 | `/` | 03 |
| 10 | C02 | Search | Customer / guest | Mobile 390x844 | `/search` | 03 |
| 11 | C03 | Restaurant | Customer / guest | Mobile 390x844 | `/restaurants/{id}` | 03 |
| 12 | C04 | Branch menu | Customer / guest | Mobile 390x844 | `/branches/{branchId}/menu` | 03 |
| 13 | C05 | Product details | Customer / guest | Mobile 390x844 | `/products/{id}` | 04 |
| 14 | C06 | Basket | Customer | Mobile 390x844 | `/basket` | 04 |
| 15 | C07 | Checkout | Customer | Mobile 390x844 | `/checkout` | 04 |
| 16 | C08 | Payment result | Customer | Mobile 390x844 | `/checkout/success?session_id=&order=` | 04 |
| 17 | C09 | Live order tracking | Customer | Mobile 390x844 | `/orders/{id}/track` | 05 |
| 18 | C10 | My orders | Customer | Mobile 390x844 | `/orders` | 05 |
| 19 | C11 | Order details (receipt) | Customer | Mobile 390x844 | `/orders/{id}` | 05 |
| 20 | C12 | Rate your order | Customer | Mobile 390x844 | `/orders/{id}/rate` | 05 |
| 21 | C13 | Report a problem | Customer | Mobile 390x844 | `/orders/{id}/report` | 06 |
| 22 | C14 | Help & my reports | Customer | Mobile 390x844 | `/help` | 06 |
| 23 | C15 | Report conversation | Customer | Mobile 390x844 | `/help/{issueId}` | 06 |
| 24 | C16 | Wallet | Customer | Mobile 390x844 | `/wallet` | 06 |
| 25 | C17 | Wallet & points history | Customer | Mobile 390x844 | `/wallet/history` | 07 |
| 26 | C18 | Invite friends | Customer | Mobile 390x844 | `/wallet/invite` | 07 |
| 27 | C19 | Addresses | Customer | Mobile 390x844 | `/account/addresses` | 07 |
| 28 | C20 | Favourites | Customer | Mobile 390x844 | `/account/favorites` | 07 |
| 29 | C21 | Notifications | Customer, driver, vendor, admin | Mobile 390x844 | `/notifications` | 08 |
| 30 | C22 | Account & profile | Customer | Mobile 390x844 | `/account` | 08 |
| 31 | C23 | Sign-in & security | Any signed-in user | Mobile 390x844 | `/account/security` | 08 |
| 32 | C24 | Delete account | Any signed-in user | Mobile 390x844 | `/account/delete` | 08 |
| 33 | D01 | Shift & deliveries | Driver | Mobile 390x844 | `/driver` | 09 |
| 34 | D02 | Delivery details | Driver | Mobile 390x844 | `/driver/deliveries/{id}` | 09 |
| 35 | D03 | Earnings & cash | Driver | Mobile 390x844 | `/driver/earnings` | 09 |
| 36 | D04 | Driver profile & history | Driver | Mobile 390x844 | `/driver/profile` | 09 |
| 37 | V01 | Vendor dashboard | Vendor | Web 1440x900 | `/vendor` | 10 |
| 38 | V02 | Live order queue | Vendor | Web 1440x900 | `/vendor/orders` | 10 |
| 39 | V03 | Order detail (management) | Vendor, admin | Web 1440x900 | `/vendor/orders/{id}` | 10 |
| 40 | V04 | Menu manager | Vendor | Web 1440x900 | `/vendor/menu` | 10 |
| 41 | V05 | Dish editor | Vendor, admin | Web 1440x900 | `/vendor/menu/new` | 11 |
| 42 | V06 | Menu sections | Vendor, admin | Web 1440x900 | `/vendor/menu/sections` | 11 |
| 43 | V07 | Restaurant & branches | Vendor | Web 1440x900 | `/vendor/restaurant` | 11 |
| 44 | V08 | Branch settings | Vendor, admin | Web 1440x900 | `/vendor/branches/{branchId}` | 11 |
| 45 | V09 | Complaints inbox | Vendor | Web 1440x900 | `/vendor/complaints` | 12 |
| 46 | V10 | Finance statement | Vendor | Web 1440x900 | `/vendor/finance` | 12 |
| 47 | V11 | Reviews & ratings | Vendor | Web 1440x900 | `/vendor/reviews` | 12 |
| 48 | V12 | Reports | Vendor | Web 1440x900 | `/vendor/reports` | 12 |
| 49 | M01 | Admin dashboard | Admin | Web 1440x900 | `/admin` | 13 |
| 50 | M02 | Restaurants directory | Admin | Web 1440x900 | `/admin/restaurants` | 13 |
| 51 | M03 | Users directory | Admin | Web 1440x900 | `/admin/users` | 13 |
| 52 | M04 | User detail & wallet | Admin | Web 1440x900 | `/admin/users/{id}` | 13 |
| 53 | M05 | Drivers & dispatch | Admin | Web 1440x900 | `/admin/drivers` | 14 |
| 54 | M06 | All orders | Admin | Web 1440x900 | `/admin/orders` | 14 |
| 55 | M07 | Complaints queue & resolution | Admin | Web 1440x900 | `/admin/complaints` | 14 |
| 56 | M08 | Finance | Admin | Web 1440x900 | `/admin/finance` | 14 |
| 57 | M09 | Platform settings | Admin | Web 1440x900 | `/admin/settings` | 15 |
| 58 | M10 | Delivery zones | Admin | Web 1440x900 | `/admin/zones` | 15 |
| 59 | M11 | Coupons | Admin | Web 1440x900 | `/admin/coupons` | 15 |
| 60 | M12 | Categories | Admin | Web 1440x900 | `/admin/categories` | 15 |
| 61 | M13 | Banners | Admin | Web 1440x900 | `/admin/banners` | 16 |
| 62 | M14 | Reviews moderation | Admin | Web 1440x900 | `/admin/reviews` | 16 |
| 63 | M15 | Audit log | Admin | Web 1440x900 | `/admin/audit` | 16 |
| 64 | M16 | Background jobs | Admin | Web 1440x900 | `/admin/jobs` | 16 |
| 65 | C25 | Change my order | Customer | Mobile 390x844 | `/orders/{id}/change` | 17 |
| 66 | C26 | Chat with my driver | Customer | Mobile 390x844 | `/orders/{id}/chat` | 17 |
| 67 | C27 | Tip after delivery | Customer | Mobile 390x844 | `/orders/{id}/tip` | 17 |
| 68 | C28 | My orders from one basket | Customer | Mobile 390x844 | `/orders/group/{groupId}` | 17 |
| 69 | A09 | Partner with us | Guest - a restaurant owner | Web 1280x800 | `https://<site>/partners` | 18 |
| 70 | A10 | Accept an invitation | Invited person | Mobile 390x844 | `/team/join?token=` | 18 |
| 71 | V13 | Team | Restaurant owner | Web 1440x900 | `/vendor/team` | 18 |
| 72 | V14 | My coupons | Restaurant owner | Web 1440x900 | `/vendor/coupons` | 18 |
| 73 | C29 | Change email | Any signed-in user | Mobile 390x844 | `/account/email` | 19 |
| 74 | D05 | Chat with the customer | Driver | Mobile 390x844 | `/driver/deliveries/{id}/chat` | 19 |
| 75 | M17 | Join requests | Admin | Web 1440x900 | `/admin/join-requests` | 19 |
| 76 | M18 | Zone map editor | Admin | Web 1440x900 | `/admin/zones/{id}/map` | 19 |

## 6. Screen Briefs (EXACTLY 4 screens each)

### Group 01 - Auth I - first launch, sign in, sign up, activation

Screens: A01 Welcome & language · A02 Sign in · A03 Create account · A04 Check your email / Activated

```text
Brief 01 of 19: Auth I - first launch, sign in, sign up, activation
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Welcome & language (Mobile 390x844, Auth shell). First launch: pick the language, then sign in, create an account, or continue with Google / Apple.
Layout: Full-bleed food photo collage in the top 55% fading into Canvas; below it the logo mark, a one-line promise and the language segmented control; primary and secondary buttons stacked at the bottom; social buttons under a thin 'or' divider.
Components: Photo collage (3 rounded tiles); Display title; segmented control EN | العربية; Primary 'Create account'; Secondary 'Sign in'; 'Continue with Google' and 'Continue with Apple' buttons (provider marks, Surface + Line); legal caption with Terms and Privacy links.
Sample content: Title 'Food from the places you love, fast'; subtitle 'Order from restaurants near you - delivery or pickup'; provider buttons appear only for providers switched on.
States to show: Loading providers: social buttons as skeletons; providers call fails: hide social buttons silently; social sign-in in progress: button spinner, other buttons disabled; social not allowed / social disabled / invalid social token / email required: toast with the server message.
Note: The only screen allowed a large photo hero; keep buttons in the thumb zone.

SCREEN 2 - Sign in (Mobile 390x844, Auth shell). Sign in with email and password, or with Google / Apple.
Layout: Title, email field, password field with show/hide, 'Forgot password?' link right-aligned, primary button, divider, two social buttons, footer link to create an account.
Components: Title 'Welcome back'; email input (keyboard email); password input with eye toggle; tertiary link; Primary 'Sign in'; social buttons; footer 'New here? Create an account'.
Sample content: Nothing loaded besides the provider switches.
States to show: Submitting: button spinner; invalid credentials: inline error under password 'Incorrect email or password'; account not activated: banner 'Activate your account first' with 'Resend email' (opens A04; a resend re-submits the registration form); rate limited: banner 'Too many attempts - try again in 15 minutes'.
Note: Calm and short - no imagery.

SCREEN 3 - Create account (Mobile 390x844, Auth shell). Register a customer account, optionally with a friend's invitation code.
Layout: Scrolling form: user name, email, password with a live strength checklist, confirm password, language, collapsible 'Have an invitation code?' row, primary button pinned at the bottom.
Components: Inputs; password rule checklist (8-64 chars, lower, upper, digit - each ticks Mint when met); language segmented control; expandable invite code input (uppercase, 4-12 letters/digits); Primary 'Create account'; legal caption.
Sample content: Invite code pre-filled from a deep link /invite/{CODE} when the app was opened from one.
States to show: validation error: map details[].field onto inputs (userName must be 3-20 letters/digits); email taken: error under email with 'Sign in instead' link; invalid referral code: error under the invite field 'This invitation code is not valid'; email send failed: banner 'We could not send the activation email - try again'.
Note: Show the referral value when the programme is on: 'Your friend gives you 30 EGP on your first order'.

SCREEN 4 - Check your email / Activated (Mobile 390x844, Auth shell). Tell the new customer to open the activation email, let them resend it, and show the result when the activation link opens the app.
Layout: Centred illustration (envelope), title, body with the masked email, secondary 'Open mail app', tertiary 'Use another email'. When opened from the link: a result state with a Mint check (success) or Crimson cross (failure) and one button.
Components: Line illustration; Title; Body; Secondary button; Tertiary links 'Resend email' (60 s countdown) and 'Use another email'; result panel.
Sample content: The email typed on A03 (masked a***@gmail.com); the A03 form values kept in memory for a resend.
States to show: Verifying link: spinner 'Activating your account…'; 200: 'Account activated - you can sign in now'; invalid activation code: 'This link was already used or is invalid' + 'Sign in' and 'Create account' buttons.; opened in a browser: the server redirects to /account/activated?status=success|invalid - draw both result pages
Note: Reassuring, one decision per state.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 02 - Auth II - password reset, phone verification, web account deletion

Screens: A05 Forgot password · A06 Reset password · A07 Verify phone number · A08 Delete my account (web page)

```text
Brief 02 of 19: Auth II - password reset, phone verification, web account deletion
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Forgot password (Mobile 390x844, Auth shell). Request a 6-digit reset code by email.
Layout: Title, one sentence, email input, primary button; after sending, the same screen shows a success panel and a 'Enter the code' button.
Components: Title 'Reset your password'; email input; Primary 'Send code'; success panel with Mint check.
Sample content: None.
States to show: Sending; always the same success text 'If that email is registered, a reset code has been sent' (no account enumeration); rate limited banner; email send failed banner with retry.
Note: Minimal.

SCREEN 2 - Reset password (Mobile 390x844, Auth shell). Enter the emailed code and choose a new password.
Layout: Title, email (read-only chip with 'change'), 6-box code input, new password with rule checklist, confirm password, primary button, 'Resend code' link with a 60 s countdown.
Components: OTP boxes; password inputs; checklist; Primary 'Set new password'; tertiary resend link.
Sample content: Email from A05.
States to show: invalid reset code / reset code expired: shake the code boxes, error below; 422 password rules; rate limited.
Note: Autofocus the first code box; paste of 6 digits fills all.

SCREEN 3 - Verify phone number (Mobile 390x844, Auth shell). Prove the phone number with a texted 6-digit code - required for cash on delivery when the platform asks for it.
Layout: Step 1: title, country code picker + phone input, primary 'Send code'. Step 2: '6-digit code sent to ********4567', OTP boxes, primary 'Verify', resend link with countdown, 'Change number' link.
Components: Country picker (flag + dial code, default +20); phone input; OTP boxes; countdown text; Mint success check.
Sample content: Prefill the account phone (user.phone). After sending: masked phone, expiresInSeconds (600), resendInSeconds (60).
States to show: phone taken 'This number is verified on another account'; phone already verified -> show success; code recently sent 'Wait 42 seconds' (use details) / too many codes 'Try again in an hour'; sms send failed; sms unavailable 'Phone verification is not available right now' (hide the screen's CTA); invalid code (shake) / too many attempts (go back to step 1).
Note: SMS autofill (one-time-code) on iOS/Android.

SCREEN 4 - Delete my account (web page) (Web 1280x800 (also mobile web), Auth shell (public web page)). Delete an account without the app: request a code by email, then confirm with it.
Layout: Simple centred page: brand header, title, short explanation of what is deleted and what is kept, step 1 email form, step 2 code form, result panel.
Components: Title; explanation list (removed: name, email, phone, addresses, favourites, basket, notifications, wallet balance; kept anonymised: past orders and invoices); email input; OTP boxes; Destructive 'Delete account'; result panel.
Sample content: None loaded.
States to show: Request always answers the same text; invalid deletion code; active orders 'An order is still in progress - try again after it is delivered' / owns restaurants / active deliveries / balance outstanding with the server message; email send failed.
Note: Serious tone: Crimson only on the final button; no dark patterns.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 03 - Customer I - discover

Screens: C01 Home · C02 Search · C03 Restaurant · C04 Branch menu

```text
Brief 03 of 19: Customer I - discover
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Home (Mobile 390x844, Customer shell). Discover restaurants that deliver to the chosen address, promotions and a quick reorder.
Layout: App bar with 'Deliver to' chip; ordering-paused banner when the platform is closed; horizontal banner carousel; cuisine chips row; 'Order again' strip (recent delivered orders); section 'Restaurants near you' as vertical cards with sort chips (Newest / Rating / Name).
Components: Delivery chip; banner cards (image, title/titleAr, subtitle); cuisine chips with icons; mini order cards with 'Reorder'; restaurant cards (cover, logo, name, cuisines, rating average (count), service rating, Open/Closed pill, branch count); favourite heart on each card; floating basket bar.
Sample content: Banners for the zone; cuisines with en/ar labels; restaurants that serve the zone: name/nameAr, logo, cover, cuisines, rating {average,count}, serviceRating, isOpenNow, branchCount; favourite ids; last 5 past orders.
States to show: Skeleton cards while loading; no address yet: prompt card 'Where should we deliver?' -> C19; zone not served / no restaurants: empty state 'No restaurants deliver here yet'; ordering paused (settings.isAcceptingOrders=false): Amber banner 'Ordering is paused right now', cards still browsable; offline banner.
Note: Paprika reserved for the basket bar and selected chip; photos carry colour.

SCREEN 2 - Search (Mobile 390x844, Customer shell). Find restaurants and dishes by name, with type-ahead.
Layout: Search field in the app bar (autofocus); before typing: recent searches + popular cuisines; while typing: suggestion list (restaurant / dish / cuisine rows with icons); after submit: segmented tabs 'All · Restaurants · Dishes' with results.
Components: Search input with clear button; suggestion rows; cuisine chips; restaurant result rows; dish result rows (photo, name, price, Sold out; the branch name is fetched with GET /restaurants/branches/{branchId} and cached).
Sample content: Suggestions [{type, name, nameAr, _id, branchId}]; results: restaurants and products (price, isOrderable, image).
States to show: Idle; suggesting (inline spinner); no results 'Nothing matches “xyz”' with cuisine chips; error toast.
Note: Highlight the matched part of names in SemiBold.

SCREEN 3 - Restaurant (Mobile 390x844, Customer shell). Present the restaurant and let the customer pick the branch that serves them.
Layout: 16:9 cover with back and heart buttons over it; logo overlapping the cover edge; name, cuisines, rating and service rating; description; 'Branches' list with distance-free info (area, open now, prep time, pickup available); sticky 'See menu' for the best branch.
Components: Cover; logo circle; rating row (stars + '4.5 (312)'), service rating chip ('Service 4.7'); cuisine chips; branch cards (name/nameAr, area, Open/Closed pill, preparationMinutes, 'Pickup' tag, delivery fee + minimum for the current zone); Primary 'See menu'.
Sample content: restaurant {name, nameAr, description(Ar), logo, cover, cuisines, rating, serviceRating}; branches [{_id, name, address.area, isOpenNow, canTakeOrders, offersPickup, preparationMinutes, servesZones}]; delivery quote per branch for the chosen zone.
States to show: Loading skeleton; restaurant not found 'This restaurant is no longer available'; no branch serves the zone: branch cards show 'Pickup only' or 'Doesn't deliver to Zamalek'; all closed: Amber banner with next opening from openingHours.
Note: Let the cover photo breathe; keep chrome over it minimal with a subtle top gradient for the icons.

SCREEN 4 - Branch menu (Mobile 390x844, Customer shell). Browse a branch's menu in the restaurant's own sections and add dishes.
Layout: Compact header (logo, restaurant - branch, Open pill, ETA, fee, minimum); sticky horizontal section tabs that scroll-spy the list; sections as headings with product rows; floating basket bar.
Components: Header; section tab bar (section.name or category.name); product rows (photo, name/nameAr, 2-line description, price 'from 185 EGP' when options change the price, 'Sold out' overlay when isOrderable=false, heart); closed banner.
Sample content: menu.layout = 'sections' (restaurant's sections in its order, then untitled 'More' group for section=null) or 'categories' (grouped by platform category); each product {name, nameAr, description(Ar), price, image.url, isOrderable, optionGroups}; branch {isOpenNow, canTakeOrders, preparationMinutes, offersPickup}.
States to show: Skeleton; closed branch (canTakeOrders=false): Amber banner 'Closed now - opens 12:00', add buttons become 'Schedule' (order ahead on checkout); empty menu 'The menu is being prepared'; adding: row spinner; cart branch mismatch -> dialog 'Start a new basket? Your basket from Burger Place will be emptied' -> resend with replaceCart=true.; dish from another restaurant: dialog 'Start a new basket' or 'Add as a separate order' (addToGroup, up to 3 restaurants)
Note: Section headings in Heading style with a count ('Burgers · 8').

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 04 - Customer II - product, basket, checkout, payment

Screens: C05 Product details · C06 Basket · C07 Checkout · C08 Payment result

```text
Brief 04 of 19: Customer II - product, basket, checkout, payment
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Product details (Mobile 390x844 (bottom sheet on tablet/web), Customer shell). Configure a dish (size, extras), quantity and a note, then add it to the basket.
Layout: 4:3 photo; name, description, base price, rating; option groups as sections ('Size - required, choose 1', 'Extras - up to 3'); note field; sticky bottom bar with quantity stepper and 'Add · 245 EGP'.
Components: Radio list for maxSelect=1, checkbox list for >1 (with '+35 EGP' deltas), 'Required' Paprika tag, unavailable options greyed; note textarea (200 chars); stepper; Primary add button showing the live line total; reviews link ('4.2 · 38 reviews').
Sample content: product {name(Ar), description(Ar), price, image, rating, optionGroups[{_id, name(Ar), minSelect, maxSelect, required, options[{_id, name(Ar), priceDelta, available}]}], isOrderable}; reviews on demand.
States to show: Add disabled until every required group is satisfied (hint in Crimson under the group); out of stock / insufficient stock 'Only 3 left'; cart branch mismatch dialog; product not orderable: button 'Sold out' disabled.
Note: The add button is the only Paprika element.

SCREEN 2 - Basket (Mobile 390x844, Customer shell). Review the basket, fix problems, apply a coupon and see the price before checkout.
Layout: Header with the restaurant/branch and 'Add more'; line items; 'Needs attention' group at the top when lines are broken; coupon row; delivery/pickup toggle and address row; price summary; sticky 'Checkout' button.
Components: Line rows (photo, name, chosen options, note, unit price, stepper, remove); attention rows with Crimson reason ('No longer available', 'Sold out', 'Only 2 left', 'Options changed - choose again'); coupon input + Apply / applied chip with remove; summary table (Items, Discount, Delivery fee, Tip, Total); blockers list; Primary 'Checkout'.; with several restaurants: one section per restaurant (cart.groups) each with its own subtotal, delivery fee, minimum bar and a 'coupon applies here' tag
Sample content: cart {branch {name, canTakeOrders, preparationMinutes}, items[{lineId, name(Ar), quantity, unitPrice, lineTotal, selections, note, issue?}], coupon}; totals {totalBefore, discount, deliveryFee, tip, totalPrice, currency}; delivery {zone, served, fee, minimumOrder, meetsMinimum, etaMinutes}; canCheckout; blockers[{code, message}].
States to show: Empty basket illustration + 'Browse restaurants'; below minimum: Amber bar 'Add 40 EGP more to order' with progress; branch closed blocker; coupon errors inline (coupon expired, coupon min amount, coupon not applicable, coupon not found, coupon exhausted, coupon already used); checkout in progress toast.; blockers carry branchId - show them inside the right restaurant's section
Note: Totals in Price style; the total row a step larger.

SCREEN 3 - Checkout (Mobile 390x844, Customer shell). Choose delivery or pickup, when, how to pay (card, cash, wallet) and place the order.
Layout: Stacked cards: 1) Delivery | Pickup segmented control; 2) Address card (or branch pickup point) + contact phone; 3) When: 'As soon as possible (35-45 min)' or 'Schedule' picker (up to 7 days); 4) Tip for the driver (chips 0/5/10/20/custom - delivery only); 5) Payment: Card / Cash radio, wallet toggle 'Use wallet balance (150 EGP)'; 6) Notes for the restaurant; summary with Wallet line and 'To pay'; sticky 'Place order · 326 EGP'.
Components: Segmented control; address card with 'Change'; phone row with 'Verified' Mint tag or 'Verify' link; schedule sheet (day chips + time slots in the platform time zone); tip chips; payment radios with icons; wallet switch with balance; notes textarea; summary; Primary button.; split payment control for card: 'Pay part in cash at the door' amount field; multi-restaurant notice 'You are placing 2 orders - each restaurant delivers separately'
Sample content: Basket totals; settings {currency, requireVerifiedPhoneForCash, isAcceptingOrders, timezone}; wallet {balance}; user {phone, phoneVerified}; branch {offersPickup, preparationMinutes}; delivery quote {fee, etaMinutes}.
States to show: Placing: full-screen blocking loader 'Placing your order…'; create ONE idempotencyKey (UUID) per checkout and reuse it on every retry (body field or Idempotency-Key header) - a retried cash order answers 200 with duplicate=true and the same order; phone required / schedule too soon / schedule too far; payment provider unavailable 'Card payments are unavailable - pay cash?'.; cash amount too high (the card must pay something)
Note: Show the 'To pay' line prominently when the wallet is used: 'Wallet −150 · To pay 326 EGP'.

SCREEN 4 - Payment result (Mobile 390x844, Customer shell). Land the customer after Stripe and wait for the payment to be confirmed.
Layout: Centred status block: animated progress ring -> Mint check or Crimson cross; title; short text; primary action.
Components: Status ring; Title; Body; Primary 'Track my order' / 'Back to basket'; tertiary 'Contact support'.
Sample content: orderId from the return URL; order status via polling / socket.
States to show: Confirming ('Confirming your payment…'); paid; still unconfirmed after 30 s: 'Your payment is being confirmed - we'll notify you' + 'Go to my orders'; paid but cancelled because an item sold out / wallet changed: Crimson state 'Paid, but the restaurant could not take it - refund on its way' with refund status.
Note: Calm motion; no confetti.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 05 - Customer III - tracking, orders, receipt, rating

Screens: C09 Live order tracking · C10 My orders · C11 Order details (receipt) · C12 Rate your order

```text
Brief 05 of 19: Customer III - tracking, orders, receipt, rating
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Live order tracking (Mobile 390x844, Customer shell). Follow an active order live: status steps, ETA, the driver on the map, and cancel while still allowed.
Layout: Map in the top 50% (branch pin, home pin, driver marker with heading once out for delivery); bottom sheet with order number, big ETA ('Arrives 12:45'), 4-step progress (Placed · Preparing · On the way · Delivered; pickup: Placed · Preparing · Ready to collect · Collected), driver card, items summary, 'Cancel order' when allowed, 'Get help'.
Components: Map; step progress; ETA display; driver card (name, vehicle, call button); scheduled tag 'Scheduled for Fri 19:30'; cash to collect line ('Pay 326 EGP in cash'); Destructive-outline 'Cancel order'; tertiary 'Help'.; 'Change order' button while pending (-> C25); chat button with unread badge once a driver is assigned (-> C26)
Sample content: tracking {orderStatus, fulfillment, estimatedDeliveryAt, pickup {name, address, location, phone}, dropoff {location}, driver {name, phone, vehicle}, driverLocation {lat, lng, heading, stale}}; order {orderNumber, canCancel, cashToCollect, scheduledFor, timeline}.
States to show: Pending: 'Waiting for the restaurant to accept'; accepted; ready; out for delivery (driver marker moves smoothly); stale location: grey marker 'Last seen 3 min ago'; delivered: success panel with 'Rate your order' -> C12; cancelled: Crimson panel with who cancelled and the refund state (refund.status pending/succeeded/failed, amount) and wallet part returned; restaurant did not accept in time: cancelled by the platform with reason.
Note: The live step pulses softly in Paprika; completed steps Mint.

SCREEN 2 - My orders (Mobile 390x844, Customer shell). See active and past orders; reorder or rate from the list.
Layout: Segmented tabs 'Active · Past'; order cards list with infinite scroll.
Components: Order cards (restaurant logo + name, branch, order number, status pill, items count, total, date/time, 'Scheduled' tag); inline buttons: 'Track' (active), 'Reorder' and 'Rate' (past, when canRate), 'Report a problem' (when canReport).
Sample content: orders[{_id, orderNumber, restaurant, branch, orderStatus, paymentMethod, totalPrice, walletApplied, amountDue, placedAt, scheduledFor, canRate, canReport}], pagination.
States to show: Loading skeleton; empty active 'No orders on the way'; empty past 'Your orders will appear here'; live update of an active card on order.updated.
Note: Past cards quieter (no colour except the pill).

SCREEN 3 - Order details (receipt) (Mobile 390x844, Customer shell). The full receipt and history of one order, with rate / report / reorder.
Layout: Header with status pill and date; restaurant block; items with chosen options and notes; price breakdown; payment block; delivery address or pickup point; timeline; action buttons.
Components: Item rows; breakdown (Items, Discount with coupon code, Delivery fee, Tip, Total, Paid from wallet, Paid by card / Cash paid); payment pill (unpaid/paid/refunded); refund row (status + amount); timeline list with times and who acted; 'Your rating' stars when rated; buttons: Reorder, Rate (canRate), Report a problem (canReport), View my report (when one exists).; payment split row (wallet / card / cash); 'Tip your driver' button when delivered (-> C27) and the tip line once paid; partial refunds list ('45 EGP refunded - fries missing'); 'Changed by you at 12:03' note
Sample content: order (full CustomerOrderResponse): items, coupon, totals, walletApplied, amountDue, paymentMethod/Status, refund, cancellation, timeline, rating, delivery {driverName}, canRate, canReport; issue for this order. afterTip {amount, method, status}, partialRefunds[{amount, reason, status}], payment {wallet, card, cash}, editedAt, group.
States to show: Loading; 'Order not found'; cancelled banner with reason; refund failed: Amber 'Refund delayed - support is on it'.
Note: Receipt feel: hairline dividers, tabular numbers.

SCREEN 4 - Rate your order (Mobile 390x844 (bottom sheet), Customer shell). Rate the restaurant's service and the driver after delivery, and review dishes.
Layout: Bottom sheet: restaurant logo + name, 5 large stars 'How was the food and service?'; driver avatar + name, 5 stars 'How was the delivery?' (only when a driver carried it); comment field; 'Submit'; below, a 'Review the dishes' list with per-product star rows.
Components: Star rating inputs (44px targets) with labels (Bad…Great); textarea 500 chars; Primary 'Submit rating'; product review rows (photo, name, stars, optional comment).
Sample content: order {restaurant, delivery.driverName, items, canRate}.
States to show: already rated -> show the saved rating; order not rateable 'Ratings close 14 days after delivery'; 422 driver stars sent for an order without a driver (hide the row); review already exists on a dish -> 'Edit my review'.
Note: Warm microcopy; stars in Amber, not Paprika.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 06 - Customer IV - problems & wallet

Screens: C13 Report a problem · C14 Help & my reports · C15 Report conversation · C16 Wallet

```text
Brief 06 of 19: Customer IV - problems & wallet
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Report a problem (Mobile 390x844, Customer shell). Tell the restaurant and support what went wrong with an order.
Layout: Order header chip; 'What went wrong?' category grid (8 tiles with icons); 'Which items?' checklist with quantity steppers (for item categories); description textarea; primary 'Send report'.
Components: Category tiles: Something missing, Wrong item, Food quality, Late delivery, Damaged, Driver, Payment, Other; item checklist (name, ordered qty, stepper up to it); textarea (5-1000 chars, counter); Primary button.; photo picker (up to 3, PNG/JPEG/WebP, 5 MB each) with thumbnails
Sample content: order {orderNumber, items[{productId, name(Ar), quantity}], canReport}.
States to show: order not reportable 'Problems can be reported for 7 days after delivery or cancellation'; issue exists -> open the existing report; 422 per field.
Note: Empathetic copy: 'Sorry about that - tell us what happened'.

SCREEN 2 - Help & my reports (Mobile 390x844, Customer shell). List the customer's reports and their state; entry point to help.
Layout: Header 'Help'; card 'Something wrong with a recent order?' linking to recent reportable orders; list of reports with status pills; FAQ links.
Components: Report rows (order number, category, status pill open/in_review/resolved/rejected, last activity time, resolution summary 'Credited 45 EGP to your wallet'); filter chips by status.
Sample content: issues[{_id, orderNumber, category, status, resolution {type, amount, refundStatus}, rejection, lastMessageAt}], pagination.
States to show: Empty 'No reports - we hope it stays that way'; loading.
Note: Status pills carry the state; keep rows light.

SCREEN 3 - Report conversation (Mobile 390x844, Customer shell). Talk to the restaurant and support about a report and see how it was settled.
Layout: Header with order number and status pill; pinned summary card (category, items, description); chat thread (customer bubbles one side, restaurant/support the other with a role label); resolution card when resolved; composer at the bottom.
Components: Summary card; message bubbles (author role label 'Restaurant' / 'Support', time); system cards: 'Resolved - 45 EGP added to your wallet', 'Refund of 50 EGP to your card: pending/succeeded/failed', 'Closed - <note>'; composer (1000 chars) with send.; attach-photo button in the composer (up to 3 per message); photo grid in bubbles; full-screen viewer
Sample content: issue {orderNumber, category, items, description, status, resolution {type, amount, note, refundStatus}, rejection {note}}; messages[{authorRole, mine, body, at}].
States to show: Closed issue: composer replaced with 'This report is closed'; issue closed / thread full toast; new replies arrive via notification.created (type issue.reply) -> refetch.
Note: Support bubbles Surface-2, own bubbles Paprika tint.

SCREEN 4 - Wallet (Mobile 390x844, Customer shell). See wallet credit and loyalty points, redeem points, and invite friends.
Layout: Balance card (big amount, currency); points card with value ('340 points · worth 34 EGP') and 'Redeem'; invite card with the code and share button; recent activity list (last 5) with 'See all' -> C17.
Components: Balance hero (Display, tabular); points card with progress to minRedeem; Primary-outline 'Redeem points'; invite card (code in a dashed box, copy + share); activity rows (icon per type, label, amount +/-, date).
Sample content: wallet {currency, balance, points, pointsWorth, referralCode, loyalty {enabled, pointsPerUnit, pointValue, minRedeem}, referral {enabled, referrerReward, refereeReward}}; latest entries.
States to show: Loyalty off: points card hidden; referral off: invite card hidden; redeem errors below minimum redeem 'Redeem at least 100 points', insufficient points, loyalty disabled; zero balance empty copy 'Credit from refunds and rewards shows up here'.
Note: Money hero in Ink, not Paprika; the invite card is the one colourful moment (Paprika tint).

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 07 - Customer V - points, invitations, addresses, favourites

Screens: C17 Wallet & points history · C18 Invite friends · C19 Addresses · C20 Favourites

```text
Brief 07 of 19: Customer V - points, invitations, addresses, favourites
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Wallet & points history (Mobile 390x844, Customer shell). Every wallet and points movement, filterable.
Layout: Segmented 'Money · Points'; grouped-by-day list; infinite scroll.
Components: Entry rows: icon + label by type (Paid for order #AB4A1B, Refund for cancelled order, Credit from support, Invitation reward, Points earned, Points redeemed, Adjustment by support, Forfeited), order link, amount (+ Mint / − Ink), time.
Sample content: entries[{asset, type, amount, orderId, note, at}], pagination.
States to show: Empty per tab; loading skeleton rows.
Note: Tabular numerals, right-aligned amounts (left in RTL).

SCREEN 2 - Invite friends (Mobile 390x844, Customer shell). Explain the referral programme and share the invitation code.
Layout: Illustration; headline with the reward ('Give 30 EGP, get 50 EGP'); 3-step explainer (Share your code · Friend orders · You both get credit); code box with Copy; share buttons (WhatsApp, SMS, more); terms.
Components: Numbered steps (a real sequence); code box; Primary 'Share invite'; secondary 'Copy code'; terms caption.
Sample content: wallet.referralCode; referral {enabled, referrerReward, refereeReward}; currency.
States to show: Programme off: 'Invitations are paused right now'; copied toast.
Note: Friendly, celebratory but restrained.

SCREEN 3 - Addresses (Mobile 390x844, Customer shell). Manage saved delivery addresses; add one with a map pin.
Layout: List of address cards with 'Default' tag and 'Not deliverable' warning; 'Add address' button. Editor: map with a draggable pin at the top, then label chips (Home/Work/Other), street (line1), building, floor, apartment, area, city, zone (select), phone, delivery notes, 'Set as default' switch, Save.
Components: Address cards (label icon, line1, area/city, zone name, phone); overflow menu (Edit, Make default, Delete); map pin; inputs; zone select; switch; Primary 'Save address'.; map pin picker - the zone is found from the pin and the zone select becomes optional
Sample content: addresses[{_id, label, line1, building, floor, apartment, area, city, zoneId, zone {name, isActive}, phone, notes, location, isDefault, isDeliverable}]; zones[{_id, name, nameAr, city, fee, minimumOrder}].
States to show: Empty 'Add your first address'; address limit reached (10); address whose zone was switched off: isDeliverable=false -> Amber 'We no longer deliver here'.; outside zone 'This pin is outside Zamalek'; zone not available 'We don't deliver here yet'
Note: Map pin in Paprika.

SCREEN 4 - Favourites (Mobile 390x844, Customer shell). Saved restaurants and dishes for quick access.
Layout: Segmented 'Restaurants · Dishes'; card grid/list.
Components: Restaurant cards (cover, logo, name, cuisines, rating - favourites carry no open/closed state or branch count); dish rows (photo, name, price, Sold out); heart toggle to remove (undo toast).
Sample content: restaurants[], products[] from GET /favorites?kind=.
States to show: Empty per tab with a heart illustration; favorites limit reached (200) on add elsewhere.
Note: Hearts filled Paprika.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 08 - Customer VI - notifications, account, security, deletion

Screens: C21 Notifications · C22 Account & profile · C23 Sign-in & security · C24 Delete account

```text
Brief 08 of 19: Customer VI - notifications, account, security, deletion
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Notifications (Mobile 390x844, Customer shell (also used by every role)). The in-app feed of everything that happened (orders, deliveries, wallet, complaints).
Layout: App bar with 'Mark all read'; 'Unread only' switch; list grouped Today / Earlier.
Components: Rows with a type icon (order, delivery, wallet, complaint), title, body (2 lines), time, unread dot; swipe to mark read.
Sample content: notifications[{_id, type, title, body, data {orderId, orderNumber, status, issueId, amount}, isRead, createdAt}], unreadCount.
States to show: Empty 'You're all caught up'; new item arrives live via notification.created (prepend + badge +1).
Note: Unread rows Surface-2 background.

SCREEN 2 - Account & profile (Mobile 390x844, Customer shell). Profile, language, phone verification and links to everything personal.
Layout: Profile header (initial avatar, name, email); editable profile rows; settings list: Language, Addresses, Favourites, Help & reports, Sign-in & security, Notifications (push on/off for this device), Delete account; Sign out.
Components: Avatar; rows with chevrons; phone row with 'Verified' Mint tag or 'Verify' link; language picker sheet; edit sheet for name/phone/address; Destructive text 'Sign out'.; email row with 'Change' (-> C29); 'Order updates by SMS' switch
Sample content: user {userName, email, phone, address, language, phoneVerified, hasPassword, linkedAccounts}.
States to show: Saving; 422 userName rules; changing the phone shows 'You will need to verify the new number'.
Note: Plain list, generous row height.

SCREEN 3 - Sign-in & security (Mobile 390x844, Customer shell (also vendor/driver/admin)). Password, linked Google/Apple profiles and signing out of other devices.
Layout: Section 'Password' (Change password / Set a password when hasPassword=false); section 'Linked accounts' with Google and Apple rows (Linked · Unlink / Link); section 'Devices' with 'Sign out of all devices'.
Components: Rows; change-password sheet (current password - hidden when hasPassword=false, new, confirm, checklist); provider rows with brand marks; Secondary 'Sign out everywhere' with confirm dialog.
Sample content: user {hasPassword, linkedAccounts[]}; providers switched on.
States to show: invalid current password; last sign in method 'Set a password first - this is the only way you can sign in'; social account in use / social already linked; success toasts; changing the password signs other devices out (session.ended on them).
Note: Provider rows use official marks at 20px.

SCREEN 4 - Delete account (Mobile 390x844, Customer shell). In-app account deletion (store requirement).
Layout: Warning illustration; what is deleted vs kept (anonymised orders); wallet balance and points that will be forfeited; confirmation input (password, or typing DELETE for accounts without a password); Destructive button.
Components: Bullet list; forfeiture callout (Amber) 'You will lose 150 EGP and 340 points'; password input or 'Type DELETE' input; Destructive 'Delete my account'; Secondary 'Keep my account'.
Sample content: user {hasPassword}; wallet {balance, points}.
States to show: invalid current password; active orders 'Wait until your order is delivered'; active deliveries / balance outstanding / owns restaurants (other roles) with the server message.
Note: No guilt-tripping; clear and final.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 09 - Driver app

Screens: D01 Shift & deliveries · D02 Delivery details · D03 Earnings & cash · D04 Driver profile & history

```text
Brief 09 of 19: Driver app
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Shift & deliveries (Mobile 390x844, Driver shell). Go on or off shift, share location, and see the deliveries assigned to me.
Layout: Top: shift switch card (On shift since 09:00 · sharing location); map with pins of current pickups/drop-offs; bottom sheet list of active deliveries (ordered by status: to pick up, on the way).
Components: Large shift switch; location-sharing indicator; vehicle chip; delivery cards (order number, restaurant - branch, pickup area → drop-off area, status pill, 'Collect 326 EGP' cash tag or 'Paid' tag, 'Your pay 26.20 EGP', scheduled tag); empty map state.
Sample content: driver {onShift, isActive, vehicle, lastLocation, activeDeliveries, rating}; orders (scope active) with branch.address, deliveryAddress.area, cashToCollect, driverPay.amount, orderStatus.
States to show: Off shift: map dimmed, list hidden, 'Go on shift to receive deliveries'; deactivated by admin (code driver inactive - 403 on the deliveries list, 409 on shift/location updates): Crimson banner 'Your account is paused - contact support'; location permission denied: Amber banner; new delivery assigned: push + sheet bounce + sound (notification type delivery.assigned); delivery reassigned/handed over: card removed with a toast.
Note: High contrast for outdoor use; 56px buttons; Mint = on shift.

SCREEN 2 - Delivery details (Mobile 390x844, Driver shell). Everything needed to pick up and hand over one delivery.
Layout: Map with route pickup → drop-off; step header ('Pick up at Nile Burger House - Zamalek' then 'Deliver to Amina'); pickup card (branch phone, address, 'Navigate'); drop-off card (customer name, phone, full address with building/floor/apartment, notes); items checklist; money card; primary action at the bottom; 'Decline' link while not picked up.
Components: Step header; address cards with call and navigate buttons; items list (qty × name, options); money card: 'Collect in cash: 326 EGP' (large, Amber) or 'Paid online - collect nothing' (Mint) + tip line; 'Your pay for this delivery: 26.20 EGP (20 + 2 × 3.1 km)'; Primary 'Picked up' → then 'Delivered'; Tertiary 'Decline delivery' (reason sheet).; 'Chat' button with unread badge (-> D05); split orders show 'Collect 75 EGP in cash (rest paid by card)'
Sample content: order {orderNumber, branch {name, address, phone}, customer {userName, phone}, deliveryAddress {line1, building, floor, apartment, area, city, notes, location}, items, cashToCollect, tip, paymentMethod, paymentStatus, driverPay {amount, base, perKm, distanceKm}, orderStatus, scheduledFor}.
States to show: Not accepted yet (pending): 'Waiting for the restaurant to accept' with 'Picked up' disabled; Preparing or Ready: 'Picked up' enabled (drive the buttons from order.nextStatuses); ready: Mint 'Ready at the counter' tag; invalid transition / concurrent modification toast + refresh; driver locked on decline after pickup; order taken off me (order not found) -> back with toast 'This delivery was reassigned'.
Note: Cash amount is the loudest element when there is cash.

SCREEN 3 - Earnings & cash (Mobile 390x844, Driver shell). What I owe the platform (cash collected) and what it owes me (tips, delivery pay), with the statement.
Layout: Balance hero: 'You owe 860 EGP' (receivable, Amber) or 'We owe you 140 EGP' (payable, Mint) or 'Settled'; four totals tiles (Cash collected, Tips, Delivery pay, Handed in/Paid out) for the chosen range; date range chips (Today, This week, This month, Custom); statement list.
Components: Balance card with status pill; tiles; range chips; entry rows (type icon, 'Cash collected · #AB3A01', amount signed, time; types: cash_collected, tip, delivery_pay, adjustment, collection, payout; reference for collections/payouts).; tips after delivery appear as their own 'Tip after delivery' entries
Sample content: { balance, status: payable|receivable|settled, totals {cashCollected, tips, deliveryPay, adjustments, payouts, collections, net, entries}, entries[{type, amount, orderNumber, reference, note, at}], pagination, currency }.
States to show: Loading; empty range; invalid range.
Note: Plain-language labels: 'You owe' / 'We owe you'.

SCREEN 4 - Driver profile & history (Mobile 390x844, Driver shell). My rating, vehicle, past deliveries and account settings.
Layout: Header (initial avatar, name, rating 4.8 (214)); vehicle picker; 'Past deliveries' list; settings rows (Language, Notifications, Sign-in & security, Delete account, Sign out).
Components: Rating stars; vehicle segmented control (motorcycle, bicycle, car, on foot); past delivery rows (order number, restaurant, delivered time, cash/paid tag, pay); rows.
Sample content: driver {userName, rating {average, count}, vehicle}; orders scope=past.
States to show: Empty history; deletion refused with active deliveries / balance outstanding until the balance is 0.
Note: Rating in Amber stars.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 10 - Restaurant back office I - operations

Screens: V01 Vendor dashboard · V02 Live order queue · V03 Order detail (management) · V04 Menu manager

```text
Brief 10 of 19: Restaurant back office I - operations
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Vendor dashboard (Web 1440x900, Back-office shell (vendor)). Today's picture of the business: orders, revenue, earnings, cancellations, live queue counts.
Layout: Filter row (date range, branch); KPI cards row (Orders, Revenue, Your earnings after commission, Average order, Cancellation rate); line chart revenue by day; donut payment method; bar fulfillment delivery vs pickup; top products table; live counters strip (Pending, Preparing, Ready, On the way) linking to the queue.
Components: KPI cards with delta vs previous period; charts with faint grid and emphasised last point; table; branch select; live counter chips.
Sample content: summary {orders, byStatus, revenue, itemSales, deliveryFees, tips, discounts, commission, vendorEarnings, averageOrderValue, cancellationRate, byPaymentMethod, byFulfillment}; series[{period, orders, revenue, cancelled}]; top products [{name, quantity, revenue, orders}]; range {currency, timezone}.
States to show: Loading skeletons; no data yet 'Your first orders will show here'.
Note: Data-dense but calm; Paprika only for the live counters.

SCREEN 2 - Live order queue (Web 1440x900, Back-office shell (vendor)). Run the kitchen: accept, prepare, hand to drivers, complete - in real time.
Layout: Kanban board with 4 columns: New (pending) · Preparing (processing) · Ready · Out for delivery; filter bar (branch, delivery/pickup, scheduled, search by order number); order cards; a sound + highlight on new orders; right drawer for details (V03).
Components: Column headers with counts; order cards (number, time since placed (from placedAt, turning Amber after 5 minutes), items summary, total, payment tag 'Cash 326' / 'Paid', 'Pickup' tag, 'Scheduled 19:30' tag, driver chip or 'No driver'); quick actions on cards: Accept / Reject, Mark ready, Assign driver, Find driver; toggle 'Pause new orders' for the branch.
Sample content: orders with nextStatuses, delivery {driverName}, cashToCollect, scheduledFor, placedAt; drivers on shift.
States to show: Realtime: new card animates into New (order.updated event 'placed'); invalid transition / concurrent modification -> refresh card; no driver available with reason; driver off shift / driver inactive; unaccepted orders are auto-cancelled by the platform after its acceptance timeout (vendors do not see the exact deadline - show the time waiting).
Note: Cards compact; timers in tabular numerals; New column tinted Amber.

SCREEN 3 - Order detail (management) (Web 1440x900 (560px right drawer), Back-office shell (vendor)). Everything about one order and every allowed action.
Layout: Drawer: header (number, status pill, placed time, scheduled tag); action bar with the allowed next statuses; customer block (name, phone, address with map thumbnail, notes); items with options and notes; money block (items, discount, delivery, tip, total, wallet part, amount due, cash to collect; your earnings: commission rate, commission, vendorEarnings); driver block (assigned driver, assigned time, live position mini-map from the tracking endpoint, reassign/remove, 'Find driver now'); timeline; rating (if rated); link to the complaint if any.
Components: Pills; buttons per nextStatuses; cancel dialog with required reason; driver picker (on-shift drivers with vehicle, rating and current load activeDeliveries; vendors do not see drivers' positions); mini-map; timeline list; rating stars + comment.; customer-driver chat panel (read-only); complaint photos; payment split
Sample content: ManagedOrderResponse: customer {userName, phone}, nextStatuses, earnings {commissionRate, commission, vendorEarnings, restaurantFundedDiscount}, delivery, timeline, rating, refund, walletApplied, amountDue, cashToCollect; tracking for the mini-map.
States to show: Loading; 404; refund failed (admin): 'Retry refund' -> POST /order/manage/{id}/refund.
Note: Money block as a mini receipt.

SCREEN 4 - Menu manager (Web 1440x900, Back-office shell (vendor)). Every dish on the branch's menu: availability, stock, price, section.
Layout: Branch selector; filter row (category, available on/off and branch filter on the server; name search and section filter on the loaded page); table with inline toggles; 'Add dish' primary.
Components: Table columns: photo, name (+ Arabic name under it), section, category, price, stock (inline editable, Amber when ≤5, Crimson 0), available switch, rating, updated; row menu (Edit, Delete).
Sample content: products with sectionId, category, quantity, available, rating; sections.
States to show: Empty 'Add your first dish'; saving inline shows a tiny spinner then a Mint tick; product not found.
Note: Dense table, 56px rows, photo 40px.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 11 - Restaurant back office II - menu & store

Screens: V05 Dish editor · V06 Menu sections · V07 Restaurant & branches · V08 Branch settings

```text
Brief 11 of 19: Restaurant back office II - menu & store
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Dish editor (Web 1440x900, Back-office shell (vendor)). Create or edit a dish with Arabic text, photo, section, category and option groups.
Layout: Two columns: left form (name, name in Arabic, description, description in Arabic, price, stock, category select, menu section select, available switch), right: photo uploader with 4:3 preview and a live customer preview card; below, the option groups builder.
Components: Inputs (Arabic ones with dir=rtl); image dropzone (png/jpg/webp ≤5 MB); selects; option group builder: group cards (name, Arabic name, required switch/min, max select) with option rows (name, Arabic name, +price, available) and drag handles; Save / Cancel.
Sample content: product (edit); categories; sections (restaurant's).
States to show: Validation inline; image required (new); file too large; unsupported media type; category not found / section not found; upload progress bar.
Note: Live preview uses the real customer product row.

SCREEN 2 - Menu sections (Web 1440x900, Back-office shell (vendor)). Lay out the restaurant's own menu: create sections, order them, hide seasonal ones.
Layout: Left: draggable list of sections (drag handle, name + Arabic name, product count, hidden tag, visibility switch, menu); right: live menu preview of a branch with the sections in the current order; 'Add section' button.
Components: Sortable list; inline rename (name, nameAr); visibility switch (isActive); delete with confirm ('4 dishes will move to More'); preview phone frame; Primary 'Add section'.
Sample content: sections [{_id, name, nameAr, sortOrder, isActive}] (manage list includes hidden ones); product counts per sectionId.
States to show: Empty 'No sections yet - the menu is grouped by category'; section exists; too many sections (50); reorder failure rolls the list back.
Note: Preview is the proof - update it live while dragging.

SCREEN 3 - Restaurant & branches (Web 1440x900, Back-office shell (vendor)). The restaurant's public profile and its branches.
Layout: Profile card (cover and logo uploaders, name, Arabic name, description + Arabic, cuisines multi-select, listed status read-only for vendors); ratings summary; branches table with status and 'Open a branch'.
Components: Image uploaders; inputs; cuisine multi-select; ratings tiles (dish rating, service rating); branches table (name, area, open now, accepting orders switch, pickup, prep minutes, zones count); new branch dialog.
Sample content: restaurant {name, nameAr, description(Ar), logo, cover, cuisines, isActive, rating, serviceRating}; branches[].
States to show: Unlisted restaurant (isActive=false): Amber banner 'Hidden from customers - contact the platform'.; owner only for staff on profile edits and opening/closing branches
Note: Show a customer-view preview of the restaurant card.

SCREEN 4 - Branch settings (Web 1440x900, Back-office shell (vendor)). Hours, delivery zones, pickup, preparation time and the address pin of one branch.
Layout: Tabs: General (name, Arabic name, phone, address + map pin, preparation minutes, offers pickup, accepting orders) · Opening hours (weekly grid) · Delivery zones (checklist of zones with fee/min/ETA).
Components: Map pin picker; number stepper; switches; weekly hours editor (7 rows, multiple windows per day, overnight windows allowed e.g. 12:00-02:00); zone checklist with each zone's fee and minimum.
Sample content: branch {name(Ar), phone, address {line1, area, city, location}, openingHours[{day, open, close}], isAcceptingOrders, offersPickup, preparationMinutes, servesZones, isOpenNow}; zones.
States to show: Validation (max 21 windows, close after open unless overnight); unsaved-changes guard.
Note: Hours grid readable at a glance (bars per day).

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 12 - Restaurant back office III - complaints, money, feedback, reports

Screens: V09 Complaints inbox · V10 Finance statement · V11 Reviews & ratings · V12 Reports

```text
Brief 12 of 19: Restaurant back office III - complaints, money, feedback, reports
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Complaints inbox (Web 1440x900, Back-office shell (vendor)). Answer customers' reports about the restaurant's orders.
Layout: Two panes: left list with status tabs (Open · In review · Resolved · Rejected) and category filter; right conversation pane with the order summary, the report, the thread and a reply composer.
Components: Issue rows (order number, category icon, first line of description, time since, status pill, unread dot); order summary card; message bubbles with role labels; composer; resolution card ('Resolved by support: 45 EGP credited · charged to your restaurant').; photo thumbnails on the report and in messages; attach photos when replying
Sample content: issues; issue + messages; order.
States to show: Empty inbox; closed issue: composer disabled; new reports arrive by notification.created (type issue.reported) with a badge on the sidebar item.
Note: Response-time focus: show 'Waiting 12 min' on unanswered open issues.

SCREEN 2 - Finance statement (Web 1440x900, Back-office shell (vendor)). What the platform owes the restaurant (or the other way round) and every movement behind it.
Layout: Balance hero ('Payable to you 1,240.50 EGP' Mint / 'You owe 310 EGP' Amber / Settled); totals tiles (Earnings, Cash kept, Tips, Adjustments, Payouts received, Cash handed in); range picker; statement table.
Components: Status pill; tiles; table columns: date, type (earning, cash_collected, tip, adjustment, payout, collection), order number link, reference, note, amount signed; CSV export button.
Sample content: { party, balance, status, totals {earnings, cashCollected, tips, deliveryPay, adjustments, payouts, collections, net, entries}, entries[], pagination, currency }.
States to show: invalid range; empty range.; owner only for staff
Note: Accounting feel: tabular numbers, hairlines, no colour on amounts except the balance.

SCREEN 3 - Reviews & ratings (Web 1440x900, Back-office shell (vendor)). Dish reviews and order ratings in one place.
Layout: Tabs 'Order ratings · Dish reviews'; summary header (service rating average and count); list.
Components: Average + count tiles (service, dishes); order rating rows (order number, restaurant stars, driver stars, comment, date); dish review rows (product, stars, comment, customer name, hidden tag).
Sample content: rated orders with rating {restaurant, driver, comment, at}; reviews.
States to show: Empty; loading.
Note: Stars Amber; comments in Body.

SCREEN 4 - Reports (Web 1440x900, Back-office shell (vendor)). Sales over time and best sellers for planning.
Layout: Filters (range, branch, group by day/week/month); revenue & orders combo chart; table of periods; best sellers table with quantity and revenue; admin-only 'Restaurants side by side' tab.
Components: Combo chart (bars orders, line revenue); period table; top products table; comparison table (admin).
Sample content: series[{period, orders, revenue, cancelled}]; products[{name, quantity, revenue, orders}]; restaurants[{name, orders, revenue, cancelled}] (admin).
States to show: Empty range; invalid range.; owner only for staff
Note: One accent colour for the revenue line; bars Ink-3.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 13 - Admin I - overview & people

Screens: M01 Admin dashboard · M02 Restaurants directory · M03 Users directory · M04 User detail & wallet

```text
Brief 13 of 19: Admin I - overview & people
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Admin dashboard (Web 1440x900, Back-office shell (admin)). Platform health at a glance: orders, money, operations and anything needing attention.
Layout: Attention strip (ordering paused, open complaints, jobs whose last run failed, drivers owing cash); KPI cards (Orders, Revenue, Platform earnings, Platform net after driver pay, Active restaurants, Drivers on shift); revenue chart; status breakdown; top restaurants table.
Components: Attention chips with counts (Crimson/Amber); KPI cards; charts; table; 'Pause ordering' switch in the header (confirm dialog).
Sample content: reports dashboard {summary, platform {restaurants, …}}; finance summary {delivered {gross, commission, platformEarnings, driverPay, platformNet, walletUsed}, outstanding}; issues open count; jobs [{lastError, failures}]; drivers on shift count.
States to show: Skeletons; ordering paused: Amber header bar.
Note: Attention strip is the only coloured band.

SCREEN 2 - Restaurants directory (Web 1440x900, Back-office shell (admin)). Create restaurants, assign owners, list/unlist them, set per-restaurant commission.
Layout: Filters (search, cuisine, listed, owner); table; 'New restaurant' dialog; row click opens the restaurant (reuses V07/V08 with admin powers).
Components: Table columns: logo, name (+ Arabic), owner (vendor email), cuisines, branches, rating, service rating, listed switch, commission %; dialog: name, Arabic name, description, cuisines, owner picker (vendors only), logo/cover.
Sample content: restaurants incl. ownerId, commissionRate, isActive.
States to show: restaurant has branches / restaurant has balance on delete (explain and link to Finance); owner must be a vendor account.
Note: Listed switch Mint when on.

SCREEN 3 - Users directory (Web 1440x900, Back-office shell (admin)). Find any account, change roles, open wallets, delete accounts.
Layout: Filters (search email/name, role, confirmed); table; row click opens M04.
Components: Columns: name, email, role pill, confirmed, phone verified tick, sign-in methods (password / Google / Apple icons), language, created; row menu (Change role: customer/vendor/driver, Open wallet, Delete).
Sample content: users[{_id, userName, email, role, isConfirmed, phone, phoneVerified, hasPassword, linkedAccounts, language, createdAt}], pagination.
States to show: user not found (admins cannot be changed); active orders / owns restaurants / active deliveries / balance outstanding on delete.
Note: Role pills: customer Ink-2, vendor Indigo, driver Mint, admin Paprika.

SCREEN 4 - User detail & wallet (Web 1440x900, Back-office shell (admin)). One customer's account, wallet balance and history, with credit/debit adjustments.
Layout: Header (name, email, role, verified tags, sign-in methods); balance cards (money, points) with 'Adjust'; entries table; each order-linked entry opens the order (V03 drawer) and its complaint if any (GET /issues?orderId=).
Components: Balance cards; adjust dialog (asset money/points, amount signed, note required 3-300 chars, confirm step showing the new balance); entries table (date, type, order link, note, amount).
Sample content: user (from the directory row); balance {money, points}; entries[{asset, type, amount, orderId, note, at}].
States to show: amount exceeds balance on a debit; user not found; audited (field names only).
Note: Adjust dialog shows before/after balances side by side.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 14 - Admin II - operations & money

Screens: M05 Drivers & dispatch · M06 All orders · M07 Complaints queue & resolution · M08 Finance

```text
Brief 14 of 19: Admin II - operations & money
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Drivers & dispatch (Web 1440x900, Back-office shell (admin)). The driver rota on a live map, activation, balances and dispatch rules.
Layout: Split view: live map (driver markers coloured by state: free, carrying, stale) on the left; driver table on the right (name, phone, vehicle, on shift, active switch, active deliveries, rating, last seen, balance); header chips with the current dispatch rules (auto-dispatch on/off, radius, max load) linking to M09.
Components: Map with clustered markers and heading arrows; table; activate/deactivate switch with confirm; balance pill (owes/owed) linking to the statement.
Sample content: drivers[{userId, userName, phone, vehicle, isActive, onShift, lastLocation {lat, lng, at, stale}, activeDeliveries, rating}]; balances; live positions via socket driver.location.
States to show: No one on shift; stale positions greyed.
Note: Free = Mint, carrying = Paprika, stale = Ink-3.

SCREEN 2 - All orders (Web 1440x900, Back-office shell (admin)). Search and act on any order on the platform; fix failed refunds.
Layout: Filter bar (status, branch, payment, fulfilment, scheduled yes/no, rated, placed-date range, order number); table; row opens V03 drawer with admin extras (driver pay, refund retry).
Components: Table columns: number, placed, restaurant - branch, customer, status pill, payment pill, total, wallet part, driver; saved filter chips ('Pending now', 'Scheduled', 'Cash on delivery').; 'Refund part' drawer in the order detail: amount, reason, charge to restaurant / platform, list of partial refunds with status
Sample content: orders (ManagedOrderResponse, admin view incl. earnings and driverPay).
States to show: refund not applicable; empty filter result.; amount too high ('At most 431 can go back'); refund not possible; charge not possible; refund failed
Note: Rows whose refund failed (refund.status = failed in the row data) get a Crimson start border.

SCREEN 3 - Complaints queue & resolution (Web 1440x900, Back-office shell (admin)). Settle customers' reports fairly: credit, refund or reject, and decide who bears the cost.
Layout: Queue on the left (status tabs, restaurant and category filters, most recent activity first); conversation + order summary in the middle; resolution panel on the right: 'How do we make it right?' (Wallet credit · Card refund · No money) with amount, 'Who pays?' (Restaurant · Platform), note, 'Resolve'; 'Reject' secondary.
Components: Queue rows; thread with composer (admin replies as Support); order summary (items, totals, payment, what was already refunded / returned to the wallet); resolution form with the maximum allowed shown ('Up to 476 EGP'); confirm dialog summarising the money movement; refund status tracker (pending → succeeded / failed).
Sample content: issue {status, category, items, description, resolution {type, amount, chargedTo, refundStatus}, rejection}; messages; order (payment method, paymentStatus, amountDue, walletApplied, refund).
States to show: amount too high (never more than the customer paid and has not had back); refund not possible (not a paid card order - suggest wallet credit); charge not possible (restaurant charged only for delivered orders); customer deleted; issue closed; refund failed (issue stays open - retry or credit the wallet); a refund that later fails at the bank puts the issue back 'In review' with a Crimson 'Refund failed' note.
Note: Resolution form reads like a sentence: 'Credit 45 EGP to the wallet, charged to the restaurant'.

SCREEN 4 - Finance (Web 1440x900, Back-office shell (admin)). Platform money summary, balances with every restaurant and driver, and recording payouts and collections.
Layout: Range picker; summary cards (Gross, Item sales, Commission, Delivery fees, Discounts by side, Tips, Platform earnings, Driver pay, Platform net, Cash taken, Wallet used); outstanding cards (restaurants payable/receivable, drivers payable/receivable); tabs Restaurants · Drivers with balance tables; statement drawer with 'Record payout' / 'Record collection'; 'Reconcile ledger' button.
Components: Cards; balance tables (party, balance, status pill, earnings, cash, tips, delivery pay, adjustments, payouts, collections, last entry); movement dialog (amount, reference unique per party, note); reconcile result toast.
Sample content: summary {delivered {...}, outstanding {...}}; balances lists; statement {entries, totals}.
States to show: amount exceeds balance; duplicate reference; invalid range (max 366 days).
Note: Summary cards grouped: customers paid → split → platform net.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 15 - Admin III - platform configuration & catalogue

Screens: M09 Platform settings · M10 Delivery zones · M11 Coupons · M12 Categories

```text
Brief 15 of 19: Admin III - platform configuration & catalogue
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Platform settings (Web 1440x900, Back-office shell (admin)). Every operational rule in one place.
Layout: Sectioned form with a sticky save bar: General (currency - locked once money is booked, time zone, accepting orders) · Orders (commission rate %, acceptance timeout minutes) · Dispatch (auto-dispatch switch, max deliveries per driver, radius km) · Driver pay (per delivery, per km, live example) · Loyalty (enabled, points per unit, point value, minimum to redeem, live example) · Referrals (enabled, inviter reward, friend reward) · Safety (require verified phone for cash).
Components: Inputs with units; switches; live examples ('A 3 km delivery pays 26 EGP', '300 EGP order earns 30 points = 3 EGP'); unsaved changes bar; confirm dialog for currency and pausing.
Sample content: managed settings {currency, isAcceptingOrders, timezone, commissionRate, acceptanceTimeoutMinutes, autoDispatch, maxDeliveriesPerDriver, dispatchRadiusKm, driverPayPerDelivery, driverPayPerKm, loyaltyEnabled, loyaltyPointsPerUnit, loyaltyPointValue, loyaltyMinRedeem, referralEnabled, referrerReward, refereeReward, requireVerifiedPhoneForCash}.
States to show: currency locked; 422 per field (invalid IANA time zone); saved toast.
Note: Group help text under each section header.

SCREEN 2 - Delivery zones (Web 1440x900, Back-office shell (admin)). Areas the platform delivers to, with fee, minimum order and travel time.
Layout: City filter; table; create/edit drawer.
Components: Columns: name, Arabic name, city, fee, minimum order, ETA minutes, active switch; drawer form.; 'Draw on map' button per zone (-> M18); 'Has boundary' tag
Sample content: zones.
States to show: zone exists (same name in the city).
Note: Plain table.

SCREEN 3 - Coupons (Web 1440x900, Back-office shell (admin)). Platform and restaurant-funded promo codes.
Layout: Table + create/edit drawer.
Components: Columns: code, type (percentage/fixed), value, minimum, uses (used/max), per-user limit, restaurant (or 'Platform-funded'), expiry, active; drawer fields incl. restaurant picker.; owner column (platform or the restaurant that created it)
Sample content: coupons[{code, discountType, discountValue, minAmount, expiresAt, isActive, maxUses, usedCount, maxUsesPerUser, restaurantId}].
States to show: duplicate key (code exists); expired coupons greyed.
Note: Codes in a monospace-feel chip.

SCREEN 4 - Categories (Web 1440x900, Back-office shell (admin)). Platform-wide dish categories used for filtering and search.
Layout: Grid of category cards with image, name, Arabic name; create/edit dialog.
Components: Cards; dialog (name, Arabic name, image upload).
Sample content: categories - response key 'categoryies' is historical.
States to show: 409 name exists; 409 in use; 415 unsupported file.
Note: Square images, 14 radius.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 16 - Admin IV - content, moderation & system

Screens: M13 Banners · M14 Reviews moderation · M15 Audit log · M16 Background jobs

```text
Brief 16 of 19: Admin IV - content, moderation & system
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Banners (Web 1440x900, Back-office shell (admin)). Home-screen promotions per zone, scheduled.
Layout: Status tabs (live, scheduled, ended, inactive); list with phone-frame previews; editor drawer.
Components: Banner rows (image, title/titleAr, link target, zones, dates, sort order, status pill live/scheduled/ended/inactive); editor (image, title, Arabic title, subtitle, Arabic subtitle, link type none/restaurant/product/category/cuisine/url + target, zones multi-select, start/end, sort order, active).
Sample content: banners.
States to show: image required; link target not found / zone not found.
Note: Preview both EN and AR side by side.

SCREEN 2 - Reviews moderation (Web 1440x900, Back-office shell (admin)). Hide abusive or fake dish reviews (and restore them).
Layout: Filters (rating, hidden, product); list of review cards.
Components: Review cards (product, restaurant, customer, stars, comment, date, hidden pill); Hide/Restore button with confirm.
Sample content: reviews.
States to show: Empty; review not found.
Note: Low-rating filter preset.

SCREEN 3 - Audit log (Web 1440x900, Back-office shell (admin)). Who changed what, when - field names only, never values.
Layout: Filters (entity, action, actor id, entity id, date range); table; row expands to show the fields list.
Components: Columns: time, actor (id + role pill incl. 'system'), action (e.g. order.cancelled, wallet.adjust.money, issue.resolve.wallet_credit, section.reorder), entity, entity id (link when navigable), fields (chips).
Sample content: events[{actorId, actorRole, action, entity, entityId, fields[], at}].
States to show: Empty; loading.
Note: Monospace-feel ids, muted.

SCREEN 4 - Background jobs (Web 1440x900, Back-office shell (admin)). See the platform's automatic work and run a job on demand.
Layout: Cards per job: name, description, schedule ('every minute'), last run, last result, last error, runs/failures, running indicator, 'Run now'.
Components: Job cards with status dot (Mint ok, Crimson last run failed, Indigo running); Run now button; result toast.
Sample content: jobs[{name, description, everyMinutes, running, lastRunAt, lastFinishedAt, lastResult, lastError, runs, failures}] - orders.expire-unaccepted, orders.remind-scheduled, dispatch.retry, finance.reconcile, devices.forget-stale.
States to show: job running 'Running on another server right now'; auto-refresh every 30 s.
Note: Status dots + relative times ('2 min ago').

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 17 - Customer VII - after placing an order: change, chat, tip, several restaurants

Screens: C25 Change my order · C26 Chat with my driver · C27 Tip after delivery · C28 My orders from one basket

```text
Brief 17 of 19: Customer VII - after placing an order: change, chat, tip, several restaurants
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Change my order (Mobile 390x844, Customer shell). Change an order before the restaurant accepts it: dishes and quantities, notes, contact phone, delivery address.
Layout: Header 'Change order #AB4A1B' with an Amber timer chip 'Until the restaurant accepts'; editable line list (stepper, remove, 'Edit options' sheet, note); 'Add more from this branch' row; address card with 'Change'; phone row; notes field; sticky footer: old total struck through, new total, difference chip (+180 EGP / −100 EGP) and Primary 'Save changes'.
Components: Line rows with steppers and remove; options sheet (same as C05); address picker sheet (saved addresses + 'Pin on map'); phone input; notes textarea (300); difference summary card; payment-choice sheet for a card order that costs more: two radios 'Pay 180 EGP from my wallet (balance 240)' / 'Pay 180 EGP in cash at the door'; where-the-money-goes card for a cheaper order ('100 EGP back to your card', '25 EGP off the cash at the door', '20 EGP to your wallet').
Sample content: order {orderNumber, items, totalBefore, discount, deliveryFee, tip, totalPrice, payment {wallet, card, cash}, deliveryAddress, contactPhone, notes, edits, canCancel}; wallet balance; saved addresses.
States to show: Saving: blocking loader; order not editable 'The restaurant has just accepted your order - it can no longer be changed' (return to C09); edit limit (5 changes); payment choice required opens the payment-choice sheet; wallet insufficient; cart needs attention with the line index highlighted; insufficient stock; coupon min amount 'Your coupon needs at least 150 EGP'; below minimum order; zone not served; concurrent modification 'Your order changed - look again'.
Note: The difference chip is the hero: Mint for money back, Amber for more to pay.

SCREEN 2 - Chat with my driver (Mobile 390x844, Customer shell). Message the driver carrying my order - 'third floor, green door'.
Layout: Header with driver avatar initial, name, order number and a call button; message list (my bubbles Paprika-tinted on the trailing side, the driver's on Surface-2 on the leading side; in RTL the sides swap); composer with send button; read-only banner once finished.
Components: Bubbles with time and 'Seen' tick (readAt); quick replies chips ('I'm at the door', 'Call me', 'Leave it at the door'); composer (500 characters, counter); unread badge on the C09 chat button.
Sample content: chat {orderNumber, open, driver {_id, name}, messages[{senderRole, mine, body, at, readAt}], unread}.
States to show: No driver yet: chat unavailable 'You can chat once a driver is on the way'; finished: chat closed, composer replaced by 'This order is finished'; chat full; sending: bubble with clock icon; failed: retry icon.
Note: Calm, compact; the order number stays visible in the header.

SCREEN 3 - Tip after delivery (Mobile 390x844 (bottom sheet), Customer shell). Say thank you to the driver after the food arrived.
Layout: Bottom sheet: driver initial and name, 'Delivered 12 minutes ago'; amount chips (10, 20, 30, Other); payment radios (Wallet - balance 240 EGP / Card); Primary 'Send 20 EGP tip'; success state with a heart illustration.
Components: Amount chips; numeric input for Other (1-10,000); payment radios; Primary button; success panel 'Your tip is on its way to Mostafa'.
Sample content: order {orderNumber, delivery.driverName, afterTip}; wallet balance.
States to show: already tipped 'You already tipped - thank you!'; tip pending 'Finish the card payment you started'; tip window closed (7 days); tip not possible before delivery; wallet insufficient -> suggest card; payment provider unavailable.
Note: Warm and brief - one decision, one tap.

SCREEN 4 - My orders from one basket (Mobile 390x844, Customer shell). After one checkout from several restaurants, follow every order it became.
Layout: Header 'Your 2 orders' with the total paid; one card per order (restaurant logo, branch, items count, status pill, ETA, driver once assigned, 'Track' button); payment summary (one card payment or cash at each door).
Components: Order cards with status pills; per-order totals (each has its own delivery fee and tip share); payment card; 'Track' and 'Change' (while pending) buttons per order.
Sample content: orders (each with group {id, size, index}, restaurant, branch, orderStatus, totalPrice, deliveryFee, tip, estimatedDeliveryAt, delivery).
States to show: Paying by card: 'Waiting for your payment' until the webhook settles; one order cancelled after payment because a dish ran out: Crimson card 'Cancelled - 125 EGP is on its way back to your card' while the others continue; all delivered: 'All done'.
Note: Make it obvious these are separate deliveries that may arrive at different times.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 18 - Joining & teams - partner form, invitation, team, owner coupons

Screens: A09 Partner with us · A10 Accept an invitation · V13 Team · V14 My coupons

```text
Brief 18 of 19: Joining & teams - partner form, invitation, team, owner coupons
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Partner with us (Web 1280x800 (also mobile web), Auth shell (public web page)). A restaurant asks to join the platform.
Layout: Split hero: left the pitch (more customers, our drivers, weekly payouts), right the form card; FAQ below.
Components: Fields: restaurant name, Arabic name (optional), cuisines multi-select (1-5), city, number of branches, your name, email, phone, message; language toggle for our reply; Primary 'Send request'; success panel.
Sample content: cuisines from GET /restaurants/cuisines.
States to show: join request pending 'A request from this address is already being reviewed'; rate limited (5 an hour); 422 per field.
Note: Trustworthy, business tone; the form is short.

SCREEN 2 - Accept an invitation (Mobile 390x844, Auth shell). Join a restaurant's team, or take over a restaurant, from the emailed link.
Layout: Restaurant logo and name, 'You are invited to join the team of Nile Burger House' (or 'to run Nile Burger House as its owner'); invited address (masked); expiry; sign-in or sign-up buttons when signed out; Primary 'Accept' when signed in.
Components: Restaurant card; capacity chip (Staff / Owner); masked email; expiry line; account-switch dialog: 'Accepting turns this account into a restaurant account - it can no longer place orders' with checkbox and Primary 'Switch and accept'.
Sample content: invitation {kind, email (masked), expiresAt, expired, restaurant {name, nameAr, logo}}; signed-in user role.
States to show: Expired: 'This invitation has expired - ask for a new one'; invitation not found (used or withdrawn); invitation email mismatch 'Sign in with o****@nileburger.example'; account switch required opens the dialog; active orders / wallet not empty explain what to finish first; role conflict (driver/admin accounts).
Note: Celebratory but clear about what changes for the account.

SCREEN 3 - Team (Web 1440x900, Back-office shell (vendor)). Invite staff, see who has access, withdraw invitations, remove people.
Layout: Header with restaurant switcher; owner card; staff table (name, email, phone, joined); invitations table (email, sent, expires, status); right drawer 'Invite someone'.
Components: Owner card; staff rows with 'Remove'; invitation rows with 'Send again' and 'Withdraw'; counter '3 of 20'; invite drawer with email field and a box explaining what staff can and cannot do; confirm dialogs.
Sample content: team {restaurant, owner, staff[{_id, userName, email, phone, joinedAt}], invitations[{_id, email, kind, expiresAt, expired}], limit}.
States to show: already staff; already owner; role conflict; team full; email send failed 'The email could not be sent - nothing changed, try again'; rate limited; owner only for staff.
Note: Clear capability box so owners know what they are granting.

SCREEN 4 - My coupons (Web 1440x900, Back-office shell (vendor)). Create and manage coupons for my own restaurants (my restaurant funds the discount).
Layout: Header with restaurant filter; coupons table (code, discount, minimum, uses / limit, per customer, expires, active switch); right drawer editor.
Components: Table with status pills (active, expired, used up); drawer: code, percentage/fixed toggle, value, minimum order, expiry, total uses, uses per customer, restaurant select (only mine), active switch; Delete in the drawer footer.
Sample content: coupons[{_id, code, discountType, discountValue, minAmount, expiresAt, isActive, maxUses, usedCount, maxUsesPerUser, restaurantId}] (no per-customer usage for restaurants).
States to show: restaurantId must be one of mine (422); duplicate key (code taken platform-wide); expired greyed; staff do not see this screen.
Note: Show the cost to the restaurant next to each coupon's terms.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

### Group 19 - Account, driver & admin additions - email change, driver chat, join requests, zone map

Screens: C29 Change email · D05 Chat with the customer · M17 Join requests · M18 Zone map editor

```text
Brief 19 of 19: Account, driver & admin additions - email change, driver chat, join requests, zone map
Design EXACTLY these 4 screens, in the same visual system, as separate frames.

DESIGN SYSTEM (apply to every screen): [Brand] multi-restaurant food ordering app. Warm, appetising, quick to scan; food photos carry the colour, chrome stays quiet.
Colours (light): Paprika #E4572E for the ONE primary action per screen, active tab and live states (pressed #B8401F); Ink #1C1B1A text, Ink-2 #5B5853 secondary, Ink-3 #8C877F hints; Canvas #F7F6F3 background, Surface #FFFFFF cards, Surface-2 #F0EEEA inputs, Line #E6E3DE 1px borders; Mint #1E8A62 success/paid/open/delivered, Amber #C98A12 pending/scheduled/warnings, Crimson #C0392B errors/cancelled/destructive, Indigo #3559C7 info/links/live driver. Pills = 12% tint of the colour with full-colour text. Dark theme: Canvas #121110, Surface #1C1A18, Ink #F2EFEA, Paprika #F06A43.
Type: Readex Pro for Latin and Arabic. Display 28/34 SemiBold, Title 22/28 SemiBold, Heading 18/24 SemiBold, Body 15/22, Label 13/18 Medium, Caption 12/16; prices 16/20 SemiBold with tabular numbers, written "476 EGP".
Shape: 4-pt spacing, 16px mobile gutters (32px desktop); radius 8 inputs/chips, 14 cards/photos/buttons, 20 sheets; cards are Surface + 1px Line (no shadow); only sheets, menus and the floating basket bar have a soft shadow. Buttons 52px tall on mobile (44 on web). Rounded 2px-stroke outline icons, 24px. Product photos 4:3, covers 16:9, logos in 56px circles.
Order status pills: Pending Amber, Preparing Indigo, Ready Indigo outline, On the way Paprika, Delivered Mint, Cancelled Crimson. Complaint pills: Open Amber, In review Indigo, Resolved Mint, Rejected grey.
Arabic: the same screens mirror fully right-to-left (numbers, prices, phone numbers and maps are not mirrored). Accessibility: 4.5:1 text contrast, 44px touch targets, status never shown by colour alone.
Avoid: purple gradients, glassmorphism, emoji as icons, centred-everything layouts, more than one Paprika button per screen.

SCREEN 1 - Change email (Mobile 390x844, Customer shell (also used by every role)). Move the account to a new email address, confirmed by a code sent there.
Layout: Two steps: (1) new email + current password (hidden for social-only accounts) -> 'Send code'; (2) 6-digit code boxes with a 10-minute timer -> 'Confirm'.
Components: Email field; password field; code boxes; resend link; success panel 'Your account now uses n****@example.com - other devices were signed out'.
Sample content: user {email, hasPassword}.
States to show: invalid current password; same email; email taken; email send failed; invalid code; too many attempts (5) -> start again; rate limited.
Note: Security-flavoured, plain wording.

SCREEN 2 - Chat with the customer (Mobile 390x844, Driver shell). Message the customer of the delivery I carry.
Layout: Header: customer first name, order number, call button; bubbles; quick replies; composer; closed banner after delivery.
Components: Bubbles with 'Seen'; quick replies ('I'm outside', 'Which building?', 'Running 5 minutes late'); composer (500); unread badge on D02.
Sample content: chat {orderNumber, open, messages[{senderRole, mine, body, at, readAt}]}.
States to show: chat closed after delivery; 404 when the delivery was reassigned ('This delivery was reassigned'); offline send retry.
Note: Large quick replies - usable with one hand outdoors.

SCREEN 3 - Join requests (Web 1440x900, Back-office shell (admin)). Review restaurants asking to join: approve (create the restaurant and invite its owner) or decline with a reason.
Layout: Tabs Pending (badge) / Approved / Declined; search; table (restaurant, cuisines, city, branches, contact, received); right drawer with the request and decision panel.
Components: Request drawer (all fields, message); Approve form: corrected name / Arabic name / cuisines / commission rate; Decline form: reason (3-500, emailed); result banner 'Approved - invitation sent' or Amber 'Approved, but the invitation email failed - send it again from the restaurant's team (V13)'.
Sample content: requests[{restaurantName, restaurantNameAr, cuisines, city, branchCount, contactName, email, phone, message, language, status, decidedAt, rejectionReason, restaurantId}], pending.
States to show: join request decided (someone else just decided); role conflict (the applicant's email is a driver/admin account).
Note: Queue-first; the decision panel is always in view.

SCREEN 4 - Zone map editor (Web 1440x900, Back-office shell (admin)). Draw a delivery zone on the map so a customer's pin finds its zone and addresses outside it are refused.
Layout: Full-width map with the polygon tool; left panel: zone name, city, fee, minimum, ETA, active switch, corner count, area; other zones shown faded; footer Save / Remove boundary.
Components: Polygon draw/edit handles (3-200 corners); test-a-pin tool showing which zone a point falls in; warning list of saved addresses now outside.
Sample content: zone {name, nameAr, city, fee, minimumOrder, etaMinutes, isActive, boundary[{lat, lng}]}.
States to show: Fewer than 3 corners or a flat shape (422); overlapping zones allowed (the smallest wins); saved.
Note: Map is the hero; numbers stay visible in the panel.

Use real-looking sample data (Cairo restaurants such as 'Nile Burger House - Zamalek', prices in EGP, Arabic names where the data has them). Keep one visual language across all four frames.
```

## 7. Screen Specifications

### Group 01 screens - Auth I - first launch, sign in, sign up, activation

#### A01 · Welcome & language

1. **Screen Name:** Welcome & language
2. **Audience / Role:** Guest (not signed in)
3. **Route:** `/welcome`
4. **Purpose:** First launch: pick the language, then sign in, create an account, or continue with Google / Apple.
5. **Main Layout:** Full-bleed food photo collage in the top 55% fading into Canvas; below it the logo mark, a one-line promise and the language segmented control; primary and secondary buttons stacked at the bottom; social buttons under a thin 'or' divider.
6. **All UI Components:** Photo collage (3 rounded tiles); Display title; segmented control EN | العربية; Primary 'Create account'; Secondary 'Sign in'; 'Continue with Google' and 'Continue with Apple' buttons (provider marks, Surface + Line); legal caption with Terms and Privacy links.
7. **Exact data shown:** Title 'Food from the places you love, fast'; subtitle 'Order from restaurants near you - delivery or pickup'; provider buttons appear only for providers switched on (GET /auth/social/providers -> providers.google / providers.apple).
8. **User Actions:** Switch language (re-renders instantly, remembered on device); Create account -> A03; Sign in -> A02; Continue with Google/Apple -> native SDK -> POST /auth/social/{provider} -> Home (C01).
9. **States:** Loading providers: social buttons as skeletons; providers call fails: hide social buttons silently; social sign-in in progress: button spinner, other buttons disabled; SOCIAL_NOT_ALLOWED / SOCIAL_DISABLED / INVALID_SOCIAL_TOKEN / EMAIL_REQUIRED: toast with the server message.
10. **Backend Integration:** GET /auth/social/providers -> { providers: { google, apple } }. POST /auth/social/{google|apple} { idToken, nonce?, userName?, language } -> { token, user, created } (201 when a new account was made). Store the token securely; on 201 show a one-time 'Welcome' toast.
11. **Business Rules:** Language defaults to the device locale when it is Arabic, else English. Social sign-in never works for administrator accounts. A new social account has hasPassword=false.
12. **Navigation:** Entry point when no token is stored; goes to A02, A03 or C01.
13. **Responsive behavior:** Web: split screen - photo left 50%, form column right (440px).
14. **RTL / Arabic:** Segmented control order flips; photo collage does not mirror.
15. **Design notes:** The only screen allowed a large photo hero; keep buttons in the thumb zone.

#### A02 · Sign in

1. **Screen Name:** Sign in
2. **Audience / Role:** Guest
3. **Route:** `/sign-in`
4. **Purpose:** Sign in with email and password, or with Google / Apple.
5. **Main Layout:** Title, email field, password field with show/hide, 'Forgot password?' link right-aligned, primary button, divider, two social buttons, footer link to create an account.
6. **All UI Components:** Title 'Welcome back'; email input (keyboard email); password input with eye toggle; tertiary link; Primary 'Sign in'; social buttons; footer 'New here? Create an account'.
7. **Exact data shown:** Nothing loaded besides the provider switches.
8. **User Actions:** Sign in -> POST /auth/login; Forgot password -> A05; social -> POST /auth/social/{provider}; after sign-in route by user.role: customer -> C01, driver -> D01, vendor/admin -> back-office dashboard (V01 / M01).
9. **States:** Submitting: button spinner; 401 INVALID_CREDENTIALS: inline error under password 'Incorrect email or password'; 403 ACCOUNT_NOT_ACTIVATED: banner 'Activate your account first' with 'Resend email' (opens A04; a resend re-submits the registration form); 429 RATE_LIMITED: banner 'Too many attempts - try again in 15 minutes'.
10. **Backend Integration:** POST /auth/login { email, password } -> { token, user }. Then POST /notifications/devices { token: <FCM token>, platform } to enable push. Open the Socket.IO connection with the token.
11. **Business Rules:** Never pre-fill the password; never log it. The same message for unknown email and wrong password.
12. **Navigation:** Back -> A01. Success -> role home.
13. **Responsive behavior:** Web: centred card 440px on Canvas.
14. **RTL / Arabic:** Eye icon sits on the left in RTL; email field stays LTR (dir=ltr) because addresses are Latin.
15. **Design notes:** Calm and short - no imagery.

#### A03 · Create account

1. **Screen Name:** Create account
2. **Audience / Role:** Guest
3. **Route:** `/sign-up`
4. **Purpose:** Register a customer account, optionally with a friend's invitation code.
5. **Main Layout:** Scrolling form: user name, email, password with a live strength checklist, confirm password, language, collapsible 'Have an invitation code?' row, primary button pinned at the bottom.
6. **All UI Components:** Inputs; password rule checklist (8-64 chars, lower, upper, digit - each ticks Mint when met); language segmented control; expandable invite code input (uppercase, 4-12 letters/digits); Primary 'Create account'; legal caption.
7. **Exact data shown:** Invite code pre-filled from a deep link /invite/{CODE} when the app was opened from one.
8. **User Actions:** Submit -> POST /auth/register -> A04. Tap 'Sign in' -> A02.
9. **States:** 422 VALIDATION_ERROR: map details[].field onto inputs (userName must be 3-20 letters/digits); 409 EMAIL_TAKEN: error under email with 'Sign in instead' link; 422 INVALID_REFERRAL_CODE: error under the invite field 'This invitation code is not valid'; 502 EMAIL_SEND_FAILED: banner 'We could not send the activation email - try again'.
10. **Backend Integration:** POST /auth/register { userName, email, password, confirmPassword, language, referralCode? } -> 201 { message, user } (user.isConfirmed=false).
11. **Business Rules:** The invitation applies when the account is activated. Rewards are paid after the new customer's first delivered order, only while the platform's referral programme is on (GET /settings -> referral.enabled, rewards).
12. **Navigation:** Back -> A01; success -> A04.
13. **Responsive behavior:** Web: centred 440px card.
14. **RTL / Arabic:** Checklist ticks on the right in RTL; email and code inputs dir=ltr.
15. **Design notes:** Show the referral value when the programme is on: 'Your friend gives you 30 EGP on your first order'.

#### A04 · Check your email / Activated

1. **Screen Name:** Check your email / Activated
2. **Audience / Role:** Guest
3. **Route:** `/activate (+ the activation link {API}/auth/confirm-email/{activationCode} claimed as an app / universal link)`
4. **Purpose:** Tell the new customer to open the activation email, let them resend it, and show the result when the activation link opens the app.
5. **Main Layout:** Centred illustration (envelope), title, body with the masked email, secondary 'Open mail app', tertiary 'Use another email'. When opened from the link: a result state with a Mint check (success) or Crimson cross (failure) and one button.
6. **All UI Components:** Line illustration; Title; Body; Secondary button; Tertiary links 'Resend email' (60 s countdown) and 'Use another email'; result panel.
7. **Exact data shown:** The email typed on A03 (masked a***@gmail.com); the A03 form values kept in memory for a resend.
8. **User Actions:** Open mail app; Resend -> POST /auth/register again with the same details (an unconfirmed email simply gets a fresh activation email); link opened in the app -> GET /auth/confirm-email/{activationCode} -> success -> 'Sign in' -> A02 (email pre-filled).
9. **States:** Verifying link: spinner 'Activating your account…'; 200: 'Account activated - you can sign in now'; 404 INVALID_ACTIVATION_CODE: 'This link was already used or is invalid' + 'Sign in' and 'Create account' buttons.; opened in a browser: the server redirects to /account/activated?status=success|invalid - draw both result pages
10. **Backend Integration:** GET /auth/confirm-email/{activationCode} -> { message }.
11. **Business Rules:** The emailed link points at the API ({APP_URL}/auth/confirm-email/{code}) and answers JSON; register that path as an app / universal link (or put the web app in front of it) so people land on this screen. Each registration attempt has its own code.
12. **Navigation:** -> A02.
13. **Responsive behavior:** Web: same, centred.
14. **RTL / Arabic:** Illustration not mirrored.
15. **Design notes:** Reassuring, one decision per state.

### Group 02 screens - Auth II - password reset, phone verification, web account deletion

#### A05 · Forgot password

1. **Screen Name:** Forgot password
2. **Audience / Role:** Guest
3. **Route:** `/forgot-password`
4. **Purpose:** Request a 6-digit reset code by email.
5. **Main Layout:** Title, one sentence, email input, primary button; after sending, the same screen shows a success panel and a 'Enter the code' button.
6. **All UI Components:** Title 'Reset your password'; email input; Primary 'Send code'; success panel with Mint check.
7. **Exact data shown:** None.
8. **User Actions:** Send -> PATCH /auth/forget-password -> A06 with the email.
9. **States:** Sending; always the same success text 'If that email is registered, a reset code has been sent' (no account enumeration); 429 RATE_LIMITED banner; 502 EMAIL_SEND_FAILED banner with retry.
10. **Backend Integration:** PATCH /auth/forget-password { email } -> { message }.
11. **Business Rules:** The code lives 10 minutes.
12. **Navigation:** Back -> A02; next -> A06.
13. **Responsive behavior:** Centred card on web.
14. **RTL / Arabic:** Standard mirroring; email dir=ltr.
15. **Design notes:** Minimal.

#### A06 · Reset password

1. **Screen Name:** Reset password
2. **Audience / Role:** Guest
3. **Route:** `/reset-password`
4. **Purpose:** Enter the emailed code and choose a new password.
5. **Main Layout:** Title, email (read-only chip with 'change'), 6-box code input, new password with rule checklist, confirm password, primary button, 'Resend code' link with a 60 s countdown.
6. **All UI Components:** OTP boxes; password inputs; checklist; Primary 'Set new password'; tertiary resend link.
7. **Exact data shown:** Email from A05.
8. **User Actions:** Submit -> PATCH /auth/reset-password -> toast 'Password changed - sign in again' -> A02.
9. **States:** 400 INVALID_RESET_CODE / RESET_CODE_EXPIRED: shake the code boxes, error below; 422 password rules; 429 RATE_LIMITED.
10. **Backend Integration:** PATCH /auth/reset-password { email, forgetCode, password, confirmPassword } -> { message }.
11. **Business Rules:** A successful reset signs every device out; the account gets hasPassword=true (also for accounts made with Google/Apple).
12. **Navigation:** -> A02.
13. **Responsive behavior:** Centred card on web.
14. **RTL / Arabic:** Code boxes fill left-to-right even in Arabic (digits); the row itself is dir=ltr.
15. **Design notes:** Autofocus the first code box; paste of 6 digits fills all.

#### A07 · Verify phone number

1. **Screen Name:** Verify phone number
2. **Audience / Role:** Signed-in customer (also reachable from checkout and profile)
3. **Route:** `/verify-phone`
4. **Purpose:** Prove the phone number with a texted 6-digit code - required for cash on delivery when the platform asks for it.
5. **Main Layout:** Step 1: title, country code picker + phone input, primary 'Send code'. Step 2: '6-digit code sent to ********4567', OTP boxes, primary 'Verify', resend link with countdown, 'Change number' link.
6. **All UI Components:** Country picker (flag + dial code, default +20); phone input; OTP boxes; countdown text; Mint success check.
7. **Exact data shown:** Prefill the account phone (user.phone). After sending: masked phone, expiresInSeconds (600), resendInSeconds (60).
8. **User Actions:** Send -> POST /auth/phone/send-code; Verify -> POST /auth/phone/verify -> success -> back to where the user came from (checkout continues automatically).
9. **States:** 409 PHONE_TAKEN 'This number is verified on another account'; 409 PHONE_ALREADY_VERIFIED -> show success; 429 CODE_RECENTLY_SENT 'Wait 42 seconds' (use details) / TOO_MANY_CODES 'Try again in an hour'; 502 SMS_SEND_FAILED; 503 SMS_UNAVAILABLE 'Phone verification is not available right now' (hide the screen's CTA); 400 INVALID_CODE (shake) / TOO_MANY_ATTEMPTS (go back to step 1).
10. **Backend Integration:** POST /auth/phone/send-code { phone } -> { phone (masked), expiresInSeconds, resendInSeconds }. POST /auth/phone/verify { phone, code } -> { user } with user.phoneVerified=true and user.phone normalised (+201001234567).
11. **Business Rules:** Phone must be international (+ country code). 5 wrong guesses kill a code; a new code after 60 s, 5 per hour. Changing the phone on the profile removes the verification.
12. **Navigation:** Back returns to the caller (C07 checkout, C22 profile).
13. **Responsive behavior:** Centred card on web.
14. **RTL / Arabic:** Phone number and code rows stay dir=ltr; labels mirror.
15. **Design notes:** SMS autofill (one-time-code) on iOS/Android.

#### A08 · Delete my account (web page)

1. **Screen Name:** Delete my account (web page)
2. **Audience / Role:** Anyone with the account's email (required by the app stores for deletion outside the app)
3. **Route:** `https://<site>/delete-account`
4. **Purpose:** Delete an account without the app: request a code by email, then confirm with it.
5. **Main Layout:** Simple centred page: brand header, title, short explanation of what is deleted and what is kept, step 1 email form, step 2 code form, result panel.
6. **All UI Components:** Title; explanation list (removed: name, email, phone, addresses, favourites, basket, notifications, wallet balance; kept anonymised: past orders and invoices); email input; OTP boxes; Destructive 'Delete account'; result panel.
7. **Exact data shown:** None loaded.
8. **User Actions:** Request -> POST /auth/account-deletion/request; Confirm -> POST /auth/account-deletion/confirm.
9. **States:** Request always answers the same text; 400 INVALID_DELETION_CODE; 409 ACTIVE_ORDERS 'An order is still in progress - try again after it is delivered' / OWNS_RESTAURANTS / ACTIVE_DELIVERIES / BALANCE_OUTSTANDING with the server message; 502 EMAIL_SEND_FAILED.
10. **Backend Integration:** POST /auth/account-deletion/request { email } -> { message }. POST /auth/account-deletion/confirm { email, code } -> { message }.
11. **Business Rules:** Code valid 10 minutes, 5 attempts. Wallet credit and points are forfeited. Irreversible.
12. **Navigation:** Standalone page; link in store listings and the footer.
13. **Responsive behavior:** Single 560px column; stacks on mobile.
14. **RTL / Arabic:** Language toggle in the header; full mirroring.
15. **Design notes:** Serious tone: Crimson only on the final button; no dark patterns.

### Group 03 screens - Customer I - discover

#### C01 · Home

1. **Screen Name:** Home
2. **Audience / Role:** Customer (browsing also works signed out)
3. **Route:** `/ (tab Home)`
4. **Purpose:** Discover restaurants that deliver to the chosen address, promotions and a quick reorder.
5. **Main Layout:** App bar with 'Deliver to' chip; ordering-paused banner when the platform is closed; horizontal banner carousel; cuisine chips row; 'Order again' strip (recent delivered orders); section 'Restaurants near you' as vertical cards with sort chips (Newest / Rating / Name).
6. **All UI Components:** Delivery chip; banner cards (image, title/titleAr, subtitle); cuisine chips with icons; mini order cards with 'Reorder'; restaurant cards (cover, logo, name, cuisines, rating average (count), service rating, Open/Closed pill, branch count); favourite heart on each card; floating basket bar.
7. **Exact data shown:** Banners for the zone; cuisines with en/ar labels; restaurants that serve the zone: name/nameAr, logo, cover, cuisines, rating {average,count}, serviceRating, isOpenNow, branchCount; favourite ids; last 5 past orders.
8. **User Actions:** Change address (sheet listing saved addresses + 'Add address'); tap banner -> its link (restaurant C03 / product C05 / category filter); tap cuisine -> filtered list; heart/unheart; tap restaurant -> C03; Reorder -> POST /order/{id}/reorder -> basket C06.
9. **States:** Skeleton cards while loading; no address yet: prompt card 'Where should we deliver?' -> C19; zone not served / no restaurants: empty state 'No restaurants deliver here yet'; ordering paused (settings.isAcceptingOrders=false): Amber banner 'Ordering is paused right now', cards still browsable; offline banner.
10. **Backend Integration:** GET /settings (currency, isAcceptingOrders, timezone); GET /addresses (default address -> zoneId); GET /banners?zoneId=; GET /restaurants/cuisines; GET /restaurants?zoneId=&cuisine=&sort=&page=; GET /favorites/ids; GET /order?scope=past&limit=5; PUT/DELETE /favorites/restaurant/{id}; POST /order/{id}/reorder { replaceCart }.
11. **Business Rules:** Only listed restaurants appear. Reorder into a non-empty basket answers 409 CART_NOT_EMPTY -> ask 'Replace your basket?' and resend with replaceCart=true; skipped items are listed in a sheet.
12. **Navigation:** Tabs; cards -> C03; bell -> C21; basket bar -> C06.
13. **Responsive behavior:** Tablet/web: 2-3 column restaurant grid, banners in a 2-up row.
14. **RTL / Arabic:** Carousels scroll from the right; chevrons mirror.
15. **Design notes:** Paprika reserved for the basket bar and selected chip; photos carry colour.

#### C02 · Search

1. **Screen Name:** Search
2. **Audience / Role:** Customer / guest
3. **Route:** `/search (tab Search)`
4. **Purpose:** Find restaurants and dishes by name, with type-ahead.
5. **Main Layout:** Search field in the app bar (autofocus); before typing: recent searches + popular cuisines; while typing: suggestion list (restaurant / dish / cuisine rows with icons); after submit: segmented tabs 'All · Restaurants · Dishes' with results.
6. **All UI Components:** Search input with clear button; suggestion rows; cuisine chips; restaurant result rows; dish result rows (photo, name, price, Sold out; the branch name is fetched with GET /restaurants/branches/{branchId} and cached).
7. **Exact data shown:** Suggestions [{type, name, nameAr, _id, branchId}]; results: restaurants and products (price, isOrderable, image).
8. **User Actions:** Type (debounce 250 ms) -> suggest; submit -> search; tap restaurant -> C03; tap dish -> C05 (with branchId); tap cuisine -> Home filtered.
9. **States:** Idle; suggesting (inline spinner); no results 'Nothing matches “xyz”' with cuisine chips; error toast.
10. **Backend Integration:** GET /search/suggest?q=; GET /search?q= (both kinds + matching cuisines); GET /search/restaurants?q=&page=; GET /search/products?q=&page=&branchId=.
11. **Business Rules:** Minimum 2 characters; Arabic and English names both match.
12. **Navigation:** Back clears; results -> C03/C05.
13. **Responsive behavior:** Web: results in two columns (restaurants | dishes) on 'All'.
14. **RTL / Arabic:** Search icon on the right; clear on the left.
15. **Design notes:** Highlight the matched part of names in SemiBold.

#### C03 · Restaurant

1. **Screen Name:** Restaurant
2. **Audience / Role:** Customer / guest
3. **Route:** `/restaurants/{id}`
4. **Purpose:** Present the restaurant and let the customer pick the branch that serves them.
5. **Main Layout:** 16:9 cover with back and heart buttons over it; logo overlapping the cover edge; name, cuisines, rating and service rating; description; 'Branches' list with distance-free info (area, open now, prep time, pickup available); sticky 'See menu' for the best branch.
6. **All UI Components:** Cover; logo circle; rating row (stars + '4.5 (312)'), service rating chip ('Service 4.7'); cuisine chips; branch cards (name/nameAr, area, Open/Closed pill, preparationMinutes, 'Pickup' tag, delivery fee + minimum for the current zone); Primary 'See menu'.
7. **Exact data shown:** restaurant {name, nameAr, description(Ar), logo, cover, cuisines, rating, serviceRating}; branches [{_id, name, address.area, isOpenNow, canTakeOrders, offersPickup, preparationMinutes, servesZones}]; delivery quote per branch for the chosen zone.
8. **User Actions:** Heart; choose branch -> C04; call branch (phone); share.
9. **States:** Loading skeleton; 404 RESTAURANT_NOT_FOUND 'This restaurant is no longer available'; no branch serves the zone: branch cards show 'Pickup only' or 'Doesn't deliver to Zamalek'; all closed: Amber banner with next opening from openingHours.
10. **Backend Integration:** GET /restaurants/{id} -> { restaurant, branches }; GET /restaurants/{id}/sections -> { sections } (menu highlight chips 'Burgers · Sides · Drinks' that open C04 at that section); GET /delivery/quote?branchId=&zoneId= -> { quote: { served, fee, minimumOrder, etaMinutes } }; PUT/DELETE /favorites/restaurant/{id}.
11. **Business Rules:** A branch can take orders only when canTakeOrders is true (open now, accepting orders, restaurant listed).
12. **Navigation:** -> C04.
13. **Responsive behavior:** Web: cover full width, branches in a 2-column grid.
14. **RTL / Arabic:** Logo overlaps on the right; star rows mirror.
15. **Design notes:** Let the cover photo breathe; keep chrome over it minimal with a subtle top gradient for the icons.

#### C04 · Branch menu

1. **Screen Name:** Branch menu
2. **Audience / Role:** Customer / guest
3. **Route:** `/branches/{branchId}/menu`
4. **Purpose:** Browse a branch's menu in the restaurant's own sections and add dishes.
5. **Main Layout:** Compact header (logo, restaurant - branch, Open pill, ETA, fee, minimum); sticky horizontal section tabs that scroll-spy the list; sections as headings with product rows; floating basket bar.
6. **All UI Components:** Header; section tab bar (section.name or category.name); product rows (photo, name/nameAr, 2-line description, price 'from 185 EGP' when options change the price, 'Sold out' overlay when isOrderable=false, heart); closed banner.
7. **Exact data shown:** menu.layout = 'sections' (restaurant's sections in its order, then untitled 'More' group for section=null) or 'categories' (grouped by platform category); each product {name, nameAr, description(Ar), price, image.url, isOrderable, optionGroups}; branch {isOpenNow, canTakeOrders, preparationMinutes, offersPickup}.
8. **User Actions:** Tap product -> C05; quick add (+) for products without required option groups -> POST /cart/items; heart product; tap section tab -> scroll.
9. **States:** Skeleton; closed branch (canTakeOrders=false): Amber banner 'Closed now - opens 12:00', add buttons become 'Schedule' (order ahead on checkout); empty menu 'The menu is being prepared'; adding: row spinner; 409 CART_BRANCH_MISMATCH -> dialog 'Start a new basket? Your basket from Burger Place will be emptied' -> resend with replaceCart=true.; dish from another restaurant: dialog 'Start a new basket' or 'Add as a separate order' (addToGroup, up to 3 restaurants)
10. **Backend Integration:** GET /restaurants/branches/{branchId}/menu -> { branch, restaurant, layout, sections: [{ section|null, category|null, products[] }] }; POST /cart/items { productId, quantity, selections, note?, replaceCart? }; GET /favorites/ids.
11. **Business Rules:** Sold-out items stay visible but cannot be added. The basket holds one branch at a time.
12. **Navigation:** -> C05; basket bar -> C06.
13. **Responsive behavior:** Web: section list as a left rail, products in a 2-column grid.
14. **RTL / Arabic:** Section tabs scroll from the right; photo sits on the left of the row in RTL.
15. **Design notes:** Section headings in Heading style with a count ('Burgers · 8').

### Group 04 screens - Customer II - product, basket, checkout, payment

#### C05 · Product details

1. **Screen Name:** Product details
2. **Audience / Role:** Customer / guest
3. **Route:** `/products/{id}`
4. **Purpose:** Configure a dish (size, extras), quantity and a note, then add it to the basket.
5. **Main Layout:** 4:3 photo; name, description, base price, rating; option groups as sections ('Size - required, choose 1', 'Extras - up to 3'); note field; sticky bottom bar with quantity stepper and 'Add · 245 EGP'.
6. **All UI Components:** Radio list for maxSelect=1, checkbox list for >1 (with '+35 EGP' deltas), 'Required' Paprika tag, unavailable options greyed; note textarea (200 chars); stepper; Primary add button showing the live line total; reviews link ('4.2 · 38 reviews').
7. **Exact data shown:** product {name(Ar), description(Ar), price, image, rating, optionGroups[{_id, name(Ar), minSelect, maxSelect, required, options[{_id, name(Ar), priceDelta, available}]}], isOrderable}; reviews on demand.
8. **User Actions:** Pick options (live price); change quantity; add -> POST /cart/items -> toast 'Added' and back to menu; open reviews list (GET /reviews/product/{id}).; from another restaurant -> POST /cart/items { ..., addToGroup: true } adds it as a separate order (409 GROUP_FULL at 3)
9. **States:** Add disabled until every required group is satisfied (hint in Crimson under the group); 409 OUT_OF_STOCK / INSUFFICIENT_STOCK 'Only 3 left'; CART_BRANCH_MISMATCH dialog; product not orderable: button 'Sold out' disabled.
10. **Backend Integration:** GET /products/{id}; POST /cart/items { productId, quantity, selections: [{ groupId, optionIds[] }], note }; GET /reviews/product/{productId}.
11. **Business Rules:** Price = base + sum of chosen deltas, times quantity - the server re-prices at checkout.
12. **Navigation:** Close -> menu.
13. **Responsive behavior:** Tablet/web: 560px bottom sheet / centred dialog.
14. **RTL / Arabic:** Deltas '+35' keep the number LTR inside the RTL row.
15. **Design notes:** The add button is the only Paprika element.

#### C06 · Basket

1. **Screen Name:** Basket
2. **Audience / Role:** Customer
3. **Route:** `/basket`
4. **Purpose:** Review the basket, fix problems, apply a coupon and see the price before checkout.
5. **Main Layout:** Header with the restaurant/branch and 'Add more'; line items; 'Needs attention' group at the top when lines are broken; coupon row; delivery/pickup toggle and address row; price summary; sticky 'Checkout' button.
6. **All UI Components:** Line rows (photo, name, chosen options, note, unit price, stepper, remove); attention rows with Crimson reason ('No longer available', 'Sold out', 'Only 2 left', 'Options changed - choose again'); coupon input + Apply / applied chip with remove; summary table (Items, Discount, Delivery fee, Tip, Total); blockers list; Primary 'Checkout'.; with several restaurants: one section per restaurant (cart.groups) each with its own subtotal, delivery fee, minimum bar and a 'coupon applies here' tag
7. **Exact data shown:** cart {branch {name, canTakeOrders, preparationMinutes}, items[{lineId, name(Ar), quantity, unitPrice, lineTotal, selections, note, issue?}], coupon}; totals {totalBefore, discount, deliveryFee, tip, totalPrice, currency}; delivery {zone, served, fee, minimumOrder, meetsMinimum, etaMinutes}; canCheckout; blockers[{code, message}].
8. **User Actions:** Change quantity (PATCH /cart/items/{lineId}); remove (DELETE); apply coupon (POST /cart/coupon {code}); remove coupon (DELETE /cart/coupon); switch address (re-GET /cart?addressId=); empty basket (DELETE /cart); Checkout -> C07.
9. **States:** Empty basket illustration + 'Browse restaurants'; below minimum: Amber bar 'Add 40 EGP more to order' with progress; branch closed blocker; coupon errors inline (COUPON_EXPIRED, COUPON_MIN_AMOUNT, COUPON_NOT_APPLICABLE, COUPON_NOT_FOUND, COUPON_EXHAUSTED, COUPON_ALREADY_USED); CHECKOUT_IN_PROGRESS toast.; blockers carry branchId - show them inside the right restaurant's section
10. **Backend Integration:** GET /cart?addressId=&fulfillment=&scheduledFor=; PATCH/DELETE /cart/items/{lineId}; POST/DELETE /cart/coupon; DELETE /cart.
11. **Business Rules:** Checkout is enabled only when canCheckout=true; each blocker's message is shown as-is.
12. **Navigation:** Back -> menu; -> C07.
13. **Responsive behavior:** Web: two columns - lines left, summary card right (sticky).
14. **RTL / Arabic:** Steppers mirror (- on the right); amounts stay LTR.
15. **Design notes:** Totals in Price style; the total row a step larger.

#### C07 · Checkout

1. **Screen Name:** Checkout
2. **Audience / Role:** Customer
3. **Route:** `/checkout`
4. **Purpose:** Choose delivery or pickup, when, how to pay (card, cash, wallet) and place the order.
5. **Main Layout:** Stacked cards: 1) Delivery | Pickup segmented control; 2) Address card (or branch pickup point) + contact phone; 3) When: 'As soon as possible (35-45 min)' or 'Schedule' picker (up to 7 days); 4) Tip for the driver (chips 0/5/10/20/custom - delivery only); 5) Payment: Card / Cash radio, wallet toggle 'Use wallet balance (150 EGP)'; 6) Notes for the restaurant; summary with Wallet line and 'To pay'; sticky 'Place order · 326 EGP'.
6. **All UI Components:** Segmented control; address card with 'Change'; phone row with 'Verified' Mint tag or 'Verify' link; schedule sheet (day chips + time slots in the platform time zone); tip chips; payment radios with icons; wallet switch with balance; notes textarea; summary; Primary button.; split payment control for card: 'Pay part in cash at the door' amount field; multi-restaurant notice 'You are placing 2 orders - each restaurant delivers separately'
7. **Exact data shown:** Basket totals; settings {currency, requireVerifiedPhoneForCash, isAcceptingOrders, timezone}; wallet {balance}; user {phone, phoneVerified}; branch {offersPickup, preparationMinutes}; delivery quote {fee, etaMinutes}.
8. **User Actions:** Place order -> POST /order/checkout; branch on body.paymentMethod (not the status code): 'cash' -> order -> C09; 'card' -> { url } -> open Stripe Checkout in an in-app browser -> C08. 'Verify' -> A07.
9. **States:** Placing: full-screen blocking loader 'Placing your order…'; create ONE idempotencyKey (UUID) per checkout and reuse it on every retry (body field or Idempotency-Key header) - a retried cash order answers 200 with duplicate=true and the same order; 409 errors shown as a dialog with the server message: ORDERING_PAUSED, BRANCH_CLOSED, ZONE_NOT_SERVED, BELOW_MINIMUM_ORDER, CART_NEEDS_ATTENTION (back to C06), INSUFFICIENT_STOCK, PICKUP_NOT_AVAILABLE, NOTHING_TO_CHARGE ('Your wallet covers the whole order - choose cash'), WALLET_INSUFFICIENT (refresh the wallet and retry), PHONE_NOT_VERIFIED (-> A07); 422 PHONE_REQUIRED / SCHEDULE_TOO_SOON / SCHEDULE_TOO_FAR; 502 PAYMENT_PROVIDER_UNAVAILABLE 'Card payments are unavailable - pay cash?'.; CASH_AMOUNT_TOO_HIGH (the card must pay something)
10. **Backend Integration:** POST /order/checkout { fulfillment, addressId | address, paymentMethod, phone?, tip?, scheduledFor?, notes?, useWallet, idempotencyKey } -> cash: 201 { order } | card: 200 { url, sessionId, orderId, totalPrice, walletApplied, amountDue, currency }. GET /wallet for the balance. Split: POST /order/checkout { paymentMethod: 'card', cashAmount } -> { amountDue (card), cashAmount }. Several restaurants: cash -> 201 { orders, groupId }; card -> 200 { orderIds, groupId, url } -> C28.
11. **Business Rules:** Pickup: no address, no fee, no tip. Wallet pays first (walletApplied), the rest (amountDue) by card or cash; a wallet that covers everything needs 'Cash' and nothing is collected. When requireVerifiedPhoneForCash is on, cash needs a verified phone (card does not). Scheduled time must be at least prep + travel from now.
12. **Navigation:** Back -> C06; success -> C09 (cash) / C08 (card).
13. **Responsive behavior:** Web: form left, sticky summary right.
14. **RTL / Arabic:** Radios and switches mirror; amounts LTR.
15. **Design notes:** Show the 'To pay' line prominently when the wallet is used: 'Wallet −150 · To pay 326 EGP'.

#### C08 · Payment result

1. **Screen Name:** Payment result
2. **Audience / Role:** Customer
3. **Route:** `/checkout/success?session_id=&order= and /checkout/cancelled?order=`
4. **Purpose:** Land the customer after Stripe and wait for the payment to be confirmed.
5. **Main Layout:** Centred status block: animated progress ring -> Mint check or Crimson cross; title; short text; primary action.
6. **All UI Components:** Status ring; Title; Body; Primary 'Track my order' / 'Back to basket'; tertiary 'Contact support'.
7. **Exact data shown:** orderId from the return URL; order status via polling / socket.
8. **User Actions:** Success URL: poll GET /order/{id} every 2 s (max 30 s) until paymentStatus='paid', then C09. Cancelled URL: 'Back to basket' -> C06 (the basket was kept).
9. **States:** Confirming ('Confirming your payment…'); paid; still unconfirmed after 30 s: 'Your payment is being confirmed - we'll notify you' + 'Go to my orders'; paid but cancelled because an item sold out / wallet changed: Crimson state 'Paid, but the restaurant could not take it - refund on its way' with refund status.
10. **Backend Integration:** GET /order/{orderId} (404 until the webhook settles it - keep polling); socket order.updated event 'placed'.
11. **Business Rules:** The basket empties only after payment; an abandoned payment holds no stock.
12. **Navigation:** -> C09 or C06.
13. **Responsive behavior:** Centred.
14. **RTL / Arabic:** Mirrored text only.
15. **Design notes:** Calm motion; no confetti.

### Group 05 screens - Customer III - tracking, orders, receipt, rating

#### C09 · Live order tracking

1. **Screen Name:** Live order tracking
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/track`
4. **Purpose:** Follow an active order live: status steps, ETA, the driver on the map, and cancel while still allowed.
5. **Main Layout:** Map in the top 50% (branch pin, home pin, driver marker with heading once out for delivery); bottom sheet with order number, big ETA ('Arrives 12:45'), 4-step progress (Placed · Preparing · On the way · Delivered; pickup: Placed · Preparing · Ready to collect · Collected), driver card, items summary, 'Cancel order' when allowed, 'Get help'.
6. **All UI Components:** Map; step progress; ETA display; driver card (name, vehicle, call button); scheduled tag 'Scheduled for Fri 19:30'; cash to collect line ('Pay 326 EGP in cash'); Destructive-outline 'Cancel order'; tertiary 'Help'.; 'Change order' button while pending (-> C25); chat button with unread badge once a driver is assigned (-> C26)
7. **Exact data shown:** tracking {orderStatus, fulfillment, estimatedDeliveryAt, pickup {name, address, location, phone}, dropoff {location}, driver {name, phone, vehicle}, driverLocation {lat, lng, heading, stale}}; order {orderNumber, canCancel, cashToCollect, scheduledFor, timeline}.
8. **User Actions:** Cancel (dialog with reason) -> POST /order/{id}/cancel; call driver / branch; open help -> C13 when delivered.
9. **States:** Pending: 'Waiting for the restaurant to accept'; accepted; ready; out for delivery (driver marker moves smoothly); stale location: grey marker 'Last seen 3 min ago'; delivered: success panel with 'Rate your order' -> C12; cancelled: Crimson panel with who cancelled and the refund state (refund.status pending/succeeded/failed, amount) and wallet part returned; restaurant did not accept in time: cancelled by the platform with reason.
10. **Backend Integration:** GET /order/{id}/tracking; GET /order/{id}; Socket.IO: emit order:subscribe(orderId) -> ack snapshot; listen order.updated (update step), driver.location (move marker); POST /order/{id}/cancel { reason }. Chat badge: GET /chat/orders/{orderId}/unread; socket chat.message; order.updated event 'changed'.
11. **Business Rules:** Customers can cancel only before the restaurant accepts (canCancel). The driver's position is shared only once the order is out for delivery.
12. **Navigation:** From C07/C10/notifications; -> C12 / C11.
13. **Responsive behavior:** Web: map left 60%, details right 40%.
14. **RTL / Arabic:** Progress runs right-to-left; map not mirrored.
15. **Design notes:** The live step pulses softly in Paprika; completed steps Mint.

#### C10 · My orders

1. **Screen Name:** My orders
2. **Audience / Role:** Customer
3. **Route:** `/orders (tab Orders)`
4. **Purpose:** See active and past orders; reorder or rate from the list.
5. **Main Layout:** Segmented tabs 'Active · Past'; order cards list with infinite scroll.
6. **All UI Components:** Order cards (restaurant logo + name, branch, order number, status pill, items count, total, date/time, 'Scheduled' tag); inline buttons: 'Track' (active), 'Reorder' and 'Rate' (past, when canRate), 'Report a problem' (when canReport).
7. **Exact data shown:** orders[{_id, orderNumber, restaurant, branch, orderStatus, paymentMethod, totalPrice, walletApplied, amountDue, placedAt, scheduledFor, canRate, canReport}], pagination.
8. **User Actions:** Open -> C11 (or C09 when active); Reorder -> POST /order/{id}/reorder; Rate -> C12.
9. **States:** Loading skeleton; empty active 'No orders on the way'; empty past 'Your orders will appear here'; live update of an active card on order.updated.
10. **Backend Integration:** GET /order?scope=active|past&page=&limit=; socket order.updated.
11. **Business Rules:** An unpaid card checkout never appears here.
12. **Navigation:** -> C09 / C11 / C12.
13. **Responsive behavior:** Web: table-like list with columns.
14. **RTL / Arabic:** Mirrored; amounts LTR.
15. **Design notes:** Past cards quieter (no colour except the pill).

#### C11 · Order details (receipt)

1. **Screen Name:** Order details (receipt)
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}`
4. **Purpose:** The full receipt and history of one order, with rate / report / reorder.
5. **Main Layout:** Header with status pill and date; restaurant block; items with chosen options and notes; price breakdown; payment block; delivery address or pickup point; timeline; action buttons.
6. **All UI Components:** Item rows; breakdown (Items, Discount with coupon code, Delivery fee, Tip, Total, Paid from wallet, Paid by card / Cash paid); payment pill (unpaid/paid/refunded); refund row (status + amount); timeline list with times and who acted; 'Your rating' stars when rated; buttons: Reorder, Rate (canRate), Report a problem (canReport), View my report (when one exists).; payment split row (wallet / card / cash); 'Tip your driver' button when delivered (-> C27) and the tip line once paid; partial refunds list ('45 EGP refunded - fries missing'); 'Changed by you at 12:03' note
7. **Exact data shown:** order (full CustomerOrderResponse): items, coupon, totals, walletApplied, amountDue, paymentMethod/Status, refund, cancellation, timeline, rating, delivery {driverName}, canRate, canReport; issue for this order (GET /issues?orderId=). afterTip {amount, method, status}, partialRefunds[{amount, reason, status}], payment {wallet, card, cash}, editedAt, group.
8. **User Actions:** Reorder; Rate -> C12; Report -> C13; View report -> C15; call branch.
9. **States:** Loading; 404 'Order not found'; cancelled banner with reason; refund failed: Amber 'Refund delayed - support is on it'.
10. **Backend Integration:** GET /order/{id}; GET /issues?orderId={id}; POST /order/{id}/reorder.
11. **Business Rules:** Rating allowed for 14 days after delivery; reporting for 7 days after delivery or cancellation; one report per order.
12. **Navigation:** -> C12 / C13 / C15.
13. **Responsive behavior:** Web: receipt card 640px centred.
14. **RTL / Arabic:** Breakdown label/amount columns mirror.
15. **Design notes:** Receipt feel: hairline dividers, tabular numbers.

#### C12 · Rate your order

1. **Screen Name:** Rate your order
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/rate`
4. **Purpose:** Rate the restaurant's service and the driver after delivery, and review dishes.
5. **Main Layout:** Bottom sheet: restaurant logo + name, 5 large stars 'How was the food and service?'; driver avatar + name, 5 stars 'How was the delivery?' (only when a driver carried it); comment field; 'Submit'; below, a 'Review the dishes' list with per-product star rows.
6. **All UI Components:** Star rating inputs (44px targets) with labels (Bad…Great); textarea 500 chars; Primary 'Submit rating'; product review rows (photo, name, stars, optional comment).
7. **Exact data shown:** order {restaurant, delivery.driverName, items, canRate}.
8. **User Actions:** Submit -> POST /order/{id}/rating; review a dish -> POST /reviews/product/{productId} { rating, comment }.
9. **States:** 409 ALREADY_RATED -> show the saved rating; 409 ORDER_NOT_RATEABLE 'Ratings close 14 days after delivery'; 422 driver stars sent for an order without a driver (hide the row); 409 REVIEW_ALREADY_EXISTS on a dish -> 'Edit my review' (PATCH /reviews/{id}).
10. **Backend Integration:** POST /order/{id}/rating { restaurant: 1-5, driver?: 1-5, comment? } -> { order } (rating filled, canRate=false). Dish reviews: POST /reviews/product/{productId}; edit PATCH /reviews/{id}; remove DELETE /reviews/{id}.
11. **Business Rules:** One rating per order; restaurant's serviceRating and the driver's rating are averaged from these.
12. **Navigation:** From C09 success / C10 / C11 / push.
13. **Responsive behavior:** Web: 480px dialog.
14. **RTL / Arabic:** Stars fill from the right in RTL.
15. **Design notes:** Warm microcopy; stars in Amber, not Paprika.

### Group 06 screens - Customer IV - problems & wallet

#### C13 · Report a problem

1. **Screen Name:** Report a problem
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/report`
4. **Purpose:** Tell the restaurant and support what went wrong with an order.
5. **Main Layout:** Order header chip; 'What went wrong?' category grid (8 tiles with icons); 'Which items?' checklist with quantity steppers (for item categories); description textarea; primary 'Send report'.
6. **All UI Components:** Category tiles: Something missing, Wrong item, Food quality, Late delivery, Damaged, Driver, Payment, Other; item checklist (name, ordered qty, stepper up to it); textarea (5-1000 chars, counter); Primary button.; photo picker (up to 3, PNG/JPEG/WebP, 5 MB each) with thumbnails
7. **Exact data shown:** order {orderNumber, items[{productId, name(Ar), quantity}], canReport}.
8. **User Actions:** Send -> POST /issues -> C15 (the new conversation).
9. **States:** 409 ORDER_NOT_REPORTABLE 'Problems can be reported for 7 days after delivery or cancellation'; 409 ISSUE_EXISTS -> open the existing report (GET /issues?orderId=); 422 per field.
10. **Backend Integration:** POST /issues { orderId, category, description, items?: [{ productId, quantity }] } -> 201 { issue }. With photos: multipart/form-data, fields as above plus photos[] (items as a JSON string).
11. **Business Rules:** One report per order; everything afterwards goes into its conversation.
12. **Navigation:** From C11 / C10 / C09 (delivered); -> C15.
13. **Responsive behavior:** Web: 640px form.
14. **RTL / Arabic:** Tiles grid mirrors.
15. **Design notes:** Empathetic copy: 'Sorry about that - tell us what happened'.

#### C14 · Help & my reports

1. **Screen Name:** Help & my reports
2. **Audience / Role:** Customer
3. **Route:** `/help`
4. **Purpose:** List the customer's reports and their state; entry point to help.
5. **Main Layout:** Header 'Help'; card 'Something wrong with a recent order?' linking to recent reportable orders; list of reports with status pills; FAQ links.
6. **All UI Components:** Report rows (order number, category, status pill open/in_review/resolved/rejected, last activity time, resolution summary 'Credited 45 EGP to your wallet'); filter chips by status.
7. **Exact data shown:** issues[{_id, orderNumber, category, status, resolution {type, amount, refundStatus}, rejection, lastMessageAt}], pagination.
8. **User Actions:** Open -> C15; report for a recent order -> C13.
9. **States:** Empty 'No reports - we hope it stays that way'; loading.
10. **Backend Integration:** GET /issues?status=&page= (a customer sees only their own).
11. **Business Rules:** A customer never sees which party paid for a resolution.
12. **Navigation:** From Account (C22) and order screens.
13. **Responsive behavior:** Web: list + conversation side by side.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Status pills carry the state; keep rows light.

#### C15 · Report conversation

1. **Screen Name:** Report conversation
2. **Audience / Role:** Customer (the restaurant and support reply from their dashboards)
3. **Route:** `/help/{issueId}`
4. **Purpose:** Talk to the restaurant and support about a report and see how it was settled.
5. **Main Layout:** Header with order number and status pill; pinned summary card (category, items, description); chat thread (customer bubbles one side, restaurant/support the other with a role label); resolution card when resolved; composer at the bottom.
6. **All UI Components:** Summary card; message bubbles (author role label 'Restaurant' / 'Support', time); system cards: 'Resolved - 45 EGP added to your wallet', 'Refund of 50 EGP to your card: pending/succeeded/failed', 'Closed - <note>'; composer (1000 chars) with send.; attach-photo button in the composer (up to 3 per message); photo grid in bubbles; full-screen viewer
7. **Exact data shown:** issue {orderNumber, category, items, description, status, resolution {type, amount, note, refundStatus}, rejection {note}}; messages[{authorRole, mine, body, at}].
8. **User Actions:** Send -> POST /issues/{id}/messages; open the order -> C11; open wallet -> C16.
9. **States:** Closed issue: composer replaced with 'This report is closed'; 409 ISSUE_CLOSED / THREAD_FULL toast; new replies arrive via notification.created (type issue.reply) -> refetch.
10. **Backend Integration:** GET /issues/{id} -> { issue, messages }; POST /issues/{id}/messages { body } -> 201 { issue, posted }. Photos: POST /issues/{id}/messages multipart (body optional when photos are attached).
11. **Business Rules:** Up to 100 messages; the first answer from the restaurant or support moves it to 'in review'.
12. **Navigation:** From C14 / C11 / push.
13. **Responsive behavior:** Web: 720px conversation.
14. **RTL / Arabic:** Own bubbles on the left in RTL (mirrored).
15. **Design notes:** Support bubbles Surface-2, own bubbles Paprika tint.

#### C16 · Wallet

1. **Screen Name:** Wallet
2. **Audience / Role:** Customer
3. **Route:** `/wallet (tab Wallet)`
4. **Purpose:** See wallet credit and loyalty points, redeem points, and invite friends.
5. **Main Layout:** Balance card (big amount, currency); points card with value ('340 points · worth 34 EGP') and 'Redeem'; invite card with the code and share button; recent activity list (last 5) with 'See all' -> C17.
6. **All UI Components:** Balance hero (Display, tabular); points card with progress to minRedeem; Primary-outline 'Redeem points'; invite card (code in a dashed box, copy + share); activity rows (icon per type, label, amount +/-, date).
7. **Exact data shown:** wallet {currency, balance, points, pointsWorth, referralCode, loyalty {enabled, pointsPerUnit, pointValue, minRedeem}, referral {enabled, referrerReward, refereeReward}}; latest entries.
8. **User Actions:** Redeem (sheet with points slider/input) -> POST /wallet/points/redeem; share invite (system share: 'Use my code K7QX2MA on [Brand] - you get 30 EGP'); See all -> C17; Invite details -> C18.
9. **States:** Loyalty off: points card hidden; referral off: invite card hidden; redeem errors BELOW_MINIMUM_REDEEM 'Redeem at least 100 points', INSUFFICIENT_POINTS, LOYALTY_DISABLED; zero balance empty copy 'Credit from refunds and rewards shows up here'.
10. **Backend Integration:** GET /wallet; GET /wallet/entries?limit=5; POST /wallet/points/redeem { points } -> { points, credited, balance: { money, points } }.
11. **Business Rules:** Wallet money pays for orders at checkout (toggle 'Use wallet balance'). Points are earned on delivered orders: pointsPerUnit per unit of item sales after discounts. Balance can never go negative.
12. **Navigation:** Tab; -> C17, C18.
13. **Responsive behavior:** Web: cards in a 2-column grid.
14. **RTL / Arabic:** Amount signs keep '+45' / '−20' LTR.
15. **Design notes:** Money hero in Ink, not Paprika; the invite card is the one colourful moment (Paprika tint).

### Group 07 screens - Customer V - points, invitations, addresses, favourites

#### C17 · Wallet & points history

1. **Screen Name:** Wallet & points history
2. **Audience / Role:** Customer
3. **Route:** `/wallet/history`
4. **Purpose:** Every wallet and points movement, filterable.
5. **Main Layout:** Segmented 'Money · Points'; grouped-by-day list; infinite scroll.
6. **All UI Components:** Entry rows: icon + label by type (Paid for order #AB4A1B, Refund for cancelled order, Credit from support, Invitation reward, Points earned, Points redeemed, Adjustment by support, Forfeited), order link, amount (+ Mint / − Ink), time.
7. **Exact data shown:** entries[{asset, type, amount, orderId, note, at}], pagination.
8. **User Actions:** Filter asset; tap an order-linked row -> C11.
9. **States:** Empty per tab; loading skeleton rows.
10. **Backend Integration:** GET /wallet/entries?asset=money|points&page=&limit=.
11. **Business Rules:** Types: order_payment, order_refund, issue_credit, referral, points_earned, points_redeemed, admin_adjustment, forfeit.
12. **Navigation:** From C16.
13. **Responsive behavior:** Web: table with Date, Description, Order, Amount.
14. **RTL / Arabic:** Mirrored; amounts LTR.
15. **Design notes:** Tabular numerals, right-aligned amounts (left in RTL).

#### C18 · Invite friends

1. **Screen Name:** Invite friends
2. **Audience / Role:** Customer
3. **Route:** `/wallet/invite`
4. **Purpose:** Explain the referral programme and share the invitation code.
5. **Main Layout:** Illustration; headline with the reward ('Give 30 EGP, get 50 EGP'); 3-step explainer (Share your code · Friend orders · You both get credit); code box with Copy; share buttons (WhatsApp, SMS, more); terms.
6. **All UI Components:** Numbered steps (a real sequence); code box; Primary 'Share invite'; secondary 'Copy code'; terms caption.
7. **Exact data shown:** wallet.referralCode; referral {enabled, referrerReward, refereeReward}; currency.
8. **User Actions:** Copy; share with deep link https://<site>/invite/{code} (opens A03 with the code prefilled).
9. **States:** Programme off: 'Invitations are paused right now'; copied toast.
10. **Backend Integration:** GET /wallet (referralCode is created on first call).
11. **Business Rules:** Both get credit once the friend's first order is delivered; the inviter is paid for up to 50 friends.
12. **Navigation:** From C16.
13. **Responsive behavior:** Web: centred 560px.
14. **RTL / Arabic:** Steps read right-to-left.
15. **Design notes:** Friendly, celebratory but restrained.

#### C19 · Addresses

1. **Screen Name:** Addresses
2. **Audience / Role:** Customer
3. **Route:** `/account/addresses (+ /new, /{id}/edit)`
4. **Purpose:** Manage saved delivery addresses; add one with a map pin.
5. **Main Layout:** List of address cards with 'Default' tag and 'Not deliverable' warning; 'Add address' button. Editor: map with a draggable pin at the top, then label chips (Home/Work/Other), street (line1), building, floor, apartment, area, city, zone (select), phone, delivery notes, 'Set as default' switch, Save.
6. **All UI Components:** Address cards (label icon, line1, area/city, zone name, phone); overflow menu (Edit, Make default, Delete); map pin; inputs; zone select (GET /delivery/zones?city=); switch; Primary 'Save address'.; map pin picker - the zone is found from the pin (GET /delivery/zones/locate) and the zone select becomes optional
7. **Exact data shown:** addresses[{_id, label, line1, building, floor, apartment, area, city, zoneId, zone {name, isActive}, phone, notes, location, isDefault, isDeliverable}]; zones[{_id, name, nameAr, city, fee, minimumOrder}].
8. **User Actions:** Add -> POST /addresses; edit -> PATCH /addresses/{id}; delete (confirm) -> DELETE; make default -> PUT /addresses/{id}/default.
9. **States:** Empty 'Add your first address'; 409 ADDRESS_LIMIT_REACHED (10); address whose zone was switched off: isDeliverable=false -> Amber 'We no longer deliver here'.; OUTSIDE_ZONE 'This pin is outside Zamalek'; ZONE_NOT_AVAILABLE 'We don't deliver here yet'
10. **Backend Integration:** GET/POST /addresses; GET/PATCH/DELETE /addresses/{id}; PUT /addresses/{id}/default; GET /delivery/zones?city=.
11. **Business Rules:** Max 10 addresses; the zone decides which restaurants deliver and the fee.
12. **Navigation:** From Account, Home address sheet, Checkout.
13. **Responsive behavior:** Web: list left, editor right.
14. **RTL / Arabic:** Form mirrors; map does not.
15. **Design notes:** Map pin in Paprika.

#### C20 · Favourites

1. **Screen Name:** Favourites
2. **Audience / Role:** Customer
3. **Route:** `/account/favorites`
4. **Purpose:** Saved restaurants and dishes for quick access.
5. **Main Layout:** Segmented 'Restaurants · Dishes'; card grid/list.
6. **All UI Components:** Restaurant cards (cover, logo, name, cuisines, rating - favourites carry no open/closed state or branch count); dish rows (photo, name, price, Sold out); heart toggle to remove (undo toast).
7. **Exact data shown:** restaurants[], products[] from GET /favorites?kind=.
8. **User Actions:** Open; unheart -> DELETE /favorites/{kind}/{id} with undo (PUT again).
9. **States:** Empty per tab with a heart illustration; 409 FAVORITES_LIMIT_REACHED (200) on add elsewhere.
10. **Backend Integration:** GET /favorites?kind=restaurant|product; PUT/DELETE /favorites/{kind}/{id}.
11. **Business Rules:** Unlisted restaurants drop out automatically.
12. **Navigation:** From Account.
13. **Responsive behavior:** Web: 3-column grid.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Hearts filled Paprika.

### Group 08 screens - Customer VI - notifications, account, security, deletion

#### C21 · Notifications

1. **Screen Name:** Notifications
2. **Audience / Role:** Customer, driver, vendor, admin
3. **Route:** `/notifications`
4. **Purpose:** The in-app feed of everything that happened (orders, deliveries, wallet, complaints).
5. **Main Layout:** App bar with 'Mark all read'; 'Unread only' switch; list grouped Today / Earlier.
6. **All UI Components:** Rows with a type icon (order, delivery, wallet, complaint), title, body (2 lines), time, unread dot; swipe to mark read.
7. **Exact data shown:** notifications[{_id, type, title, body, data {orderId, orderNumber, status, issueId, amount}, isRead, createdAt}], unreadCount.
8. **User Actions:** Tap -> deep link by type/data (order -> C09/C11, issue -> C15, wallet -> C16); mark one read (PATCH /notifications/{id}/read); mark all (POST /notifications/read-all); push opt-in on this device -> POST /notifications/devices { token, platform: android|ios|web } (the back office registers the browser's FCM token with platform web); opt-out -> DELETE /notifications/devices { token }.
9. **States:** Empty 'You're all caught up'; new item arrives live via notification.created (prepend + badge +1).
10. **Backend Integration:** GET /notifications?page=&unreadOnly=; GET /notifications/unread-count; PATCH /notifications/{id}/read; POST /notifications/read-all; socket notification.created.
11. **Business Rules:** Text arrives already written in the user's language.
12. **Navigation:** From the bell on every shell.
13. **Responsive behavior:** Web: dropdown panel (400px) from the bell plus a full page.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Unread rows Surface-2 background.

#### C22 · Account & profile

1. **Screen Name:** Account & profile
2. **Audience / Role:** Customer
3. **Route:** `/account (tab Account)`
4. **Purpose:** Profile, language, phone verification and links to everything personal.
5. **Main Layout:** Profile header (initial avatar, name, email); editable profile rows; settings list: Language, Addresses, Favourites, Help & reports, Sign-in & security, Notifications (push on/off for this device), Delete account; Sign out.
6. **All UI Components:** Avatar; rows with chevrons; phone row with 'Verified' Mint tag or 'Verify' link; language picker sheet; edit sheet for name/phone/address; Destructive text 'Sign out'.; email row with 'Change' (-> C29); 'Order updates by SMS' switch
7. **Exact data shown:** user {userName, email, phone, address, language, phoneVerified, hasPassword, linkedAccounts}.
8. **User Actions:** Edit profile -> PATCH /auth/me; change language -> PATCH /auth/me { language } (UI switches immediately); Verify -> A07; Sign out -> POST /auth/logout (it also unregisters this device's push token).
9. **States:** Saving; 422 userName rules; changing the phone shows 'You will need to verify the new number'.
10. **Backend Integration:** GET /auth/me; PATCH /auth/me { userName?, phone?, address?, language? }; POST /auth/logout. PATCH /auth/me { smsNotifications } switches order texts; POST /auth/email/change via C29.
11. **Business Rules:** Email cannot be changed here. A new phone is unverified until A07. Email changes go through C29 (code to the new address).
12. **Navigation:** Tab; -> C19, C20, C14, C23, C24, A07.
13. **Responsive behavior:** Web: settings page with left sub-nav.
14. **RTL / Arabic:** Chevrons mirror.
15. **Design notes:** Plain list, generous row height.

#### C23 · Sign-in & security

1. **Screen Name:** Sign-in & security
2. **Audience / Role:** Any signed-in user
3. **Route:** `/account/security`
4. **Purpose:** Password, linked Google/Apple profiles and signing out of other devices.
5. **Main Layout:** Section 'Password' (Change password / Set a password when hasPassword=false); section 'Linked accounts' with Google and Apple rows (Linked · Unlink / Link); section 'Devices' with 'Sign out of all devices'.
6. **All UI Components:** Rows; change-password sheet (current password - hidden when hasPassword=false, new, confirm, checklist); provider rows with brand marks; Secondary 'Sign out everywhere' with confirm dialog.
7. **Exact data shown:** user {hasPassword, linkedAccounts[]}; providers switched on (GET /auth/social/providers).
8. **User Actions:** Change/set password -> POST /auth/change-password; link -> native SDK -> POST /auth/social/{provider}/link { idToken }; unlink -> DELETE /auth/social/{provider}; sign out everywhere -> POST /auth/logout-all.
9. **States:** 400 INVALID_CURRENT_PASSWORD; 409 LAST_SIGN_IN_METHOD 'Set a password first - this is the only way you can sign in'; 409 SOCIAL_ACCOUNT_IN_USE / SOCIAL_ALREADY_LINKED; success toasts; changing the password signs other devices out (session.ended on them).
10. **Backend Integration:** POST /auth/change-password { currentPassword?, password, confirmPassword }; POST /auth/social/{provider}/link; DELETE /auth/social/{provider}; POST /auth/logout-all.
11. **Business Rules:** An account made by Google/Apple sets its first password without a current one.
12. **Navigation:** From C22 (and the back-office account menu).
13. **Responsive behavior:** Web: settings sub-page.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Provider rows use official marks at 20px.

#### C24 · Delete account

1. **Screen Name:** Delete account
2. **Audience / Role:** Any signed-in user
3. **Route:** `/account/delete`
4. **Purpose:** In-app account deletion (store requirement).
5. **Main Layout:** Warning illustration; what is deleted vs kept (anonymised orders); wallet balance and points that will be forfeited; confirmation input (password, or typing DELETE for accounts without a password); Destructive button.
6. **All UI Components:** Bullet list; forfeiture callout (Amber) 'You will lose 150 EGP and 340 points'; password input or 'Type DELETE' input; Destructive 'Delete my account'; Secondary 'Keep my account'.
7. **Exact data shown:** user {hasPassword}; wallet {balance, points}.
8. **User Actions:** Delete -> DELETE /auth/me { password } or { confirmation: 'DELETE' } -> sign out locally -> A01 with a goodbye toast.
9. **States:** 400 INVALID_CURRENT_PASSWORD; 409 ACTIVE_ORDERS 'Wait until your order is delivered'; ACTIVE_DELIVERIES / BALANCE_OUTSTANDING / OWNS_RESTAURANTS (other roles) with the server message.
10. **Backend Integration:** DELETE /auth/me { password? , confirmation? }; GET /wallet for the forfeiture callout.
11. **Business Rules:** Irreversible; open complaints are closed; past orders stay anonymised for the restaurants' books.
12. **Navigation:** From C22.
13. **Responsive behavior:** Web: 560px card.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** No guilt-tripping; clear and final.

### Group 09 screens - Driver app

#### D01 · Shift & deliveries

1. **Screen Name:** Shift & deliveries
2. **Audience / Role:** Driver
3. **Route:** `/driver (tab Deliveries)`
4. **Purpose:** Go on or off shift, share location, and see the deliveries assigned to me.
5. **Main Layout:** Top: shift switch card (On shift since 09:00 · sharing location); map with pins of current pickups/drop-offs; bottom sheet list of active deliveries (ordered by status: to pick up, on the way).
6. **All UI Components:** Large shift switch; location-sharing indicator; vehicle chip; delivery cards (order number, restaurant - branch, pickup area → drop-off area, status pill, 'Collect 326 EGP' cash tag or 'Paid' tag, 'Your pay 26.20 EGP', scheduled tag); empty map state.
7. **Exact data shown:** driver {onShift, isActive, vehicle, lastLocation, activeDeliveries, rating}; orders (scope active) with branch.address, deliveryAddress.area, cashToCollect, driverPay.amount, orderStatus.
8. **User Actions:** Toggle shift -> PATCH /driver/me { onShift }; while on shift send position every 5-10 s (PUT /driver/me/location or socket emit driver:location); open a delivery -> D02.
9. **States:** Off shift: map dimmed, list hidden, 'Go on shift to receive deliveries'; deactivated by admin (code DRIVER_INACTIVE - 403 on the deliveries list, 409 on shift/location updates): Crimson banner 'Your account is paused - contact support'; location permission denied: Amber banner; new delivery assigned: push + sheet bounce + sound (notification type delivery.assigned); delivery reassigned/handed over: card removed with a toast.
10. **Backend Integration:** GET /driver/me; PATCH /driver/me { onShift, vehicle? }; PUT /driver/me/location { lat, lng, heading?, speed?, accuracy? } -> { sharedWithOrders }; GET /order/driver?scope=active; socket order.updated (driver_assigned / driver_unassigned) and notification.created.
11. **Business Rules:** Only on-shift, active drivers with a fresh position (last 5 min) get automatic dispatch. Location is shared with customers only for orders out for delivery.
12. **Navigation:** Tabs: Deliveries / Earnings (D03) / Profile (D04).
13. **Responsive behavior:** Phone only (tablet: same with wider sheet).
14. **RTL / Arabic:** Sheet and chips mirror; map not.
15. **Design notes:** High contrast for outdoor use; 56px buttons; Mint = on shift.

#### D02 · Delivery details

1. **Screen Name:** Delivery details
2. **Audience / Role:** Driver
3. **Route:** `/driver/deliveries/{id}`
4. **Purpose:** Everything needed to pick up and hand over one delivery.
5. **Main Layout:** Map with route pickup → drop-off; step header ('Pick up at Nile Burger House - Zamalek' then 'Deliver to Amina'); pickup card (branch phone, address, 'Navigate'); drop-off card (customer name, phone, full address with building/floor/apartment, notes); items checklist; money card; primary action at the bottom; 'Decline' link while not picked up.
6. **All UI Components:** Step header; address cards with call and navigate buttons; items list (qty × name, options); money card: 'Collect in cash: 326 EGP' (large, Amber) or 'Paid online - collect nothing' (Mint) + tip line; 'Your pay for this delivery: 26.20 EGP (20 + 2 × 3.1 km)'; Primary 'Picked up' → then 'Delivered'; Tertiary 'Decline delivery' (reason sheet).; 'Chat' button with unread badge (-> D05); split orders show 'Collect 75 EGP in cash (rest paid by card)'
7. **Exact data shown:** order {orderNumber, branch {name, address, phone}, customer {userName, phone}, deliveryAddress {line1, building, floor, apartment, area, city, notes, location}, items, cashToCollect, tip, paymentMethod, paymentStatus, driverPay {amount, base, perKm, distanceKm}, orderStatus, scheduledFor}.
8. **User Actions:** Picked up -> PATCH /order/driver/{id}/status { status: 'out_for_delivery' }; Delivered (confirm dialog showing the cash amount) -> { status: 'delivered' }; Decline -> POST /order/driver/{id}/decline { reason }; call; navigate (open maps app).
9. **States:** Not accepted yet (pending): 'Waiting for the restaurant to accept' with 'Picked up' disabled; Preparing or Ready: 'Picked up' enabled (drive the buttons from order.nextStatuses); ready: Mint 'Ready at the counter' tag; 409 INVALID_TRANSITION / CONCURRENT_MODIFICATION toast + refresh; 409 DRIVER_LOCKED on decline after pickup; order taken off me (404 ORDER_NOT_FOUND) -> back with toast 'This delivery was reassigned'.
10. **Backend Integration:** GET /order/driver/{id}; PATCH /order/driver/{id}/status; POST /order/driver/{id}/decline { reason? }.
11. **Business Rules:** After a decline, automatic dispatch (when the platform has it on) offers it to the next nearest driver - never back to me; otherwise the restaurant reassigns it. Pay is booked only when I actually carried the order.
12. **Navigation:** From D01 / push; back to D01 after delivered.
13. **Responsive behavior:** Phone.
14. **RTL / Arabic:** Cards mirror; phone numbers LTR.
15. **Design notes:** Cash amount is the loudest element when there is cash.

#### D03 · Earnings & cash

1. **Screen Name:** Earnings & cash
2. **Audience / Role:** Driver
3. **Route:** `/driver/earnings (tab Earnings)`
4. **Purpose:** What I owe the platform (cash collected) and what it owes me (tips, delivery pay), with the statement.
5. **Main Layout:** Balance hero: 'You owe 860 EGP' (receivable, Amber) or 'We owe you 140 EGP' (payable, Mint) or 'Settled'; four totals tiles (Cash collected, Tips, Delivery pay, Handed in/Paid out) for the chosen range; date range chips (Today, This week, This month, Custom); statement list.
6. **All UI Components:** Balance card with status pill; tiles; range chips; entry rows (type icon, 'Cash collected · #AB3A01', amount signed, time; types: cash_collected, tip, delivery_pay, adjustment, collection, payout; reference for collections/payouts).; tips after delivery appear as their own 'Tip after delivery' entries
7. **Exact data shown:** { balance, status: payable|receivable|settled, totals {cashCollected, tips, deliveryPay, adjustments, payouts, collections, net, entries}, entries[{type, amount, orderNumber, reference, note, at}], pagination, currency }.
8. **User Actions:** Change range (from/to); open an order-linked entry (read-only detail).
9. **States:** Loading; empty range; 400 INVALID_RANGE.
10. **Backend Integration:** GET /finance/drivers/me?from=&to=&page=&limit=.
11. **Business Rules:** Positive balance = the platform owes the driver; negative = the driver owes the platform (cash they kept). Admins record hand-ins and payouts.
12. **Navigation:** Tab.
13. **Responsive behavior:** Phone.
14. **RTL / Arabic:** Mirrored; signed amounts LTR.
15. **Design notes:** Plain-language labels: 'You owe' / 'We owe you'.

#### D04 · Driver profile & history

1. **Screen Name:** Driver profile & history
2. **Audience / Role:** Driver
3. **Route:** `/driver/profile (tab Profile)`
4. **Purpose:** My rating, vehicle, past deliveries and account settings.
5. **Main Layout:** Header (initial avatar, name, rating 4.8 (214)); vehicle picker; 'Past deliveries' list; settings rows (Language, Notifications, Sign-in & security, Delete account, Sign out).
6. **All UI Components:** Rating stars; vehicle segmented control (motorcycle, bicycle, car, on foot); past delivery rows (order number, restaurant, delivered time, cash/paid tag, pay); rows.
7. **Exact data shown:** driver {userName, rating {average, count}, vehicle}; orders scope=past.
8. **User Actions:** Change vehicle -> PATCH /driver/me { vehicle }; open a past delivery (read-only D02); settings -> C21/C23/C24 equivalents.
9. **States:** Empty history; deletion refused with ACTIVE_DELIVERIES / BALANCE_OUTSTANDING until the balance is 0.
10. **Backend Integration:** GET /driver/me; PATCH /driver/me; GET /order/driver?scope=past&page=.
11. **Business Rules:** A driver's balance must be settled to 0 (cash handed in, pay paid out) before the account can be deleted.
12. **Navigation:** Tab.
13. **Responsive behavior:** Phone.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Rating in Amber stars.

### Group 10 screens - Restaurant back office I - operations

#### V01 · Vendor dashboard

1. **Screen Name:** Vendor dashboard
2. **Audience / Role:** Vendor (restaurant owner)
3. **Route:** `/vendor`
4. **Purpose:** Today's picture of the business: orders, revenue, earnings, cancellations, live queue counts.
5. **Main Layout:** Filter row (date range, branch); KPI cards row (Orders, Revenue, Your earnings after commission, Average order, Cancellation rate); line chart revenue by day; donut payment method; bar fulfillment delivery vs pickup; top products table; live counters strip (Pending, Preparing, Ready, On the way) linking to the queue.
6. **All UI Components:** KPI cards with delta vs previous period; charts with faint grid and emphasised last point; table; branch select; live counter chips.
7. **Exact data shown:** summary {orders, byStatus, revenue, itemSales, deliveryFees, tips, discounts, commission, vendorEarnings, averageOrderValue, cancellationRate, byPaymentMethod, byFulfillment}; series[{period, orders, revenue, cancelled}]; top products [{name, quantity, revenue, orders}]; range {currency, timezone}.
8. **User Actions:** Change range / branch; click a counter -> V02 filtered.
9. **States:** Loading skeletons; no data yet 'Your first orders will show here'.
10. **Backend Integration:** GET /reports/dashboard?from=&to=&branchId=; GET /reports/sales?groupBy=day|week|month; GET /reports/top-products?limit=10.
11. **Business Rules:** A vendor sees only its own restaurants' numbers. Staff (invited by the owner, V13) see the restaurants they work for with access 'staff' and no money figures.
12. **Navigation:** Sidebar.
13. **Responsive behavior:** ≥1024 grid 12 cols; tablet stacks to 2 columns.
14. **RTL / Arabic:** Charts' time axis runs right-to-left.
15. **Design notes:** Data-dense but calm; Paprika only for the live counters.

#### V02 · Live order queue

1. **Screen Name:** Live order queue
2. **Audience / Role:** Vendor (admins use the same screen for all restaurants)
3. **Route:** `/vendor/orders`
4. **Purpose:** Run the kitchen: accept, prepare, hand to drivers, complete - in real time.
5. **Main Layout:** Kanban board with 4 columns: New (pending) · Preparing (processing) · Ready · Out for delivery; filter bar (branch, delivery/pickup, scheduled, search by order number); order cards; a sound + highlight on new orders; right drawer for details (V03).
6. **All UI Components:** Column headers with counts; order cards (number, time since placed (from placedAt, turning Amber after 5 minutes), items summary, total, payment tag 'Cash 326' / 'Paid', 'Pickup' tag, 'Scheduled 19:30' tag, driver chip or 'No driver'); quick actions on cards: Accept / Reject, Mark ready, Assign driver, Find driver; toggle 'Pause new orders' for the branch.
7. **Exact data shown:** orders (GET /order/manage?status=...) with nextStatuses, delivery {driverName}, cashToCollect, scheduledFor, placedAt; drivers on shift (GET /driver?onShift=true).
8. **User Actions:** Accept -> PATCH /order/manage/{id}/status { status: 'processing' }; Reject -> { status: 'cancelled', reason } (reason required); Ready -> { status: 'ready' }; Delivered (pickup collected / own rider) -> { status: 'delivered' }; Assign -> PUT /order/manage/{id}/driver { driverId }; Find nearest -> POST /order/manage/{id}/dispatch; Remove driver -> DELETE /order/manage/{id}/driver; Pause -> PATCH /restaurants/branches/{branchId} { isAcceptingOrders: false }.
9. **States:** Realtime: new card animates into New (order.updated event 'placed'); 409 INVALID_TRANSITION / CONCURRENT_MODIFICATION -> refresh card; 409 NO_DRIVER_AVAILABLE with reason; DRIVER_OFF_SHIFT / DRIVER_INACTIVE; unaccepted orders are auto-cancelled by the platform after its acceptance timeout (vendors do not see the exact deadline - show the time waiting).
10. **Backend Integration:** GET /order/manage?status=&branchId=&fulfillment=&scheduled=&number=; PATCH /order/manage/{id}/status; PUT/DELETE /order/manage/{id}/driver; POST /order/manage/{id}/dispatch; GET /driver?onShift=true; socket order.updated + driver.location.
11. **Business Rules:** Moves allowed are exactly order.nextStatuses. A delivery can leave only with a driver; marking a delivery 'delivered' before a driver picked it up means the restaurant delivered it itself (cash booked to the restaurant). Staff run this screen too; they do not see the commission split (earnings). The card shows 'Changed by the customer' when a pending order was edited (event changed).
12. **Navigation:** Card -> V03 drawer.
13. **Responsive behavior:** Tablet: columns scroll horizontally; mobile web: tabbed columns.
14. **RTL / Arabic:** Columns flow right-to-left (New on the right).
15. **Design notes:** Cards compact; timers in tabular numerals; New column tinted Amber.

#### V03 · Order detail (management)

1. **Screen Name:** Order detail (management)
2. **Audience / Role:** Vendor, admin
3. **Route:** `/vendor/orders/{id}`
4. **Purpose:** Everything about one order and every allowed action.
5. **Main Layout:** Drawer: header (number, status pill, placed time, scheduled tag); action bar with the allowed next statuses; customer block (name, phone, address with map thumbnail, notes); items with options and notes; money block (items, discount, delivery, tip, total, wallet part, amount due, cash to collect; your earnings: commission rate, commission, vendorEarnings); driver block (assigned driver, assigned time, live position mini-map from the tracking endpoint, reassign/remove, 'Find driver now'); timeline; rating (if rated); link to the complaint if any.
6. **All UI Components:** Pills; buttons per nextStatuses; cancel dialog with required reason; driver picker (on-shift drivers with vehicle, rating and current load activeDeliveries; vendors do not see drivers' positions); mini-map; timeline list; rating stars + comment.; customer-driver chat panel (read-only); complaint photos; payment split
7. **Exact data shown:** ManagedOrderResponse: customer {userName, phone}, nextStatuses, earnings {commissionRate, commission, vendorEarnings, restaurantFundedDiscount}, delivery, timeline, rating, refund, walletApplied, amountDue, cashToCollect; tracking for the mini-map.
8. **User Actions:** Status moves; assign/remove/dispatch driver; call customer; open complaint (V09).
9. **States:** Loading; 404; refund failed (admin): 'Retry refund' -> POST /order/manage/{id}/refund.
10. **Backend Integration:** GET /order/manage/{id}; GET /order/manage/{id}/tracking; PATCH status; PUT/DELETE driver; POST dispatch; POST refund (admin only). GET /chat/orders/{orderId} (read-only for the restaurant).
11. **Business Rules:** Vendors never see the driver's pay; drivers never see the commission split.
12. **Navigation:** From V02 / V09 / search.
13. **Responsive behavior:** Full page on tablet.
14. **RTL / Arabic:** Drawer opens from the left in RTL.
15. **Design notes:** Money block as a mini receipt.

#### V04 · Menu manager

1. **Screen Name:** Menu manager
2. **Audience / Role:** Vendor (admin sees all)
3. **Route:** `/vendor/menu`
4. **Purpose:** Every dish on the branch's menu: availability, stock, price, section.
5. **Main Layout:** Branch selector; filter row (category, available on/off and branch filter on the server; name search and section filter on the loaded page); table with inline toggles; 'Add dish' primary.
6. **All UI Components:** Table columns: photo, name (+ Arabic name under it), section, category, price, stock (inline editable, Amber when ≤5, Crimson 0), available switch, rating, updated; row menu (Edit, Delete).
7. **Exact data shown:** products (GET /products/manage?branchId=&category=&available=&page=) with sectionId, category, quantity, available, rating; sections (GET /restaurants/manage/{id}/sections).
8. **User Actions:** Toggle available / edit stock or price inline -> PATCH /products/{id} (JSON); Edit -> V05; Delete (confirm) -> DELETE /products/{id}; Add -> V05.
9. **States:** Empty 'Add your first dish'; saving inline shows a tiny spinner then a Mint tick; 404 PRODUCT_NOT_FOUND.
10. **Backend Integration:** GET /products/manage; PATCH /products/{id}; DELETE /products/{id}; GET /restaurants/manage/{id}/sections; GET /categories.
11. **Business Rules:** A dish belongs to one branch. Sold out = quantity 0 (still shown to customers).
12. **Navigation:** -> V05, V06.
13. **Responsive behavior:** Tablet: card list instead of table.
14. **RTL / Arabic:** Table columns mirror.
15. **Design notes:** Dense table, 56px rows, photo 40px.

### Group 11 screens - Restaurant back office II - menu & store

#### V05 · Dish editor

1. **Screen Name:** Dish editor
2. **Audience / Role:** Vendor, admin
3. **Route:** `/vendor/menu/new and /vendor/menu/{id}`
4. **Purpose:** Create or edit a dish with Arabic text, photo, section, category and option groups.
5. **Main Layout:** Two columns: left form (name, name in Arabic, description, description in Arabic, price, stock, category select, menu section select, available switch), right: photo uploader with 4:3 preview and a live customer preview card; below, the option groups builder.
6. **All UI Components:** Inputs (Arabic ones with dir=rtl); image dropzone (png/jpg/webp ≤5 MB); selects; option group builder: group cards (name, Arabic name, required switch/min, max select) with option rows (name, Arabic name, +price, available) and drag handles; Save / Cancel.
7. **Exact data shown:** product (edit); categories; sections (restaurant's).
8. **User Actions:** Save new -> POST /products/addProduct (multipart: productImage + fields, optionGroups as JSON string, sectionId); save edit -> PATCH /products/{id} (multipart when the photo changes); send the existing _id of groups/options to keep carts valid.
9. **States:** Validation inline; 400 IMAGE_REQUIRED (new); 413 FILE_TOO_LARGE; 415 UNSUPPORTED_MEDIA_TYPE; 404 CATEGORY_NOT_FOUND / SECTION_NOT_FOUND; upload progress bar.
10. **Backend Integration:** POST /products/addProduct; PATCH /products/{id}; GET /products/{id}; GET /categories; GET /restaurants/manage/{restaurantId}/sections.
11. **Business Rules:** Up to 10 option groups; minSelect ≥1 makes a group required; maxSelect 1 = single choice. Sending optionGroups replaces the whole list. sectionId empty/null removes the dish from its section.
12. **Navigation:** From V04.
13. **Responsive behavior:** Tablet: single column.
14. **RTL / Arabic:** Arabic inputs right-aligned; form mirrors.
15. **Design notes:** Live preview uses the real customer product row.

#### V06 · Menu sections

1. **Screen Name:** Menu sections
2. **Audience / Role:** Vendor, admin
3. **Route:** `/vendor/menu/sections`
4. **Purpose:** Lay out the restaurant's own menu: create sections, order them, hide seasonal ones.
5. **Main Layout:** Left: draggable list of sections (drag handle, name + Arabic name, product count, hidden tag, visibility switch, menu); right: live menu preview of a branch with the sections in the current order; 'Add section' button.
6. **All UI Components:** Sortable list; inline rename (name, nameAr); visibility switch (isActive); delete with confirm ('4 dishes will move to More'); preview phone frame; Primary 'Add section'.
7. **Exact data shown:** sections [{_id, name, nameAr, sortOrder, isActive}] (manage list includes hidden ones); product counts per sectionId.
8. **User Actions:** Create -> POST /restaurants/{id}/sections { name, nameAr?, sortOrder?, isActive? }; drop after drag -> PUT /restaurants/{id}/sections/order { sectionIds: [all ids in order] }; rename/hide -> PATCH /restaurants/sections/{sectionId}; delete -> DELETE /restaurants/sections/{sectionId} -> { productsMoved }.
9. **States:** Empty 'No sections yet - the menu is grouped by category'; 409 SECTION_EXISTS; 409 TOO_MANY_SECTIONS (50); reorder failure rolls the list back.
10. **Backend Integration:** GET /restaurants/manage/{id}/sections; POST /restaurants/{id}/sections; PUT /restaurants/{id}/sections/order; PATCH/DELETE /restaurants/sections/{sectionId}; GET /restaurants/branches/{branchId}/menu for the preview.
11. **Business Rules:** Sections are shared by all branches of the restaurant. While no dish is placed in a section the customer menu stays grouped by category.
12. **Navigation:** From V04 / sidebar.
13. **Responsive behavior:** Tablet: preview below the list.
14. **RTL / Arabic:** Drag handles on the right in RTL.
15. **Design notes:** Preview is the proof - update it live while dragging.

#### V07 · Restaurant & branches

1. **Screen Name:** Restaurant & branches
2. **Audience / Role:** Vendor (own), admin (any)
3. **Route:** `/vendor/restaurant`
4. **Purpose:** The restaurant's public profile and its branches.
5. **Main Layout:** Profile card (cover and logo uploaders, name, Arabic name, description + Arabic, cuisines multi-select, listed status read-only for vendors); ratings summary; branches table with status and 'Open a branch'.
6. **All UI Components:** Image uploaders; inputs; cuisine multi-select (GET /restaurants/cuisines labels); ratings tiles (dish rating, service rating); branches table (name, area, open now, accepting orders switch, pickup, prep minutes, zones count); new branch dialog.
7. **Exact data shown:** restaurant {name, nameAr, description(Ar), logo, cover, cuisines, isActive, rating, serviceRating}; branches[].
8. **User Actions:** Save profile -> PATCH /restaurants/{id} (multipart logo/cover); open branch -> POST /restaurants/{id}/branches; toggle accepting orders -> PATCH /restaurants/branches/{branchId}; open branch settings -> V08; delete branch -> DELETE (409 BRANCH_HAS_PRODUCTS).
9. **States:** Unlisted restaurant (isActive=false): Amber banner 'Hidden from customers - contact the platform'.; OWNER_ONLY for staff on profile edits and opening/closing branches
10. **Backend Integration:** GET /restaurants/manage/{id}; PATCH /restaurants/{id}; POST /restaurants/{id}/branches; PATCH/DELETE /restaurants/branches/{branchId}; GET /restaurants/cuisines.
11. **Business Rules:** Only admins list/unlist restaurants and change owners.
12. **Navigation:** -> V08.
13. **Responsive behavior:** Tablet stacks.
14. **RTL / Arabic:** Mirrored; Arabic inputs rtl.
15. **Design notes:** Show a customer-view preview of the restaurant card.

#### V08 · Branch settings

1. **Screen Name:** Branch settings
2. **Audience / Role:** Vendor, admin
3. **Route:** `/vendor/branches/{branchId}`
4. **Purpose:** Hours, delivery zones, pickup, preparation time and the address pin of one branch.
5. **Main Layout:** Tabs: General (name, Arabic name, phone, address + map pin, preparation minutes, offers pickup, accepting orders) · Opening hours (weekly grid) · Delivery zones (checklist of zones with fee/min/ETA).
6. **All UI Components:** Map pin picker; number stepper; switches; weekly hours editor (7 rows, multiple windows per day, overnight windows allowed e.g. 12:00-02:00); zone checklist with each zone's fee and minimum.
7. **Exact data shown:** branch {name(Ar), phone, address {line1, area, city, location}, openingHours[{day, open, close}], isAcceptingOrders, offersPickup, preparationMinutes, servesZones, isOpenNow}; zones (GET /delivery/zones).
8. **User Actions:** Save -> PATCH /restaurants/branches/{branchId}; save hours -> PUT /restaurants/branches/{branchId}/hours { openingHours }.
9. **States:** Validation (max 21 windows, close after open unless overnight); unsaved-changes guard.
10. **Backend Integration:** GET /restaurants/branches/{branchId}; PATCH; PUT hours; GET /delivery/zones.
11. **Business Rules:** The map position feeds driver dispatch distance and driver pay per km.
12. **Navigation:** From V07.
13. **Responsive behavior:** Tablet single column.
14. **RTL / Arabic:** Week starts Saturday in Arabic locale display; grid mirrors.
15. **Design notes:** Hours grid readable at a glance (bars per day).

### Group 12 screens - Restaurant back office III - complaints, money, feedback, reports

#### V09 · Complaints inbox

1. **Screen Name:** Complaints inbox
2. **Audience / Role:** Vendor (own restaurants), admin sees the same plus resolve (M07)
3. **Route:** `/vendor/complaints`
4. **Purpose:** Answer customers' reports about the restaurant's orders.
5. **Main Layout:** Two panes: left list with status tabs (Open · In review · Resolved · Rejected) and category filter; right conversation pane with the order summary, the report, the thread and a reply composer.
6. **All UI Components:** Issue rows (order number, category icon, first line of description, time since, status pill, unread dot); order summary card; message bubbles with role labels; composer; resolution card ('Resolved by support: 45 EGP credited · charged to your restaurant').; photo thumbnails on the report and in messages; attach photos when replying
7. **Exact data shown:** issues (GET /issues?status=&category=&restaurantId=); issue + messages; order (GET /order/manage/{orderId}).
8. **User Actions:** Reply -> POST /issues/{id}/messages; open the order -> V03.
9. **States:** Empty inbox; closed issue: composer disabled; new reports arrive by notification.created (type issue.reported) with a badge on the sidebar item.
10. **Backend Integration:** GET /issues; GET /issues/{id}; POST /issues/{id}/messages; GET /order/manage/{id}.
11. **Business Rules:** Only platform administrators settle money; vendors reply. A charge to the restaurant appears in its finance statement as an adjustment. Staff see complaints but not who paid for a settlement (chargedTo hidden).
12. **Navigation:** Sidebar 'Complaints'; notifications.
13. **Responsive behavior:** Tablet: list then conversation (stacked).
14. **RTL / Arabic:** Panes swap sides.
15. **Design notes:** Response-time focus: show 'Waiting 12 min' on unanswered open issues.

#### V10 · Finance statement

1. **Screen Name:** Finance statement
2. **Audience / Role:** Vendor (own restaurants), admin (any)
3. **Route:** `/vendor/finance`
4. **Purpose:** What the platform owes the restaurant (or the other way round) and every movement behind it.
5. **Main Layout:** Balance hero ('Payable to you 1,240.50 EGP' Mint / 'You owe 310 EGP' Amber / Settled); totals tiles (Earnings, Cash kept, Tips, Adjustments, Payouts received, Cash handed in); range picker; statement table.
6. **All UI Components:** Status pill; tiles; table columns: date, type (earning, cash_collected, tip, adjustment, payout, collection), order number link, reference, note, amount signed; CSV export button.
7. **Exact data shown:** { party, balance, status, totals {earnings, cashCollected, tips, deliveryPay, adjustments, payouts, collections, net, entries}, entries[], pagination, currency }.
8. **User Actions:** Change range; open order; export (client-side CSV of the loaded range).
9. **States:** 400 INVALID_RANGE; empty range.; OWNER_ONLY for staff
10. **Backend Integration:** GET /finance/restaurants (the vendor's balances list); GET /finance/restaurants/{id}?from=&to=&page=&limit=.
11. **Business Rules:** Earning = item sales after the discounts the restaurant funded, less commission. Complaint charges appear as negative adjustments.
12. **Navigation:** Sidebar.
13. **Responsive behavior:** Tablet: tiles 2×3.
14. **RTL / Arabic:** Mirrored; amounts aligned to the start side.
15. **Design notes:** Accounting feel: tabular numbers, hairlines, no colour on amounts except the balance.

#### V11 · Reviews & ratings

1. **Screen Name:** Reviews & ratings
2. **Audience / Role:** Vendor (own), admin (all + moderation in M14)
3. **Route:** `/vendor/reviews`
4. **Purpose:** Dish reviews and order ratings in one place.
5. **Main Layout:** Tabs 'Order ratings · Dish reviews'; summary header (service rating average and count); list.
6. **All UI Components:** Average + count tiles (service, dishes); order rating rows (order number, restaurant stars, driver stars, comment, date); dish review rows (product, stars, comment, customer name, hidden tag).
7. **Exact data shown:** rated orders (GET /order/manage?rated=true) with rating {restaurant, driver, comment, at}; reviews (GET /reviews/manage?productId=&rating=&isHidden=).
8. **User Actions:** Filter by stars; open order -> V03; (admins can hide reviews in M14).
9. **States:** Empty; loading.
10. **Backend Integration:** GET /order/manage?rated=true&page=; GET /reviews/manage; GET /restaurants/manage/{id} for averages.
11. **Business Rules:** Vendors cannot delete or hide reviews.
12. **Navigation:** Sidebar.
13. **Responsive behavior:** Tablet stacks.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Stars Amber; comments in Body.

#### V12 · Reports

1. **Screen Name:** Reports
2. **Audience / Role:** Vendor (own), admin (all + restaurants comparison)
3. **Route:** `/vendor/reports`
4. **Purpose:** Sales over time and best sellers for planning.
5. **Main Layout:** Filters (range, branch, group by day/week/month); revenue & orders combo chart; table of periods; best sellers table with quantity and revenue; admin-only 'Restaurants side by side' tab.
6. **All UI Components:** Combo chart (bars orders, line revenue); period table; top products table; comparison table (admin).
7. **Exact data shown:** series[{period, orders, revenue, cancelled}]; products[{name, quantity, revenue, orders}]; restaurants[{name, orders, revenue, cancelled}] (admin).
8. **User Actions:** Change filters; export CSV.
9. **States:** Empty range; 400 INVALID_RANGE.; OWNER_ONLY for staff
10. **Backend Integration:** GET /reports/sales?from=&to=&branchId=&groupBy=; GET /reports/top-products?limit=; GET /reports/restaurants (admin).
11. **Business Rules:** Times grouped in the platform time zone.
12. **Navigation:** Sidebar.
13. **Responsive behavior:** Tablet: chart full width, tables below.
14. **RTL / Arabic:** Time axis right-to-left.
15. **Design notes:** One accent colour for the revenue line; bars Ink-3.

### Group 13 screens - Admin I - overview & people

#### M01 · Admin dashboard

1. **Screen Name:** Admin dashboard
2. **Audience / Role:** Admin
3. **Route:** `/admin`
4. **Purpose:** Platform health at a glance: orders, money, operations and anything needing attention.
5. **Main Layout:** Attention strip (ordering paused, open complaints, jobs whose last run failed, drivers owing cash); KPI cards (Orders, Revenue, Platform earnings, Platform net after driver pay, Active restaurants, Drivers on shift); revenue chart; status breakdown; top restaurants table.
6. **All UI Components:** Attention chips with counts (Crimson/Amber); KPI cards; charts; table; 'Pause ordering' switch in the header (confirm dialog).
7. **Exact data shown:** reports dashboard {summary, platform {restaurants, …}}; finance summary {delivered {gross, commission, platformEarnings, driverPay, platformNet, walletUsed}, outstanding}; issues open count; jobs [{lastError, failures}]; drivers on shift count.
8. **User Actions:** Toggle ordering -> PATCH /settings { isAcceptingOrders }; click chips -> the relevant screen.
9. **States:** Skeletons; ordering paused: Amber header bar.
10. **Backend Integration:** GET /reports/dashboard; GET /finance/summary; GET /issues?status=open&limit=1 (total); GET /jobs; GET /driver?onShift=true&limit=1 (total); PATCH /settings.
11. **Business Rules:** Admin-only numbers include commission and driver pay.
12. **Navigation:** Sidebar Overview.
13. **Responsive behavior:** 12-col grid; tablet 2 cols.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Attention strip is the only coloured band.

#### M02 · Restaurants directory

1. **Screen Name:** Restaurants directory
2. **Audience / Role:** Admin
3. **Route:** `/admin/restaurants`
4. **Purpose:** Create restaurants, assign owners, list/unlist them, set per-restaurant commission.
5. **Main Layout:** Filters (search, cuisine, listed, owner); table; 'New restaurant' dialog; row click opens the restaurant (reuses V07/V08 with admin powers).
6. **All UI Components:** Table columns: logo, name (+ Arabic), owner (vendor email), cuisines, branches, rating, service rating, listed switch, commission %; dialog: name, Arabic name, description, cuisines, owner picker (vendors only), logo/cover.
7. **Exact data shown:** restaurants (GET /restaurants/manage?q=&cuisine=&isActive=&ownerId=) incl. ownerId, commissionRate, isActive.
8. **User Actions:** Create -> POST /restaurants (multipart); list/unlist or change owner/commission -> PATCH /restaurants/{id}; delete -> DELETE /restaurants/{id}.; hand over -> POST /team/restaurants/{restaurantId}/owner-invitation (see V13); open the team -> V13
9. **States:** 409 RESTAURANT_HAS_BRANCHES / RESTAURANT_HAS_BALANCE on delete (explain and link to Finance); owner must be a vendor account.
10. **Backend Integration:** GET /restaurants/manage; POST /restaurants; PATCH /restaurants/{id}; DELETE /restaurants/{id}; GET /auth/users?role=vendor&q=.
11. **Business Rules:** Commission can be overridden per restaurant; otherwise the platform rate applies at checkout (frozen per order).
12. **Navigation:** Sidebar Catalogue.
13. **Responsive behavior:** Tablet: horizontal scroll table.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Listed switch Mint when on.

#### M03 · Users directory

1. **Screen Name:** Users directory
2. **Audience / Role:** Admin
3. **Route:** `/admin/users`
4. **Purpose:** Find any account, change roles, open wallets, delete accounts.
5. **Main Layout:** Filters (search email/name, role, confirmed); table; row click opens M04.
6. **All UI Components:** Columns: name, email, role pill, confirmed, phone verified tick, sign-in methods (password / Google / Apple icons), language, created; row menu (Change role: customer/vendor/driver, Open wallet, Delete).
7. **Exact data shown:** users[{_id, userName, email, role, isConfirmed, phone, phoneVerified, hasPassword, linkedAccounts, language, createdAt}], pagination.
8. **User Actions:** Change role -> PATCH /auth/users/{id}/role { role }; delete -> DELETE /auth/users/{id}; open -> M04.
9. **States:** 404 USER_NOT_FOUND (admins cannot be changed); 409 ACTIVE_ORDERS / OWNS_RESTAURANTS / ACTIVE_DELIVERIES / BALANCE_OUTSTANDING on delete.
10. **Backend Integration:** GET /auth/users?role=&isConfirmed=&q=&page=; PATCH /auth/users/{id}/role; DELETE /auth/users/{id}.
11. **Business Rules:** No route can make anyone an administrator. Deleted accounts are never listed.
12. **Navigation:** Sidebar People.
13. **Responsive behavior:** Tablet: fewer columns.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Role pills: customer Ink-2, vendor Indigo, driver Mint, admin Paprika.

#### M04 · User detail & wallet

1. **Screen Name:** User detail & wallet
2. **Audience / Role:** Admin
3. **Route:** `/admin/users/{id}`
4. **Purpose:** One customer's account, wallet balance and history, with credit/debit adjustments.
5. **Main Layout:** Header (name, email, role, verified tags, sign-in methods); balance cards (money, points) with 'Adjust'; entries table; each order-linked entry opens the order (V03 drawer) and its complaint if any (GET /issues?orderId=).
6. **All UI Components:** Balance cards; adjust dialog (asset money/points, amount signed, note required 3-300 chars, confirm step showing the new balance); entries table (date, type, order link, note, amount).
7. **Exact data shown:** user (from the directory row); balance {money, points}; entries[{asset, type, amount, orderId, note, at}].
8. **User Actions:** Adjust -> POST /wallet/users/{id}/adjust { asset, amount, note } -> customer is notified of credits.
9. **States:** 409 AMOUNT_EXCEEDS_BALANCE on a debit; 404 USER_NOT_FOUND; audited (field names only).
10. **Backend Integration:** GET /wallet/users/{id}?page=; POST /wallet/users/{id}/adjust.
11. **Business Rules:** A debit may not take the balance below zero; every adjustment is in the audit log.
12. **Navigation:** From M03 / M07.
13. **Responsive behavior:** Tablet stacks.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Adjust dialog shows before/after balances side by side.

### Group 14 screens - Admin II - operations & money

#### M05 · Drivers & dispatch

1. **Screen Name:** Drivers & dispatch
2. **Audience / Role:** Admin (vendors see the rota read-only in the assign picker)
3. **Route:** `/admin/drivers`
4. **Purpose:** The driver rota on a live map, activation, balances and dispatch rules.
5. **Main Layout:** Split view: live map (driver markers coloured by state: free, carrying, stale) on the left; driver table on the right (name, phone, vehicle, on shift, active switch, active deliveries, rating, last seen, balance); header chips with the current dispatch rules (auto-dispatch on/off, radius, max load) linking to M09.
6. **All UI Components:** Map with clustered markers and heading arrows; table; activate/deactivate switch with confirm; balance pill (owes/owed) linking to the statement.
7. **Exact data shown:** drivers[{userId, userName, phone, vehicle, isActive, onShift, lastLocation {lat, lng, at, stale}, activeDeliveries, rating}]; balances (GET /finance/drivers); live positions via socket driver.location.
8. **User Actions:** Deactivate -> PATCH /driver/{id}/active { isActive:false } (takes them off shift); open statement -> M08 driver tab.
9. **States:** No one on shift; stale positions greyed.
10. **Backend Integration:** GET /driver?onShift=&isActive=&page=; PATCH /driver/{id}/active; GET /finance/drivers; socket driver.location.
11. **Business Rules:** Automatic dispatch uses on-shift, active drivers seen in the last 5 minutes, within the radius and under the load limit, nearest first.
12. **Navigation:** Sidebar Operations.
13. **Responsive behavior:** Tablet: map above table.
14. **RTL / Arabic:** Table mirrors; map not.
15. **Design notes:** Free = Mint, carrying = Paprika, stale = Ink-3.

#### M06 · All orders

1. **Screen Name:** All orders
2. **Audience / Role:** Admin
3. **Route:** `/admin/orders`
4. **Purpose:** Search and act on any order on the platform; fix failed refunds.
5. **Main Layout:** Filter bar (status, branch, payment, fulfilment, scheduled yes/no, rated, placed-date range, order number); table; row opens V03 drawer with admin extras (driver pay, refund retry).
6. **All UI Components:** Table columns: number, placed, restaurant - branch, customer, status pill, payment pill, total, wallet part, driver; saved filter chips ('Pending now', 'Scheduled', 'Cash on delivery').; 'Refund part' drawer in the order detail: amount, reason, charge to restaurant / platform, list of partial refunds with status
7. **Exact data shown:** orders (ManagedOrderResponse, admin view incl. earnings and driverPay).
8. **User Actions:** Open; move status (admin may act as the restaurant); retry refund -> POST /order/manage/{id}/refund.; refund part -> POST /order/manage/{id}/refunds { amount, reason, chargeTo }
9. **States:** 409 REFUND_NOT_APPLICABLE; empty filter result.; AMOUNT_TOO_HIGH ('At most 431 can go back'); REFUND_NOT_POSSIBLE; CHARGE_NOT_POSSIBLE; REFUND_FAILED
10. **Backend Integration:** GET /order/manage?status=&branchId=&paymentMethod=&fulfillment=&scheduled=&rated=&from=&to=&number=&page=; POST /order/manage/{id}/refund. POST /order/manage/{id}/refunds; filters also customerId, restaurantId, refundStatus, scheduledFrom/To.
11. **Business Rules:** Admins hear every order in realtime.
12. **Navigation:** Sidebar Operations.
13. **Responsive behavior:** Tablet: horizontal scroll.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Rows whose refund failed (refund.status = failed in the row data) get a Crimson start border.

#### M07 · Complaints queue & resolution

1. **Screen Name:** Complaints queue & resolution
2. **Audience / Role:** Admin
3. **Route:** `/admin/complaints`
4. **Purpose:** Settle customers' reports fairly: credit, refund or reject, and decide who bears the cost.
5. **Main Layout:** Queue on the left (status tabs, restaurant and category filters, most recent activity first); conversation + order summary in the middle; resolution panel on the right: 'How do we make it right?' (Wallet credit · Card refund · No money) with amount, 'Who pays?' (Restaurant · Platform), note, 'Resolve'; 'Reject' secondary.
6. **All UI Components:** Queue rows; thread with composer (admin replies as Support); order summary (items, totals, payment, what was already refunded / returned to the wallet); resolution form with the maximum allowed shown ('Up to 476 EGP'); confirm dialog summarising the money movement; refund status tracker (pending → succeeded / failed).
7. **Exact data shown:** issue {status, category, items, description, resolution {type, amount, chargedTo, refundStatus}, rejection}; messages; order (payment method, paymentStatus, amountDue, walletApplied, refund).
8. **User Actions:** Reply -> POST /issues/{id}/messages; resolve -> POST /issues/{id}/resolve { type, amount?, chargeTo, note? }; reject -> POST /issues/{id}/reject { note }.
9. **States:** 409 AMOUNT_TOO_HIGH (never more than the customer paid and has not had back); REFUND_NOT_POSSIBLE (not a paid card order - suggest wallet credit); CHARGE_NOT_POSSIBLE (restaurant charged only for delivered orders); CUSTOMER_DELETED; ISSUE_CLOSED; 502 REFUND_FAILED (issue stays open - retry or credit the wallet); a refund that later fails at the bank puts the issue back 'In review' with a Crimson 'Refund failed' note.
10. **Backend Integration:** GET /issues?status=&restaurantId=&category=; GET /issues/{id}; POST /issues/{id}/messages|resolve|reject; GET /order/manage/{orderId}.
11. **Business Rules:** Card refunds go through Stripe (partial allowed); wallet credits are instant; a restaurant charge is booked as a negative adjustment on its balance and the restaurant is told; the customer never sees who paid. Everything is audited.
12. **Navigation:** Sidebar Operations; from M01 chip.
13. **Responsive behavior:** Tablet: resolution panel becomes a bottom sheet.
14. **RTL / Arabic:** Three panes mirror.
15. **Design notes:** Resolution form reads like a sentence: 'Credit 45 EGP to the wallet, charged to the restaurant'.

#### M08 · Finance

1. **Screen Name:** Finance
2. **Audience / Role:** Admin
3. **Route:** `/admin/finance`
4. **Purpose:** Platform money summary, balances with every restaurant and driver, and recording payouts and collections.
5. **Main Layout:** Range picker; summary cards (Gross, Item sales, Commission, Delivery fees, Discounts by side, Tips, Platform earnings, Driver pay, Platform net, Cash taken, Wallet used); outstanding cards (restaurants payable/receivable, drivers payable/receivable); tabs Restaurants · Drivers with balance tables; statement drawer with 'Record payout' / 'Record collection'; 'Reconcile ledger' button.
6. **All UI Components:** Cards; balance tables (party, balance, status pill, earnings, cash, tips, delivery pay, adjustments, payouts, collections, last entry); movement dialog (amount, reference unique per party, note); reconcile result toast.
7. **Exact data shown:** summary {delivered {...}, outstanding {...}}; balances lists; statement {entries, totals}.
8. **User Actions:** Record payout -> POST /finance/{restaurants|drivers}/{id}/payouts; record collection -> POST /finance/{restaurants|drivers}/{id}/collections; reconcile -> POST /finance/reconcile.
9. **States:** 409 AMOUNT_EXCEEDS_BALANCE; 409 DUPLICATE_REFERENCE; 400 INVALID_RANGE (max 366 days).
10. **Backend Integration:** GET /finance/summary?from=&to=; GET /finance/restaurants?status=; GET /finance/drivers?status=; GET /finance/restaurants/{id}; GET /finance/drivers/{id}; POST payouts/collections; POST /finance/reconcile.
11. **Business Rules:** Positive balance = platform owes the party. Payouts only up to what is owed; collections only up to what the party owes.
12. **Navigation:** Sidebar Money.
13. **Responsive behavior:** Tablet: cards 2-up.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Summary cards grouped: customers paid → split → platform net.

### Group 15 screens - Admin III - platform configuration & catalogue

#### M09 · Platform settings

1. **Screen Name:** Platform settings
2. **Audience / Role:** Admin
3. **Route:** `/admin/settings`
4. **Purpose:** Every operational rule in one place.
5. **Main Layout:** Sectioned form with a sticky save bar: General (currency - locked once money is booked, time zone, accepting orders) · Orders (commission rate %, acceptance timeout minutes) · Dispatch (auto-dispatch switch, max deliveries per driver, radius km) · Driver pay (per delivery, per km, live example) · Loyalty (enabled, points per unit, point value, minimum to redeem, live example) · Referrals (enabled, inviter reward, friend reward) · Safety (require verified phone for cash).
6. **All UI Components:** Inputs with units; switches; live examples ('A 3 km delivery pays 26 EGP', '300 EGP order earns 30 points = 3 EGP'); unsaved changes bar; confirm dialog for currency and pausing.
7. **Exact data shown:** managed settings {currency, isAcceptingOrders, timezone, commissionRate, acceptanceTimeoutMinutes, autoDispatch, maxDeliveriesPerDriver, dispatchRadiusKm, driverPayPerDelivery, driverPayPerKm, loyaltyEnabled, loyaltyPointsPerUnit, loyaltyPointValue, loyaltyMinRedeem, referralEnabled, referrerReward, refereeReward, requireVerifiedPhoneForCash}.
8. **User Actions:** Save -> PATCH /settings (only changed keys).
9. **States:** 409 CURRENCY_LOCKED; 422 per field (invalid IANA time zone); saved toast.
10. **Backend Integration:** GET /settings/manage; PATCH /settings.
11. **Business Rules:** Commission and driver pay are frozen on each order at checkout - changes apply to new orders only. Audited.
12. **Navigation:** Sidebar Platform.
13. **Responsive behavior:** Single column ≤1024.
14. **RTL / Arabic:** Mirrored; units after numbers.
15. **Design notes:** Group help text under each section header.

#### M10 · Delivery zones

1. **Screen Name:** Delivery zones
2. **Audience / Role:** Admin
3. **Route:** `/admin/zones`
4. **Purpose:** Areas the platform delivers to, with fee, minimum order and travel time.
5. **Main Layout:** City filter; table; create/edit drawer.
6. **All UI Components:** Columns: name, Arabic name, city, fee, minimum order, ETA minutes, active switch; drawer form.; 'Draw on map' button per zone (-> M18); 'Has boundary' tag
7. **Exact data shown:** zones (GET /delivery/zones/manage?city=&isActive=).
8. **User Actions:** Create -> POST /delivery/zones; edit/activate -> PATCH /delivery/zones/{id}; delete -> DELETE (409 ZONE_IN_USE).
9. **States:** 409 ZONE_EXISTS (same name in the city).
10. **Backend Integration:** GET /delivery/zones/manage; POST; PATCH; DELETE /delivery/zones/{id}.
11. **Business Rules:** Deactivating a zone makes saved addresses in it non-deliverable.
12. **Navigation:** Sidebar Catalogue.
13. **Responsive behavior:** Tablet: table scroll.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Plain table.

#### M11 · Coupons

1. **Screen Name:** Coupons
2. **Audience / Role:** Admin
3. **Route:** `/admin/coupons`
4. **Purpose:** Platform and restaurant-funded promo codes.
5. **Main Layout:** Table + create/edit drawer.
6. **All UI Components:** Columns: code, type (percentage/fixed), value, minimum, uses (used/max), per-user limit, restaurant (or 'Platform-funded'), expiry, active; drawer fields incl. restaurant picker.; owner column (platform or the restaurant that created it)
7. **Exact data shown:** coupons[{code, discountType, discountValue, minAmount, expiresAt, isActive, maxUses, usedCount, maxUsesPerUser, restaurantId}].
8. **User Actions:** Create -> POST /coupon; edit -> PATCH /coupon/{id}; delete -> DELETE /coupon/{id}.
9. **States:** 409 DUPLICATE_KEY (code exists); expired coupons greyed.
10. **Backend Integration:** GET /coupon; POST /coupon; GET/PATCH/DELETE /coupon/{id}.
11. **Business Rules:** A coupon limited to one restaurant is funded by that restaurant; otherwise by the platform. Restaurant owners manage their own restaurants' coupons in V14; admins see and can edit all.
12. **Navigation:** Sidebar Catalogue.
13. **Responsive behavior:** Table scroll.
14. **RTL / Arabic:** Mirrored; codes LTR.
15. **Design notes:** Codes in a monospace-feel chip.

#### M12 · Categories

1. **Screen Name:** Categories
2. **Audience / Role:** Admin
3. **Route:** `/admin/categories`
4. **Purpose:** Platform-wide dish categories used for filtering and search.
5. **Main Layout:** Grid of category cards with image, name, Arabic name; create/edit dialog.
6. **All UI Components:** Cards; dialog (name, Arabic name, image upload).
7. **Exact data shown:** categories (GET /categories?page=&sort=) - response key 'categoryies' is historical.
8. **User Actions:** Create -> POST /categories (multipart categoryImage); edit -> PATCH /categories/{id}; delete -> DELETE (refused while dishes use it).
9. **States:** 409 name exists; 409 in use; 415 unsupported file.
10. **Backend Integration:** GET/POST /categories; GET/PATCH/DELETE /categories/{id}.
11. **Business Rules:** Restaurants lay out their own menus with sections (V06); categories stay platform-wide.
12. **Navigation:** Sidebar Catalogue.
13. **Responsive behavior:** Grid reflows.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Square images, 14 radius.

### Group 16 screens - Admin IV - content, moderation & system

#### M13 · Banners

1. **Screen Name:** Banners
2. **Audience / Role:** Admin
3. **Route:** `/admin/banners`
4. **Purpose:** Home-screen promotions per zone, scheduled.
5. **Main Layout:** Status tabs (live, scheduled, ended, inactive); list with phone-frame previews; editor drawer.
6. **All UI Components:** Banner rows (image, title/titleAr, link target, zones, dates, sort order, status pill live/scheduled/ended/inactive); editor (image, title, Arabic title, subtitle, Arabic subtitle, link type none/restaurant/product/category/cuisine/url + target, zones multi-select, start/end, sort order, active).
7. **Exact data shown:** banners (GET /banners/manage?status=).
8. **User Actions:** Create -> POST /banners (multipart bannerImage); edit -> PATCH /banners/{id}; delete -> DELETE /banners/{id}.
9. **States:** 400 IMAGE_REQUIRED; 404 LINK_TARGET_NOT_FOUND / ZONE_NOT_FOUND.
10. **Backend Integration:** GET /banners/manage; POST /banners; PATCH/DELETE /banners/{id}.
11. **Business Rules:** No zones = shown everywhere; only live banners reach customers.
12. **Navigation:** Sidebar Catalogue.
13. **Responsive behavior:** Tablet: previews hidden.
14. **RTL / Arabic:** Preview shows the Arabic version when the admin UI is Arabic.
15. **Design notes:** Preview both EN and AR side by side.

#### M14 · Reviews moderation

1. **Screen Name:** Reviews moderation
2. **Audience / Role:** Admin
3. **Route:** `/admin/reviews`
4. **Purpose:** Hide abusive or fake dish reviews (and restore them).
5. **Main Layout:** Filters (rating, hidden, product); list of review cards.
6. **All UI Components:** Review cards (product, restaurant, customer, stars, comment, date, hidden pill); Hide/Restore button with confirm.
7. **Exact data shown:** reviews (GET /reviews/manage?productId=&rating=&isHidden=).
8. **User Actions:** Hide/restore -> PATCH /reviews/{id}/visibility { isHidden }.
9. **States:** Empty; 404 REVIEW_NOT_FOUND.
10. **Backend Integration:** GET /reviews/manage; PATCH /reviews/{id}/visibility.
11. **Business Rules:** Hidden reviews drop out of product ratings.
12. **Navigation:** Sidebar Moderation.
13. **Responsive behavior:** Single column.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Low-rating filter preset.

#### M15 · Audit log

1. **Screen Name:** Audit log
2. **Audience / Role:** Admin
3. **Route:** `/admin/audit`
4. **Purpose:** Who changed what, when - field names only, never values.
5. **Main Layout:** Filters (entity, action, actor id, entity id, date range); table; row expands to show the fields list.
6. **All UI Components:** Columns: time, actor (id + role pill incl. 'system'), action (e.g. order.cancelled, wallet.adjust.money, issue.resolve.wallet_credit, section.reorder), entity, entity id (link when navigable), fields (chips).
7. **Exact data shown:** events[{actorId, actorRole, action, entity, entityId, fields[], at}].
8. **User Actions:** Filter; open linked entity.
9. **States:** Empty; loading.
10. **Backend Integration:** GET /audit?entity=&action=&actorId=&entityId=&from=&to=&page=.
11. **Business Rules:** Entities: user, driver, restaurant, branch, product, category, coupon, zone, settings, order, review, finance, banner, job, wallet, issue, section.
12. **Navigation:** Sidebar Platform.
13. **Responsive behavior:** Table scroll.
14. **RTL / Arabic:** Mirrored; ids LTR.
15. **Design notes:** Monospace-feel ids, muted.

#### M16 · Background jobs

1. **Screen Name:** Background jobs
2. **Audience / Role:** Admin
3. **Route:** `/admin/jobs`
4. **Purpose:** See the platform's automatic work and run a job on demand.
5. **Main Layout:** Cards per job: name, description, schedule ('every minute'), last run, last result, last error, runs/failures, running indicator, 'Run now'.
6. **All UI Components:** Job cards with status dot (Mint ok, Crimson last run failed, Indigo running); Run now button; result toast.
7. **Exact data shown:** jobs[{name, description, everyMinutes, running, lastRunAt, lastFinishedAt, lastResult, lastError, runs, failures}] - orders.expire-unaccepted, orders.remind-scheduled, dispatch.retry, finance.reconcile, devices.forget-stale.
8. **User Actions:** Run now -> POST /jobs/{name}/run -> { result }.
9. **States:** 409 JOB_RUNNING 'Running on another server right now'; auto-refresh every 30 s.
10. **Backend Integration:** GET /jobs; POST /jobs/{name}/run.
11. **Business Rules:** Each manual 'Run now' is recorded in the audit log; scheduled runs are recorded on the job itself (runs, failures, last result).
12. **Navigation:** Sidebar Platform.
13. **Responsive behavior:** Cards reflow.
14. **RTL / Arabic:** Mirrored.
15. **Design notes:** Status dots + relative times ('2 min ago').

### Group 17 screens - Customer VII - after placing an order: change, chat, tip, several restaurants

#### C25 · Change my order

1. **Screen Name:** Change my order
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/change`
4. **Purpose:** Change an order before the restaurant accepts it: dishes and quantities, notes, contact phone, delivery address.
5. **Main Layout:** Header 'Change order #AB4A1B' with an Amber timer chip 'Until the restaurant accepts'; editable line list (stepper, remove, 'Edit options' sheet, note); 'Add more from this branch' row; address card with 'Change'; phone row; notes field; sticky footer: old total struck through, new total, difference chip (+180 EGP / −100 EGP) and Primary 'Save changes'.
6. **All UI Components:** Line rows with steppers and remove; options sheet (same as C05); address picker sheet (saved addresses + 'Pin on map'); phone input; notes textarea (300); difference summary card; payment-choice sheet for a card order that costs more: two radios 'Pay 180 EGP from my wallet (balance 240)' / 'Pay 180 EGP in cash at the door'; where-the-money-goes card for a cheaper order ('100 EGP back to your card', '25 EGP off the cash at the door', '20 EGP to your wallet').
7. **Exact data shown:** order {orderNumber, items, totalBefore, discount, deliveryFee, tip, totalPrice, payment {wallet, card, cash}, deliveryAddress, contactPhone, notes, edits, canCancel}; wallet balance; saved addresses.
8. **User Actions:** Save -> PATCH /order/{id} { items?: [{ productId, quantity, selections, note }], notes?, phone?, addressId? | address?, payDifferenceWith?: 'wallet'|'cash' } -> { order, difference, returned { cash, card, wallet } } -> back to C09 with a toast 'Order updated'.
9. **States:** Saving: blocking loader; ORDER_NOT_EDITABLE 'The restaurant has just accepted your order - it can no longer be changed' (return to C09); EDIT_LIMIT (5 changes); PAYMENT_CHOICE_REQUIRED opens the payment-choice sheet; WALLET_INSUFFICIENT; CART_NEEDS_ATTENTION with the line index highlighted; INSUFFICIENT_STOCK; COUPON_MIN_AMOUNT 'Your coupon needs at least 150 EGP'; BELOW_MINIMUM_ORDER; ZONE_NOT_SERVED; CONCURRENT_MODIFICATION 'Your order changed - look again'.
10. **Backend Integration:** PATCH /order/{id}; GET /order/{id}; GET /wallet; GET /addresses; GET /restaurants/branches/{branchId}/menu for 'Add more'.
11. **Business Rules:** Only while pending (canCancel=true), at most 5 times. Lines are priced again at today's prices; the coupon keeps its checkout terms but its minimum must still be met. A cheaper card order gets the difference back (cash part first, then card, then wallet); a dearer one is paid from the wallet or in cash.
12. **Navigation:** From C09/C11 'Change order' (only while pending).
13. **Responsive behavior:** Phone; tablet two columns (lines | summary).
14. **RTL / Arabic:** Steppers and chips mirror; amounts LTR.
15. **Design notes:** The difference chip is the hero: Mint for money back, Amber for more to pay.

#### C26 · Chat with my driver

1. **Screen Name:** Chat with my driver
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/chat`
4. **Purpose:** Message the driver carrying my order - 'third floor, green door'.
5. **Main Layout:** Header with driver avatar initial, name, order number and a call button; message list (my bubbles Paprika-tinted on the trailing side, the driver's on Surface-2 on the leading side; in RTL the sides swap); composer with send button; read-only banner once finished.
6. **All UI Components:** Bubbles with time and 'Seen' tick (readAt); quick replies chips ('I'm at the door', 'Call me', 'Leave it at the door'); composer (500 characters, counter); unread badge on the C09 chat button.
7. **Exact data shown:** chat {orderNumber, open, driver {_id, name}, messages[{senderRole, mine, body, at, readAt}], unread}.
8. **User Actions:** Open -> GET /chat/orders/{id} (marks the driver's messages seen); send -> POST /chat/orders/{id}/messages { body }; badge -> GET /chat/orders/{id}/unread; live: socket chat.message.
9. **States:** No driver yet: CHAT_UNAVAILABLE 'You can chat once a driver is on the way'; finished: CHAT_CLOSED, composer replaced by 'This order is finished'; CHAT_FULL; sending: bubble with clock icon; failed: retry icon.
10. **Backend Integration:** GET /chat/orders/{orderId}; GET /chat/orders/{orderId}/unread; POST /chat/orders/{orderId}/messages; socket chat.message.
11. **Business Rules:** Only the customer and the assigned driver write; the restaurant and support can read. A driver taken off the order loses the chat. The other side is notified at most once a minute.
12. **Navigation:** From C09 chat button; push notification type chat.message opens it.
13. **Responsive behavior:** Phone; keyboard pushes the composer.
14. **RTL / Arabic:** Bubble sides swap; message text follows its own direction.
15. **Design notes:** Calm, compact; the order number stays visible in the header.

#### C27 · Tip after delivery

1. **Screen Name:** Tip after delivery
2. **Audience / Role:** Customer
3. **Route:** `/orders/{id}/tip (sheet)`
4. **Purpose:** Say thank you to the driver after the food arrived.
5. **Main Layout:** Bottom sheet: driver initial and name, 'Delivered 12 minutes ago'; amount chips (10, 20, 30, Other); payment radios (Wallet - balance 240 EGP / Card); Primary 'Send 20 EGP tip'; success state with a heart illustration.
6. **All UI Components:** Amount chips; numeric input for Other (1-10,000); payment radios; Primary button; success panel 'Your tip is on its way to Mostafa'.
7. **Exact data shown:** order {orderNumber, delivery.driverName, afterTip}; wallet balance.
8. **User Actions:** Wallet -> POST /order/{id}/tip { amount, paymentMethod: 'wallet' } -> 201 { order }; Card -> { paymentMethod: 'card' } -> 200 { url, sessionId, expiresAt } -> open Stripe Checkout -> back to C11 (tip shows pending until Stripe confirms).
9. **States:** ALREADY_TIPPED 'You already tipped - thank you!'; TIP_PENDING 'Finish the card payment you started'; TIP_WINDOW_CLOSED (7 days); TIP_NOT_POSSIBLE before delivery; WALLET_INSUFFICIENT -> suggest card; PAYMENT_PROVIDER_UNAVAILABLE.
10. **Backend Integration:** POST /order/{id}/tip; GET /wallet; GET /order/{id} (afterTip).
11. **Business Rules:** Once per order, within 7 days of delivery, on top of the checkout tip. It goes to the driver who carried it (or to the restaurant when it handed the order over itself).
12. **Navigation:** From C11 'Tip your driver' and the delivered panel on C09.
13. **Responsive behavior:** Sheet on phone; dialog on web.
14. **RTL / Arabic:** Chips mirror; amounts LTR.
15. **Design notes:** Warm and brief - one decision, one tap.

#### C28 · My orders from one basket

1. **Screen Name:** My orders from one basket
2. **Audience / Role:** Customer
3. **Route:** `/orders/group/{groupId}`
4. **Purpose:** After one checkout from several restaurants, follow every order it became.
5. **Main Layout:** Header 'Your 2 orders' with the total paid; one card per order (restaurant logo, branch, items count, status pill, ETA, driver once assigned, 'Track' button); payment summary (one card payment or cash at each door).
6. **All UI Components:** Order cards with status pills; per-order totals (each has its own delivery fee and tip share); payment card; 'Track' and 'Change' (while pending) buttons per order.
7. **Exact data shown:** orders (each with group {id, size, index}, restaurant, branch, orderStatus, totalPrice, deliveryFee, tip, estimatedDeliveryAt, delivery).
8. **User Actions:** Open an order -> C09/C11; change one -> C25; cancel one (before acceptance) -> POST /order/{id}/cancel.
9. **States:** Paying by card: 'Waiting for your payment' until the webhook settles; one order cancelled after payment because a dish ran out: Crimson card 'Cancelled - 125 EGP is on its way back to your card' while the others continue; all delivered: 'All done'.
10. **Backend Integration:** POST /order/checkout (cash: { orders, groupId }; card: { orderIds, groupId, url }); GET /order?scope=active (orders sharing group.id); GET /order/{id}.
11. **Business Rules:** One order per restaurant: each is cooked, carried and cancelled on its own; the coupon applies to one of them; the tip is shared evenly; refunds are per order.
12. **Navigation:** From C07 after a multi-restaurant checkout and from C08.
13. **Responsive behavior:** Phone; web two columns.
14. **RTL / Arabic:** Cards mirror.
15. **Design notes:** Make it obvious these are separate deliveries that may arrive at different times.

### Group 18 screens - Joining & teams - partner form, invitation, team, owner coupons

#### A09 · Partner with us

1. **Screen Name:** Partner with us
2. **Audience / Role:** Guest - a restaurant owner
3. **Route:** `https://<site>/partners`
4. **Purpose:** A restaurant asks to join the platform.
5. **Main Layout:** Split hero: left the pitch (more customers, our drivers, weekly payouts), right the form card; FAQ below.
6. **All UI Components:** Fields: restaurant name, Arabic name (optional), cuisines multi-select (1-5), city, number of branches, your name, email, phone, message; language toggle for our reply; Primary 'Send request'; success panel.
7. **Exact data shown:** cuisines from GET /restaurants/cuisines.
8. **User Actions:** Send -> POST /join-requests { restaurantName, restaurantNameAr?, cuisines, city, branchCount, contactName, email, phone, message?, language } -> 201 -> 'Thank you - we will reply by email'.
9. **States:** JOIN_REQUEST_PENDING 'A request from this address is already being reviewed'; RATE_LIMITED (5 an hour); 422 per field.
10. **Backend Integration:** POST /join-requests; GET /restaurants/cuisines.
11. **Business Rules:** One open request per email. When approved the restaurant is created unlisted and the owner gets an invitation email (A10).
12. **Navigation:** Footer link 'Partner with us' on the website and the app's account screen.
13. **Responsive behavior:** Stacks on mobile web.
14. **RTL / Arabic:** Full mirror; email and phone LTR.
15. **Design notes:** Trustworthy, business tone; the form is short.

#### A10 · Accept an invitation

1. **Screen Name:** Accept an invitation
2. **Audience / Role:** Invited person (owner or staff)
3. **Route:** `/team/join?token=`
4. **Purpose:** Join a restaurant's team, or take over a restaurant, from the emailed link.
5. **Main Layout:** Restaurant logo and name, 'You are invited to join the team of Nile Burger House' (or 'to run Nile Burger House as its owner'); invited address (masked); expiry; sign-in or sign-up buttons when signed out; Primary 'Accept' when signed in.
6. **All UI Components:** Restaurant card; capacity chip (Staff / Owner); masked email; expiry line; account-switch dialog: 'Accepting turns this account into a restaurant account - it can no longer place orders' with checkbox and Primary 'Switch and accept'.
7. **Exact data shown:** invitation {kind, email (masked), expiresAt, expired, restaurant {name, nameAr, logo}}; signed-in user role.
8. **User Actions:** Open -> GET /team/invitations/preview?token=; Accept -> POST /team/invitations/accept { token, switchAccount? } -> { access, restaurant, user } -> V01.
9. **States:** Expired: 'This invitation has expired - ask for a new one'; INVITATION_NOT_FOUND (used or withdrawn); INVITATION_EMAIL_MISMATCH 'Sign in with o****@nileburger.example'; ACCOUNT_SWITCH_REQUIRED opens the dialog; ACTIVE_ORDERS / WALLET_NOT_EMPTY explain what to finish first; ROLE_CONFLICT (driver/admin accounts).
10. **Backend Integration:** GET /team/invitations/preview; POST /team/invitations/accept.
11. **Business Rules:** Only the invited address can accept; the link works once and lasts 7 days. Staff run orders, menu, branches and complaints - not money or the team.
12. **Navigation:** Email link -> this page -> sign in (A02) / sign up (A03) -> back here -> V01.
13. **Responsive behavior:** Phone and web.
14. **RTL / Arabic:** Mirror; email LTR.
15. **Design notes:** Celebratory but clear about what changes for the account.

#### V13 · Team

1. **Screen Name:** Team
2. **Audience / Role:** Restaurant owner (admins for any restaurant; staff see 'Only the owner manages the team')
3. **Route:** `/vendor/team`
4. **Purpose:** Invite staff, see who has access, withdraw invitations, remove people.
5. **Main Layout:** Header with restaurant switcher; owner card; staff table (name, email, phone, joined); invitations table (email, sent, expires, status); right drawer 'Invite someone'.
6. **All UI Components:** Owner card; staff rows with 'Remove'; invitation rows with 'Send again' and 'Withdraw'; counter '3 of 20'; invite drawer with email field and a box explaining what staff can and cannot do; confirm dialogs.
7. **Exact data shown:** team {restaurant, owner, staff[{_id, userName, email, phone, joinedAt}], invitations[{_id, email, kind, expiresAt, expired}], limit}.
8. **User Actions:** Invite -> POST /team/restaurants/{restaurantId}/invitations { email }; send again = invite the same address; withdraw -> DELETE /team/restaurants/{restaurantId}/invitations/{invitationId}; remove -> DELETE /team/restaurants/{restaurantId}/members/{userId}; staff leaving uses the same with their own id; admins hand a restaurant over -> POST /team/restaurants/{restaurantId}/owner-invitation { email }.
9. **States:** ALREADY_STAFF; ALREADY_OWNER; ROLE_CONFLICT; TEAM_FULL; EMAIL_SEND_FAILED 'The email could not be sent - nothing changed, try again'; RATE_LIMITED; OWNER_ONLY for staff.
10. **Backend Integration:** GET /team/restaurants/{restaurantId}; POST /team/restaurants/{restaurantId}/invitations; POST /team/restaurants/{restaurantId}/owner-invitation; DELETE /team/restaurants/{restaurantId}/invitations/{invitationId}; DELETE /team/restaurants/{restaurantId}/members/{userId}.
11. **Business Rules:** Staff run orders, menu and sections, branch details and hours, complaints and reviews. Money (finance, reports, coupons, commission), the restaurant profile, opening/closing branches and the team stay with the owner.
12. **Navigation:** Sidebar 'Team' (owner).
13. **Responsive behavior:** ≥1024px; tables become cards below.
14. **RTL / Arabic:** Mirror; emails LTR.
15. **Design notes:** Clear capability box so owners know what they are granting.

#### V14 · My coupons

1. **Screen Name:** My coupons
2. **Audience / Role:** Restaurant owner
3. **Route:** `/vendor/coupons`
4. **Purpose:** Create and manage coupons for my own restaurants (my restaurant funds the discount).
5. **Main Layout:** Header with restaurant filter; coupons table (code, discount, minimum, uses / limit, per customer, expires, active switch); right drawer editor.
6. **All UI Components:** Table with status pills (active, expired, used up); drawer: code, percentage/fixed toggle, value, minimum order, expiry, total uses, uses per customer, restaurant select (only mine), active switch; Delete in the drawer footer.
7. **Exact data shown:** coupons[{_id, code, discountType, discountValue, minAmount, expiresAt, isActive, maxUses, usedCount, maxUsesPerUser, restaurantId}] (no per-customer usage for restaurants).
8. **User Actions:** Create -> POST /coupon { ..., restaurantId }; edit -> PATCH /coupon/{id}; delete -> DELETE /coupon/{id}; filter -> GET /coupon?restaurantId=.
9. **States:** restaurantId must be one of mine (422); DUPLICATE_KEY (code taken platform-wide); expired greyed; staff do not see this screen.
10. **Backend Integration:** GET /coupon?restaurantId=; POST /coupon; GET/PATCH/DELETE /coupon/{id}.
11. **Business Rules:** A restaurant's coupon works only on its orders and is funded by the restaurant (its earnings are computed after the discount). Platform-wide coupons are the admins' (M11).
12. **Navigation:** Sidebar 'Coupons' (owner).
13. **Responsive behavior:** ≥1024px.
14. **RTL / Arabic:** Mirror; codes LTR.
15. **Design notes:** Show the cost to the restaurant next to each coupon's terms.

### Group 19 screens - Account, driver & admin additions - email change, driver chat, join requests, zone map

#### C29 · Change email

1. **Screen Name:** Change email
2. **Audience / Role:** Any signed-in user
3. **Route:** `/account/email`
4. **Purpose:** Move the account to a new email address, confirmed by a code sent there.
5. **Main Layout:** Two steps: (1) new email + current password (hidden for social-only accounts) -> 'Send code'; (2) 6-digit code boxes with a 10-minute timer -> 'Confirm'.
6. **All UI Components:** Email field; password field; code boxes; resend link; success panel 'Your account now uses n****@example.com - other devices were signed out'.
7. **Exact data shown:** user {email, hasPassword}.
8. **User Actions:** Send -> POST /auth/email/change { newEmail, password? } -> { sentTo, expiresInSeconds }; confirm -> POST /auth/email/confirm { code } -> { user }.
9. **States:** INVALID_CURRENT_PASSWORD; SAME_EMAIL; EMAIL_TAKEN; EMAIL_SEND_FAILED; INVALID_CODE; too many attempts (5) -> start again; RATE_LIMITED.
10. **Backend Integration:** POST /auth/email/change; POST /auth/email/confirm.
11. **Business Rules:** The old address is told after the change; other sessions are signed out; this device stays signed in.
12. **Navigation:** From C22 email row.
13. **Responsive behavior:** Phone and web.
14. **RTL / Arabic:** Mirror; email and code LTR.
15. **Design notes:** Security-flavoured, plain wording.

#### D05 · Chat with the customer

1. **Screen Name:** Chat with the customer
2. **Audience / Role:** Driver
3. **Route:** `/driver/deliveries/{id}/chat`
4. **Purpose:** Message the customer of the delivery I carry.
5. **Main Layout:** Header: customer first name, order number, call button; bubbles; quick replies; composer; closed banner after delivery.
6. **All UI Components:** Bubbles with 'Seen'; quick replies ('I'm outside', 'Which building?', 'Running 5 minutes late'); composer (500); unread badge on D02.
7. **Exact data shown:** chat {orderNumber, open, messages[{senderRole, mine, body, at, readAt}]}.
8. **User Actions:** GET /chat/orders/{id}; POST /chat/orders/{id}/messages { body }; badge GET /chat/orders/{id}/unread; socket chat.message.
9. **States:** CHAT_CLOSED after delivery; 404 when the delivery was reassigned ('This delivery was reassigned'); offline send retry.
10. **Backend Integration:** GET /chat/orders/{orderId}; POST /chat/orders/{orderId}/messages; GET /chat/orders/{orderId}/unread.
11. **Business Rules:** Only while I am the assigned driver and the order is not finished.
12. **Navigation:** From D02 'Chat' button; push chat.message.
13. **Responsive behavior:** Phone.
14. **RTL / Arabic:** Bubble sides swap.
15. **Design notes:** Large quick replies - usable with one hand outdoors.

#### M17 · Join requests

1. **Screen Name:** Join requests
2. **Audience / Role:** Admin
3. **Route:** `/admin/join-requests`
4. **Purpose:** Review restaurants asking to join: approve (create the restaurant and invite its owner) or decline with a reason.
5. **Main Layout:** Tabs Pending (badge) / Approved / Declined; search; table (restaurant, cuisines, city, branches, contact, received); right drawer with the request and decision panel.
6. **All UI Components:** Request drawer (all fields, message); Approve form: corrected name / Arabic name / cuisines / commission rate; Decline form: reason (3-500, emailed); result banner 'Approved - invitation sent' or Amber 'Approved, but the invitation email failed - send it again from the restaurant's team (V13)'.
7. **Exact data shown:** requests[{restaurantName, restaurantNameAr, cuisines, city, branchCount, contactName, email, phone, message, language, status, decidedAt, rejectionReason, restaurantId}], pending.
8. **User Actions:** List -> GET /join-requests?status=&q=; open -> GET /join-requests/{id}; approve -> POST /join-requests/{id}/approve { name?, nameAr?, cuisines?, commissionRate? }; decline -> POST /join-requests/{id}/reject { reason }; open the new restaurant -> M02.
9. **States:** JOIN_REQUEST_DECIDED (someone else just decided); ROLE_CONFLICT (the applicant's email is a driver/admin account).
10. **Backend Integration:** GET /join-requests; GET /join-requests/{id}; POST /join-requests/{id}/approve; POST /join-requests/{id}/reject.
11. **Business Rules:** Approval creates the restaurant unlisted; the owner sets up branches and the menu; an admin lists it later (M02).
12. **Navigation:** Sidebar 'Join requests' with the pending badge.
13. **Responsive behavior:** ≥1024px.
14. **RTL / Arabic:** Mirror.
15. **Design notes:** Queue-first; the decision panel is always in view.

#### M18 · Zone map editor

1. **Screen Name:** Zone map editor
2. **Audience / Role:** Admin
3. **Route:** `/admin/zones/{id}/map`
4. **Purpose:** Draw a delivery zone on the map so a customer's pin finds its zone and addresses outside it are refused.
5. **Main Layout:** Full-width map with the polygon tool; left panel: zone name, city, fee, minimum, ETA, active switch, corner count, area; other zones shown faded; footer Save / Remove boundary.
6. **All UI Components:** Polygon draw/edit handles (3-200 corners); test-a-pin tool showing which zone a point falls in; warning list of saved addresses now outside.
7. **Exact data shown:** zone {name, nameAr, city, fee, minimumOrder, etaMinutes, isActive, boundary[{lat, lng}]}.
8. **User Actions:** Save -> PATCH /delivery/zones/{id} { boundary }; remove -> { boundary: null }; test a pin -> GET /delivery/zones/locate?lat=&lng=.
9. **States:** Fewer than 3 corners or a flat shape (422); overlapping zones allowed (the smallest wins); saved.
10. **Backend Integration:** PATCH /delivery/zones/{id}; GET /delivery/zones/locate; GET /delivery/zones/manage.
11. **Business Rules:** With a boundary, an address pin must be inside it (OUTSIDE_ZONE otherwise); a pin alone finds its zone. Without one the zone is matched by name.
12. **Navigation:** From M10 'Draw on map'.
13. **Responsive behavior:** Desktop only.
14. **RTL / Arabic:** Panel mirrors; the map does not.
15. **Design notes:** Map is the hero; numbers stay visible in the panel.

## 8. Coverage Audit

Every documented API operation, and the screens that use it. 179 of 186 operations are used by at least one screen; the rest are explained.

| Method | Path | Used by |
|---|---|---|
| POST | `/auth/register` | A03, A04 |
| GET | `/auth/confirm-email/{activationCode}` | A04 |
| POST | `/auth/login` | A02 |
| PATCH | `/auth/forget-password` | A05 |
| PATCH | `/auth/reset-password` | A06 |
| GET | `/auth/me` | C22 |
| PATCH | `/auth/me` | C22 |
| DELETE | `/auth/me` | C24 |
| GET | `/auth` | — Legacy sign-out kept for old clients; screens use POST /auth/logout. |
| POST | `/auth/account-deletion/request` | A08 |
| POST | `/auth/account-deletion/confirm` | A08 |
| POST | `/auth/change-password` | C23 |
| POST | `/auth/email/change` | C22, C29 |
| POST | `/auth/email/confirm` | C29 |
| POST | `/auth/phone/send-code` | A07 |
| POST | `/auth/phone/verify` | A07 |
| GET | `/auth/social/providers` | A01, C23 |
| POST | `/auth/social/{provider}` | A01, A02 |
| DELETE | `/auth/social/{provider}` | C23 |
| POST | `/auth/social/{provider}/link` | C23 |
| POST | `/auth/logout` | C22 |
| POST | `/auth/logout-all` | C23 |
| GET | `/auth/users` | M02, M03 |
| DELETE | `/auth/users/{id}` | M03 |
| PATCH | `/auth/users/{id}/role` | M03 |
| GET | `/products` | C02 |
| GET | `/products/manage` | V04 |
| POST | `/products/addProduct` | V05 |
| GET | `/products/{id}` | C05, V05 |
| PATCH | `/products/{id}` | V04, V05 |
| DELETE | `/products/{id}` | V04 |
| POST | `/order/checkout` | C07, C28 |
| GET | `/order` | C01, C10, C28, V06 |
| GET | `/order/{id}` | C08, C09, C11, C25, C27, C28 |
| PATCH | `/order/{id}` | C25 |
| POST | `/order/{id}/tip` | C27 |
| POST | `/order/{id}/rating` | C12 |
| POST | `/order/{id}/reorder` | C01, C10, C11 |
| GET | `/order/{id}/tracking` | C09 |
| POST | `/order/{id}/cancel` | C09, C28 |
| GET | `/order/manage` | M06, V02, V11 |
| GET | `/order/manage/{id}` | M07, V03, V09 |
| GET | `/order/manage/{id}/tracking` | V03 |
| PATCH | `/order/manage/{id}/status` | V02 |
| PUT | `/order/manage/{id}/driver` | V02 |
| DELETE | `/order/manage/{id}/driver` | V02 |
| POST | `/order/manage/{id}/dispatch` | V02 |
| POST | `/order/manage/{id}/refund` | M06, V03 |
| POST | `/order/manage/{id}/refunds` | M06 |
| GET | `/order/driver` | D01, D04 |
| GET | `/order/driver/{id}` | D02 |
| POST | `/order/driver/{id}/decline` | D02 |
| PATCH | `/order/driver/{id}/status` | D02 |
| POST | `/order/webhook` | — Stripe calls it; no screen. |
| GET | `/coupon` | C06, M11, V14 |
| POST | `/coupon` | M11, V14 |
| GET | `/coupon/{id}` | M11, V14 |
| PATCH | `/coupon/{id}` | M11, V14 |
| DELETE | `/coupon/{id}` | M11, V14 |
| GET | `/categories` | M12, V04, V05 |
| POST | `/categories` | M12 |
| GET | `/categoryies` | — Deprecated alias of /categories - not used by the screens. |
| POST | `/categoryies` | — Deprecated alias of /categories - not used by the screens. |
| GET | `/categories/{id}` | M12 |
| PATCH | `/categories/{id}` | M12 |
| DELETE | `/categories/{id}` | M12 |
| GET | `/categoryies/{id}` | — Deprecated alias of /categories - not used by the screens. |
| PATCH | `/categoryies/{id}` | — Deprecated alias of /categories - not used by the screens. |
| DELETE | `/categoryies/{id}` | — Deprecated alias of /categories - not used by the screens. |
| GET | `/reviews/product/{productId}` | C05 |
| POST | `/reviews/product/{productId}` | C12 |
| PATCH | `/reviews/{id}` | C12 |
| DELETE | `/reviews/{id}` | C12 |
| GET | `/reviews/manage` | M14, V11 |
| PATCH | `/reviews/{id}/visibility` | M14 |
| GET | `/cart` | C06 |
| DELETE | `/cart` | C06 |
| POST | `/cart/items` | C04, C05 |
| PATCH | `/cart/items/{lineId}` | C06 |
| DELETE | `/cart/items/{lineId}` | C06 |
| POST | `/cart/coupon` | C06 |
| DELETE | `/cart/coupon` | C06 |
| GET | `/driver/me` | D01, D04 |
| PATCH | `/driver/me` | D01, D04 |
| PUT | `/driver/me/location` | D01 |
| GET | `/driver` | D01, D04, M01, M05, V02 |
| PATCH | `/driver/{id}/active` | M05 |
| GET | `/audit` | M15 |
| GET | `/settings` | C01 |
| PATCH | `/settings` | M01, M09 |
| GET | `/settings/manage` | M09 |
| GET | `/delivery/zones` | C19, V08 |
| POST | `/delivery/zones` | M10 |
| GET | `/delivery/zones/locate` | M18 |
| GET | `/delivery/zones/manage` | M10, M18 |
| PATCH | `/delivery/zones/{id}` | M10, M18 |
| DELETE | `/delivery/zones/{id}` | M10 |
| GET | `/delivery/quote` | C03 |
| GET | `/restaurants/cuisines` | A09, C01, V07 |
| GET | `/restaurants` | C01, C02, M08, V10, V12 |
| POST | `/restaurants` | M02 |
| GET | `/restaurants/{id}` | C03, M08, V10, V13 |
| PATCH | `/restaurants/{id}` | M02, V07 |
| DELETE | `/restaurants/{id}` | M02 |
| GET | `/restaurants/manage` | M02 |
| GET | `/restaurants/manage/{id}` | V07, V11 |
| POST | `/restaurants/{id}/branches` | V07 |
| GET | `/restaurants/branches/{branchId}` | V08 |
| PATCH | `/restaurants/branches/{branchId}` | V02, V07, V08 |
| DELETE | `/restaurants/branches/{branchId}` | V07 |
| GET | `/restaurants/branches/{branchId}/menu` | C04, C25, V06 |
| PUT | `/restaurants/branches/{branchId}/hours` | V08 |
| GET | `/restaurants/{id}/sections` | C03 |
| POST | `/restaurants/{id}/sections` | V06 |
| PUT | `/restaurants/{id}/sections/order` | V06 |
| GET | `/restaurants/manage/{id}/sections` | V04, V05, V06 |
| PATCH | `/restaurants/sections/{sectionId}` | V06 |
| DELETE | `/restaurants/sections/{sectionId}` | V06 |
| GET | `/addresses` | C01, C19, C25 |
| POST | `/addresses` | C19 |
| GET | `/addresses/{id}` | C19 |
| PATCH | `/addresses/{id}` | C19 |
| DELETE | `/addresses/{id}` | C19 |
| PUT | `/addresses/{id}/default` | C19 |
| GET | `/search` | C02 |
| GET | `/search/restaurants` | C02 |
| GET | `/search/products` | C02 |
| GET | `/search/suggest` | C02 |
| GET | `/favorites` | C20 |
| GET | `/favorites/ids` | C01, C04 |
| PUT | `/favorites/{kind}/{id}` | C20 |
| DELETE | `/favorites/{kind}/{id}` | C20 |
| GET | `/notifications` | C21 |
| GET | `/notifications/unread-count` | C21 |
| POST | `/notifications/read-all` | C21 |
| POST | `/notifications/devices` | A02, C21 |
| DELETE | `/notifications/devices` | C21 |
| PATCH | `/notifications/{id}/read` | C21 |
| GET | `/reports/dashboard` | M01, V01 |
| GET | `/reports/sales` | V01, V12 |
| GET | `/reports/top-products` | V01, V12 |
| GET | `/reports/restaurants` | V12 |
| GET | `/finance/summary` | M01, M08 |
| POST | `/finance/reconcile` | M08 |
| GET | `/finance/restaurants` | M08, V10 |
| GET | `/finance/restaurants/{id}` | M08, V10 |
| POST | `/finance/restaurants/{id}/payouts` | M08 |
| POST | `/finance/restaurants/{id}/collections` | M08 |
| GET | `/finance/drivers` | M05, M08 |
| GET | `/finance/drivers/me` | D03 |
| GET | `/finance/drivers/{id}` | M08 |
| POST | `/finance/drivers/{id}/collections` | M08 |
| POST | `/finance/drivers/{id}/payouts` | M08 |
| GET | `/banners` | C01 |
| POST | `/banners` | M13 |
| GET | `/banners/manage` | M13 |
| PATCH | `/banners/{id}` | M13 |
| DELETE | `/banners/{id}` | M13 |
| GET | `/jobs` | M01, M16 |
| POST | `/jobs/{name}/run` | M16 |
| GET | `/wallet` | C07, C16, C18, C24, C25, C27 |
| GET | `/wallet/entries` | C16, C17 |
| POST | `/wallet/points/redeem` | C16 |
| GET | `/wallet/users/{id}` | M04 |
| POST | `/wallet/users/{id}/adjust` | M04 |
| POST | `/issues` | C13 |
| GET | `/issues` | C11, C13, C14, M01, M07, V09 |
| GET | `/issues/{id}` | C15, M07, V09 |
| POST | `/issues/{id}/messages` | C15, M07, V09 |
| POST | `/issues/{id}/resolve` | M07 |
| POST | `/issues/{id}/reject` | M07 |
| GET | `/team/restaurants/{restaurantId}` | V13 |
| POST | `/team/restaurants/{restaurantId}/invitations` | V13 |
| POST | `/team/restaurants/{restaurantId}/owner-invitation` | M02, V13 |
| DELETE | `/team/restaurants/{restaurantId}/invitations/{invitationId}` | V13 |
| DELETE | `/team/restaurants/{restaurantId}/members/{userId}` | V13 |
| GET | `/team/invitations/preview` | A10 |
| POST | `/team/invitations/accept` | A10 |
| POST | `/join-requests` | A09 |
| GET | `/join-requests` | M17 |
| GET | `/join-requests/{id}` | M17 |
| POST | `/join-requests/{id}/approve` | M17 |
| POST | `/join-requests/{id}/reject` | M17 |
| GET | `/chat/orders/{orderId}` | C26, D05, V03 |
| GET | `/chat/orders/{orderId}/unread` | C09, C26, D05 |
| POST | `/chat/orders/{orderId}/messages` | C26, D05 |

Feature → screens:

| Feature | Screens |
|---|---|
| Sign up / sign in / activation / password reset | A01-A06 |
| Google & Apple sign-in, linking, first password | A01, A02, C23 |
| Phone verification (SMS) and cash rule | A07, C07, C22, M09 |
| Account deletion (app + web) | A08, C24, M03 |
| Browse, search, restaurants, branches, menus with sections | C01-C05, V06 |
| Basket, coupons, delivery quote, minimums | C06 |
| Checkout: delivery/pickup, schedule, tip, card/cash, wallet | C07, C08 |
| Live tracking, realtime, cancel | C09, V02, M05 |
| Orders history, receipt, reorder | C10, C11, C01 |
| Rating restaurant service & driver; dish reviews | C12, V11, M14 |
| Complaints: report, conversation, settlement | C13-C15, V09, M07 |
| Wallet, points, invitations | C16-C18, A03, M04, M09 |
| Addresses & zones | C19, M10 |
| Favourites | C20 |
| Notifications & push | C21 (all roles) |
| Driver shift, location, deliveries, decline, earnings, pay | D01-D04, M05, M08 |
| Kitchen queue, statuses, driver assignment, automatic dispatch | V02, V03, M05, M06 |
| Menu, dishes, option groups, stock, sections | V04-V06 |
| Restaurant & branch settings, hours, zones, pickup | V07, V08, M02 |
| Finance: ledger, balances, payouts, collections, reconcile | V10, D03, M08 |
| Reports & dashboards | V01, V12, M01 |
| Platform settings (commission, timeouts, dispatch, pay, loyalty, referrals) | M09 |
| Coupons, categories, banners | M11-M13 |
| Audit log & background jobs | M15, M16 |
| Restaurant teams: invitations, staff access, handover | A10, V13, M02 |
| Partner sign-up and join requests | A09, M17 |
| Owners' coupons | V14, M11 |
| Map-drawn zones and pin lookup | C19, M10, M18 |
| Email change, SMS order updates | C22, C29 |
| Changing a pending order | C25, C09 |
| Customer-driver chat | C26, D05, V03 |
| Tip after delivery | C27, C11, D03 |
| Part card / part cash | C07, C11, D02 |
| Baskets from several restaurants | C04-C07, C28 |
| Partial refunds by administrators | M06, C11 |
| Complaint photos | C13, C15, V09 |

## 9. Unsupported / Deferred Features

These are things a designer might expect but the backend does **not** offer today. Do not design them as working features, or mark them as "coming later". (Version 4 closed the earlier list: complaint photos, customer-driver chat, changing an order, several restaurants per basket, card + cash, tips after delivery, partner sign-up, staff accounts, owners' coupons, map zones, the customer filter, failed-refund and scheduled-date filters, the acceptance deadline for restaurants, email change and partial card refunds are all supported now.)

| Feature | Status | What to do in the UI |
|---|---|---|
| Photos or files in the customer-driver chat | Not supported (text only, 500 characters) | No attach button in C26/D05 |
| Changing an order after the restaurant accepted it | Not supported (changes only while pending) | Hide 'Change order' once accepted; offer a complaint after delivery |
| Adding or removing a coupon while changing an order | Not supported (the coupon keeps its checkout terms) | Coupon shown read-only on C25 |
| Part card / part cash for a basket from several restaurants | Not supported (one method for all its orders) | Hide the cash-part field on C07 when there are several restaurants |
| More than 3 restaurants in one basket | Not supported (GROUP_FULL) | 'Start a new basket' dialog |
| Staff roles with finer permissions (e.g. menu only) | Not supported (one staff level) | Single 'Staff' chip on V13 |
| Turn-by-turn navigation inside the driver app | Not supported | "Navigate" opens the phone's maps app |
| Restaurant self-service onboarding without review | Not supported (an admin approves every request) | 'We will reply by email' on A09 |
| Tips split between several drivers | Not supported (one driver per order) | One driver on C27 |

## 10. Final Screen Count

| Area | Screens |
|---|---|
| Auth & account access (A) | 10 |
| Customer app (C) | 29 |
| Driver app (D) | 5 |
| Restaurant back office (V) | 14 |
| Admin console (M) | 18 |
| **Total** | **76 screens in 19 groups of exactly 4** |

API coverage: 179 of 186 documented operations are used by at least one screen. The remaining 7 are the Stripe webhook, the legacy `GET /auth` sign-out and the deprecated `/categoryies` aliases.

Version 4 adds 12 screens in 3 groups (17-19); earlier groups are unchanged in order, and their screens gained the notes listed under each feature.
