# Error Report Form - GitHub Pages + Google Sheets

A mobile-friendly checker form for recording receipt and error details, with a
phone camera capture, an optional photo preview, and an admin page connected to
the Staff Forms Admin Portal.

The admin maintains the Location and Error Description dropdown lists, uploads
the staff roster, reviews reports, prints a clean report, exports CSV, and
deletes records. The lists and tables are designed for roughly 2,000 entries.

## Fields

| Field | Behaviour |
| --- | --- |
| Timestamp | Recorded automatically when the report is saved. |
| Receipt Date | Date picker. Starts blank and must be chosen before submitting. It is cleared again after each submission. |
| Staff Number | Typed by the checker, or locked from a personal link. |
| Staff Name | Auto-filled from the roster. |
| Shift | Auto-filled from the roster. |
| Location | Searchable dropdown maintained by the admin. |
| Receipt Ref. # | Typed reference number. |
| UIN # | Optional typed number. |
| Error Description | Searchable dropdown maintained by the admin. |
| Remarks | Flexible text box that grows while typing. |
| Photos | Phone camera or gallery images (up to 8), compressed and previewed in the form. |
| Delivery | Where the report and its photos should go. Defaults to the admin list; external destinations are optional. |

If a staff number is not in the roster, the name and shift can still be typed
manually. The report is saved with whatever name and shift were submitted.

## Files

- `index.html` - the checker form.
- `admin.html` - password-protected admin page.
- `config.js` - Google Apps Script Web App URL and app version.
- `common.js` - shared helpers (JSONP, photo compression, date formatting).
- `app.js` - staff form logic.
- `admin.js` - admin page logic.
- `styles.css` - shared form and admin styling.
- `apps-script/Code.gs` - backend: submissions, roster, dropdown lists, photos.
- `apps-script/Destinations.gs` - destination adapters and the delivery router.
- `apps-script/appsscript.json` - Apps Script manifest.
- `tests/destinations.test.js` - router and adapter tests (`npm test`).
- `xlsx.full.min.js` - Excel/CSV reader used by the admin roster upload.
- `assets/logo.png`, `assets/favicon.png` - company branding.
- `sample-roster.csv` - example roster file with the expected columns.

## Setup (one time)

### 1. Google Sheet + Apps Script

1. Create a **new** Google Sheet for this app. Do not reuse the Return to Work
   or Explanation Letter spreadsheet because the sheet names and columns are
   different.
2. In the Sheet, open **Extensions > Apps Script**.
3. Replace the default code with `apps-script/Code.gs`.
4. Set the admin password as a Script Property:
   - **Project Settings > Script properties > Add script property**
   - Name: `ADMIN_PASSWORD`
   - Value: the same password used by the other Staff Forms applications.
   - The script refuses admin requests while the code still contains the
     `CHANGE_THIS_PASSWORD` placeholder.
   - Optional: if this is a standalone Apps Script project rather than one
     opened from the Sheet, add `SPREADSHEET_ID` with the Sheet ID from its URL
     (`/d/<id>/edit`).
   - Optional: `CHECKER_ACCESS_CODE` can be set here, but the admin page's
     **Checker Access** tab is the easier way to manage it.
5. Click **Deploy > New deployment**.
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Authorize the script. It needs the Sheet and Google Drive so it can save
   photos.
7. Copy the Web App URL. It ends in `/exec`.

After changing `Code.gs`, use **Deploy > Manage deployments**, edit the existing
deployment, choose **New version**, and deploy again.

The first report, roster upload, or list entry creates these sheets:

- `Submissions` - every error report.
- `Roster` - Staff No., Name, Shift, Link ID, Uploaded At.
- `Lists` - Location and Error Description values.

Photos are saved in the Drive folder `Error Report Images`. The folder is
created automatically. Each photo is shared as "anyone with the link can view"
so the admin can open it from the report table and the printed report.

The backend now ships in two files: `Code.gs` (form, sheet, photos) and
`Destinations.gs` (delivery adapters). Paste both into the same Apps Script
project. Every deployment still saves the report and photos in Drive, so the
admin list keeps working even when an external destination fails.

## Delivery destinations

The staff form has a **Send this report to** selector. Every report is always
archived in the admin sheet and Drive; the selector adds an optional copy to
another system. The choice is remembered in the browser (`localStorage`), and
the server default comes from the `DEFAULT_DESTINATION` Script Property.

Add credentials in **Project Settings > Script properties**. They are read only
on the server and are never sent to the browser.

| Destination | Script properties |
| --- | --- |
| Admin list only (`drive`, default) | none |
| Webhook / REST endpoint (`webhook`) | `WEBHOOK_URL`, optional `WEBHOOK_TOKEN` |
| Amazon S3 (`s3`) | `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `S3_PREFIX` |
| Azure Blob Storage (`azure`) | `AZURE_SAS_URL` (container URL with a write SAS), optional `AZURE_PREFIX` |

The webhook receives `{ event, reportId, report, photos: [{ name, type, size, base64 }] }`.
S3 and Azure write `report.json` plus `photo-N.<ext>` under `<prefix>/<report id>/`.

`gcs`, `slack`, `jira` and `notion` are registered scaffolds: they appear in the
catalog but stay disabled/unsupported until their `publish()` is implemented in
`Destinations.gs`. Failed or partial deliveries are recorded in the
`Destination Status` / `Destination Error` columns and shown to the checker on
the success dialog; the report itself is never lost.

To add a destination, append an entry to `REPORT_DESTINATION_PROVIDERS` with an
`id`, `label`, `isConfigured()` and `publish(report, photos)`, then run
`npm test`. Keep all credentials in Script properties and return only a
non-secret `ref`.

## Checker access

The staff form is locked by default in the sense that a checker must enter their
own staff number before the report fields appear. When an access code is set,
the form also asks for that code.

1. Log in to the admin page.
2. Open **Checker Access**.
3. Enter a code of at least 6 characters and click **Save code**.
4. Share the form link and the code with your checkers.

Every report now stores:

- **Checker Staff No.** - the person who submitted the form.
- **Checker Name** - taken from the staff roster.

The backend validates the staff number against the **Roster** sheet, so add your
checkers to the roster before turning the code on. **Turn off** removes the code
while still requiring a roster staff number; this is useful for testing.

The code is stored in the Script Property `CHECKER_ACCESS_CODE`. The admin page
can read and change it, but the staff form never receives it until a checker
types it. A shared code stops people who merely have the link; it does not stop
a checker from typing another checker's staff number. If you need per-checker
codes later, add a code column to the roster and validate it per row.

### 2. Configure the site

1. Open `config.js`.
2. Replace `PASTE_APPS_SCRIPT_EXEC_URL_HERE` with your `/exec` URL.
3. Keep `version` or change it when you publish an update.

### 3. GitHub Pages

1. Create a repository such as `jpt028/error-report-form`.
2. Push this folder to the `main` branch at the repository root.
3. Go to **Settings > Pages**.
4. Source: **Deploy from a branch**, branch `main`, folder `/root`.
5. Save and wait for the site to build.

Live links after deployment:

- Staff form: `https://jpt028.github.io/error-report-form/`
- Admin page: `https://jpt028.github.io/error-report-form/admin.html`
- Latest staff form: `https://jpt028.github.io/error-report-form/?v=20261208c`
- Latest admin page: `https://jpt028.github.io/error-report-form/admin.html?v=20261208c`

Use the cache-busted links after an update.

### 4. Staff Forms Admin Portal

The portal already has an **Error Report Form** card. It opens:

`https://jpt028.github.io/error-report-form/admin.html`

Enter the admin password once on the portal and the new admin page reads it from
`sessionStorage` under `staffFormsAdminPassword`. Use the same `ADMIN_PASSWORD`
in this Apps Script project and the other two projects so one login works
everywhere.

## Admin workflow

### Reports tab

- **Filters**: **Shift** first, then **Staff Name** (the name list narrows to the
  selected shift), then **Receipt Date**. **Clear filters** resets all three.
- **Refresh all** reloads reports, roster, and dropdown lists.
- **Export CSV** exports the current filtered results, including photo links.
- **Search** checks staff number, staff name, shift, location, receipt reference,
  UIN, error description, remarks, checker staff number, checker name, and dates.
  It combines with the filters.
- **Checker** in the table, the record view, the printed report, and the
  Excel/CSV export shows who submitted the report.
- **Report table** buttons export everything currently filtered:
  - **Print table** prints a landscape A4 table of the filtered reports.
  - **Download Excel** saves a real `.xlsx` file with all columns, including the
    photo URL.
  - **Download PDF** opens the print dialog — choose **Save as PDF** as the
    destination. This keeps text selectable and handles any staff name script.
- **View** opens the full report with the photo.
- **Print** opens the browser print dialog with a clean portrait A4 report.
- **Delete** removes the submission row from the Sheet. The photo stays in the
  Drive folder, so delete unneeded photos there as well.
- Tables show 100 rows at a time with a **Show more** button. This keeps the page
  fast with thousands of reports.

### Checker Access tab

- Shows whether the checker gate is **on** or **off**.
- Enter a code of at least 6 characters and click **Save code**.
- **Turn off** removes the code; checkers still have to enter a roster staff
  number, but no access code is required.
- Checkers must be present in the **Staff Roster** tab before they can unlock
  the form.

### Dropdown Lists tab

Use this tab to maintain the two lists used by the staff form:

- **Locations**
- **Error Descriptions**

For each list you can:

- Add one value with the input and **Add**.
- Paste many values, one per line, and click **Add all ...**.
- Search the list.
- Delete a value.

The staff form loads these lists and filters them as the checker types. A list
can contain roughly 2,000 values; the dropdown shows the first 80 matches and
asks the checker to keep typing if there are more.

### Staff Roster tab

1. Choose an Excel file (`.xlsx`, `.xls`) or CSV with columns:
   - `Staff No.`
   - `Staff Name` (or `Name`)
   - `Shift`
2. Click **Upload roster**.
3. Existing personal Link IDs are kept for matching staff numbers.

The roster table shows the count, a search box, and a personal link for each
staff member. **Copy** copies that link. Personal links are optional: staff can
also open the normal form and type their staff number.

## Staff workflow

1. Open the form link, or the personal link sent by the admin.
2. Enter **Your Staff Number** and, when enabled, the checker access code. The
   form unlocks and shows who is submitting.
3. Check the receipt date and timestamp.
4. Type the staff number of the staff member being reported. The name and shift
   load automatically from the roster.
5. Select a **Location** and an **Error Description** by typing to search.
6. Enter the **Receipt Ref. #** and optional **UIN #**.
7. Add **Remarks** if needed.
8. Use **Take photo** to open the phone camera. **Choose photo** opens the gallery
   instead. The captured image is compressed, saved with the report, and shown
   as a preview immediately.
9. Tick the confirmation checkbox and tap **Submit Error Report**.
10. A large **SUBMITTED** dialog confirms the report. Duplicate taps are blocked.
11. **Change** in the checker banner locks the form so the next checker can sign in.

## Photos and data

- Photos are compressed in the browser to a maximum side of 1600 px and JPEG
  quality 0.82 before upload.
- If the photo upload fails on the server, the report is still saved and the
  staff member is told to send the photo to the admin.
- The Sheet stores the Drive URL and file name, not the image bytes.
- The form requires HTTPS for camera capture. GitHub Pages provides HTTPS.
- Staff should not receive the admin link. Only the admin page is password
  protected; the staff form uses the checker access gate instead.

## Notes

- Apps Script Web Apps do not return a normal response to a `no-cors` POST, so
  after submitting, the page asks the backend to confirm that the new report ID
  exists before showing **SUBMITTED**.
- If the admin page says the backend is unreachable, check `config.js` and make
  sure the Apps Script deployment is set to **Anyone**.
- If photos do not appear, check that the Apps Script is authorized for Google
  Drive and that the file is under 16 MB after base64 encoding.
- If the admin page reports that the password is not configured, set the
  `ADMIN_PASSWORD` script property and deploy a new version.
- Use a cache-busting query such as `?v=20261208c` after publishing an update.
