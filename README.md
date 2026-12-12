# Employee Performance — GMS Goal & Marking System

MR ENGINEERS production-planning and DME performance tracker. The Vite frontend and Node API run under the same origin, with shared data in SQLite.

## Local setup

Install **Node.js 24+**, open this folder in a terminal and run:

```sh
npm ci
npm run build
```

Set these environment variables for the first startup. Choose your own email and a unique strong password of at least 12 characters.

| Variable | Setup |
| --- | --- |
| `GMS_ADMIN_EMAIL` | First administrator's email ID, from any domain |
| `GMS_ADMIN_PASSWORD` | Temporary administrator password |
| `GMS_SECURE_COOKIE` | Set to `0` for local HTTP testing only |
| `PORT` | Optional, defaults to `3000` |

Run `npm start` from this folder. Open `http://127.0.0.1:3000`. Sign in with the bootstrap email and temporary password, then set a new password. The bootstrap credentials are used only when the database has no administrator. Remove the bootstrap password from the host environment after the first successful start.

## Workflow

1. **Employees** → **Create a login**. Enter a name, email ID and temporary password. Choose Employee or Admin. Share temporary credentials with the account owner privately. Each account must change its temporary password at first sign-in.
2. **Assign task**. Choose an employee, date, category, task name, received quantity, max points and allowed minutes. Each assignment belongs to one employee. **Master sheet** → open a task → **Edit assignment** to change its configuration.
3. Employees sign in and choose the period covering their assigned date. Open a task, enter done quantity and actual minutes, and save progress. Work start/end, completion date and remarks are optional. The standard shift is 10:00 AM–6:30 PM IST. Employees can see their own tasks, scores and audit deductions.
4. **Dashboard** shows each employee's submitted/assigned task count, net/max points, audit deduction and performance bar. Both dashboards support Daily, Weekly (Monday–Sunday), Monthly, Yearly, From date to today, and custom inclusive ranges. Choose a date to view its day, week, month, or year. The team dashboard also charts earned points against eligible maximum points on a shared scale. Click an employee name to open the same date range in a new tab with the employee's task entries and calculation steps.
5. **Mistake audit** records Mon–Wed or Thu–Sat deductions. **Master sheet** exports the selected range as Excel-compatible CSV.

## Scoring and reporting

Each submitted task earns `Max points × (Done ÷ Received)` before the time penalty. The proportional overrun penalty is capped at 50% of base points. Zero-received tasks are excluded from the scoring denominator. Assignments awaiting the first progress update are counted under assigned tasks and excluded from the score until updated. The dashboard calculates each employee's score as total earned points after time penalties and selected audit deductions, floored at zero, divided by the eligible max points. Task reports use the assigned task date. Deductions use the audit date. A dash indicates no eligible points in the selected period.

## Deploy the existing employee-performance repository on Vercel

Keep this app in the existing employee-performance repository. Set the Vercel project framework to Vite and use Node 24. The included Vercel configuration routes requests under `/api/` to the backend function.

1. Connect a persistent PostgreSQL database. For Supabase, use the project's session or transaction pooler connection string with TLS enabled. The database account must be able to create the private `gms` schema and its tables on first request.
2. In Vercel's server-side environment variables, set `GMS_DATABASE_URL`, `GMS_ADMIN_EMAIL` and `GMS_ADMIN_PASSWORD` for the first administrator. Do not use a `VITE_` prefix. Set `GMS_ORIGIN` to the production HTTPS URL if needed to override the request hostname. Use a separate database for preview deployments.
3. Redeploy. Open `/api/me` on the deployment. A signed-out request should return JSON `null`. Sign in on the home page and change the temporary password. Remove the bootstrap password from Vercel after the first admin is established and redeploy.

GitHub Pages cannot run the API. The previous static deployment workflow is retired. When applying this ZIP over an existing checkout, delete `.github/workflows/deploy.yml` as part of the update.

## Password reset by email

Set `GMS_ORIGIN` to the public HTTPS URL, `GMS_RESEND_API_KEY` to a Resend sending key, and `GMS_RESET_FROM` to a sender on a domain verified in Resend. Keep the key in server environment variables. Redeploy after setting them. Use a separate key and sender for preview deployments if email delivery is required there.

On the sign-in page, choose **Forgot password?** and enter the existing GMS login email. The reset link expires after 15 minutes. Completing a reset ends the account's existing sessions. The same flow works for Admin and Employee accounts.

## Container deployment with SQLite

The Dockerfile serves both frontend and API. Mount a persistent volume at `/app/data` writable by UID 1000 and serve the container over HTTPS. Configure the bootstrap variables and set `GMS_ORIGIN` to the public URL. Use a single app instance with SQLite.

## Existing records

The previous browser stored task definitions, entries and audits locally. Export existing records in the previous app before switching versions. Browser-local records and Google Sheets rows are not automatically migrated. The original Apps Script file is retained. Live Google Sheets sync and the previous editable shift settings are not wired into this version.
