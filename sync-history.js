const fs = require("node:fs");
const path = require("node:path");

const API_URL = process.env.NONTON48_RECENTS_API;
const PER_PAGE = 100;
const MAX_PAGES = 10000;
const PAGE_DELAY_MS = 350;

function markdown(value) {
  return String(value ?? "-")
    .replaceAll("|", " ")
    .replaceAll(String.fromCharCode(10), " ")
    .replaceAll(String.fromCharCode(13), " ")
    .trim() || "-";
}

function formatWib(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return markdown(value);
  const day = date.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).replaceAll(":", ".");
  return day + " " + time + " WIB";
}

function monthKeyWib(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "undated";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year").value;
  const month = parts.find((part) => part.type === "month").value;
  return year + "-" + month;
}

async function main() {
  if (!API_URL) throw new Error("Missing Actions secret: NONTON48_RECENTS_API");
  const endpoint = new URL(API_URL);
  const all = [];
  const seen = new Set();

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    endpoint.searchParams.set("page", String(page));
    endpoint.searchParams.set("perpage", String(PER_PAGE));
    endpoint.searchParams.set("raw", "1");
    endpoint.searchParams.set("order", "1");
    console.log("Fetching oldest-first history page " + page);

    const response = await fetch(endpoint, {
      headers: { accept: "application/json", "user-agent": "JKT48Live-Record GitHub Action" },
    });
    if (!response.ok) {
      throw new Error("History API returned HTTP " + response.status + " on page " + page);
    }
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.recents)) {
      throw new Error("Unexpected API response: expected a recents array");
    }
    if (payload.recents.length === 0) break;

    for (const item of payload.recents) {
      const key = String(item.slug || item.data_id || item._id || "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      all.push(item);
    }
    if (page === MAX_PAGES) {
      throw new Error("Reached MAX_PAGES; refusing to silently truncate history");
    }
    await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS));
  }

  all.sort((a, b) => new Date(a.created_at || a.live_info?.date?.start || 0) -
    new Date(b.created_at || b.live_info?.date?.start || 0));

  const rows = all.map((item, index) => {
    const member = item.member?.nickname || item.member?.name ||
      item.idn?.username || item.showroom?.name || "-";
    const title = item.idn?.title || item.showroom?.title || item.title || "-";
    const image = item.idn?.image || item.showroom?.image || item.member?.img;
    const imageCell = image
      ? '<img src="' + markdown(image).replaceAll('"', "&quot;") + '" width="48" alt="' +
        markdown(member).replaceAll('"', "&quot;") + '">'
      : "-";
    const platform = String(item.type || "-").toUpperCase();
    const date = item.live_info?.date?.start || item.created_at;
    const viewers = item.live_info?.viewers?.peak ??
      item.live_info?.viewers?.num ?? "-";
    return "| " + (index + 1) + " | " + markdown(platform) + " | " + imageCell +
      " | " + markdown(member) + " | " + markdown(title) + " | " +
      markdown(formatWib(date)) + " | " + markdown(viewers) + " |";
  });

  const updated = formatWib(new Date().toISOString());
  const readme = [
    "# JKT48 Live History",
    "",
    "Total: **" + all.length + " live** · Terbaru di atas, pertama di bawah · Diperbarui: " + updated,
    "",
    "| No | Platform | Thumbnail | Member | Judul | Waktu | Jumlah penonton |",
    "|---:|---|:---:|---|---|---|---:|",
    ...rows.reverse(),
    "",
  ].join(String.fromCharCode(10));

  const dataDir = "data";
  fs.mkdirSync(dataDir, { recursive: true });
  const monthly = new Map();
  for (const item of all) {
    const date = item.live_info?.date?.start || item.created_at;
    const key = monthKeyWib(date);
    if (!monthly.has(key)) monthly.set(key, []);
    monthly.get(key).push(item);
  }

  const expectedFiles = new Set();
  for (const [month, records] of monthly) {
    const filename = month + ".json";
    expectedFiles.add(filename);
    fs.writeFileSync(
      path.join(dataDir, filename),
      JSON.stringify(records, null, 2) + String.fromCharCode(10),
    );
    console.log("Saved " + records.length + " records to " + filename);
  }

  for (const filename of fs.readdirSync(dataDir)) {
    if (/^\d{4}-\d{2}\.json$/.test(filename) && !expectedFiles.has(filename)) {
      fs.rmSync(path.join(dataDir, filename));
    }
  }
  fs.rmSync(path.join(dataDir, "recent.json"), { force: true });
  fs.writeFileSync("README.md", readme);
  console.log("Saved " + all.length + " live records across " + monthly.size + " monthly files.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
