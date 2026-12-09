# Kebda Egy Integration Handoff

## Frontend
- Folder: `services/web`
- Build: `npm --prefix services/web run build`
- Dev/preview: `npm --prefix services/web run dev`
- API seam: `services/web/src/api/index.ts`
- Live wiring: replace the mock client export with an HTTP client. Do not rewrite call sites; keep the `ApiClient` seam.
- Mock files to remove after wiring: `services/web/src/api/mockClient.ts`
- Mock data/dataset: the `mockCatalog` array in `mockClient.ts`
- Remove no backend preview assumptions when live endpoints are ready.

## Backend
- Folder: `services/api`
- Build: `npm --prefix services/api run build`
- Run: `npm --prefix services/api run start`
- Route prefix: `/api`
- Health endpoint: not yet implemented; add a public `/api/health` probe after integration.
- Server-side totals, validation, authorization, and Azure SQL persistence remain required.

## API routes
- `GET /api/catalog`
- `POST /api/orders`
- `GET /api/orders/lookup?orderNumber=&phone=`
- `GET /api/admin/catalog`
- `POST /api/admin/catalog`
- `PUT /api/admin/catalog/{id}`
- `DELETE /api/admin/catalog/{id}`
- `GET /api/admin/orders`
- `PATCH /api/admin/orders/{id}/status`
- `GET /api/admin/customers`
- `GET/PATCH /api/admin/settings`
- `GET /api/admin/sales?from=&to=&status=`

## Database
- Azure SQL Database
- Migration directory: `migrations/`
- Migration tool: SQL scripts, run in numeric order
- Required env vars: `SQL_SERVER`, `SQL_DATABASE`, `SQL_USER`, `SQL_PASSWORD`
- Explicit requirement: no seed data. Owner-entered menu data only.
- Initial schema: categories, products, customers, orders, order items, settings, staff roles

## Shared types
- Location: `packages/shared/src/types.ts`
- Client should preserve typed checkout/cart/status contracts.

## Services
Essential:
- Azure Functions API
- Azure SQL Database
- Static Web Apps-compatible React frontend
- Staff authentication/role authorization
- Blob Storage image upload seam

Enhancement:
- Azure Key Vault secret references
- Full menu image upload flow
- Monitoring and deployment configuration

Remaining launch settings must stay unfilled until the owner provides branch address, hours, delivery areas/fees, and manual transfer instructions.
