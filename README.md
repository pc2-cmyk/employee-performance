# GMS — Goal & Marking System (Performance & Audit Tracker)

Built for **MR ENGINEERS** (`gmsdelhi.com`) to track daily production planning, DME tasks, BM Sir & LM Sir assignments, shift time-efficiency (10:00 AM – 6:30 PM), and twice-weekly mistake audits.

## Key Features
- **Universal Login:** Works with any Gmail (`@gmail.com`), company (`@mrengineers.com`), or custom email ID without domain restrictions.
- **Task-Wise Fixed-Point Scoring:** Scales earned points by `(Done / Received)` ratio and automatically excludes `0`-received tasks from scoring denominators.
- **Shift & Time-Efficiency Penalties:** Tracks work within the `10:00 AM – 6:30 PM` window and deducts proportional points when actual duration exceeds allowed time.
- **Step-by-Step Calculation Transparency:** Shows exact formula steps for every entry and overall scorecard.
- **Twice-Weekly Mistake Audit:** Admin-only bi-weekly audit panel to log error deductions.
- **Master Sheet & Google Sheets Sync:** Filterable master register, one-click CSV export, and optional Google Apps Script webhook integration.

## Quick Upload to GitHub & Vercel
1. Upload all files in this folder to your GitHub repository root.
2. In **Vercel**, import the repository (Framework Preset: **Vite**).
3. Ensure **Settings → Deployment Protection → Vercel Authentication** is **Disabled** so anyone with your domain (`gmsdelhi.com`) can access it directly.
