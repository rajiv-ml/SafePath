# Deploying SafePath on Render

Use Python 3.13 and choose the commands for the service's root directory.

| Root directory | Build command | Start command |
| --- | --- | --- |
| Repository root | `python -m pip install -r backend/requirements.txt` | `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT` |
| `backend` | `python -m pip install -r requirements.txt` | `python -m uvicorn main:app --host 0.0.0.0 --port $PORT` |

1. Revoke the old Roboflow key. Set a replacement in the backend service's `ROBOFLOW_API_KEY` secret. The model is `new-pothole-detection-q0t2r/2`.
2. Set `SAFEPATH_ENV=production` and set `ALLOWED_ORIGINS` to your exact HTTPS frontend origin, for example `https://app.example.org`. Separate additional origins with commas. Production mode requires this list. The default development mode permits only local development and preview origins unless configured otherwise.
3. Use `/` for process health. Use `/ready` to check that detection has a key. Confirm model access separately by running detection on a non-sensitive test photo.
4. Set the frontend build variable `VITE_API_URL` to the backend's public HTTPS origin and rebuild the frontend. The client appends `/predict/`.

Each worker accepts two simultaneous uploads or predictions and returns 429 when both slots are busy. Budget memory accordingly. For a public deployment, add access controls and request quotas at the gateway. The prediction endpoint currently accepts unauthenticated clients. Browser origin checks do not authenticate clients. Requests without an Origin header can still reach guest endpoints. Keep the operator console local and exclude private fields, photos and request bodies from gateway logs. Account for multipart overhead if the gateway also limits body size.

For reporting, set `REPORT_DB_PATH` to a file on a private persistent disk and run a single service instance. The default database under `backend/data` can disappear when an ephemeral host restarts or redeploys. Test receipt lookup after a restart before collecting reports. Plan storage quotas, access, backups and deletion for submitted photos. See [report operations](REPORTS.md) and the [API guide](README.md).
