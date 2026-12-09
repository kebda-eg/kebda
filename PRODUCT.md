# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Customers ordering food from Kebda Egy, primarily on mobile.
- Restaurant staff managing the menu, orders, customer history, settings, and sales.

## Product Purpose

Provide an Arabic-first online ordering experience for Kebda Egy and a separate staff dashboard for restaurant operations. Customers can browse the menu, order for pickup or delivery, and check order status.

## Positioning

No unique product or preparation claim has been confirmed. Do not imply exclusivity, superiority, or other unverified claims.

## Operating Context

The site serves Egyptian customers in Arabic and uses Egyptian pounds. Customers may order for branch pickup or delivery and may pay cash or by manual wallet/bank transfer. Staff use an authenticated dashboard to manage restaurant operations.

## Capabilities and Constraints

- Customers can browse categories and products, build a cart, submit an order, and look up its status using an order number and phone number.
- Staff can manage catalog items, order states, customers, delivery/payment settings, and sales summaries.
- Manual transfer instructions and references are supported; there is no card gateway or automated payment reconciliation.
- Menu items and final prices are entered by the owner; do not invent menu or pricing data.
- The branch address, opening hours, delivery coverage and fees, and transfer instructions are not yet confirmed and must be configured before live orders.
- Approved deployment target: Supabase Postgres, Edge Functions, and Auth, with the storefront hosted on GitHub Pages.
- Supabase project creation, GitHub repository configuration, and production deployment require the owner's accounts and settings; no credentials have been provided.

## Brand Commitments

- Business name: كبدة إيجي (Kebda Egy).
- Customer-facing language: Egyptian Arabic.
- Contact phone: +20 10 21036124.
- Instagram: https://www.instagram.com/kebdaegy?evlk=MTRodWljOXpnbXFvMA==
- TikTok: https://www.tiktok.com/@kebdaegy?lang=en&is_from_webapp=1&sender_device=mobile&sender_web_id=7717244853541520897

## Evidence on Hand

- The supplied logo, food photography, and menu screenshots are available in `services/web/public/assets/`.
- The menu screenshots are reference material; they are not a source of production catalog records.
- No confirmed address, opening schedule, delivery coverage/fees, or wallet/bank details are available yet.

## Product Principles

- Make menu browsing and ordering straightforward, especially on mobile.
- Clearly distinguish pickup from delivery and explain any configured fees.
- Show accurate menu, order, and payment information; do not fabricate missing business details.
- Keep staff operations separate from the public customer experience and protect them with authorization.
