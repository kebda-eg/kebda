# Kebda Egy Online Ordering — Project Plan

## Status

Approved by the user on 2026-12-09. Implementation may proceed within the scope below.

## Business context

- Business name: كبدة إيجي (Kebda Egy)
- Phone: +20 10 21036124
- Instagram: https://www.instagram.com/kebdaegy?evlk=MTRodWljOXpnbXFvMA==
- TikTok: https://www.tiktok.com/@kebdaegy?lang=en&is_from_webapp=1&sender_device=mobile&sender_web_id=7717244853541520897
- Existing workspace assets include the restaurant logo, food photography, and menu screenshots.

## Goals

Build an Arabic-first, mobile-friendly online ordering website and a secured admin dashboard. Customers can order for branch pickup or delivery and pay cash or by wallet/bank transfer. Staff can manage the menu, orders, customers, and sales.

## Customer experience

- Arabic RTL storefront with restaurant branding, contact details, and Instagram/TikTok links.
- Browse menu categories and products, see descriptions, prices, availability, and photos.
- Add products and quantities to a cart, select pickup or delivery, and submit name, phone, and (for delivery) address and area.
- Select cash or wallet/bank transfer. For manual transfer, display configurable payment instructions and let the customer provide a transfer reference; no payment gateway is included.
- Show an order confirmation and let customers check order status using an order number and phone number.

## Admin dashboard

- Authenticated staff access with role-based authorization.
- Create, edit, hide, and categorize menu items; manage prices, descriptions, photos, and availability.
- Configure branch contact/address, opening hours, delivery areas and fees, and wallet/transfer instructions.
- View and update orders through pending, confirmed, preparing, ready for pickup, out for delivery, completed, and cancelled states.
- View customer/order history and sales summaries with date and order-status filters.

## Approved implementation target

- React and TypeScript responsive web app, hosted on GitHub Pages.
- Supabase Edge Function API for catalog, checkout, order lookup, and admin operations.
- Supabase Postgres for menu, customers, orders, order items, settings, and staff roles, with RLS and server-only service-role access.
- Supabase Auth for staff sign-in and email invitations.
- Existing local image assets remain in the frontend; image upload/storage is not part of this migration.
- No payment-card processing, automated wallet reconciliation, customer account requirement, or menu seed data in the initial release.

## Data and launch assumptions

- Currency and customer-facing copy will use Egyptian Arabic and Egyptian pounds (EGP).
- Menu items and final prices will be entered by the owner through the dashboard; the supplied menu images can be used as a reference during data entry.
- The branch address, opening hours, delivery coverage and fees, and wallet/bank transfer details are not yet specified. They will be editable in the dashboard and must be completed before accepting live orders.
- The supplied logo and food photos may be used as the initial site imagery.
- Supabase project and GitHub repository credentials are not available in the workspace; cloud setup and deployment require the owner's accounts.

## Acceptance criteria

1. A customer can browse the menu, build a cart, select pickup or delivery, and submit a valid cash or manual-transfer order.
2. Customers can retrieve their order status using the order number and phone number.
3. Authorized staff can manage catalog items, customers, order status, delivery/payment settings, and filtered sales summaries.
4. The storefront and dashboard work on mobile and desktop and render Arabic content right-to-left.
5. Invalid input and unauthorized admin requests are rejected; order totals are calculated by the server.

## Explicitly out of scope

- Online card payments or automatic wallet/bank payment verification.
- Delivery-driver tracking or a driver application.
- Native mobile apps, loyalty points, and marketing automation.
- Production deployment, domain purchase, and Azure cost/quota approval.
