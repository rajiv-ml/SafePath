# CivicNetra project review

**Keep the React and FastAPI foundation. Build one reliable path from a road photo to a repair status before expanding the feature set.**

A visitor can select an image and request detection. A resident cannot yet submit a report, check its status, or put it in a municipal work queue. The dashboard illustrates what those experiences could look like. The most important product decision is to make that distinction visible, especially where the interface claims to recommend safe routes.

This review covers the working tree based on `49724e6`, including the existing local backend origin changes. It covers application code, configuration, dependencies, build behavior, the main screens, API behavior with a test double, and repository contents. It evaluates readiness for a public pilot. A private demo can stay smaller if it clearly labels sample data and simulations.

## 1. Release decisions

| Priority | Decision | Evidence | Completion check |
| --- | --- | --- | --- |
| Immediate | Rotate the committed Roboflow key and update the backend configuration. | `backend/main.py:30–33` contains a literal credential. | Old key revoked, replacement stored only on the server, usage reviewed, startup fails clearly if configuration is missing. |
| Before showing real results | Fix detection geometry, stale images, and response validation together. | Browser tests reproduced shifted boxes, cross-image results, and a malformed response displayed as zero detections. | Known pixels match a synthetic fixture. A late response cannot change a newer image. Invalid data has its own error state. |
| Before a public demo | Remove unsupported route recommendations, label all sample data, and repair entry points on phones. | The same route is recommended for different destinations. The home heading starts 232 px left of a 390 px viewport. | No simulated operation claims success. Every visible action works or clearly indicates its availability. |
| Before accepting public uploads | Bound and isolate image processing. Explain the external processing step. | The request handler copies to a predictable local path and runs synchronous inference in the async handler. | Enforced input limits, isolated processing, bounded wait time, cleanup on failures, and a working privacy link. |
| Before the next release | Make build, lint, tests, and configuration reproducible. | The documented build and lint commands fail on this checkout. | A fresh Windows and Linux checkout passes the documented checks without a committed virtual environment. |
| First useful pilot | Connect citizen reporting to a review queue and a real map. | There is no report creation endpoint or persistent report record. | A resident can refresh and find a receipt. A reviewer can change its status. The resident and map see the correct update. |

## 2. What the project actually does

The client uses Vite, React 18, React Router, Tailwind, Radix primitives, and Recharts. FastAPI exposes two application routes. A hosted Roboflow model performs the inference. The repository contains neither training code nor a model evaluation dataset.

```text
Browser
  /                    Landing page, example charts, external complaint portal link
  /map                 Placeholder and navigation buttons
  /dashboard           Four tabs with independent sample data and local UI state
  /pothole-detection   File selection and canvas
        |
        | multipart POST /predict/ with field "file"
        v
FastAPI                Local file copy, SDK call, file removal, raw JSON response
        |
        v
Roboflow               Hosted new-pothole-detection/1

GET /                  Static API running message
```

The only application data request found in the React pages is the prediction POST. Its result stays in the detector component. No record connects a prediction to a location, resident, map marker, or repair. This explains why adding more charts would leave the central workflow incomplete.

| Area | Evidence and current behavior | Suggested change |
| --- | --- | --- |
| Landing page | `src/pages/home.tsx:25–62,85–98,109–130,189–200` advertises forecasting, weather and traffic integration, and automatic notifications. Charts use constants. Both hero buttons are inert. CPGRAMS opens an external site. | Lead with a working action such as **Check a road photo**. Identify sample charts, give them legends and text totals, and distinguish the external portal from local reporting. Move planned features into a roadmap. |
| Map | `src/pages/map.tsx:27–49` says both “Live” and “Coming Soon.” `src/components/map/interactive-map.tsx:21–35,93–154` draws three SVG lines and four markers at percentages. Selecting a marker opens a popup. | Share one map and list between the route and dashboard. Until there are verified coordinates, show one labeled example and link to it consistently. |
| Dashboard | `src/pages/dashboard-new.tsx:18–23,93–128` hardcodes totals including “Your Reports.” The active tab is local. | Derive counts from the same queries as the underlying lists. Give each tab a URL so a link, reload, and browser Back restore the right view. |
| Citizen reporting | `src/components/reporting/citizen-reporting.tsx:22–63,136–160,224–239` shows fixed history and points. “Scan Road” waits two seconds and uses a missing image path. Upload reads a local data URL. | Reuse the detector’s file selection, preview, and result components. Offer camera capture where supported, a file fallback, a confirmed map pin or address, and a separate submission step. Keep a draft when switching tabs. |
| Route planning | `src/components/navigation/smart-route-planner.tsx:21–83,105–134,184–222` changes form state and card styling. Options never recalculate. Starting navigation toggles a timer and claims success. | For a demo, show fixed example endpoints and disable navigation. Later request real alternatives, intersect them with recent verified incidents, and show data freshness and coverage. A route with no recent reports can still have unknown conditions. |
| Municipal work | `src/components/municipal/alert-system.tsx:33–99,171–196,219–269` displays sample zones. Assignment, scheduling, settings and report buttons have no handlers. “High Priority” also misses the color mapping for “high.” | Start with one review queue, one assignee, and an auditable status change. Store severity separately from work status. Compute counts from those records. |
| Navigation and identity | `src/App.tsx:19–26` has four routes. Five footer destinations in `src/components/footer.tsx:35–77` have no route. The navbar says SafePath, the footer says CivicNetra, and the document title says Safe Path. | Pick one product name and icon. Use a shared page layout that also includes the detector. Link to working routes, provide real privacy information and a useful missing-page view. |

### What is worth keeping

The four feature components are already separate, the dashboard uses Radix tabs, and the detector has a narrow HTTP interface. Storybook offers useful places to exercise UI states. Keep these boundaries. The biggest improvement comes from sharing the same data, request lifecycle, and navigation across screens.

## 3. Detector correctness

### The rectangles start at the wrong pixel

`src/pages/pothole-detection.tsx:62–74` passes `x` and `y` directly to `strokeRect`. Roboflow defines those values as the center of an object detection. [Roboflow prediction format](https://docs.roboflow.com/reference/inference/inference-python/inference-pipeline)

A 400 × 300 white image with a 40 × 20 prediction centered at (100, 100) should have a red border at (80, 90). The browser showed white there and red at (100, 100). A correct provider response can therefore highlight the wrong part of a road.

Convert once at the boundary between the provider response and drawing code. If image and canvas dimensions differ, apply a scale on each axis using the actual coordinate space returned by the API.

```ts
const sx = canvas.width / image.width
const sy = canvas.height / image.height
const left = (box.x - box.width / 2) * sx
const top = (box.y - box.height / 2) * sy
ctx.strokeRect(left, top, box.width * sx, box.height * sy)
```

Use the same origin for labels, keep labels inside the canvas, and normalize orientation before inference and display. Confirm whether the provider SDK has already rescaled predictions. Test portrait photos, edge boxes, scaled images, multiple objects and an empty result.

### The preview and result can belong to different files

| Reproduction | Observed | Recommended behavior |
| --- | --- | --- |
| Select the first file without submitting. | A transparent default 300 × 150 canvas appears. | Decode and show the selected image immediately. |
| Finish detection, then select another file. | The first picture and red border remain visible. | Clear the old overlay synchronously and show the new preview. |
| Submit A, select B, then release A’s delayed response. | A’s red box appears on B, even though B has different dimensions. | Cancel obsolete work and discard any response or image callback whose request ID no longer matches the active selection. |
| Return a successful JSON object without `predictions`. | The page says “No potholes detected.” | Show a response-format error. Reserve an empty result for a validated empty array. |

The effect at `src/pages/pothole-detection.tsx:49–77` requires a result before drawing. The input stays active during a request, and the callbacks capture old state. Keep a single selection ID, abort the previous fetch, guard success, failure and loading updates, and detach old image callbacks. Revoke object URLs on replacement and unmount. Handle decode failure explicitly.

Replace `any` at lines 7, 41 and 63 with a validated response contract. Validate positive image dimensions, finite coordinates, positive box sizes, confidence range, and class labels. Count only relevant classes. Put a readable list of detections alongside the canvas and announce completion or failure. A valid empty result describes the model’s observation on one image. It cannot establish the condition of a whole road.

## 4. Backend reliability and data handling

### Immediate credential action

`backend/main.py:30–33` embeds a Roboflow credential in tracked source. Treat it as exposed. Revoke it, check usage, provision a replacement in the backend secret store, and remove the literal. Deleting it from the latest revision alone leaves the old credential usable until revoked. I did not use the key or check whether it remains active. [GitHub remediation guidance](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret) and [Roboflow workspace settings](https://docs.roboflow.com/platform/workspaces/roboflow-workspaces)

Use `ROBOFLOW_API_KEY` on the server. Keep the model identifier separately configurable and record its version with any stored result. Use `VITE_API_URL` only for the public API address. Vite exposes client-prefixed values to the built application. [Vite environment variables](https://vite.dev/guide/env-and-mode)

### What the local API checks showed

These were in-process ASGI requests against the working copy. The inference client was replaced before the backend module loaded. A synthetic PNG was submitted as multipart data.

| Check | Observed behavior | Interpretation |
| --- | --- | --- |
| `GET /` | 200 with a static message | Useful liveness check. It gives no evidence about upstream availability or model readiness. |
| `POST /predict/` without a file | 422 | Framework validation handles the missing required field. |
| Valid PNG with a stubbed prediction | 200 with the supplied JSON, no temporary file remaining | Multipart parsing, model selection and ordinary cleanup worked. |
| Stubbed provider exception | 500 with plain “Internal Server Error,” no temporary file remaining | Cleanup ran. The caller lacks a useful distinction between a service outage and an invalid request. |
| 10 ms timer during a simulated 250 ms provider call | Timer fired after 258 ms | One synchronous request delayed other work on the same event loop. The measurement describes local scheduling. Production latency remains unknown. |
| Browser preflight for prediction | Localhost on 5173 and the configured Netlify site returned 200. Localhost on 4173 returned 400. | The current working tree supports the development server. Preview and production origins need deliberate configuration. The committed version only lists the Netlify site in the active middleware. |

### Changes to the request path

1. **Control input before processing.** Enforce request byte limits and decoded pixel limits. Accept the formats the app can decode, verify actual image content, normalize orientation, and remove unnecessary metadata. Treat `accept="image/*"` as a picker hint. [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
2. **Isolate each file.** Lines 37–43 build a path from the original name. Concurrent workers processing `road.jpg` can share a path. Copying happens before the cleanup block. Use a bounded in-memory image when supported or a unique managed temporary directory per request. Cover copying, inference, cancellation and cleanup in the same lifetime.
3. **Keep the server responsive.** The installed SDK has `infer_async`. Use it with a timeout and offload blocking file or decoding work, or run a synchronous endpoint in FastAPI’s worker pool with bounded concurrency. Add a queue only if measured demand warrants it. [FastAPI concurrency guidance](https://fastapi.tiangolo.com/async/)
4. **Return stable outcomes.** Define a response model for successful detections and structured errors. Distinguish oversized files, unsupported formats, invalid images, upstream failure and timeout. Keep the selected photo available for retry. Use request IDs and record processing time, outcome and model version without raw images or exact locations in routine logs.
5. **Define who can do what.** Public map reading, report creation and municipal updates need separate rules. Put usage limits on public inference and verify staff roles and jurisdiction on the server before accepting real work orders. Configure origins per deployment and remove the unused `origins` array. CORS defines browser cross-origin behavior. Staff authorization is a separate server decision. [FastAPI CORS guide](https://fastapi.tiangolo.com/tutorial/cors/)
6. **Explain image use before upload.** The backend sends images to a hosted service. Describe that processing, whether images are saved, who can access them, and when they are removed. Keep public map records separate from raw photos and reporter identity. Offer manual placement when location permission is declined. Confirm retention arrangements with the provider before publishing a policy.

## 5. Mobile layout and accessibility

Headless Chrome exercised the production build at three widths. A positive overflow value means that the document was wider than the browser window.

| Viewport | Home document | Horizontal overflow | Heading left edge |
| --- | --- | --- | --- |
| 390 px | 638 px | 248 px | −232 px |
| 768 px | 827 px | 59 px | −43 px |
| 1440 px | 1440 px | 0 px | 52 px |

- **Home hero.** `src/pages/home.tsx:109–131` puts the title, two paragraphs, and two buttons in one inline flex row. Stack the copy and actions on phones, wrap the buttons, and scale the heading. Hiding horizontal overflow would still leave the heading offscreen.
- **Dashboard.** At 390 px each tab had about 88 px of usable width for content measuring 90–99 px. Use a two-column list or scrollable tabs with visible focus. In the map, the repaired marker’s popup began 48 px above a container that clips overflow. Anchor details beside or beneath the map on small screens.
- **Contrast.** An axe-core 4.10.3 scan flagged 22 elements on Home, 12 on the Map page and 14–16 per dashboard view. These counts include repeated elements such as the footer. The hero’s 20 px text measured about 3.03 to 1. Use a darker shared secondary text color on the actual backgrounds and retest.
- **Accessible controls.** The scanner flagged the detector’s unlabeled file input. Link route labels to the corresponding fields. Replace clickable route cards with a labeled radio group. Provide focusable marker controls or a synchronized keyboard-accessible list and a named close button. Make loading and error states available to assistive technologies.
- **Readable results.** Supply names and numbers alongside chart colors. Keep important detector information available outside the canvas. Test with the keyboard, screen magnification, a screen reader and a physical phone before rollout. Automated scans cover only part of the experience.

## 6. Build, performance and maintainability

### Reproduced checks

The local environment used Node 22.16.0, npm 10.9.2, TypeScript 5.5.2, Vite 7.1.3 and Python 3.13.2 with FastAPI 0.170.4 and inference-sdk 1.12.1. These versions describe this checkout.

| Check | Result | Recommended action |
| --- | --- | --- |
| `npm run build` on Windows | Failed with TS6231. The semicolon, `vite` and `build` reached TypeScript as filenames. | Use `tsc --noEmit && vite build`. Shells that do accept the current separator can continue after compilation errors. Remove the duplicate `build-no-errors` command. |
| `tsc --noEmit` | Passed using `tsconfig.json`. Adding strict mode and both unused checks reported 30 unused declarations or parameters and no other diagnostics. | Remove unused imports, example data, and dead state, then enable the checks. Explicit `any` still needs review. |
| `tsc --noEmit -p tsconfig.node.json` | Failed with TS2769 at `vite.config.ts:26`. The Tempo plugin references Vite 6.3.5 types, while the app uses Vite 7.1.3. | Remove unused Tempo tooling or choose compatible versions. Include the config check in CI once aligned. |
| `npm run lint` | Failed because the ESLint executable is unavailable. No project linter configuration was found. | Declare and configure ESLint for TypeScript, React hooks and accessibility, scoped to project sources. |
| `vite build` directly | Passed. Default local build emitted 781.47 kB JS, 238.03 kB gzip. With `NODE_ENV=production` it emitted 567.53 kB JS, 174.34 kB gzip. CSS was 10.19 kB gzip. | Remove `NODE_ENV=development` from the shared environment example and let the build set production defaults. Check actual release artifacts. |
| Environment scripts | `setup.js:10–14` prints success messages without performing those operations. `validate-env.js:39–41` requires the same substring to be present and absent. | Parse actual values, validate the active stack, return a nonzero exit for missing requirements, and test blank and placeholder values. |

### A measured way to reduce startup cost

`src/App.tsx:4–7` eagerly imports all four pages. The current `Suspense` boundary does not split those imports. I rebuilt in memory with only these page imports changed to `React.lazy` and summed the compressed entry, page and shared JavaScript chunks for a direct visit.

| First page | Current production JS, gzip | Simulated split, gzip | Approximate saving |
| --- | --- | --- | --- |
| Detection | 174.34 kB | 56.24 kB | 68% |
| Dashboard | 174.34 kB | 75.75 kB | 57% |
| Map | 174.34 kB | 65.72 kB | 62% |
| Home | 174.34 kB | 164.73 kB | 6% |

This is a build comparison. It excludes HTML, CSS, external scripts, network overhead and caching. It does not measure page-load time. Lazy routes are most useful for direct visits to the detector and dashboard. For Home, load the chart section separately when needed or replace the sample charts with a small summary. Recheck on a low-bandwidth mobile connection.

### Remove template drift

- **Configuration.** The root README and setup scripts describe Clerk and Convex. Neither provider is mounted in `src/main.tsx`. Both route wrappers render children unchanged, the Convex files are empty, and `src/lib/supabase.ts` is outside the app import graph. Document the running stack and choose one persistence approach. Remove unused integrations only after checking intended follow-up work.
- **Deployment.** `.env.example` omits `VITE_API_URL`. The detector falls back to `http://localhost:8000`, which resolves to a visitor’s device if omitted from a deployed build. Require an explicit deployment value or a same-origin proxy. Document the working directory for the two Uvicorn commands, pin tested Python dependencies, and smoke-test deep links on the chosen host. `vercel.json` contains SPA routing, while the API lists a Netlify origin.
- **Development tooling.** `src/main.tsx:4–7` initializes Tempo unconditionally, `index.html:13` includes a remote error-handling script, and `vite.config.ts:24–35` always loads the plugin. Remove them from production unless there is an explicit operational need. Use one development flag, remove the conditional hook call in `src/App.tsx:26` and use explicit development hosts.
- **Repository weight.** The Git tree contains 9,254 tracked files and approximately 415.45 MiB of uncompressed file content. `.venv311` accounts for 9,056 files and 403.54 MiB. Another 36 Vite cache files contribute 10.52 MiB. The Python environment references a different machine. Stop tracking generated files, keep local environments intact, ignore `.venv*/`, `__pycache__/`, `*.pyc` and all of `node_modules/`. Remove the Vite cache exception and the broad `.github/` ignore if adding workflows. This reduces future churn. Historical objects remain in prior commits.
- **Dependencies.** Keep the npm lockfile. Review unused candidates such as Stripe, Clerk, Convex, Framer Motion, and Node’s `multipart` package. The FastAPI multipart dependency is a separate Python package. Distinguish unused dependencies from UI primitives used only in stories before pruning.

## 7. A practical first pilot

I would keep FastAPI as the application API and use one PostgreSQL database with PostGIS for spatial queries, plus private object storage only if photos must be retained. This is a proposed design. If a database platform has already been selected outside the repository, use it to implement the same workflow. There is no need to introduce multiple databases or separate services for the first pilot.

### Minimum data model

| Record | What to keep | Why it matters |
| --- | --- | --- |
| Report | ID, submitter or private receipt reference, location and accuracy, observed time, description, review state, optional incident ID | Each submission remains traceable even when several people photograph the same pothole. |
| Photo and detection | Private storage reference if retained, expiry, dimensions, model version, boxes, confidence, inference outcome | An inference outage can be distinguished from a valid empty result. Human reviewers can correct a prediction. |
| Incident | ID, confirmed point or road segment, jurisdiction, severity, lifecycle status, last verification time | One physical defect can have multiple supporting reports. Dashboard totals can distinguish reports from incidents. |
| Work event | Incident ID, actor, timestamp, previous and new states, assignment, notes or repair evidence | Staff actions can be reviewed and residents can follow progress. |

### Sequence to implement

1. **Collect evidence.** A single form supports camera or file upload, an immediate preview, an optional automated check, and a confirmed pin or address. Allow manual submission when the model is unavailable or misses a defect.
2. **Issue a receipt.** `POST /reports` creates a pending report. Include an idempotency key so a mobile retry returns the same receipt. `GET /reports/{id}` provides the authorized resident’s status after a reload. Keep unsubmitted images out of persistent storage unless the user has agreed to draft storage.
3. **Review.** Give staff a filtered queue. Suggest nearby recent incidents for comparison and let a reviewer confirm, link a duplicate, or reject with a reason. Two potholes near each other may be separate issues. Keep model confidence distinct from repair urgency.
4. **Publish.** `GET /incidents?bbox=…` returns a minimal map projection of verified incidents. Use a spatial index and viewport filtering. Show last verification time, stale information, and empty coverage explicitly. The dashboard and map should agree when their filters match.
5. **Close the loop.** A staff action records assignment, repair, and verification. Update the public marker and the original receipt. Allow reopening with evidence. Introduce notifications after these state changes work reliably.

For the first acceptance test, have two residents report the same defect. After review there should be two receipts, one incident, one map marker, and one repair history. Both residents should see the change after refresh. This tests the product’s central promise more effectively than a collection of additional demo screens.

### Model evaluation before making stronger claims

The current integration concerns visible defects in a photograph. Forecasting future damage requires time-stamped historical outcomes and validation on later periods. Keep those claims separate.

- Build a consented evaluation set with verified labels covering intact roads, patchwork, shadows, puddles, cracks, rain, dusk and different camera angles. Hold entire road segments and collection periods out of development to reduce overlap.
- Track precision, recall, missed defects, false positives on intact roads, and box overlap by condition. Record model version and decision threshold. Review the actual photos behind errors with local road staff.
- Measure how often residents finish a report, how often staff reverse a model suggestion, time to review, time to verified repair, and reopened cases. Monitor provider failure rate, processing time and cost per completed report. Set release targets using pilot measurements.
- Defer automatic route recommendations, gamification, predicted risk zones and weather integration until there is evidence of adequate coverage. For routing, show **fewer recently reported hazards** with a timestamp when supported by data. Avoid promising a road is safe.

## 8. Regression checks and delivery order

There are 46 story files and four project-specific feature story files. `src/stories/interactive-map.stories.tsx:20–25` has an empty interaction body. The other three feature files primarily change layout. No dedicated application test files or backend tests were found in the project sources. The existing Storybook examples are a useful start for rendering states.

The configured browser run could not find Playwright’s Chromium executable. A direct Chrome retry timed out connecting to the browser session. An in-memory Vitest run using installed Chrome, the app alias, automatic JSX, and explicit story dependency entries passed **88 checks in 46 files**. That result applies to the adapted configuration. The default test setup still needs a reproducible browser installation and a documented test script.

| Order | Change set | Tests that should pass before moving on |
| --- | --- | --- |
| 1 | Credentials, build and configuration | No embedded key. Missing settings fail clearly. Clean install, both TypeScript projects, lint, Vite build and documented story tests succeed on CI. |
| 2 | Detector and inference API | Preview before submit. Correct pixel bounds and orientation. Select B while A is pending. Empty, malformed and unavailable responses stay distinct. Exercise invalid input, parallel same-name requests, timeout and cleanup. |
| 3 | Honest, usable demo | Hero fits at 320, 390, 768 and 1440 px. Each link lands on the intended screen. No false navigation or assignment success. Complete keyboard flow with visible focus and announced results. |
| 4 | Reporting and persistence | Submit with and without a prediction, retry a slow request, deny location permission, correct a pin, refresh the receipt, verify staff-only state transitions, and retain a report through a provider outage. |
| 5 | Map and repair operations | Two reports can link to one incident. Counts and markers match. Completed work updates both receipts and removes the incident from active views. |

For continuing verification, add a normal unit-test project alongside the browser Storybook project. Put geometry and response parsing in pure functions, use a stubbed inference adapter in backend tests, and keep a small Playwright suite for the complete user journeys. Keep real provider calls out of ordinary CI.

### Review boundaries

The browser checks used local production assets, intercepted requests and synthetic photos. The API checks used the local Python environment and an inference test double. They establish how the application handles specific responses. Real model accuracy, remote service availability, deployment configuration, retained data and production load remain unverified. No credential rotation, production change, dependency installation or source-code fix was performed as part of this review.
