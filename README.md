I# Big Ticket Tracker

A static dashboard for logging big-ticket purchases and seeing how much you got back when you resold them.

- **Frontend:** plain HTML/CSS/JS on GitHub Pages. No build step, no dependencies.
- **Backend:** a Google Sheet. The page reads it live through Google's CSV export each time it loads.

## How it works

You enter your sheet link on the page itself. Your browser then fetches
`https://docs.google.com/spreadsheets/d/<SHEET_ID>/gviz/tq?tqx=out:csv&sheet=<TAB>`
directly from Google and computes everything in the browser. Any edit to the sheet shows up the next time you load the page or press **Refresh**.

An item is **Owned** while *Date Sold* and *Price Sold* are blank. It becomes **Sold** once either one is filled in.

### Sheet columns (tab: `Big Ticket`)

| Column | Header | Example | Notes |
|---|---|---|---|
| A | Date of Purchase | 2022-06-06 | ISO dates are safest. `06/06/2022` is read as day/month (set in `config.js`). |
| B | Category | Furniture | Free text. Each new value becomes its own category. |
| C | Product | Omnidesk Table | |
| D | Price purchase | 740 | Plain numbers or currency-formatted cells both work. |
| E | Date Sold | | Leave blank while you still own it. |
| F | Price Sold | | Leave blank while you still own it. |
| G | Image URL | *(optional)* | See **Product images** below. |
| H | Notes | *(optional)* | Shown under the product name and included in search. |

Columns are matched by header name, so you can reorder them or add others.

## What the dashboard shows

- **Totals:** total spent, items owned (and their purchase value), items sold, money recovered (total sale price ÷ total paid for sold items), average time owned before selling, and net cost of sold items (paid − sold) with a per-month figure.
- **Charts:** spend by category, spend by year, and % recovered for each sold item, with the overall average marked.
- **Items list:** a sortable table or an image gallery. Filter by Owned/Sold and by category, or search. Each row shows how long you've owned it (up to today for items you still have), % recovered, and net cost per month owned.

## Product images

Google Sheets can't hand cell images to a website. Neither images inserted *into* a cell (Insert → Image → In cell) nor `=IMAGE()` formulas come through the CSV export; they arrive as blank cells. Store images somewhere else and put a **link** in the `Image URL` column:

**Google Drive (recommended, stays in your Google account):**
1. Create a Drive folder, e.g. `Big Ticket Photos`, and upload your photos.
2. Share the folder as **Anyone with the link → Viewer**. Files inside inherit this.
3. For each photo: right-click → **Share → Copy link**, and paste the link into column G.

The dashboard converts Drive share links into embeddable thumbnails automatically. Any other public image URL (Imgur, a product page image, etc.) works as-is.

**Optional: thumbnails inside the sheet too.** Add a column such as `Preview` with `=IMAGE(G2)` for direct image URLs. The dashboard ignores that column.

If an image fails to load, the dashboard shows the product's first letter instead.

## Setup

1. **Share the sheet:** Share → General access → **Anyone with the link → Viewer**.
2. **Try it locally:**
   ```bash
   python3 -m http.server 8000
   # open http://localhost:8000
   ```
3. **Connect:** on first visit the page asks for your sheet link (or ID) and tab name. It checks the sheet can be read before saving.
   - The link is stored only in **your browser** (`localStorage`). Untick *Remember on this device* to keep it only until the tab closes.
   - Use **Change sheet** in the header to switch sheets or **Forget this sheet** to clear it.
   - You'll need to enter it once on each device/browser you use (e.g. phone and laptop).
4. *(Optional)* Edit `config.js` for currency (`SGD` by default), date order or the default tab name.
   Keep `sheetId` empty there if you publish the site.

## Deploy to GitHub Pages

```bash
git init
git add .
git commit -m "Big ticket tracker dashboard"
git branch -M main
git remote add origin https://github.com/<your-username>/big-ticket-tracker.git
git push -u origin main
```

Then on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)` → Save**.
The site will be live at `https://<your-username>.github.io/big-ticket-tracker/` within a minute or two.

## Privacy

**What the public can see:** the website code only. No sheet ID or data ships with the site or sits in the GitHub repo. A visitor to your Pages URL sees just the *Connect your Google Sheet* screen.

**What protects your data:** the sheet ID. The sheet is shared *Anyone with the link → Viewer*, so anyone who has the ID can read it. The ID is a random ~44-character string that can't realistically be guessed, but treat it like a password:
- Don't commit it to `config.js`, paste it in public places, or share screenshots of the sheet's URL.
- If it ever leaks, make a copy of the sheet (File → Make a copy). The copy gets a new ID. Delete the old one and reconnect the dashboard to the copy.
- On a shared computer, untick *Remember on this device* or use **Forget this sheet** afterwards.

For login-level protection, the next step up is a Google Apps Script web app that checks your Google account before returning data. The sheet could then go back to fully private.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page layout |
| `styles.css` | Styling (follows your system light/dark setting) |
| `config.js` | Currency, date format, default tab name (sheet ID left empty for public deploys) |
| `app.js` | Fetches the sheet, works out the numbers, draws the charts and table |
