# Bid Compass: standalone site

Built 16 December 2026, updated 17 December 2026. **The repository is public**, so nothing private goes in it: no data, no email addresses, no keys other than the publishable one. **Not live.** Pushing these files to the `main` branch of `jobfutures-pty-ltd/bid-compass` publishes them straight away at https://jobfutures-pty-ltd.github.io/bid-compass/ and, once the DNS points there, at https://go.bidcompass.coact.org.au/. Hold them until CoAct decides to go live.

## What is in this folder

| File | What it does |
|---|---|
| `index.html` | The page shell: sign-in screen, top bar, and the space the Bid Compass page loads into. |
| `runtime.js` | Signs people in with Supabase, loads the data files from the private bucket and saves region interest, notes and ticks to Supabase. |
| `config.js` | The Supabase address and **publishable** key. Safe to publish: Supabase checks every read and write. Never put a service-role key here or anywhere in the repository. |
| `page.html`, `app.js`, `app2.js`, `p1.css`, `p3.css` | Bid Compass itself, the same files as the Claude dashboard (version of 16 December 2026). |
| `tokens.css` | Colours, type sizes and spacing the page expects. |
| `CNAME` | The custom domain, `go.bidcompass.coact.org.au`. |
| `robots.txt` | Asks search engines not to index the site. |

After feedback, copy the latest `app.js`, `app2.js`, `page.html` and CSS from the Claude dashboard build over these files. The sign-in and data layer stays the same.

## Before going live (Supabase dashboard, project "WFA Bid Compass Partner Portal")

1. **Authentication → Sign In / Providers → Email:** keep Email enabled. Turn **off** "Allow new users to sign up". (The site also never creates accounts.)
2. **Authentication → URL Configuration:**
   - Site URL: `https://go.bidcompass.coact.org.au`
   - Redirect URLs: add `https://go.bidcompass.coact.org.au/**` and, for testing on GitHub's address, `https://jobfutures-pty-ltd.github.io/bid-compass/**`
3. **Authentication → Emails → SMTP settings:** add CoAct's SMTP details. Supabase's built-in email sender is limited to a few emails an hour and is for testing only.
4. **Storage:** upload the latest data files to `bid-compass-data` (delete the old copies first).

## Who can sign in

Only people listed in the `invitations` table (Table Editor) get a profile. Listed now:

Two CoAct admins and two BUSY At Work placeholders (one decision-maker, one viewer) are listed. The list itself stays in Supabase, not in this repository, because the repository is public.

Replace the placeholder emails with real ones before inviting. Each partner organisation can have **one** decision-maker; Supabase refuses a second.

To give someone access: add or check their row in `invitations`, then **Authentication → Users → Add user**. "Send invitation" emails them a link (needs the site live and SMTP set up). "Create new user" with auto-confirm sends nothing; they then sign in at the site with their email. Their profile is created automatically from the invitation row.

To remove someone: set `active` to false in `profiles`, or delete the user in Authentication → Users.

## What each person can do

- **CoAct editors:** see every region, every data file and every organisation's region interest, and record region interest for any organisation.
- **Partner decision-maker:** sees every region, records region interest for their own organisation, once per region and contract.
- **Other partner users:** read their organisation's region interest; cannot save it.
- **Everyone in an organisation:** shared notes at each step, with the writer's name, visible to the organisation and to CoAct editors.
- **Not signed in, or not invited:** nothing. Data files, records and profiles are all refused by Supabase.

## Known gaps (16 December 2026)

- Partners cannot read the six CoAct-only files (`coact_caseload`, `coact_sites`, `partner_presence`, `emp_industry`, `emp_summary`, `community_conn`). So for partners: "My regions" on the landing page shows 1 site per region instead of the real count, step 3 leaves out the caseload share and site count, and the employer and community charts show nothing. Decision needed.
- `employers.csv` is not in the bucket, so its card shows "Loading…".
- Names of colleagues on saved records show as "a colleague" for partners (they can read only their own profile).
