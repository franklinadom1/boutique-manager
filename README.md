# Boutique Manager

A desktop app for keeping track of stock and sales in a clothing boutique: dresses, clothes, shoes, jewelry, trouser materials, hair and bags.
It works fully offline, and all data stays on the shop computer in one database file.

## What it does

| Screen | What it's for |
| --- | --- |
| **Dashboard** | Today's and this month's sales and profit, stock value, money owed, items to restock, slow movers, sales by category and by channel, recent sales |
| **Record sale** | Tap items, set quantities, pick payment and channel, add the customer, save. Stock goes down automatically |
| **Stock in** | Record new deliveries. Stock goes up and the item's cost price is updated. Correct or delete a delivery entered by mistake |
| **Products** | Add and edit items, with prices, margins, stock and status. Codes are made automatically (DR-001, HR-002 …) |
| **Sales** | Every sale, with profit and who recorded it. Mark credit sales as paid, record **returns** (refund, and put the item back on the shelf or mark it damaged), or **cancel** a mistake (stock is put back; the sale stays visible, marked cancelled, with who, when and why) |
| **Customers** | Who buys, how often and how much, and who owes. Copy all phone numbers for a WhatsApp broadcast |
| **Diary** | Owner only. Every cancelled sale, refund, delivery correction, price change and wrong PIN, with who and when. Nothing can be removed from it |
| **Settings** | Owner only. Shop name, currency symbol, the slow-mover rule (default 45 days), the backup folder, and the **owner and staff PINs** |

**Owner and staff PINs:** once the owner PIN is set, the app opens on a lock screen.

- The **staff PIN** opens the app to record sales and deliveries and to add new items. Everything she records is stamped with her name. She doesn't see the Diary or Settings, and can't change existing items.
- Cancelling a sale, giving a refund, and correcting or deleting a delivery always ask for the **owner PIN**, even when the staff is signed in. The staff PIN is refused, and the attempt is written in the Diary.
- After 5 wrong PINs in a row, PIN entry is blocked for a minute, so a PIN can't be guessed by trying them all.
- The owner is signed out automatically after 10 minutes without use. The staff stays signed in until someone presses **Lock**.
- PINs are stored only as salted scrypt hashes, never as typed. If the owner PIN is forgotten there is no reset yet, so keep it written down somewhere safe.

**Returns:** a refund counts on the day the item comes back, so this month's sales and profit go down by the refund. Items put back on the shelf return to stock (and their cost comes back into profit); damaged ones don't. For an exchange, record the return and then a new sale.

**Status rules:** *Out of stock* (0 left), *Restock soon* (at or below the item's reorder level), *Slow mover* (no sale for 45+ days).

## Running it on your computer (for you, the developer)

You need **Node.js 20 or newer** from https://nodejs.org (the LTS version is fine).

```bash
npm install          # first time only, downloads everything (takes a few minutes)
npm run dev          # opens the app with live reload while you edit the code
```

Other commands:

```bash
npm test                 # runs the database tests
npm run start            # builds and opens the app once, like the real thing
npm run preview:browser  # runs the screens in a web browser with example data: open http://localhost:4173
```

## Making the installer for the shop computer

On a **Windows** computer:

```bash
npm install
npm run dist
```

This creates `release/Boutique Manager Setup 0.1.0.exe`. Copy it to the shop computer on a USB stick and double-click it. It adds a desktop shortcut.
(Use `npm run dist:mac` on a Mac for a Mac version.)

Windows may show a "Windows protected your PC" warning because the app isn't signed. Click **More info → Run anyway**.

## First day at the shop

1. Open **Settings**: set the shop name, her name, and the currency symbol (₦, $, £ …).
2. In **Settings → Backups**, choose a USB stick or a Google Drive or OneDrive folder. The app backs up there every time it closes, and when she presses **Back up now**.
3. On **Products**, add every item with its selling price, cost price and "reorder when down to" number.
4. Count what's on the shelves and enter it on **Stock in** (one entry per item, today's date).
5. From then on: **Record sale** for every sale, **Stock in** for every delivery.

## Where the data lives

- Windows: `C:\Users\<name>\AppData\Roaming\Boutique Manager\boutique.db`
- Mac: `~/Library/Application Support/Boutique Manager/boutique.db`

The exact path is shown at the bottom of Settings. A backup file can be opened by copying it over `boutique.db` while the app is closed.

## How the code is organised

```
electron/
  main.js      starts the app window and connects screens to the database
  preload.js   the safe bridge: exposes window.api to the screens
  db.js        all the database tables and business rules (stock, status, profit, dashboard)
src/
  App.jsx      side menu and page switching
  pages/       one file per screen
  format.js    money, dates, units, and the lists of categories, payments and channels
  styles.css   all the styling
tests/
  db.test.js   tests for the database rules
tools/
  preview-server.js   runs the screens in a browser with example data
```

The database uses SQLite through `sql.js`, so nothing needs compiling on Windows.
To add a category, payment method or channel, change the lists at the top of `electron/db.js` **and** in `src/format.js`.

## Version history

- **0.3.0**: separate owner and staff PINs with a lock screen; sales are cancelled instead of deleted; owner-only Diary of sensitive actions; PIN guessing slowed down.
- **0.2.0**: returns and refunds; correct or delete deliveries (never below what's been sold); optional PIN for sensitive actions; in-app confirm boxes.
- **0.1.0**: dashboard, record sale, stock in, products, sales, customers, settings, backups.

## Ideas for next versions

- Printed or WhatsApp receipts
- Product photos on the sale screen
- Monthly report you can print or save as PDF
- Sizes and colours for each item
- A way to reset a forgotten PIN
