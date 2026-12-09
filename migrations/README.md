# Legacy Azure SQL migrations

Run `001_initial_schema.sql` and then `002_integrity_and_indexes.sql` against the target Azure SQL database, in numeric order. These scripts create schema only; the database starts empty and has no seed data.

These scripts are retained for the previous Azure Functions deployment and are not used by the current Supabase deployment. Apply the Supabase schema from `supabase/migrations/` instead.

Connection configuration belongs in environment variables:
- `SQL_SERVER`
- `SQL_DATABASE`
- `SQL_USER`
- `SQL_PASSWORD`

The API uses encrypted SQL connections by default. For local development with a trusted local SQL certificate only, `SQL_TRUST_SERVER_CERTIFICATE=true` can be set explicitly.
