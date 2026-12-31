const el = (id) => document.getElementById(id);
const statusNames = {
  submitted: "Submitted",
  reviewing: "Under review",
  resolved: "Resolved",
  closed: "Closed without repair",
};
const actions = {
  reviewing: "Start review",
  resolved: "Mark resolved",
  closed: "Close without repair",
};
let code = "",
  reports = [],
  selected,
  photoURL,
  revision = 0,
  session = 0;
const idleLimit = 15 * 60 * 1000;
let idleTimer, lockAt = 0;
function trackActivity(event) {
  if (!code) return;
  if (lockAt && Date.now() >= lockAt) {
    lock();
    return;
  }
  if (event?.type === "visibilitychange") return;
  clearTimeout(idleTimer);
  lockAt = Date.now() + idleLimit;
  idleTimer = setTimeout(lock, idleLimit);
}
for (const name of ["pointerdown", "keydown", "input", "wheel", "visibilitychange"]) {
  document.addEventListener(name, trackActivity, { capture: true, passive: true });
}
function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function button(text, click, cls) {
  const b = node("button", text, cls);
  b.type = "button";
  b.onclick = click;
  return b;
}
function clearDetail() {
  revision++;
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = null;
  el("detail").replaceChildren();
}
function lock() {
  clearTimeout(idleTimer);
  lockAt = 0;
  session++;
  code = "";
  selected = undefined;
  reports = [];
  clearDetail();
  el("list").replaceChildren();
  el("count").textContent = "";
  el("workspace").hidden = el("lock").hidden = true;
  el("unlock").hidden = false;
  el("message").textContent =
    el("search").value =
    el("filter").value =
    el("code").value =
      "";
  el("code").focus();
}
async function request(path = "", body) {
  const current = session;
  const response = await fetch("/api/reports" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + code,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (current !== session) throw new Error("Session ended.");
  if (response.status === 401) {
    lock();
    throw new Error("Check the operator code in the terminal.");
  }
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? "Report changed. Refresh the queue and check its status."
        : "Request failed. Refresh and try again.",
    );
  return path.endsWith("/photo") ? response.blob() : response.json();
}
async function load() {
  const current = ++session;
  el("message").textContent = "";
  try {
    const data = await request();
    if (session !== current) return;
    reports = data;
    el("unlock").hidden = true;
    el("workspace").hidden = el("lock").hidden = false;
    render();
  } catch (err) {
    if (current === session || !code) el("message").textContent = err.message;
  }
}
function render() {
  const term = el("search").value.trim().toLowerCase();
  const visible = reports.filter(
    (r) =>
      (!el("filter").value || el("filter").value === r.status) &&
      ("#" + r.id + " " + r.location + " " + r.description)
        .toLowerCase()
        .includes(term),
  );
  const active = visible.find((r) => r.id === selected) || visible[0];
  selected = active?.id;
  el("count").textContent = visible.length + " / " + reports.length;
  el("list").replaceChildren(
    ...visible.map((r) => {
      const item = button("", () => {
        selected = r.id;
        render();
        el("detail").focus();
      });
      item.setAttribute("aria-pressed", String(r === active));
      item.append(
        node("small", "#" + r.id + " · " + statusNames[r.status]),
        node("b", r.location),
        node(
          "small",
          r.priority
            ? "Priority " +
                r.priority.score +
                "/100 · " +
                r.priority.days_open +
                " days open"
            : new Date(r.at).toLocaleDateString(),
        ),
      );
      return item;
    }),
  );
  clearDetail();
  if (active) show(active, revision);
  else
    el("detail").append(
      node(
        "h2",
        reports.length ? "No matching complaints" : "No complaints yet",
      ),
      node(
        "p",
        reports.length
          ? "Try a different search or status."
          : "Submitted SafePath complaints will appear here.",
      ),
    );
}
async function save(r, type, body) {
  const current = session;
  const panel = el("detail");
  panel.inert = true;
  try {
    await request("/" + r.id + "/" + type, body);
    if (current !== session) return;
    await load();
    if (code && !el("message").textContent)
      el("message").textContent = "Report #" + r.id + " updated.";
  } catch (err) {
    if (current === session)
      el("message").textContent =
        err.message + " Check the current state before retrying.";
  } finally {
    panel.inert = false;
  }
}
function assessment(r) {
  const a = r.priority;
  const group = node("section");
  group.append(
    node("h3", "Review priority · " + a.score + "/100"),
    node(
      "p",
      Object.entries(a.points)
        .map(([k, v]) => k.replace("_", " ") + " " + (v ?? "—"))
        .join("  ·  "),
    ),
    node(
      "small",
      "Missing inputs add no points. This score orders reviews and does not measure damage.",
    ),
  );
  const form = node("form", null, "actions");
  const count = node("input");
  Object.assign(count, {
    type: "number",
    min: "0",
    max: "10000",
    placeholder: "Unknown",
    value: a.potholes ?? "",
  });
  const road = node("select");
  for (const value of ["", "local", "collector", "arterial"])
    road.add(new Option(value || "Unknown", value));
  road.value = a.road_type || "";
  for (const [name, field] of [
    ["Verified potholes", count],
    ["Road type", road],
  ]) {
    const label = node("label", name);
    label.append(field);
    form.append(label);
  }
  form.append(node("button", "Save assessment"));
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!count.value && !road.value) {
      el("message").textContent = "Enter a count or road type.";
      return;
    }
    save(r, "assessment", {
      potholes: count.value ? Number(count.value) : null,
      road_type: road.value || null,
    });
  };
  group.append(form);
  return group;
}
async function show(r, rev) {
  const panel = el("detail");
  panel.append(
    node("b", "#" + r.id + " · " + statusNames[r.status]),
    node("h2", r.location),
    node("p", r.description),
    node(
      "p",
      r.latitude == null
        ? "No coordinates supplied"
        : r.latitude + ", " + r.longitude,
    ),
  );
  const media = node("div");
  panel.append(media);
  if (r.has_photo) {
    const image = node("img");
    image.alt = "Submitted road photo";
    media.append(image);
    request("/" + r.id + "/photo")
      .then((blob) => {
        if (rev === revision) image.src = photoURL = URL.createObjectURL(blob);
      })
      .catch(() => (media.textContent = "Photo unavailable."));
  } else media.append(node("small", "No photo attached"));
  if (r.priority) panel.append(assessment(r));
  try {
    const info = await request("/" + r.id);
    if (rev !== revision) return;
    if (info.nearby) {
      panel.append(node("h3", "Nearby open reports"));
      if (!info.nearby.matches.length)
        panel.append(node("p", "None within " + info.nearby.radius + " m."));
      const links = node("div", null, "actions");
      for (const m of info.nearby.matches)
        links.append(
          button("#" + m.id + " · " + Math.round(m.meters) + " m", () => {
            el("filter").value = el("search").value = "";
            selected = m.id;
            render();
            panel.focus();
          }),
        );
      panel.append(links);
    }
    panel.append(node("h3", "Status history"));
    for (const event of info.events)
      panel.append(
        node(
          "p",
          statusNames[event.status] +
            " · " +
            new Date(event.at).toLocaleString(),
        ),
      );
    const controls = node("div", null, "actions");
    if (info.events.at(-1)?.status !== r.status) {
      panel.append(node("p", "Status changed. Refresh to continue."));
      return;
    }
    for (const status of r.actions)
      controls.append(
        button(
          actions[status],
          () => {
            if (confirm(actions[status] + " for report #" + r.id + "?"))
              save(r, "status", { status });
          },
          status === "closed" ? "" : "primary",
        ),
      );
    panel.append(controls);
  } catch (err) {
    if (rev === revision) panel.append(node("p", err.message));
  }
}
el("unlock").onsubmit = (e) => {
  e.preventDefault();
  code = el("code").value.trim();
  el("code").value = "";
  trackActivity();
  load();
};
el("lock").onclick = lock;
el("refresh").onclick = load;
el("search").oninput = render;
el("filter").onchange = render;
window.addEventListener("pagehide", lock);
