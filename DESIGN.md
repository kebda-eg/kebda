# Kebda Egy Storefront Design System

This system describes the Arabic customer storefront at `/`. Staff operations remain on the separate protected `/admin` route.

## Direction

The storefront is an order docket: warm paper, burgundy ink, fine ruled dividers, and restrained orange marks. Use the supplied logo and complete food photograph as the brand proof. Keep product and business information tied to the live catalog and configured settings; never fill missing details with sample menu items, prices, hours, or delivery claims.

## Foundations

- **Paper:** `#fffaf3`; raised paper: `#f3e8da`.
- **Ink:** `#30221e`; secondary ink: `#67544b`.
- **Burgundy:** `#67231f` for primary actions and important prices.
- **Orange:** `#a9572d` for restrained supporting marks.
- **Rules:** `#decbb8` for docket dividers and outlines.
- **Typography:** Changa, self-hosted in `services/web/public/assets/fonts/` with weights 400 and 700. Its OFL license is kept alongside the font files. Use tabular numerals for prices and order details.
- **Shape and spacing:** 12px for primary paper panels, 5–8px for controls and list surfaces; use generous section separation and fine solid or dashed rules rather than nested cards.

## Storefront patterns

- Keep the compact header, full uncropped 4:5 hero photograph, restaurant name, and order action together in the first view.
- Place the menu immediately after the hero. Group configured sandwich and drink categories into their own sections; retain other configured categories as separate sections. Show categories as image-led entry rows; selecting one opens only that category's product list, with a clear action to return to the categories. Search shows matching product rows directly.
- Render menu items as photo-led product cards with clear names, descriptions, prices, and a direct add action. Prefer each item's configured image; use the supplied generic sandwich photo only as a sandwich fallback, and a neutral SVG food/drink mark for other items without images.
- Use an editable cart drawer with quantity controls, subtotal, and a note that delivery fees are calculated after area selection.
- Checkout collects a required customer name and phone number, then the required address and configured delivery area only for delivery. Show configured payment instructions and a clear item subtotal, delivery fee, and total.
- After successful checkout, show the order number, phone, and server-returned total; offer tracking with the same order number and phone prefilled.

## Accessibility and behavior

The page is Arabic-first (`lang="ar"`, `dir="rtl"`). Keep form labels explicit, preserve visible keyboard focus, name icon-only actions, support Escape and focus containment in dialogs, and respect reduced-motion preferences. Maintain complete image visibility at desktop and mobile widths.

## Asset provenance

The logo and food photography in `services/web/public/assets/` were supplied for this project. The Changa font files are self-hosted with their OFL license. No generated food imagery is used.
