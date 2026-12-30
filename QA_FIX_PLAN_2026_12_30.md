# Store4Riders — QA Bug Fix Plan (Step-by-Step)

> **⚠️ MANDATORY FIRST STEP (EVERY SINGLE FIX):**
> Before touching code for **any** step below, **FIRST follow [.agents/rules/SAFE_CHANGE_PROTOCOL.md](.agents/rules/SAFE_CHANGE_PROTOCOL.md)** (and [.agents/skills/safe-change-guard/SKILL.md](.agents/skills/safe-change-guard/SKILL.md)):
> 1. **Read First:** Read the target file(s) and surrounding code completely.
> 2. **Inspect Related:** Trace all callers, consumers, writers, readers, sibling paths, caches, and existing tests across `frontend/`, `backend/`, and `packages/`.
> 3. **Understand Full Context:** Confirm what already works and what could break (old + new must both work).
> 4. **Fix One Step at a Time:** Implement tightly scoped, robust code handling all edge cases. Do NOT bundle multiple steps together.
> 5. **Self-Verify & Test:** Inspect `git diff`, run `tsc --noEmit` + targeted tests covering old + new flows.
> 6. **Mark Complete ONLY After Passing:** Update the step status to `[/] In Progress` when starting, and mark `[x] Fixed & Verified` in **both** the Status Overview table and that step's section **only after** verification passes.
>
> Also obey [.agents/rules/CODING_STANDARDS.md](.agents/rules/CODING_STANDARDS.md) and [.agents/rules/FILTER_LOGIC_RULE.md](.agents/rules/FILTER_LOGIC_RULE.md).

**Source Report:** 25 rows (17 Live `www.store4riders.com` + 8 Staging `store4rider-official.vercel.app`) → 15 unique items.
**Last Verified Against Codebase:** 2026-12-30 (no code edited yet).

---

## Status Overview

| Step | Bug ID (QA Cases) | Priority | Environment | Type | Status |
|---:|---|---|---|---|---|
| 1 | `BUG-AUTH-001` (`AUTH-FORGOT`) | P2 | Staging (+ Live code) | Code | `[x] Fixed & Verified` |
| 1b | `ADMIN-LOGOUT-REDIRECT` (User-reported) | P2 | Admin Portal (all staff roles) | Code | `[x] Fixed & Verified` |
| 2 | `BUG-ADMIN-003` (`RO3-003`) | P2 | Staging (+ Live code) | Code | `[x] Fixed & Verified` |
| 3 | `BUG-003` (`RSP-051`) | P2 | Live (+ Staging code) | Code | `[x] Fixed & Verified` |
| 4 | `BUG-004 / BUG-UI-003` (`RSP-052`, `GUIDE-1`, `GUIDE-2`) | P2/P3 | Live + Staging | Code + Data | `[x] Fixed & Verified` |
| 5 | `BUG-ADMIN-001` (`PLAN-0155`) | **P1** | Staging (+ Live code) | Code | `[x] Fixed & Verified` |
| 6 | `BUG-002 / BUG-UI-001` (`BR-005`, `UI-03`) | P2 | Live (+ Staging code) | Code | `[x] Fixed & Verified` |
| 7 | `BUG-ADMIN-002` (`RO-088`) | P2 | Staging (+ Live code) | Code (Option B) | `[x] Fixed & Verified` |
| 8 | `BUG-008` (`AUTH-007`) | P2 | Live (+ Staging code) | Code | `[x] Fixed & Verified` |
| 9 | `BUG-UI-002` (`UI-04`, `UI-05`, `UI-06`) | P2 | Staging (intermittent) | Code + Infra | `[x] Fixed & Verified` |
| 10 | `BUG-001` (`C-1B06873232`, `C-792B14CCFC`) | P3 | Live (+ Staging code) | Code / Config | `[x] Fixed & Verified` |
| 11 | `BUG-007` (`TECHNICAL-0001`) | P2 | Live (+ Staging code) | Code | `[/] In Progress` |
| — | `BUG-PERF-001` (`REG004-DESK`, `REG-004`) | P2 | Live | Build / Perf | `[~] Deferred (Benchmark)` |
| — | `BUG-PERF-002` (`REG005-CACHE`, `REG-005`) | P2 | Live | Infra (S3 / CloudFront) | `[~] Manual Infra` |
| — | `BUG-006` (`CATALOG-0048`) | P2 | Live | DB Content | `[~] Manual Content` |
| — | `BUG-005` (`CATALOG-0043`, `0044`, `0045`) | P2 | Live | SEO Data | `[-] Skipped (Per User)` |

Legend: `[ ] Pending` · `[/] In Progress` · `[x] Fixed & Verified` · `[~] Infra/Content/Benchmark` · `[-] Skipped`

---

## Step 1 — `BUG-AUTH-001`: Admin Forgot Password Broken Link (+ `admin.` Subdomain Rewrite)
- **Status:** `[x] Fixed & Verified` (2026-12-30: `tsc --noEmit` passed; `client.test.ts` & `AdminLogin.test.tsx` 14/14 passed)
- **QA Case:** `AUTH-FORGOT` (P2, Staging `/admin/rider-staff-gate` — also affects Live)
- **Root Cause:**
  - `frontend/src/core/api/client.ts:12-18` — `getAdminLoginPath()` returns `/admin/${secretPath}?expired=true` (or `/${secretPath}?expired=true` on `admin.` host).
  - `frontend/src/modules/admin/components/AdminLogin.tsx:111` appends `/forgot-password` onto that query string, producing `/admin/rider-staff-gate?expired=true/forgot-password`.
  - Sibling gap in `frontend/src/proxy.ts:242-246` — on `admin.` subdomain, only `/${secretPath}` is rewritten to `/admin/${secretPath}`; `/${secretPath}/forgot-password` and `/${secretPath}/reset-password/*` are not rewritten.
  - Sibling gap in `frontend/app/admin/[secretPath]/forgot-password/page.tsx:40` — `loginHref` is hardcoded to `/admin/${secretPath}`.
- **What Could Break:**
  - Do **NOT** remove `?expired=true` from `getAdminLoginPath()` — used by 4 session-expiry redirect callers: `client.ts:130`, `useAuth.ts:158`, `useAuth.ts:188`, `AdminAuthGuard.tsx:97`.
- **Safe Fix:**
  1. Keep `getAdminLoginPath()` unchanged.
  2. Add `getAdminForgotPasswordPath()` in `frontend/src/core/api/client.ts` returning `/${secretPath}/forgot-password` on `admin.` host and `/admin/${secretPath}/forgot-password` otherwise (no query string).
  3. Update `AdminLogin.tsx:111` to use `getAdminForgotPasswordPath()`.
  4. Extend `frontend/src/proxy.ts` (`host.startsWith("admin.")` branch) to rewrite `/${secretPath}/forgot-password` and `/${secretPath}/reset-password/:path*` to `/admin/${secretPath}/...`.
  5. Make `loginHref` on `forgot-password/page.tsx` host-aware (or use `useEffect`/header check without hydration mismatch).
- **Edge Cases:** Custom `ADMIN_SECRET_PATH`, `www.` vs `admin.` host, clicking Back to Login from Forgot Password.
- **Verification:**
  - Unit test for `getAdminForgotPasswordPath()` + `AdminLogin` Forgot Password link href (does not contain `?expired=true`).
  - `pnpm --filter frontend exec tsc --noEmit`
  - Manual check: open `/admin/rider-staff-gate`, click **Forgot Password?**, confirm OTP recovery form renders.

---

## Step 1b — `ADMIN-LOGOUT-REDIRECT` (User-Reported): Admin / Staff Logout Redirects to Admin Login Gate
- **Status:** `[x] Fixed & Verified` (2026-12-30: `tsc --noEmit` passed; `useAuth.logout.test.ts` 3/3 & `AdminSidebar.test.tsx` 9/9 passed)
- **Root Cause:** `frontend/src/core/hooks/useAuth.ts:223-239` hardcoded `router.replace("/")` and called `logoutStore()` without scope on deliberate logout.
- **Fix:** Pass active portal `scope` (`"admin"` or `"customer"`) to `logoutStore(scope)`, clear user cart binding only for customer storefront logout, and redirect admin/staff logout to `getAdminBasePath()` (`/admin/${secretPath}` or `/${secretPath}` on `admin.` host, without `?expired=true`). Customer logout still redirects to `/`.

---

## Step 2 — `BUG-ADMIN-003`: Admin Coupons Status Toggle Accessibility
- **Status:** `[x] Fixed & Verified` (2026-12-30: `tsc --noEmit` passed; `AdminCoupons.test.tsx` 1/1 passed)
- **QA Case:** `RO3-003` (P2, Staging `/admin/coupons` — also affects Live)
- **Root Cause:**
  - `frontend/src/modules/admin/components/AdminCoupons.tsx:517-529` renders the table status toggle as a bare `<button type="button">` with only a decorative `<span>` (no `role="switch"`, no `aria-checked`, no `aria-label`, and `focus:outline-none`).
  - Modal checkbox at lines `1117-1125` already uses a proper `<label><input type="checkbox" /></label>`.
- **What Could Break:** Minimal risk. Do not alter `handleToggleStatus(coupon)` logic.
- **Safe Fix:**
  1. Add `role="switch"`, `aria-checked={Boolean(coupon.isActive)}`, and `aria-label={`Toggle status for coupon ${coupon.code}`}` to the table toggle button.
  2. Replace bare `focus:outline-none` with visible keyboard focus style (`focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2`).
- **Edge Cases:** Active vs inactive state announced correctly; distinct accessible name per row using `coupon.code`; keyboard `Space`/`Enter` focus ring visible.
- **Verification:**
  - Add/run component test checking `getByRole("switch", { name: /Toggle status for coupon/i })` and `aria-checked`.
  - `pnpm --filter frontend exec tsc --noEmit`

---

## Step 3 — `BUG-003`: Guides Search Input Accessible Label
- **Status:** `[x] Fixed & Verified` (2026-12-30: `tsc --noEmit` passed; `guides.test.tsx` 21/21 passed; also labeled sibling newsletter & comment inputs in `GuideDetailModule.tsx`)
- **QA Case:** `RSP-051` (P2, Live `/guides` — also affects Staging)
- **Root Cause:**
  - `frontend/src/modules/guides/components/GuidesHubModule.tsx:189-196` search `<input>` relies on `placeholder` only (0 associated labels, no `aria-label` or `aria-labelledby`).
- **What Could Break:** Minimal risk. Check sibling guides modules (`GuidesCategoryModule`, `GuidesAuthorModule`) for any other unlabeled search input.
- **Safe Fix:**
  1. Add `id="guides-search-input"` (or `useId()`) and `<label htmlFor={...} className="sr-only">Search guides</label>`.
  2. Keep visual layout unchanged.
- **Edge Cases:** Clear button accessible name; no duplicate IDs; no SSR hydration mismatch (use `useId()` rather than `Math.random()`).
- **Verification:**
  - Add assertion in `frontend/src/modules/guides/__tests__/guides.test.tsx` (`getByRole("textbox", { name: /search guides/i })`).
  - Run guides test suite + `tsc --noEmit`.

---

## Step 4 — `BUG-004 / BUG-UI-003`: Guides Double-Encoded HTML Entities (`&#039;` / `&amp;#039;`)
- **Status:** `[x] Fixed & Verified` (2026-12-30: `shared-utils`, `backend`, `frontend` typechecks passed; `guides.test.tsx` 22/22 passed)
- **QA Cases:** `RSP-052`, `GUIDE-1`, `GUIDE-2` (P2/P3, Live + Staging `/guides`)
- **Root Cause:**
  - `frontend/src/modules/guides/data/guides-data.ts:145` & `:175` contain literal `&#039;` in descriptions.
  - `GuideCard.tsx:36,98`, `GuideDetailModule.tsx:183,276`, `GuidesCategoryModule.tsx:130,132`, and JSON-LD `guides/utils/schema.ts:95,191` render raw `excerpt`/`description` directly as JSX text or JSON-LD strings (React escapes `&` → `&amp;#039;`).
  - Existing entity replacement logic already exists in `frontend/src/core/utils/seo-schema.ts:73-87` (`cleanText`) and `frontend/src/modules/guides/utils/schema.ts:14-28` (`stripHtmlToText`).
- **What Could Break:**
  - Fixing only `GuideCard.tsx` leaves `GuideDetailModule`, `GuidesCategoryModule`, and JSON-LD still broken.
  - Never use `dangerouslySetInnerHTML` for plain-text excerpts (XSS risk).
- **Safe Fix:**
  1. Extract/add a safe plain-text `decodeHtmlEntities(input?: string): string` helper (reusing existing replacement map; run up to 2 bounded passes so `&amp;#039;` → `&#039;` → `'`, plus numeric decimal/hex entities like `&#39;`, `&#x27;`, `&rsquo;`, `&nbsp;`, `&quot;`, `&lt;`, `&gt;`, `&amp;`).
  2. Apply it in `GuideCard`, `GuideDetailModule`, `GuidesCategoryModule`, and `guides/utils/schema.ts` (and reuse in `cleanText` / `stripHtmlToText` if zero behavior drift).
  3. Clean the literal `&#039;` strings in `frontend/src/modules/guides/data/guides-data.ts:145,175`.
  4. Provide a safe one-off MongoDB check/update note for live `blogposts` docs containing `&#039;` / `&amp;#039;` in `excerpt`.
- **Edge Cases:** Single-encoded (`&#039;`), double-encoded (`&amp;#039;`), literal `<script>` text stays escaped when rendered as React text child, `null`/`undefined`/empty excerpt.
- **Verification:**
  - Add regression tests in `guides.test.tsx` for both `India&#039;s` and `doesn&amp;#039;t` across `GuideCard`, `GuideDetailModule`, and JSON-LD schema output.
  - Run `guides.test.tsx` + `tsc --noEmit`.

---

## Step 5 — `BUG-ADMIN-001` (P1): Admin Products Search Returning Unrelated Catalog Entries
- **Status:** `[x] Fixed & Verified` (2026-12-30: `backend` & `frontend` `tsc --noEmit` passed; `product.validator.test.ts` 27/27, `product.filter.test.ts` 22/22, `product.catalog-filters.test.ts` 6/6 passed)
- **QA Case:** `PLAN-0155` (**P1**, Staging `/admin/products?category=riding-gear` — also affects Live)
- **Root Cause:**
  - `backend/src/core/utils/fuzzySearch.ts:672-706` — `correctTypo("ridepro")` allows Levenshtein distance `2` for length `>= 5`. `levenshteinDistance("ridepro", "rider") === 2` (delete `p`, `o`), and `"rider"` is in `MOTORCYCLE_VOCABULARY` (line `59`).
  - `backend/src/modules/product/product.validator.ts:871-914` runs `resolveFuzzySearchTerms()` + `buildSearchTermConditions()` for `isAdmin === true` too, so `"rider"` matches `categoryHierarchy.name`, `displayCategory`, and `magentoCategories` across **543 unrelated products** (e.g., Axor helmets, Raida bike cover).
  - `frontend/src/modules/admin/components/AdminProducts.tsx:338-350` fires a live uncached backend request on every keystroke with no debounce.
- **What Could Break:**
  - Do **NOT** break storefront typo tolerance (`"helmt"` → `"helmet"`) in `fuzzySearch.ts`.
  - Keep `directSkuCondition` nested inside `andConditions.push({ $or: [directSkuCondition, wordSearchAnd] })` — asserted by `backend/src/modules/product/__tests__/product.validator.test.ts:150-160`.
  - Preserve `variants.sku` matching — used by `AdminProducts.tsx:807-823` inline `↳ Variant: SKU` highlight.
  - Keep regex escaping for special characters (`+`, `(`, `)`, `[`, `]`).
- **Safe Fix:**
  1. In `product.validator.ts`, branch when `isAdmin === true`:
     - Do **not** call `resolveFuzzySearchTerms()` or search `categoryHierarchy.name` / `displayCategory` / `magentoCategories` / `categorySlugs`.
     - Split `cleanSearch` into escaped literal tokens and require every token (`$and`) to match any of `name`, `brand`, `sku`, or `variants.sku` (case-insensitive regex).
     - Keep `directSkuCondition` nested inside `{ $or: [directSkuCondition, wordSearchAnd] }` to satisfy existing contracts and `product.validator.test.ts`.
  2. In `AdminProducts.tsx`, add a 300ms debounced search state before calling `useAdminProducts` (keep input value immediate for smooth typing; reset `page` to `1` on debounced search change).
- **Edge Cases:** `"ridepro"` returns 0 (or only real RidePro products), multi-word `"Axor Apex"`, exact parent SKU, child variant SKU (`CHILD-SKU-M`), brand name search, regex special chars, empty/whitespace search, combining `search` + `category=riding-gear`.
- **Verification:**
  - Add regression tests in `backend/src/modules/product/__tests__/product.validator.test.ts` (admin search `"ridepro"` must NOT produce `"rider"` or category regex conditions; storefront `"helmt"` still corrects to `"helmet"`).
  - Run `product.validator.test.ts` + `product.filter.test.ts` + `tsc --noEmit` on both backend and frontend.

---

## Step 6 — `BUG-002 / BUG-UI-001`: Storefront Price Sort (`price-asc` / `price-desc`) Uses Effective Payable Price
- **Status:** `[x] Fixed & Verified` (2026-12-30: `backend` `tsc --noEmit` passed; 4/4 test files, 70/70 tests passed)
- **QA Cases:** `BR-005`, `UI-03` (P2, Live `/search?q=helmet&sort=price-asc` & `/motorcycle-helmets?sort=price-asc`)
- **Root Cause:**
  - `backend/src/modules/product/product.validator.ts:924-927` maps `price-asc` / `price-desc` to `{ basePrice: 1/-1, _id: -1 }` (MRP/list price) instead of effective payable price.
- **What Could Break:**
  - `product.filter.test.ts:141` and `:296` assert `result.sort` equals `{ basePrice: 1, _id: -1 }` and `{ basePrice: -1, _id: -1 }`.
  - `product.pagination-cache.test.ts:56-85` mocks `ProductModel.find()` for `createdAt` sort.
  - **Do NOT touch** size/color `$or` filters or `getAggregations` hybrid faceting (`FILTER_LOGIC_RULE.md`).
  - Existing Redis cache key prefix `products_v27_` in `product.service.ts:439` would serve stale sort order.
- **Safe Fix:**
  1. Keep `ProductValidator.validateListQuery()` returning `{ basePrice: 1/-1, _id: -1 }`.
  2. In `ProductRepository.findAll()` (`backend/src/modules/product/product.repository.ts`), ONLY when `sort` has `basePrice: 1 | -1`, run a MongoDB aggregation pipeline:
     - `$match: filters`
     - `$addFields: { __effectiveSortPrice: ... }` using the exact same IST (`Asia/Kolkata`) active `specialPrice` rule (valid when `specialPrice > 0`, `specialPrice < basePrice` or `basePrice <= 0`, `from <= todayUtcMidnight <= to`, and `from <= to`); fallback to `basePrice`, and if `basePrice <= 0`, fallback to min active variant price (preferring in-stock variants when available).
     - `$sort: { __effectiveSortPrice: dir, _id: -1 }`
     - `$skip: safeSkip`, `$limit: limit`
     - `$project` excluding `__effectiveSortPrice` and matching `PRODUCT_LIST_PROJECTION`.
  3. Keep the existing `ProductModel.find()` path untouched for all other sorts (`createdAt`, `avgRating`, `salesCount`, etc.).
  4. Bump cache prefix in `backend/src/modules/product/product.service.ts:439` from `products_v27_` to `products_v28_`.
  5. Check `sort=price-asc` / `price-desc` on `/search` (`SearchService`) too so `/search?q=helmet&sort=price-asc` and `/motorcycle-helmets?sort=price-asc` both follow the exact same pipeline.
- **Edge Cases:** Mixed discounted & non-discounted products, expired `specialPrice`, future `specialPriceFromDate`, reversed date window (`from > to`), `specialPrice >= basePrice`, `basePrice: 0` configurable products, `price-desc` symmetry, tie-breaking stability (`_id: -1`) across pagination pages, zero-price products sorted cleanly (do not crash on `null`/`undefined`).
- **Verification:**
  - New unit/integration tests covering mixed discounts, expired/future `specialPrice`, variant-only prices, `price-asc` & `price-desc`, and pagination stability.
  - Run `product.filter.test.ts`, `product.pagination-cache.test.ts`, `product.aggregations-stock.test.ts`, and `backend` `tsc --noEmit`.

---

## Step 7 — `BUG-ADMIN-002`: Admin Products Price Filter (`₹2000–₹3000`) & Price Column Parity
- **Status:** `[x] Fixed & Verified` — **Option B** (2026-12-30: `backend` & `frontend` `tsc --noEmit` passed; backend 56/56 & `AdminProducts.status-stock.test.tsx` 3/3 passed)
- **QA Case:** `RO-088` (P2, Staging `/admin/products` — also affects Live)
- **Root Cause:**
  - `backend/src/modules/product/product.category-constants.ts:2400-2403`: when `isAdmin === true`, `buildPriceRangeFilterCondition` matches raw `variants.price` and `variants.specialPrice` (without date guards or lower-than-base checks).
  - `frontend/src/modules/admin/components/AdminProducts.tsx:829` renders only `product.specialPrice || product.basePrice || 0` (ignores expired `specialPrice` dates and hides variant price ranges).
- **Decision Required (Pick A or B before coding):**
  - **Option A:** Restrict admin price filter (`isAdmin === true`) strictly to the product's displayed effective price (so every row strictly satisfies `minPrice <= shownPrice <= maxPrice`).
  - **Option B:** Keep variant price matching (so admins can find a product that has a `₹2499` variant), AND clearly show the min–max variant price range / *"Variant in range"* badge in `AdminProducts.tsx` + fix expired `specialPrice` rendering using `resolveActiveSpecialPrice`.
- **What Could Break:** Do **NOT** alter the `!isAdmin` branch (protects storefront SEO price pages like `helmets-between-rs-5000-6000`).
- **Edge Cases:** Expired `specialPrice`, `Price From > Price To`, `0`/negative bounds, configurable products with `basePrice: 0`.
- **Verification:** Targeted tests for `buildPriceRangeFilterCondition(..., true)` + storefront `false` parity check + `tsc --noEmit`.

---

## Step 8 — `BUG-008`: Readable Variant Label on Order History, Order Details & Exchanges
- **Status:** `[x] Fixed & Verified` (2026-12-30: `shared-utils`, `backend`, `frontend` typechecks passed; `order.variant-label.test.ts` 2/2 & `OrderDetails.test.tsx` 13/13 passed)
- **QA Case:** `AUTH-007` (P2, Live `/account/orders` & Order Details — also affects Staging)
- **Root Cause:**
  - Writers: `backend/src/modules/order/order.service.ts:1489-1497` does not save a `variantLabel` snapshot on `orderItems`; `IOrderItem` and `IExchangeItem` in `packages/shared-types/src/order.types.ts:42-112` lack `variantLabel?: string`.
  - Readers: `OrderController.myOrders` (`order.controller.ts:88`) and `OrderController.getById` (`order.controller.ts:106-114`) return raw orders without resolving variant attributes (unlike `getRetryOrderSummary` at `order.service.ts:3159-3188`, which already resolves `selectedColor` / `selectedSize`).
  - UI: `OrderHistory.tsx:437-439`, `OrderDetails.tsx:1248` (exchange items), and `OrderDetails.tsx:1878-1882` render raw `item.variantId`.
- **What Could Break:**
  - **NEVER mutate or clear `variantId`** — required by `ProductRepository.incrementStock()`, `EditOrderItemsModal.tsx`, `useCheckout.ts`, and `analytics.ts`.
  - **Preserve legacy readable strings in `variantId`** — `OrderDetails.test.tsx:35` stores `"Size: L"` in `variantId`.
- **Safe Fix:**
  1. Add optional `variantLabel?: string` to `IOrderItem` & `IExchangeItem` (`packages/shared-types/src/order.types.ts` and `backend/src/modules/order/order.model.ts`).
  2. Add a small shared helper (e.g. `formatVariantAttributesLabel(attributes)` + `isRawObjectId(value)`) to format `{ color, size, ... }` cleanly into e.g. `"Matte Black / L"`.
  3. **Writer:** Populate `variantLabel` at order creation (`order.service.ts:1489`) and exchange creation paths when matched variant/child attributes exist.
  4. **Reader:** Add batched `OrderService.enrichOrderVariantLabels(orders)` (using `$in` lookup, avoiding N+1) called in `OrderController.myOrders` and `OrderController.getById` for historical orders lacking `variantLabel`.
  5. **UI:** Update `OrderHistory.tsx`, `OrderDetails.tsx` (both line items and exchange items), and check `ExchangeOrderModal.tsx` to display `item.variantLabel || (!isRawObjectId(item.variantId) ? item.variantId : undefined)`.
- **Edge Cases:** Raw 24-char hex ObjectId (hidden if product/variant deleted), SKU stored in `variantId` (resolved to readable label when product exists), legacy `"Size: L"` string preserved, multi-attribute variants (size + color), simple products with no variant, guest/retry summary parity.
- **Verification:**
  - Run `frontend/src/modules/account/components/__tests__/OrderDetails.test.tsx` + add cases for raw hex `variantId` with & without `variantLabel`.
  - Backend unit test for `enrichOrderVariantLabels` confirming `variantId` is never mutated.
  - `tsc --noEmit` on `shared-types`, `backend`, and `frontend`.

---

## Step 9 — `BUG-UI-002`: Storefront Catalogue `"Failed to load products"` Guard & Retry UI
- **Status:** `[x] Fixed & Verified` (2026-12-30: `frontend` `tsc --noEmit` passed; `ProductsPageModule.error.test.tsx` 2/2 & `SidebarFilters.test.tsx` 15/15 passed; staging infra env/CORS/429 check still recommended as ops step)
- **QA Cases:** `UI-04`, `UI-05`, `UI-06` (P2, Staging-only intermittent on `/motorcycle-helmets`, `/products`, `/bike-spares`)
- **Root Cause:**
  - `frontend/src/modules/catalog/components/ProductsPageModule.tsx:535` renders `if (error) return <div ...>Failed to load products</div>` — discarding valid SSR `data` on any transient client refetch error (and provides no Retry button).
  - `frontend/src/core/hooks/useProducts.ts:255` sets `initialDataUpdatedAt: 0`, forcing an immediate refetch on mount after SSR.
  - Staging infra (`store4rider-official.vercel.app`) likely hits intermittent cold starts, timeouts, CORS, or 429 rate limits against backend.
- **What Could Break:** Do not disable client refetch globally in `useProducts.ts` (would risk stale stock/price after 60s ISR cache).
- **Safe Fix:**
  1. In `ProductsPageModule.tsx:535`, guard with `if (error && !data)` so SSR-rendered products remain visible if a background refetch fails.
  2. Replace dead red text div with a clean error state + **Retry** button (`refetch()`) matching `CODING_STANDARDS.md` §10.2.
  3. Checklist (manual/ops): verify Vercel staging env vars (`API_URL`, `NEXT_PUBLIC_API_URL`), backend CORS origin `https://store4rider-official.vercel.app`, and backend logs for 429/5xx/timeouts.
- **Edge Cases:** Real empty/error with no SSR data shows Retry UI; transient refetch error with existing SSR data keeps products visible; clicking Retry recovers cleanly.
- **Verification:** Add/run component test for `ProductsPageModule` error+data vs error+no-data states + `tsc --noEmit`.

---

## Step 10 — `BUG-001`: Legacy `/products/:slug` Clean HTTP Redirect
- **Status:** `[x] Fixed & Verified` (2026-12-30: `next build` compiled + TypeScript + 135/135 static pages passed [note: Windows sandbox `EPERM` only on `output: 'standalone'` symlink trace]; live `next start` probe verified 308 redirects, query preservation, `ls2-ff320`/`ls2-ff800` overrides, `/products` 200, `/products/products` no loop, and `.html` chain)
- **QA Cases:** `C-1B06873232`, `C-792B14CCFC` (P3, Live `/products/bluarmor-c60-bluetooth-communicator`, `/products/ls2-mx436-pioneer-ii-rally-matt-adventure-helmet`)
- **Root Cause:**
  - `frontend/app/products/[slug]/page.tsx:12-15` calls `permanentRedirect('/${slug}')` inside a route wrapped by `app/loading.tsx` and `app/products/[slug]/loading.tsx`. Streaming boundaries can emit HTML instead of a bare HTTP 301/308 redirect header, causing crawlers to report missing `<link rel="canonical">`.
- **What Could Break:**
  - Placing a wildcard `/products/:slug` redirect **before** lines `70-77` in `frontend/next.config.js` would break custom destinations for `/products/ls2-ff320-stream-ii` and `/products/ls2-ff800-storm-ii`.
- **Safe Fix:**
  1. In `frontend/next.config.js`, append `{ source: '/products/:slug', destination: '/:slug', permanent: true }` **after** the two specific `/products/ls2-...` redirects.
  2. Keep `/products` (no slug) and query strings (`?color=...&size=...`) working cleanly.
- **Edge Cases:** Specific `ls2-ff320-stream-ii` / `ls2-ff800-storm-ii` redirects still win; `/products?category=...` is unaffected; query parameters preserved; target `/${slug}` page has valid HTTPS `<link rel="canonical">`.
- **Verification:** Local production build (`next build` + `next start`) + `curl -sS -o /dev/null -D -` verifying HTTP 308/301 headers and `Location` for all 3 URLs.

---

## Step 11 — `BUG-007`: Soft 404 Returning Real HTTP `404`
- **Status:** `[/] In Progress`
- **QA Case:** `TECHNICAL-0001` (P2, Live `/qa-nonexistent-product-20261229-verify`)
- **Root Cause:**
  - Live returned HTTP `200` with `<title>Page Not Found | Store4Riders</title>` — emitted from `frontend/app/[...categorySlug]/page.tsx:704` (NOT `app/not-found.tsx:5` which uses `"404 - Page Not Found | Store4Riders"`).
  - `app/loading.tsx` and `app/[...categorySlug]/loading.tsx` introduce Suspense streaming boundaries that commit HTTP `200` before `CategoryPage` throws `notFound()`.
- **What Could Break:**
  - Deleting `app/[...categorySlug]/loading.tsx` breaks `loading.test.tsx` and causes white flashes on SPA navigation.
  - Calling `notFound()` in `generateMetadata()` **without** first checking `urlRedirects` and `-2` product fallback redirects turns valid 301 redirects into 404s.
- **Safe Fix:**
  1. Keep `loading.tsx` intact.
  2. Extract shared resolution logic (product / category / policy / `urlRedirects` / `-2` slug fallback) in `frontend/app/[...categorySlug]/page.tsx` using React `cache()` so `generateMetadata` and `CategoryPage` don't double-fetch.
  3. Test locally against `next build && next start` with `curl -sS -o /dev/null -D -` whether calling `notFound()` inside `generateMetadata()` returns a real HTTP `404` (and renders `app/not-found.tsx`). If Next 16.3.5 + `loading.tsx` still forces HTTP `200`, adjust only the minimal streaming boundary needed and re-verify `loading.test.tsx` + SPA transitions.
- **Edge Cases:** Real nonexistent slug → HTTP `404`; draft/archived product → HTTP `404`; valid `urlRedirects` entry → HTTP `301`; `-2` slug fallback → HTTP `308/301`; valid product, category, nested category, and policy pages → HTTP `200` with canonical metadata.
- **Verification:**
  - Run `frontend/app/[...categorySlug]/__tests__/loading.test.tsx`.
  - Local `next build` + `next start` + `curl -D -` checks for nonexistent route (404), redirect route (301/308), valid product (200), valid category (200).

---

## Deferred / Infra / Content / Skipped Items

### `[~]` `BUG-PERF-001` — Desktop CSS Render Blocking (`REG004-DESK`, `REG-004`, P2, Live)
- Two shared Next.js CSS chunks in `<head>` (Tailwind + `next/font` Inter/Poppins in `frontend/app/layout.tsx`).
- Risk of naive async CSS: FOUC / CLS regressions.
- Action: Benchmark `experimental.inlineCss` in a staging build on Next 16.3.5 and compare desktop + mobile PSI (FCP, LCP, CLS) before enabling in production.

### `[~]` `BUG-PERF-002` — Two CloudFront Images Missing Cache Headers (`REG005-CACHE`, `REG-005`, P2, Live)
- Upload code (`backend/src/core/aws/S3Service.ts:28`, `backend/src/core/storage/s3.ts:42,138`) already sets `CacheControl` for new uploads.
- Action: Backfill `Cache-Control: public, max-age=31536000, immutable` metadata on existing versioned S3 objects (or attach a CloudFront Response Headers Policy scoped to versioned/hashed paths only). Re-run `HEAD` check and PSI cache audit.

### `[~]` `BUG-006` — Amaroq Viktor Description Content Mismatch (`CATALOG-0048`, P2, Live)
- Product description references *"Amaroq Valiant 12 inches full size boots..."*.
- Action: Confirm manufacturer spec for *Amaroq Viktor Mid Ankle Boots* and update `description` (also check `shortDescription` / FAQs) in Admin / MongoDB.

### `[-]` `BUG-005` — Advertised Title Price Consistency (`CATALOG-0043`, `0044`, `0045`, P2, Live)
- **Skipped per user confirmation** — `metaTitle` values were written intentionally by the admin for SEO. Do not modify DB titles or strip prices in `buildProductMetadata`.

---

## Final Regression Verification Gate (After All Approved Steps)

- [ ] `git diff` reviewed across all touched files (zero unrelated edits, zero mock fallbacks, zero `console.log`).
- [ ] `packages/shared-types` typecheck / build passes (if Step 8 modifies `order.types.ts`).
- [ ] `backend`: `tsc --noEmit` + Vitest suite for `product` & `order` modules passes.
- [ ] `frontend`: `tsc --noEmit` + Vitest suite for `guides`, `account`, `admin`, `catalog`, and `[...categorySlug]` passes.
- [ ] `frontend` production build (`next build` + `next start`) verified with `curl -D -` for Steps 10 & 11.
- [ ] Re-test checklist prepared for QA on Staging & Live after deployment.
