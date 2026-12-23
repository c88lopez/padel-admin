# Padel Club Admin

A database-backed admin dashboard for managing padel clubs (court reservations, customers, coaches/classes, tournaments, inventory, sales, users, settings, appearance). Real Postgres persistence, Better Auth sessions, role-based permissions, per-club scoping, a Spanish-only UI, an AI assistant, Prometheus metrics, and JSON logs with OpenTelemetry traces.

## Stack

- **Framework**: TanStack Start (SSR) + `@tanstack/react-router` file-based routing
- **UI**: shadcn/ui (`radix-rhea` style, olive base) + Tailwind CSS v4, `@tabler/icons-react`
- **Auth**: Better Auth (email/password sessions in Postgres)
- **Database**: Postgres + Drizzle ORM (`pg` driver)
- **Data/forms**: TanStack server functions, `@tanstack/react-table`, `react-hook-form` + `zod`, `recharts`, `date-fns`
- **AI**: Vercel AI SDK (`ai`) via AI Gateway
- **Tooling**: React 19, TypeScript, Vite, Bun, Vitest, Playwright

## Commands

```bash
bun run dev        # Dev server on port 3003
bun run build      # Production build
bun run test       # Unit/component tests (vitest)
bun run lint       # oxlint
bun run typecheck  # tsc --noEmit
bun run format     # Prettier write
bun run db:generate # SQL migration from src/db/schema/ (commit drizzle/)
make -C .. tunnel  # the workspace's tunnel: cluster Postgres on localhost:5432 (keep it running)
make dev-reset     # empty padel_admin_dev and seed it clean: Default Club + logins only (first time too)
make run           # migrate padel_admin_dev, then the dev server on it
make test          # unit + integration (padel_admin_test)
make test-e2e      # Playwright (wipes and reseeds padel_admin_e2e)
```

Single unit test: `bun run test -- path/to/file.test.tsx`. No local database: development uses its own databases on the cluster's Postgres through `make tunnel` (first time: `make dev-setup`, then `make dev-reset`), as `padel_admin_dev`, a user that can't reach the deployed app's `padel_admin`. Never `db:push` to the cluster; schema changes are migrations, applied on deploy.

## Deployment

Runs in the home Kubernetes cluster at http://default.homelab.home.arpa:30084 (each organization on `<slug>.homelab.home.arpa:30084`; locally `http://default.localhost:3003`), like the workspace's other services: a merge to `main` releases `v0.x.y` (CI), Argo CD Image Updater commits the tag to `k8s/kustomization.yaml`, and Argo CD deploys it after the PreSync migrate Job. `k8s/` is the deployment; the `Makefile` has the cluster tasks (`secrets`, `status`, `logs`, `restart`).

## Layout

```
src/
  routes/        # File-based routes; api/* are REST/handler routes
  components/     # App components + create/edit "drawers"
  components/ui/  # shadcn/ui primitives
  db/             # Drizzle schema, migrate/seed/reset scripts
  lib/            # server functions, auth, permissions, domain logic, ai/
  hooks/          # shared hooks
  styles.css      # Tailwind v4 theme tokens (OKLCH)
```

## Activities (multi-activity clubs)

Clubs offer one or more **activities** (padel and pilates; football and swim planned). Each activity is a row in the `activity` table pointing at a code-defined **template** in `src/lib/activities/templates.ts`. A template combines generic building blocks (`bookings`, `sessions`, `competitions`, `levels`) with defaults; the row stores the club's name override, enabled flag and config overrides (resolved by `resolveActivityConfig` in `src/lib/activities/config.ts`).

- Navigation entries declare the `block` they need (`src/lib/navigation.ts`); the sidebar and command palette only show entries whose block an active activity provides. In the sidebar, `sidebarGroup: "activity"` entries (reservations, coaches, classes, tournaments) are repeated in one group per active activity, named after it; entries with `activityFilter` link with `?activity=<id>`, which their page reads as its activity filter. The Customers group has one `/customers?activity=<id>` item per active activity, labelled with that activity's word for its customers. Dashboard and Inventory stay club-wide.
- `ensureDefaultActivities(clubId)` (`src/lib/activities.server.ts`) gives a club padel when it has no activities. It runs on club creation and lazily on reads, so it also covers databases baselined without running migration backfills.
- Only the app's owners create organizations (`/api/platform/organizations`, with their first Owner), create, rename and delete clubs (`/api/platform/organizations/:organizationId/clubs`, which also seeds a new club's default activity, spaces and reservation settings) and enable/disable activities, through the hidden platform API (`PUT …/clubs/:clubId/activities/:templateKey` with `{ "active": bool }`, `GET …/activities` to inspect). The first enable also creates the activity's default spaces. Templates marked `available: false` (for ones whose building blocks aren't built yet) can't be enabled, and a club must keep at least one enabled activity. e2e enables pilates only on North Branch, so the Default Club the other specs use stays padel-only. Club admins can only rename activities in Settings → Activities.
- Spaces: the bookable place is a `space` row (`src/lib/spaces.server.ts`) with a `type` and an `indoor` flag. Don't name new code or tables after courts; "Court" is only the padel type's label.
  - Space types are code-defined in `src/lib/activities/spaces.ts` (`court`, `studio`, …) with their Spanish name ("Pista", "Sala"). Show spaces with `spaceDisplayName` / `spaceNumberLabel` / `spaceNoun`, never a hardcoded "Pista" or "Court".
  - A template's `spaces` says which types its spaces can be (first = default) and how many a club starts with (`defaultCount`). `seedActivitySpaces` creates them when a club gets the activity (club creation, seeding, first enable through the platform API).
  - Spaces belong to an activity (`activity_id`) and are numbered per activity (`sortOrder`: Court 1–4 and Studio 1 coexist). `linkUnassignedSpaces` links legacy rows lazily.
  - A space holds one thing at a time: reservations and classes can't overlap on it, in either direction. Every write goes through `assertSpaceFree` / `findSpaceConflict` (reservations, classes, the AI tool); existing overlapping rows aren't touched.
  - A space can only be used for the blocks its activity provides: filter lists with `spacesForBlock` (reservations: `bookings`, classes: `sessions`) and enforce it with `assertSpaceBookable(clubId, spaceId, block)`.
  - Managed in Settings → Spaces, one section per active activity. Booking length options come from the space's activity config (`bookingDurations`).
- Classes belong to an activity (`coach_class.activity_id`, set from the class's space) and have an optional `capacity` (null = no limit; defaults to the activity's `sessions.defaultCapacity`). Customers sign up through `coach_class_attendee` (Attendees in a class's row menu). Sign-ups and capacity changes lock the class row (`SELECT … FOR UPDATE`) before counting, so the last place can't be taken twice and the capacity can't drop below who's signed up. Data access is in `classes.server.ts` (one-off classes and shared helpers), `class-series.server.ts` (creating and filling series), `class-series-edit.server.ts` (scoped edits and deletes) and `class-attendees.server.ts` (sign-ups). What any series shares, free of its table, is in `src/lib/series.ts` (rule ↔ columns, horizon, series errors, scopes, `planReconcile`, `planScopedDelete`), the DB writes every series table shares (locking, ending, scoped deletes, moving kept occurrences, filling ahead) in `series-store.server.ts`, and series tables build their rule columns and checks with `recurrenceColumns`/`recurrenceChecks` (`src/db/schema/recurrence.ts`). The class form's spaces, durations (`sessionDurations`) and coaches follow the chosen activity.
- Coaches belong to the **organization**, not a club: every club picks from the same list, and edits or deletes apply everywhere (the drawer says so). A phone's digits identify a coach (`phone_key`, `phoneKey` in `src/lib/person-keys.ts`): a second coach with the same number is refused (`errors.coach.phoneTaken`). Data access in `coaches.server.ts`; every write that takes a coach id checks it with `requireOrganizationCoach`, since foreign keys ignore RLS.
  - `coach_activity` lists the **templates** each coach teaches (`padel`, `pilates`), since a club's activity ids mean nothing in another club. A class's coach must teach its activity's template (`assertCoachTeaches`). With one activity that runs classes, new coaches get it automatically and the UI hides the choice; with several, it's picked in the coach form. An update only replaces the templates the editing club runs, so ones it doesn't (or has disabled) survive.
  - A coach teaches one class at a time across the organization: class writes call `assertCoachFree` (`coach-availability.server.ts`) inside their transaction, which locks the coach and reads every club's classes through the `coach_busy_slots` SQL function (see `drizzle/CLAUDE.md`). Edits ignore the classes being edited; filling a series ahead skips a busy date like a taken space. Clubs are assumed to share a time zone (times compare as wall-clock).
- Customers belong to the **organization**, like coaches: every club lists the same people, and edits or deletes apply everywhere (the drawer says so). Phone digits plus the normalized name identify a customer (`phone_key`, `name_key`; `phoneKey`/`nameKey` in `src/lib/person-keys.ts`), since a family can share a phone: a second customer with both the same is refused (`errors.customer.exists`), or, when that person isn't in the current activity yet, the drawer offers to add them there (`errors.customer.existsOutsideActivity`, `addCustomerToActivity`). Data access in `src/lib/customers.server.ts`; writes that take a customer id check it with `requireOrganizationCustomer`, since foreign keys ignore RLS.
  - A customer is in an activity when they have a `customer_activity_profile` row for its **template** (`padel`, `pilates`), which also holds the level: one level per template for the whole organization. One person can be in several. Signing up to a class adds the customer to its activity's template.
  - Each template names its customers (`customers`: padel "Jugadores", pilates "Alumnos") with a full set of phrases; read them through `useCustomerView` (`text(key)`). Don't hardcode "jugador" in customer UI.
  - `/customers` lists one activity's customers (`?activity=<id>`, default: the first active one), resolved to its template; the level column and chart show only for activities with `levels`, the booking stats only with `bookings` (bookings stay per club). Saving without an activity (AI tool, seed) uses `defaultCustomerActivity`; the AI tool returns an existing customer instead of a duplicate. Removing a customer from a list removes them from that template in every club, and deletes them once they're in none.
  - The dashboard's subscribers are the organization's customers in a template the club runs.
  - Level scales live in the template (`src/lib/activities/levels.ts`); UI outside the customers page reads them with `usePrimaryLevelScale()`.
- Recurring bookings (a fixed weekly slot) work like class series: a `reservation_series` row plus one `reservation` per date (`series_id`, `series_date`), filled 12 months ahead when reservations are listed, with this / following / all scopes (`reservation-series.server.ts`). Opening hours hold on every date and the advance window only on the first; the cancellation cutoff holds for every booking a delete removes. Payment is per date: new dates start unpaid and series edits never change it. One customer's upcoming bookings aren't limited (only staff book). In the UI, the reservation drawer's Repetir field creates a series (with the class drawer's repeat field, scope dialog and skip-dates alert, all taking a `kind`); the reservations list shows each series once, its dates nested, like the classes list.
- Bookings keep the typed name (`customer_name`) and link `customer_id` only when its normalized name matches exactly one customer of the organization (`findCustomerIdByName`).
- New sport = new template. Add DB columns/tables only for genuinely new building blocks, as additive migrations.

## Inventory

- One product catalog per organization (`product`, organization-scoped): name, category, optional cost and default price. Each club's side is `club_product`: its own price override (null = the default), stock and threshold. Data access in `products.server.ts`; the effective price is `effectivePrice(clubPrice, defaultPrice)` (`src/lib/inventory.ts`), and a product with neither can't be sold.
- Any role with `inventory:manage` edits a product's shared fields, which changes it for every club; only products the active club carries can be edited. Removing a product from a club keeps it in the catalog.
- Every write that takes a `productId` reads it in the organization first (`requireOrganizationProduct`): foreign keys ignore RLS. New products are matched by trimmed, case-insensitive name and never duplicated.
- Settings → Catálogo (`/settings/catalog`, `catalog:manage`: Owner and Admin) manages the whole catalog: every product with the clubs that carry it (read one club scope at a time, since `club_product` is club-isolated), editing any product, and deleting one no club carries (`club_product`'s foreign key blocks the rest; past sales keep their snapshot). Server functions in `catalog.functions.ts`.
- Sales take only `{ clubProductId, quantity }`; `createSaleRecord` (`sales.server.ts`) locks the club's rows, resolves the price and snapshots name, price and cost on each line.
- A sale can be edited (date and lines, `updateSaleRecord`) for the club's edit window after it was recorded (`club_settings.sale_edit_window_hours`, Settings → General → Ventas, default 24 h, 0 = never; `canEditSale` in `src/lib/sales.ts`). Products it already had keep their sold price and cost, new ones are priced like a new sale, and stock moves by the difference (`stockChanges`). A sale with a line whose product the club removed can't be edited.

## Settings

Settings live in the database; nothing is kept in the browser's localStorage.

- **Per club**, in `club_settings` (one row per club, defaults until its first save): the profile (address, phone, email), time format and week start, notifications, the security policy, and the sale edit window. Data access in `app-settings.server.ts`, server functions in `app-settings.functions.ts` (writes need `settings:manage`). The authenticated layout loads the active club's copy; read it with `useAppSettings()`, and edit a section from a settings page with `useAppSettingsSection`.
- The password policy is enforced on the server too (`passwordPolicyError` in `users.functions.ts`, and reset passwords come from `generateTempPassword`). Password expiry and session timeout are stored but nothing enforces them yet.
- The club's accent color is `club.accent` (the switcher colors every club, and `club_settings` only shows the active club). Theme and font size are each user's own (`user.theme`, `user.font_size`, Better Auth additional fields). The root shell renders them into a pre-paint script (`getUiSettingsInitScript`), so pages load without a flash.
- The time zone belongs to the reservation settings (`club_reservation_settings.timezone`).

## Communications (WhatsApp and Telegram)

The design and what's built so far are in the workspace's `communications.plan.md` (one level up): read it before changing this area. padel-admin keeps the business side; the `communications` service (sibling repo) owns WhatsApp: it sends, receives Meta's webhook, keeps the message log and posts signed events back.

- The module is on per organization (`organization_communications.enabled`, Settings → Organización) and per club (`club_communications`, Comunicaciones → Ajustes). Pure rules in `src/lib/communications.ts`; templates' variables and Meta's format in `message-templates.ts`; broadcast recipients and consent in `campaign-recipients.ts`.
- **The service** is called only through `communications-service.server.ts` (`COMMUNICATIONS_URL`, `COMMUNICATIONS_API_KEY`). The tenant is the organization's id. An unreachable service, or a 5xx, is `errors.communications.unavailable` ("El servicio de mensajes no responde"); a 4xx is a `ServiceError` for the caller to map.
- **Events** arrive at `POST /api/communications/events` (no organization from the host, no CSRF: an HMAC over `"<timestamp>.<body>"` with `COMMUNICATIONS_EVENTS_SECRET`, 5-minute tolerance, `communications-events.server.ts`). The service redelivers until a 2xx, so handlers must be idempotent. `template.status` is applied only when newer than the last status (`status_changed_at`, always a time from the service's clock: its `updatedAt` or an event's `occurredAt`) and never to a draft; for a template not saved yet (an event can beat the submission's save) the route answers 409, so the service delivers it again.
- **Phones** are free text; `whatsapp-numbers.ts` (server only: `libphonenumber-js` is large) turns them into WhatsApp's digits, reading numbers without a country code in the organization's country (`organization_communications.default_country`, Settings → Organización) and adding Argentina's mobile 9. Sending and the customer log both go through it, so replies (which arrive as 549…) match.
- **Numbers** (`whatsapp_sender`, organization-scoped; no club = the shared one) are provisioned only through the platform API (`PUT/DELETE /api/platform/organizations/:id/whatsapp-senders/:phoneNumberId`), which registers them in the service with the row's id. A club sends from its own or the shared one (`club_communications.sender_mode`, `resolveSender`).
- **Templates** are sent to review with Enviar a revisión and go out by the service's id (`service_template_id`). Editing makes a template a draft again, unsendable until re-approved; a submitted template's category is locked.
- **Broadcasts** (`message_campaign`, club-scoped) send one approved template to groups and customers; the browser picks the campaign id, and every message's idempotency key derives from it. Every message carries `metadata` (`purpose`, `clubId`, `customerId`, `campaignId`, `campaignName`), which the customer log (`customer-messages.server.ts`, `communications:view`) reads back.
- **Telegram** is a second channel (plan: "Telegram: a second channel"). One bot per organization (`telegram_bot`, provisioned through `PUT/DELETE /api/platform/organizations/:id/telegram-bot`). A customer links a chat through their personal link (`telegram-link.server.ts`: signed, 30 days; the customer row's Telegram dialog shows it with a QR code) or by sharing their phone with the bot, which links every customer with that number; `telegram_contact` holds each link and the chat's consent. The bot's rules are pure (`telegram-bot.ts`); events reach `handleTelegramMessage` (`telegram.server.ts`). A message goes out on one channel: Telegram when the customer has a linked chat, else WhatsApp (`planRecipients`); a chat that blocks the bot (a `Forbidden:` failure) is unlinked.
- **The inbox** (Comunicaciones → Conversaciones, the section's first tab): a `conversation` row (organization-scoped) per sender and contact, kept by `message.received` events (`conversation-inbound.server.ts`; the inbox's reads and state in `conversations.server.ts`, staff replies in `conversation-replies.server.ts`; the rules are pure in `conversations.ts`). Its club is resolved in order: the club of the message answered (`replyTo.metadata.clubId`), the club's own number, the club that wrote last (broadcasts note it, `noteOutboundClub`), the one club the customer books in, the only club using the sender; otherwise it shows in every club using the sender. The inbox filters by club in its query (the one place app code scopes by club). WhatsApp messages go through `whatsapp-inbound.server.ts` (BAJA/ALTA set the phone's consent and get a fixed answer; the rest is flagged *Necesita atención*); Telegram messages reach the inbox only after the bot (linked chats). Staff replies are free text on Telegram and within WhatsApp's 24-hour window, else an approved broadcast template the phone's consent allows (`phoneConsent`: the latest decision under the contact's digits and its customers' `phone_key`s; promotions need opted in); a club with communications off can't write and doesn't see unassigned conversations; replying takes the conversation over (the assistant stays out until *Devolver al asistente*, which has it answer the customer's last message if nothing was sent after it and WhatsApp's window is open: `startAssistantOnHandBack`).
- **The customer assistant** (`src/lib/ai/customer-assistant.server.ts`, tools in `customer-tools.server.ts`, pure rules and limits in `src/lib/assistant.ts`) answers inbound messages in the background, after the event is answered (the service waits only 10 seconds). A message is flagged when it arrives, and only a sent answer clears it, so a failure leaves it for staff. It takes only text (`assistantAnswers`; audio and pictures stay for staff), only the latest inbound message of a conversation not taken over, and once (`bot_message_id`), and drops its answer if a newer message or staff came meanwhile. It answers from the club's profile, hours and both FAQs (in its instructions) and read-only tools (`availability`, `myBookings`, `handOff`; on a shared number whose club isn't known, `chooseClub`), never books, and hands off when unsure. Limits in Postgres: 10 replies per conversation per hour (`claimConversationReply`) and the club's daily cap (`bot_usage`, `claimClubReply`; Ajustes shows today's count). Off without `AI_GATEWAY_API_KEY` (tests and e2e blank it); model `AI_ASSISTANT_MODEL`, default `openai/gpt-5-mini` (nano skipped `handOff`), asked for minimal reasoning (reasoning counts against the output cap). A failed or empty answer still sends the hand-off text; the reply's `metadata.handOffReason` shows under it in the thread. Metrics `bot_replies_total{club,outcome}` and `bot_tokens_total{club}`.
- e2e runs against `e2e/fake-communications.ts`, which Playwright starts on :3105.

## Observability

- Log with `logger` from `src/lib/logger.server.ts` (pino, JSON on stdout), never `console.*`. Pass errors as `{ err }`. Lines written during a request carry `trace_id`/`span_id`.
- `src/lib/request-log-middleware.ts` logs one line per request (path, never the query string), skipping the probes.
- Tracing is a preload, not an import: `bun run build:tracing` bundles `src/tracing.ts` into `.output/server/tracing.mjs`, and the image runs `node --import` on it. It's on only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set (the ConfigMap sets Alloy's OTLP/HTTP port).
- Auto-instrumentation only patches packages left out of the Nitro bundle: `pg` is kept external with `traceDeps` in `vite.config.ts`. Add a package there before adding its instrumentation.
