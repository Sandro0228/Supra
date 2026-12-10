# Paying online: the bank checkout (E1)

Today plans are granted by hand in the SQL editor (`supra_grant`) after a couple writes to `supportEmail`. E1 lets
couples pay by card (and Apple Pay / Google Pay) through a Georgian bank and get the plan at once. This is the design;
building it needs the owner's merchant account (section 8). Read with `docs/PLANS_V2.md` (prices, what each plan
gives) and the terms (`trmPay`: refunds within 14 days, before the wedding; the photo wall until the first photo).

Researched 2026-12-09 from the banks' public developer pages: Bank of Georgia's Online Payment API
(api.bog.ge/docs/en/payments) and TBC Checkout (developers.tbcbank.ge). Check them again when building.

## 1. What a couple sees

1. A lock or the plans panel (`paywall(why)`) shows a card per plan with its price. With payments on, each card has
   **Pay 79 ₾** (the wine button) instead of "write to us".
2. The bank's own payment page opens (card, Apple Pay, Google Pay), in the planner's language. Supra never sees
   the card.
3. Back in the planner: "Thank you, Standard is on for “Nino & Giorgi”", and the feature that was locked is open. If
   the bank is slow to confirm: "Waiting for the bank…", checking again for up to a minute, then "The bank hasn't
   confirmed yet; we'll turn it on as soon as it does" (it turns on by itself when the bank's message arrives).
4. A failed or cancelled payment comes back to the same place with "The payment didn't go through. Nothing was
   charged." and the plans panel open again.
5. The Account page lists payments: date, wedding, what, amount, status (paid, refunded).

Guests never see any of it.

## 2. Which bank

Both work the same way for Supra: create an order on the server, send the couple to the bank's page, the bank calls
back, the server checks the payment with the bank and grants the plan. The code keeps the bank behind one small
adapter, so the second bank is one PR later.

| | Bank of Georgia | TBC Checkout |
|---|---|---|
| Sign-in for the server | OAuth client credentials (`client_id`, `client_secret`) | `client_id`, `client_secret` and an `apikey` header |
| Create an order | `POST /payments/v1/ecommerce/orders`; `Idempotency-Key` header | `POST /v1/tpay/payments` |
| Our own order id | `external_order_id` | `merchantPaymentId` |
| Expiry | `ttl`, 2–1440 minutes (default 15) | `expirationMinutes` (12 recommended) |
| The bank's message | signed (`Callback-Signature`, SHA256withRSA, the bank's public key) | not signed: only the payment id; Supra must ask the bank |
| Where messages come from | not stated | four fixed addresses, and the callback address is also set in the merchant dashboard |
| Paid / failed | `completed` / `rejected` | `Succeeded` / `Failed`, `Expired` |
| Apple Pay, Google Pay | `payment_method: ['card', 'apple_pay', 'google_pay']` | method codes (to be read from TBC's list) |

**Suggestion: start with Bank of Georgia** (signed messages, idempotent order creation, wallets named plainly), unless
TBC's fees or contract are better: the owner decides by the offers. Either way Supra treats the bank's message only as
a hint and always asks the bank for the payment's state before granting anything (section 4).

## 3. On the server

### Migration 030: `payment_orders` and prices

```text
payment_orders
  id            uuid primary key            -- our order id, sent to the bank as its external order id
  owner         uuid  (auth.users)
  event_id      uuid  (events), null for an account-wide plan (not sold yet)
  kind          text  -- a supra_grant kind: standard | pro_event | photos | photos_more | photos_extend | design_pack
  qty, item     int, text                   -- photos_more's 2000 / 4000, design_pack's pack id
  amount_gel    numeric(8,2)                -- set by the server from supra_price(), never by the page
  bank          text  -- bog | tbc
  bank_order    text unique                 -- the bank's order / payment id
  status        text  -- created | paid | failed | expired | refunded
  entitlement   uuid  (entitlements), once paid
  created_at, paid_at, updated_at
```

- **RLS:** the owner reads their own orders; nobody inserts or updates through the API. Only the Edge Functions
  (service role) write them, through the functions below.
- **`supra_price(event, kind, qty, item)`**: the one place prices live on the server (79, 99, 69, 29/49, 19, 19).
  Pro on a wedding that already has Standard costs the difference, **20 ₾** (owner, 2026-12-09); it is granted as
  `pro_event` with that amount, so the wedding's plan is simply Pro. It must
  stay in step with `js/access.js`, `js/packs.js`, `dash.js` and `pricing.html` (a SQL test lists them, a browser test
  compares).
- **`supra_order_new(owner, event, kind, qty, item, bank)`** (service role): checks that the event is the owner's and
  not in the trash; that the purchase makes sense (no Standard on a Standard or Pro wedding, Pro on Standard at the
  difference; no pack the wedding has
  already; the photo wall's extras only with the photo wall; the photo wall only with a date); computes the amount;
  inserts the order.
- **`supra_order_paid(order, bank_order, amount, currency)`** (service role): checks that the amount and currency
  match the order, then calls `supra_grant(event, kind, 'bank', '<bank>:<bank_order>', amount, qty, item)`. The
  payment reference is unique, so a message that arrives twice grants once. Marks the order paid.
- **`supra_order_failed(order, status)`**, and later **`supra_order_refunded(order)`**, which sets the entitlement's
  status to `refunded` (011 already has it): features stop, nothing is deleted (`PLANS_V2.md` section 2). Refunding
  an upgraded wedding refunds both payments (Standard and the 20 ₾), so it never keeps Pro for 20 ₾.

### Edge Function `checkout` (signed-in couples only)

`POST {event, kind, qty?, item?}` with the couple's session.

1. Who is asking comes from the session (the function checks the JWT), never from the body.
2. `supra_order_new(...)`, which refuses anything that doesn't make sense.
3. Creates the bank's order:
   - the amount from the order;
   - our order id as the bank's external order id;
   - `Idempotency-Key`: the order id;
   - the callback: the `bank-callback` function's address;
   - success and fail pages: `/edit/<event>?pay=<order>`;
   - the language from the planner;
   - expiry: 15 minutes;
   - card, Apple Pay and Google Pay;
   - on the card statement: "Supra" and the order's start.
4. Stores the bank's order id; answers the bank's payment page address.

`POST {order}` (check): the planner asks this when the couple come back. It answers the order's status. If the order
is still `created`, it asks the bank once (section 4), so a lost callback never leaves a paid couple without their
plan.

### Edge Function `bank-callback` (deployed `--no-verify-jwt`: the bank has no Supra login)

1. Bank of Georgia: checks `Callback-Signature` against the raw body with the bank's public key, before reading the
   JSON. A bad signature is answered 401 and logged as a count only.
2. Finds the order by the bank's order id (or our external id).
3. **Always asks the bank** for the payment's state with Supra's own token. For TBC there is nothing else to trust.
   Grants only on `completed` / `Succeeded` with the order's amount and GEL.
4. Paid: `supra_order_paid`. Failed or expired: `supra_order_failed`. Still processing: nothing (the next message or
   the couple's return will check again).
5. Answers 200 once handled, also for an order it doesn't know (so the bank stops retrying), and 500 only when
   Supabase or the bank couldn't be reached (so the bank tries again).

The bank logic lives in a plain module (`supabase/functions/checkout/pay.js`, like `purge.js` and `album.js`): two
small adapters, `bog` and `tbc`, each with `token()`, `create(order)`, `state(bankOrder)` and `verify(request)`.
Tested in the browser with a stand-in `fetch` and a test key pair. Bank secrets live only in the functions'
environment (`supabase secrets set BOG_CLIENT_ID=… BOG_CLIENT_SECRET=…`), never in `config.js`.

## 4. Why it can't be cheated

- **The amount:** the page sends only what is bought; the server sets the price, and `supra_order_paid` checks the
  bank's amount against it.
- **The bank's message:** for TBC nothing in it is trusted. For BoG the signature is checked, and the state is still
  read from the bank.
- **Granting twice:** the payment reference is unique in `entitlements`.
- **Another couple's wedding:** the order's owner comes from the session, and the event must be theirs.
- **Grants from the page:** pages still can't grant. Only `supra_order_paid` (service role) and the SQL editor can.

## 5. In the planner and on the pages

- **`config.js` `payments`:** `'bog'`, `'tbc'` or `''`. Empty keeps today's "write to us" everywhere, so the code can
  ship before the bank is ready.
- **`paywall(why)`:**
  - each `planCard` gets a Pay button (`data-pay="standard"` etc.);
  - a pack card pays for that pack;
  - while the order is being made, the button is busy;
  - then the page goes to the bank.
- **Coming back (`?pay=<order>` in `boot()`):**
  - the planner calls `checkout` (check) and shows the result;
  - it reloads `event_access` so the feature opens without a reload;
  - it removes `?pay=` from the address.
- **Your events and the Account page** name plans from `entitlements` as today (P3b). The Account page gets
  "Payments" from `payment_orders`, and the data download includes them.
- **`pricing.html`:** the answer to "How do I pay?" (`ppA3`) becomes "by card in the planner". The plans panel's "Online
  payment is coming soon" (`plSoon`, `plWrite`) shows only while `payments` is empty.
- **Terms (`trmPay`)** and **privacy:** what is kept about a payment: the order, the amount, the bank's order id and
  status, never card details. Payments are kept as long as the law asks for accounting.
- **The mock:**
  - `functions.invoke('checkout')` answers a stand-in bank page on the test server;
  - that page "pays" or "fails" and returns to `?pay=`;
  - `mockcfg.payFail` and `payLate` simulate a refused payment and a slow bank.

## 6. Refunds

At launch, refunds are made in the bank's merchant dashboard (both banks have one). Then `supra_order_refunded(order)`
in the SQL editor stops the plan. A refund button in the planner can come later: BoG has a refund endpoint; TBC's
pages don't show one, so it may stay a dashboard step there.

## 7. Small PRs

1. **E1a** migration 030: `payment_orders`, `supra_price`, `supra_order_new/paid/failed/refunded`, with SQL tests
   (a price for every kind, the checks, paid twice = one grant, a wrong amount refused, refunds stop the plan).
2. **E1b** the Edge Functions `checkout` and `bank-callback` with the Bank of Georgia adapter in `pay.js`, tested in
   the browser with a stand-in bank (signature good and bad, paid, failed, lost callback, retries).
3. **E1c** the planner: Pay buttons in the plans panel, coming back with `?pay=`, `config.js` `payments`, the mock's
   bank page; tests for paid, failed, slow, and with payments off.
4. **E1d** the Account page's payments, the data download, pricing ("Already on Standard? Pro is 20 ₾ more"), terms and privacy text.
5. **E1e** (if needed) the TBC adapter.
6. Then a real payment of 1 ₾ in the bank's test environment, then one real Standard on a test wedding, refunded.

E1a–E1c can be built and tested before the merchant account exists. Switching on (`payments: 'bog'`) waits for it.

## 8. What the owner needs to do or decide

- **Choose the bank** by the offers (fees per payment, monthly costs, how fast money arrives), open a merchant
  (e-commerce) account, and ask for test credentials. Ask for Apple Pay and Google Pay too.
- **Give the credentials to the functions** as secrets (`supabase secrets set …`). They never go into the code,
  chat or `config.js`. For TBC: register the callback address in the merchant dashboard.
- **Upgrades** (decided 2026-12-09): a wedding on Standard moves to Pro for **the 20 ₾ difference**. Still open:
  whether design packs bought before Pro count towards it (suggested: no, they are small and stay owned).
- **Receipts and accounting:** ask an accountant whether card payments online need anything beyond the bank's
  receipt (an invoice with Supra's details, VAT once turnover passes the threshold). `operator` in `config.js` is
  needed before taking money.
- **The pay-what's-shown rule:** prices on the plans panel are the prices charged; changing a price later is a
  migration plus the pages.
