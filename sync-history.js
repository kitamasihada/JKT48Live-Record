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
  return date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }) + " WIB";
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

  all.sort((a, b) => new Date(b.created_at || b.live_info?.date?.end || 0) -
    new Date(a.created_at || a.live_info?.date?.end || 0));

  const rows = all.map((item) => {
    const member = item.member?.nickname || item.member?.name || item.idn?.username ||
      item.showroom?.name || "-";
    const title = item.idn?.title || item.showroom?.title || item.title || "-";
    const image = item.idn?.image || item.showroom?.image || item.member?.img;
    const imageCell = image ? '<img src="' + markdown(image).replaceAll('"', "&quot;") +
      '" width="90" alt="live thumbnail">' : "-";
    const platform = String(item.type || "-").toUpperCase();
    const date = item.live_info?.date?.start || item.created_at;
    const viewers = item.live_info?.viewers?.peak ?? item.live_info?.viewers?.num ?? "-";
    const comments = item.live_info?.comments?.num ?? "-";
    const gifts = item.total_gifts ?? item.points ?? "-";
    return "| " + markdown(formatWib(date)) + " | " + markdown(platform) + " | " +
      markdown(member) + " | " + markdown(item.slug) + " | " + imageCell + " | " +
      markdown(title) + " | " + markdown(viewers) + " | " + markdown(comments) +
      " | " + markdown(gifts) + " |";
  });

  const updated = formatWib(new Date().toISOString());
  const readme = [
    "# JKT48 Live History",
    "",
    "Disinkronkan otomatis dari situs NONTON 48. Total: **" + all.length + "** live.",
    "",
    "**Terakhir diperbarui:** " + updated,
    "",
    "| Waktu | Platform | Member | Slug | Thumbnail | Judul | Puncak penonton | Komentar | Gift |",
    "|---|---|---|---|---|---|---:|---:|---:|",
    ...rows,
    "",
  ].join(String.fromCharCode(10));

  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(path.join("data", "recent.json"), JSON.stringify(all, null, 2) + String.fromCharCode(10));
  fs.writeFileSync("README.md", readme);
  console.log("Saved " + all.length + " live records.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
