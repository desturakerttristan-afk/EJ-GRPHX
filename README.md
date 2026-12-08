# EJ GRPHX Orders & Sales System — Phases 1 to 33

Staff-only web app (Next.js + Supabase) following the website brief. Phase 1 covers:
login with roles and branches, Customers (CRM), Job Orders with status timeline, payments
(manual: Cash, GCash, Maya, Bank Transfer, Other), printable receipts, a basic dashboard, and an
automatic activity log in the database.

Phase 2 adds: Production board (Kanban with delayed-job flags), production schedule
(by deadline and by employee), work entries (completed, rejected, time per stage), costing per Job Order
with automatic total cost and estimated profit (owner and manager only), and a month Calendar of
deadlines with branch, stage and employee filters. The dashboard gains production and deadline counts.

Phase 3 adds: Expenses with approval, Other Cash-In, the Daily Cash Flow Report, Inventory with stock
movements and low-stock flags, and the dark gray and white theme. Stock can be issued manually to a Job Order;
each issue is recorded in its inventory movement history and on the Job Order.

The app also includes a filtered dashboard, reports and CSV/PDF printing, activity log, settings, separate stock
monitoring and item entry, payment search, product-category sales, employee production activity, and inventory
movement / consumption analytics. Job Order product lines support a size dropdown, typed colors, optional player/item
names and jersey/item numbers. Each saved entry counts as one player/item, and one total price is entered per product line.

Phase 4 adds database-enforced whole-number stock quantities and rounds existing stock and movement history while
preserving an archive of original fractional entries.

Phase 5 adds supplier/payee fields and audited expense corrections. Changes require a reason and keep before/after
values in the activity log; sensitive corrections return to approval.

Phase 6 adds private Supabase Storage attachments for Job Order design files and expense receipts. Files are branch-
scoped, limited to 10 MB, and opened using short-lived signed URLs.

Phase 7 adds printing preparation, sublimation, packing and delivery/release stages plus quantity-based partial and
full delivery records.

Phase 8 adds the expense categories from the business workflow, including separate utilities, materials, maintenance
and office-expense entries.

Phase 9 refreshes the delivery-status trigger and delivery RPC with explicit table aliases.

Phase 10 supports the universal player/item size breakdown. Phase 11 adds precise product-level total pricing.
Phase 12 scopes each Owner account's transaction data to the branch assigned to that account.
Phase 13 allows Job Orders to be edited after delivery while preserving delivery item IDs and payment history.
Delivered quantities cannot be reduced; changing a completed order to add undelivered units reopens it for delivery.
Phase 14 adds indexes for common Job Order and production-history lookups. Phase 28 adds composite indexes for
dashboard and report date-range queries and combines navigation badge counts into one database request.
Phase 15 limits expense entry to cashiers and approval or rejection to owners.
Phase 16 adds role-based approvals for each production stage.
Phase 29 makes production-stage approvals production-only after manager approval.
Phase 30 deducts recipe materials from inventory when a manager starts production.
Phase 31 installs starter production materials and recipes without creating fake opening-stock balances.
Phase 32 requires the approving staff member to record a work entry for the current work stage.
Phase 33 allows admins to permanently delete archived product categories and their recipes while preserving
existing Job Order lines and cost snapshots.

The owner can create staff accounts in Settings by setting a login email and initial password, then edit their name,
login email, role, branch, or password. Staff logins can be disabled or reactivated without deleting their profile or
transaction history. This requires the server-only Supabase service-role key. All transaction data, including for
Owner accounts, is scoped to the branch assigned to that account; the owner can still manage staff and branch settings.
Share credentials with staff privately; the app does not email passwords.
Production staff can still read prices through the underlying database policies even though production screens do not display them.

## Setup

1. Create a free project at supabase.com.
2. In **SQL Editor**, run `supabase/schema.sql`, then `phase2.sql`, `phase3.sql`, `phase4.sql`, `phase5.sql`,
   `phase6.sql`, `phase7.sql`, `phase8.sql`, `phase9.sql`, `phase10.sql`, `phase11.sql`, `phase12.sql`,
   `phase13.sql`, `phase14.sql`, `phase15.sql`, `phase16.sql`, `phase17.sql`, `phase18.sql`, `phase19.sql`, `phase20.sql`, `phase21.sql`, `phase22.sql`, `phase23.sql`, `phase24.sql`, `phase25.sql`, `phase26.sql`, `phase27.sql`, `phase28.sql`, `phase29.sql`, `phase30.sql`, `phase31.sql`, `phase32.sql`, and `phase33.sql`, each once and in order. Let `phase24.sql` commit before running `phase25.sql`.
   If earlier phases are already installed, run only the migrations that have not yet been applied.
    Optional self-checks are `phase3_test.sql`, `phase4_test.sql`, `phase5_test.sql`, `phase7_test.sql`, `phase11_test.sql`, `phase12_test.sql`, `phase13_test.sql`, `phase15_test.sql`, `phase16_test.sql`, `phase17_test.sql`, `phase18_test.sql`, `phase19_test.sql`, `phase20_test.sql`, `phase21_test.sql`, `phase22_test.sql`, `phase25_test.sql`, `phase26_test.sql`, `phase29_test.sql`, `phase30_test.sql`, `phase32_test.sql`, and `phase33_test.sql`.
   They create temporary test data and roll it back. Run each after its matching migration; run `phase7_test.sql`
   after `phase9.sql` to verify partial and full deliveries. Run each phase self-check after its matching migration.
3. In **Authentication > Users**, add your first user (email and password).
4. In the SQL Editor, create your branch and owner profile (replace the email and names):

   ```sql
   insert into branches (name) values ('Main Branch');
   insert into profiles (id, full_name, role, branch_id)
   select u.id, 'Your Name', 'owner', (select id from branches limit 1)
   from auth.users u where u.email = 'you@example.com';
   ```

   Roles: owner, manager, cashier, designer, production, inventory. Use Settings to invite additional staff.
5. Copy `.env.example` to `.env.local`. Set the Supabase URL, anon key, service-role key
   (Project Settings > API), and `NEXT_PUBLIC_SITE_URL` to your app URL. Keep the service-role key server-only;
   never prefix it with `NEXT_PUBLIC_` or expose it in browser code.
6. In Supabase **Authentication > URL Configuration**, allow redirects to `<app-url>/auth/confirm`
   (for example `http://localhost:3000/auth/confirm` and your deployed app URL) for authentication flows.
7. `npm install` then `npm run dev`, and open http://localhost:3000. Development uses `.next-dev`;
   production builds use `.next`, so running a build will not overwrite the dev server's cache.
8. To deploy: push to GitHub, import into Vercel, and add the same environment variables in the server environment.

## How it works

- The Job Order is the central record. Items, payments, production work, attachments and delivery history link to it.
- Subtotal, total, paid, balance and payment status are calculated by database triggers, never typed.
- Row-level security keeps each branch's data separate; the owner sees all branches.
  Owner, manager and cashier can create customers and Job Orders, edit existing Job Orders, or record payments.
- Payments cannot be edited or deleted; correct a mistake with a new entry.
- Job Orders remain viewable and editable after delivery or cancellation. Edits preserve payment and delivery history;
  the amount paid cannot exceed the new total, and product quantities cannot be reduced below delivered quantities.

## Production rules

- A job can leave the Pending column only after its downpayment is confirmed.
- Each stage requires an approval before the job advances one step. The sequence is Pending, Design, Manager Approval,
  Printing Preparation, Printing, Heat Press, Cutting, Sewing, Quality Control, Packing, Completed, and Delivery / Release.
  Cashier approves Pending after payment confirmation, designer/artist approves Design, and only a manager approves
  Manager Approval. After that, only production staff can approve production stages; owners and managers cannot
  override those approvals. Only owners and managers can record deliveries. The database enforces the role and stage order.
- When a manager advances a job from Manager Approval to Printing Preparation, inventory is automatically reduced
  using the Job Order's saved material-cost recipe snapshot. Legacy or incomplete snapshots use current active recipes;
  if any product has no active recipe or stock is insufficient, the transition fails without partially deducting stock.
  Stock and movement quantities support up to four decimal places.
  Cancelling after production starts does not automatically return materials; inspect and record a manual stock adjustment.
  Manual material issues remain available for additional, unplanned usage. Phase 31 adds starter Fabric, Sublimation Paper,
  and Ink recipes; verify their sample unit costs and per-product quantities, then record your actual opening stock before use.
- Stage approvals update the order status. Production staff use database functions for stage/status updates and cannot edit prices or payments.
- Owners, managers, and cashiers can create and edit Job Orders. Cashiers can also record additional payments against an outstanding balance; recorded payments cannot be edited or deleted.
- Packing remains in production. Delivery quantities are recorded against each ordered item; incomplete releases set
  Partially Delivered, and only delivery of all ordered units sets Completed.
- Work entries cannot be edited; add a correcting entry instead.
- Before approving a work stage, the approving staff member must save a nonzero work entry for that same stage using their own account. Pending and Manager Approval are exempt because they are approval-only stages. The database enforces this rule.
- Owners can update active inventory unit costs and configure per-product material recipes in Settings. New Job Orders
  snapshot their material costs at creation using those current prices. Price or recipe edits affect future orders only;
  orders with missing recipes show incomplete automatic costing, and existing snapshots are preserved.
- Archived product categories can be permanently deleted in Settings. Their material recipes are removed, while
  existing Job Order lines and saved cost snapshots remain unchanged.
- Known limit: production staff cannot edit prices, but the database still lets them read them
  (the production screens simply do not show prices). Hiding prices completely needs a separate view; planned for a later phase.

## Phase 3 rules

- **Sensitive expense (default rule, my choice, change it if you like):** an expense needs approval if the amount
  is 5,000 or more, or the category is Salaries, Rent or Equipment. Everything else is approved straight away.
  The database applies the rule, so a screen cannot skip it. To change it, edit the single row in `expense_rules`
  or use Settings (owner).
- Only cashiers can record expenses. The owner alone can approve or reject pending expenses (with a reason).
- Only approved expenses are deducted in the Daily Cash Flow Report. Pending ones are shown as a note.
- Expense corrections are limited to owners and managers, require a reason, and are captured in the activity log.
  Voided expenses remain locked; approved mistakes can still be voided by the owner (with a reason).
- Cash flow = Job Order payments + Other Cash-In − approved expenses. Opening balance is everything before that day;
  there is no separate starting-cash figure yet.
- Inventory: the quantity on hand can only change through a movement (Stock In, Stock Out, Adjustment), never by typing it,
  and stock cannot go below zero. Owner, manager and inventory staff record movements; every role can see levels.
  Production staff cannot yet record Stock Out themselves.

## Tested vs not tested

The current app passed `tsc --noEmit` and `npm run build`, and the authenticated route smoke check passed.
Data-changing workflows and the Phase 13 SQL self-check were not run against the Supabase database in this audit.
Apply `phase13.sql` in Supabase SQL Editor before using edits on delivered orders, then run `phase13_test.sql` to
verify delivery history, payments, and recalculated balances.
