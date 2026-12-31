# SafePath API

The [road reporting service](REPORTS.md) works without a Roboflow key. Submitting a report stores its details and any attached photo in SQLite.

The browser previews a road photo locally. When the user starts detection, FastAPI checks the upload, applies its camera orientation, and sends a freshly encoded JPEG to the hosted Roboflow model `new-pothole-detection-q0t2r/2`. Detection alone does not save the photo in the reports database. Use photos you have permission to share with Roboflow.

## Local setup

Run these commands from the repository root with Python 3.13. The examples use PowerShell.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-test.txt
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

Revoke the previously committed key in [Roboflow workspace settings](https://docs.roboflow.com/platform/workspaces/roboflow-workspaces). Set a replacement with access to the model in the ignored `backend/.env` as `ROBOFLOW_API_KEY`. Keep it out of Vite variables and source control. Server environment variables override the file. Restart the API after changes.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

The frontend defaults to `http://localhost:8000`. Set `VITE_API_URL` in the root `.env` when using a different API host. Restart Vite after editing it.

## Checks

- [Health](http://localhost:8000/) returns 200 when the API runs.
- [Configuration](http://localhost:8000/ready) returns 503 if the key is missing. A 200 confirms a key is present. It does not contact Roboflow or check model access.
- [Interactive docs](http://localhost:8000/docs) accept a single multipart field named `file` on `POST /predict/`. Running this request with a configured key sends the image to Roboflow and may use inference credits.
- Run `.\.venv\Scripts\python.exe -B -m unittest discover -s backend/tests -v` for offline tests. The SDK integration test uses a temporary loopback server with a test key.

## Request and response

Send one still JPEG, PNG or WebP with a matching media type. Limits are 10 MiB for the file, 64 KiB for additional multipart overhead, 16 million pixels, and 8192 pixels per edge. The longest edge is reduced to at most 2560 pixels for inference.

```json
{
  "image": { "width": 800, "height": 600 },
  "predictions": [
    { "class": "pothole", "x": 300, "y": 200, "width": 120, "height": 50, "confidence": 0.84 }
  ]
}
```

Coordinates give the box center in the returned image's pixel space. An empty predictions array means the model returned no boxes. It does not establish road safety.

| HTTP status | Meaning |
| --- | --- |
| 400, 415, 422 | Incorrect multipart form, unsupported media type, or unreadable photo |
| 408, 413 | Upload timed out or exceeded a limit |
| 429 | Both worker slots are busy or the provider is throttling requests |
| 502 | Inference failed or the provider returned unusable data |
| 503 | Missing configuration or provider access denied |
| 504 | Inference exceeded 30 seconds |

See [deployment instructions](DEPLOYMENT.md) for Render.

See [Detector benchmarking](BENCHMARK.md) for offline validation, metric tests and optional hosted evaluation.
## Google sign-in

Guest detection and receipt tracking work without a Google account. In Google Cloud create a Web application OAuth client and add the exact frontend origin (for example http://localhost:5173) under Authorized JavaScript origins. Set GOOGLE_CLIENT_ID in backend/.env to the web client ID and restart FastAPI. No OAuth client secret is needed. See [Google setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

Use localhost consistently for both local servers. Set ALLOWED_ORIGINS to only the trusted frontend origins. Serve production over HTTPS using the same site for frontend and API, for example app.example.org and api.example.org. Cross-site deployments are incompatible with the SameSite=Lax cookie. Open My reports to sign in, review current complaint statuses or sign out.

The API verifies Google credentials, stores the Google subject alongside a hashed session token, and expires sessions after seven days. Signing out revokes this session. Only new reports submitted during a valid session are linked. Guest reports remain accessible by receipt only. Keep your receipt even when signed in. Access to backend database files must be restricted.
