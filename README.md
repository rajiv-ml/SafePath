# SafePath

[![SafePath CI](https://github.com/rajiv-ml/SafePath/actions/workflows/ci.yml/badge.svg)](https://github.com/rajiv-ml/SafePath/actions/workflows/ci.yml)
![React and TypeScript](https://img.shields.io/badge/React-TypeScript-164E63)
![Python 3.13](https://img.shields.io/badge/Python-3.13-306998)
![FastAPI](https://img.shields.io/badge/API-FastAPI-006858)
![SQLite](https://img.shields.io/badge/Storage-SQLite-15466C)
![Leaflet](https://img.shields.io/badge/Maps-Leaflet-416C12)

**From a road photo to a tracked repair request.**

SafePath lets residents check a road photo for possible potholes, submit a complaint and track it with a private receipt. The React frontend uses Vite and Leaflet. The FastAPI service stores reports in SQLite and sends photos to Roboflow only when analysis is requested.

![SafePath home page with photo analysis and a city overview](docs/screenshots/home.png)

[Local setup](#local-setup) · [Architecture](#architecture) · [Model evaluation](#model-evaluation) · [Tests](#checks)

## Product tour

| Review detections | Explore reports |
| --- | --- |
| [![Confidence slider and two numbered detections](docs/screenshots/detector.png)](docs/screenshots/detector.png) | [![Bengaluru map with numbered report pins and status totals](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png) |
| Adjust the minimum confidence without another API call. | Select a pin to inspect the corresponding report. |

Screenshots use isolated demo data and simulated detector output. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

<details>
<summary>View the local operator console</summary>

![Operator reviewing photo evidence, priority and complaint history](docs/screenshots/operator.png)

</details>

## What you can do

| Feature | How it works |
| --- | --- |
| Check a road photo | Choose or capture a JPEG, PNG or WebP up to 10 MiB. Review photo quality warnings, then analyze the image. Numbered brackets match each detection to its confidence and box dimensions in pixels. |
| Adjust detection sensitivity | The default minimum is 45%. Amber marks scores from 45% to below 65%, and lime marks 65% or higher. Moving the slider filters existing results without uploading again or using more inference credits. |
| File a complaint | Start from **Dashboard → Report issue** or **Report with this photo**. Add a location and description, with optional coordinates and photo evidence. Detection is optional. |
| Track progress | Save the private receipt and use **Track a report** to see the timeline. Reports move from submitted to reviewing, then resolved or closed without repair. |
| Use a Google account | Sign in before submitting to see those complaints in **My reports**. Guest reports remain accessible with their receipts and are not added to the account when you sign in. |
| Explore the map | Switch between Delhi, Mumbai, Bengaluru and Chennai. The map recenters on the selected city. Choose **View public reports** to switch from demonstration data to resident submissions. |

**Privacy and scope.** Reports are private by default. Opting in shares a public road name, city, report number, status and update time. Shared coordinates are rounded to two decimal places. Photos, private location text, descriptions and receipt codes stay out of the public feed. SafePath does not file government grievances.

## Architecture

```mermaid
flowchart LR
    Resident["Resident · React + TypeScript"] -->|Reports and tracking| API[FastAPI]
    Resident -->|Optional sign-in| Google[Google Identity]
    Resident -->|ID token| API
    Resident -->|Leaflet map tiles| OSM[OpenStreetMap]
    API -->|Photo analysis on request| RF[Roboflow]
    API <-->|Reports and history| DB[(SQLite)]
    Operator[Local operator console] <-->|Evidence, assessments and status| DB
```

## Resident website and admin dashboard

SafePath has two interfaces that share one SQLite database. The **Dashboard** link on the website opens the resident dashboard. The admin dashboard runs separately as a local operator console. Google sign-in provides access to personal report history only.

| Interface | Default local address | Access |
| --- | --- | --- |
| Resident website | [localhost:5173](http://localhost:5173) | Guest or Google sign-in |
| Resident API | [localhost:8000/docs](http://localhost:8000/docs) | FastAPI documentation |
| Operator console | [127.0.0.1:8010](http://127.0.0.1:8010) | Temporary code printed when the console starts |

The resident site works while the console is stopped. Operators review actual submissions, inspect evidence, save assessments and update statuses. Residents see changes with **Refresh status**. Demonstration records never enter the review queue.

## Local setup

Use Node.js 22.12 or newer within the Node 22 release line and Python 3.13. Run the PowerShell commands from the project root.

1. Follow the [backend setup guide](backend/README.md) to create the virtual environment and install the Python dependencies. Start the API in a terminal.

   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
   ```

2. In a second terminal install the locked frontend packages and start Vite.

   ```powershell
   npm.cmd ci
   npm.cmd run dev
   ```

3. Open the local URL printed by Vite. The browser defaults to `http://localhost:8000` for the API. Copy `.env.example` to `.env` only if you need to override defaults. Keep Roboflow credentials in `backend/.env`. Reporting works without a detector key.

### Optional integrations

Set these values in `backend/.env` and restart the API after edits. Guest reporting and receipt tracking work without either integration.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Google web client ID for **My reports**. Authorize the exact frontend origin, typically `http://localhost:5173`, in the Google client settings. This flow needs no client secret. |
| `ROBOFLOW_API_KEY` | Server-side key with access to `new-pothole-detection-q0t2r/2`. Analysis sends the photo to Roboflow and may use credits. |
| `REPORT_DB_PATH` | Override the default `backend/data/reports.sqlite3`. Use the same path for the API and the operator console. |

### Review a complaint locally

1. Submit a report on the resident website and save its private receipt.
2. Start the console in a third terminal from the project root.

   ```powershell
   .\.venv\Scripts\python.exe -m backend.operator_console
   ```

3. Open [the operator console](http://127.0.0.1:8010) on the same computer. Enter the code printed in the terminal and select **Refresh**. Open the report, review the evidence and change its status to reviewing.
4. Return to the resident website and select **Refresh status** to verify the timeline. Lock the console when finished. It locks after 15 minutes of inactivity. Stopping the console with Ctrl+C invalidates its code.

Keep the console local. Its code grants access to private submissions. The resident API has no public status-update endpoint.

### Duplicate checks and priority

Residents can check for up to five nearby open public reports within 1 km using rounded map pins. Operators can compare open reports within 30 m using stored coordinates. A nearby match requires human review. SafePath never merges or closes reports automatically.

The review queue ranks open reports by age, nearby open reports, reviewed pothole count and road type. This score helps operators decide what to inspect first. Neither the score nor the detector's pixel measurements establish physical depth or severity. See [report operations and scoring](backend/REPORTS.md).

## Model evaluation

The [YOLO benchmark](backend/BENCHMARK.md) tunes the threshold on validation images and measures precision, recall, F1, average precision and latency on held-out test images. The screened v10 comparison used 46 validation and 24 test images. At the new model's validation-selected 65% cutoff, it found 41 of 48 annotated test potholes with 9 false detections. The app starts at 45% to surface more candidates for review. The benchmark results do not describe that lower cutoff.

| Screened test set | Previous model | Current model |
| --- | ---: | ---: |
| Correct detections | 43 | 41 |
| False detections | 28 | 9 |
| Missed potholes | 5 | 7 |
| Precision | 60.6% | 82.0% |
| Recall | 89.6% | 85.4% |
| Median hosted latency | 1.38 s | 1.59 s |

The current model produced 19 fewer false detections and missed two more potholes. These results are preliminary. The test set contained no undamaged roads, and overlap with training images is unknown. An empty detection result does not establish that a road is safe.

## Checks

[GitHub Actions](.github/workflows/ci.yml) runs the production build, Python dependency checks, backend tests and browser workflows on pushes and pull requests. No Google or Roboflow credentials are required.

| Command | Purpose |
| --- | --- |
| `npm.cmd run typecheck` | Check TypeScript |
| `npm.cmd run build` | Check types and create the production build in `dist` |
| `npm.cmd run preview` | Preview the production build locally |
| `npm.cmd run storybook` | Open component examples |
| `npm.cmd run test:stories` | Run Storybook browser tests with Playwright Chromium |
| `.\.venv\Scripts\python.exe -B -m unittest discover -s backend/tests` | Run the backend tests with temporary data |
| `.\.venv\Scripts\python.exe -m pip check` | Check installed Python package compatibility |

Install the browser for Storybook tests with `npx.cmd playwright install chromium` if needed.

## End-to-end checks

Run these commands from the project root after installing the frontend dependencies and `backend/requirements-test.txt`. Leave port 4173 free. Use Playwright Chromium or set `$env:CHROME_TEST="1"` in PowerShell to use installed Chrome.

```powershell
.\.venv\Scripts\python.exe -B -m backend.tests.e2e
node backend/tests/operator-idle.mjs
```

The end-to-end suite builds the frontend in a temporary directory and starts isolated API and operator servers with a temporary SQLite database. It checks detection, guest reporting, operator updates, account history and public map markers. Google and Roboflow responses are simulated and external map tiles are blocked. Verify live integrations separately before deployment.

See [model benchmarking](backend/BENCHMARK.md) and [deployment notes](backend/DEPLOYMENT.md). Keep local datasets, databases, environment files and generated dependency folders out of commits.

## Future improvements

- Evaluate the 45% default on a larger independent dataset that includes undamaged roads, shadows and standing water.
- Compare duplicate suggestions against operator decisions in dense urban areas.
- Validate priority weights with maintenance teams before using them to allocate repairs.

## Rights

All rights reserved for original SafePath code and documentation. No open-source license is granted. Third-party dependencies, fonts, imagery and map data remain subject to their respective terms.
