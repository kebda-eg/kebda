# Supabase and GitHub Pages setup

The current deployment target is Supabase (Postgres, Auth, and Edge Functions) plus GitHub Pages. The old Azure Functions and SQL Server files remain in the workspace as legacy code; the GitHub Pages deployment does not use them.

## 1. Create the Supabase backend

1. Create a Supabase project and save its project URL and publishable key.
2. From the project root, link the Supabase CLI to the project and apply the schema:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

3. In Supabase Auth, create the owner account using an email address you control. Set and confirm its password.
4. In Supabase Auth URL configuration, set the site URL to your GitHub Pages URL and allow that URL as a redirect.
5. After creating the GitHub repository, configure these Edge Function secrets (replace the example values):

   ```powershell
   npx supabase secrets set INITIAL_ADMIN_EMAIL=owner@example.com ALLOWED_ORIGINS=https://YOUR_GITHUB_USERNAME.github.io SUPABASE_AUTH_REDIRECT_URL=https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/admin?invite=1
   ```

   `ALLOWED_ORIGINS` is the origin only: do not include a repository path or trailing slash. The Supabase function receives its service-role key from the project; never put that key in the website or GitHub variables.
6. Deploy the API:

   ```powershell
   npx supabase functions deploy api --no-verify-jwt
   ```

   JWT gateway verification is disabled because the API also serves public catalog and checkout routes. The function verifies every admin access token and checks its active staff role itself.

## 2. Configure GitHub Pages

1. Push the project to a GitHub repository and select **Settings → Pages → Build and deployment → GitHub Actions**.
2. Under **Settings → Secrets and variables → Actions → Variables**, add:
   - `SUPABASE_URL`: the Supabase project URL.
   - `SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key. This key is intentionally public.
3. Push to `main` or run the **Deploy Kebda Egy to GitHub Pages** workflow. It builds with the repository's Pages path and publishes a 404 fallback so `/admin` works on GitHub Pages.

For local frontend development, copy `services/web/.env.example` to `services/web/.env.local`, fill in the two public values, and run `npm install` then `npm run dev` from `services/web`.

## 3. Finish store setup

Sign in at `/admin` with the owner account. The first successful owner request provisions the owner role. Add menu products and configure the branch address, opening hours, delivery areas/fees, and transfer instructions before accepting live orders.

The migration intentionally adds no seed menu or settings. Existing Azure SQL data is not imported automatically; export and review it separately before moving any live orders or customer records.
