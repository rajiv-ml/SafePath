# SafePath reports

Start the [FastAPI service](README.md) and the Vite frontend. Use localhost or HTTPS for the browser. Open **Dashboard → Report issue**, or select **Report with this photo** from the detector. A model prediction is optional. The form accepts a street or landmark, a description, optional coordinates, and one optional photo. Edit the suggested description before sending.

## What gets saved

- The form stays in memory until submitted. Switching dashboard sections keeps the draft. Reloading clears unsubmitted data.
- Submitting saves the details, optional coordinates, and an optional re-encoded JPEG in SQLite. Uploading a report does not run inference. The detector separately sends images to Roboflow when you request analysis.
- The success screen shows a private receipt. Save it before closing the tab. **Track a report** accepts it on another device. **Forget code** removes the latest receipt from this tab's session storage. It does not delete the report.
- This service records SafePath reports only. Filing a government grievance requires a separate visit to CPGRAMS.
- Sharing is off by default. The dashboard, alerts and city counts use only explicitly shared reports. Existing private reports remain private. The optional public road name and city are separate from the private location field. The public page displays the report number, public road, city, status and last update. Coordinates, when included, are rounded to two decimal places. Reports without coordinates appear in the list only.
- Public road names appear immediately without moderation. Review publication, moderation, storage and withdrawal procedures before a public rollout. The map uses [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/).

The default file is `backend/data/reports.sqlite3`. Set `REPORT_DB_PATH` in the backend environment or `backend/.env` to use an absolute path on a private persistent volume. The app creates the database on first use. It has no automatic deletion schedule. Operators with database access can read details, photos and codes. Establish retention, backups, quotas and access controls before collecting real reports.

## Local review

Start the operator console from the repository root in a private terminal.

```powershell
.\.venv\Scripts\python.exe -m backend.operator_console
```

Open http://127.0.0.1:8010 and enter the temporary code printed in that terminal. The console uses the same database settings as the API. Only submitted reports from this database appear. The city demo data is excluded. Select **Refresh** to fetch changes. Select an open complaint to review its photo, coordinates, status history, nearby reports and priority breakdown. Save an assessment separately from changing the status. Check nearby reports manually before closing an issue.

**Lock** clears the current page. The page also locks after 15 minutes without keyboard, pointer or wheel activity. Save assessments before stepping away. Stop the console with Ctrl+C to invalidate its code. The code lasts for one server run and grants access to private data and updates. The recorded operator label is the account running the command. Keep this service on the local machine and do not proxy it publicly.

### Terminal alternative

Run these commands from the repository root with the same database configuration as the API. The list includes private location and description fields. Only run it in a trusted terminal.

```powershell
.\.venv\Scripts\python.exe -m backend.reports list
```

Use the internal numeric ID from that list. For example, if report 12 is ready for review, record the operator's name and start review.

```powershell
.\.venv\Scripts\python.exe -m backend.reports update 12 reviewing --by reviewer-name
```

A report moves from `submitted` to `reviewing`, then to `resolved` or `closed` (closed without repair). Each update records a timestamp and the supplied operator label. The CLI label is self-reported. There is no public update endpoint. Use **Refresh status** to see changes.

## HTTP contract

- `GET /reports/public` lists shared reports. To opt in on creation, send both `public_city` (Delhi, Mumbai, Bengaluru or Chennai) and `public_road` (3–90 characters). Omit both fields for a private report. The feed excludes photos, private location text, descriptions, operator labels and receipt codes.

- `POST /reports` takes multipart fields `request_id` (UUID v4), `location` (3–200 characters), `description` (5–1200 characters), optional paired `latitude` and `longitude`, and optional `file` with the detector's [image limits](README.md). The server returns 201 with a receipt and event history after saving. An unchanged retry with the same ID returns 200 with the same receipt. Reusing the ID with different data returns 409. After a connection failure, retry without editing or reloading the form.
- `POST /reports/status` takes JSON with a `receipt` field. Anyone who has the code can see its dated status history. The response excludes report details, photo and operator labels. An unknown code returns 404.
- Storage failures return 503. The API accepts two concurrent report submissions per worker. Try again after a 429.

Run `.\.venv\Scripts\python.exe -B -m unittest discover -s backend/tests -v` to test with temporary databases.

## Nearby reports and duplicate review

Residents can select **Check for nearby reports** after adding coordinates. The button sends latitude and longitude to `POST /reports/nearby` without saving a complaint. The response lists up to five open public pins within 1 km, ordered by distance to the rounded pin. These distances cannot identify individual potholes.

For local review, replace 12 with the internal report number from the list command.

```powershell
.\.venv\Scripts\python.exe -m backend.reports duplicates 12
```

This command uses stored coordinates, including private submissions, and returns the nearest five other submitted or reviewing report IDs within 30 m. Both checks narrow candidates using a latitude index before calculating great-circle distances. Missing coordinates are skipped. Review the evidence before treating any match as a duplicate. No reports are merged or closed automatically.

## Repair review queue

Only local operators with database access can use these commands. Replace 12 with an open report ID from the list command. The first command writes an assessment. The second reads the ranked queue as one JSON object per line.

```powershell
.\.venv\Scripts\python.exe -m backend.reports assess 12 --potholes 2 --road-type collector --by reviewer-name
.\.venv\Scripts\python.exe -m backend.reports priorities
```

An operator supplies a reviewed pothole count and/or road classification. Each assessment preserves omitted fields and records a timestamp and self-reported reviewer name. Never infer a verified count from editable complaint text. Assessments are separate from public data and receipt history.

| Input | Review points |
| --- | --- |
| Full days since original submission | 2 per day, up to 40 |
| Other open reports within 30 m | 4 per report, up to 20 |
| Reviewed pothole count | 5 per pothole, up to 20 |
| Road type | local 5, collector 10, arterial 20 |

Submitted and reviewing reports sort by descending total, then earliest submission and lowest ID. Missing inputs appear as null and add no points. A reviewed count of zero is distinct from an unknown count. Check incomplete reports manually because missing coordinates or assessments can lower their rank. Nearby reports may refer to the same issue and do not establish independent confirmation.

These provisional weights are for ordering human review only. The score cannot establish physical severity, depth or repair urgency. No status changes occur when scoring. The four-city demo records are excluded.
