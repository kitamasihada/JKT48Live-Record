const fs = require("node:fs");
const path = require("node:path");

const API_URL = process.env.NONTON48_RECENTS_API;
const PER_PAGE = 100;
const MAX_PAGES = 10000;
const PAGE_DELAY_MS = 350;

function textValue(value) {
  return String(value ?? "-")
    .replaceAll(String.fromCharCode(10), " ")
    .replaceAll(String.fromCharCode(13), " ")
    .trim() || "-";
}

function html(value) {
  return textValue(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("_", "_<wbr>");
}

function shortTitle(value) {
  const chars = Array.from(textValue(value));
  return chars.length > 22 ? chars.slice(0, 21).join("") + "…" : chars.join("");
}

function formatWib(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return textValue(value);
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

function formatTableTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return textValue(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return get("day") + "/" + get("month") + " " + get("hour") + "." + get("minute");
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
    const platform = String(item.type || "-").toUpperCase();
    const date = item.live_info?.date?.start || item.created_at;
    const viewers = item.live_info?.viewers?.peak ??
      item.live_info?.viewers?.num ?? "-";
    const thumbnail = image
      ? '<img src="' + html(image) + '" width="56" alt="' + html(member) + '">'
      : "-";

    return "<tr>" +
      '<td width="28" align="right">' + (index + 1) + "</td>" +
      '<td width="44">' + html(platform) + "</td>" +
      '<td width="60" align="center">' + thumbnail + "</td>" +
      '<td width="56">' + html(member) + "</td>" +
      '<td width="90">' + html(shortTitle(title)) + "</td>" +
      '<td width="70">' + html(formatTableTime(date)) + "</td>" +
      '<td width="72" align="right">' + html(viewers) + "</td>" +
      "</tr>";
  });

  const updated = formatWib(new Date().toISOString());
  const readme = [
    "# JKT48 Live History",
    "",
    "Total: **" + all.length + " live** · Terbaru di atas, pertama di bawah · Diperbarui: " + updated,
    "",
    "Semua waktu pada tabel menggunakan WIB.",
    "",
    '<table width="100%">',
    "<thead><tr>" +
      '<th width="32" align="right">No</th>' +
      '<th width="52">Platform</th>' +
      '<th width="62" align="center">Thumbnail</th>' +
      '<th width="70">Member</th>' +
      '<th width="125">Judul</th>' +
      '<th width="88">Waktu</th>' +
      '<th width="96" align="right">Jumlah penonton</th>' +
      "</tr></thead>",
    "<tbody>",
    ...rows.reverse(),
    "</tbody>",
    "</table>",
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
