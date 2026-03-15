import { mkdirSync } from "fs";
import { resolve } from "path";

const appleScript = `
tell application "Google Chrome"
  set output to ""
  set winIdx to 0
  repeat with w in windows
    set winIdx to winIdx + 1
    set tabIdx to 0
    repeat with t in tabs of w
      set tabIdx to tabIdx + 1
      set output to output & winIdx & "|||" & tabIdx & "|||" & (URL of t) & "|||" & (title of t) & "\n"
    end repeat
  end repeat
  return output
end tell
`;

const result = Bun.spawnSync(["osascript", "-e", appleScript]);

if (result.exitCode !== 0) {
  const stderr = result.stderr.toString();
  if (stderr.includes("not allowed assistive access") || stderr.includes("-1743")) {
    console.error("Permission denied. Allow Terminal in System Settings > Privacy & Security > Automation > Google Chrome.");
  } else if (stderr.includes("Application isn't running")) {
    console.error("Google Chrome is not running. Please open Chrome and try again.");
  } else {
    console.error("AppleScript error:", stderr.trim());
  }
  process.exit(1);
}

const raw = result.stdout.toString().trim();
if (!raw) {
  console.error("Google Chrome is not running or has no open windows.");
  process.exit(1);
}

interface Tab {
  window: number;
  index: number;
  url: string;
  title: string;
}

const allTabs: Tab[] = raw
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => {
    const [win, idx, url, ...titleParts] = line.split("|||");
    return {
      window: parseInt(win),
      index: parseInt(idx),
      url: url.trim(),
      title: titleParts.join("|||").trim(),
    };
  });

// Group all occurrences of each URL to detect duplicates
const urlOccurrences = new Map<string, Tab[]>();
for (const tab of allTabs) {
  if (!urlOccurrences.has(tab.url)) urlOccurrences.set(tab.url, []);
  urlOccurrences.get(tab.url)!.push(tab);
}

// Only keep the first occurrence of each URL in the window map
const seenUrls = new Set<string>();
const windowMap = new Map<number, Tab[]>();
for (const tab of allTabs) {
  if (seenUrls.has(tab.url)) continue;
  seenUrls.add(tab.url);
  if (!windowMap.has(tab.window)) windowMap.set(tab.window, []);
  windowMap.get(tab.window)!.push(tab);
}

const uniqueCount = seenUrls.size;
const duplicateCount = allTabs.length - uniqueCount;

const now = new Date();
const pad = (n: number) => String(n).padStart(2, "0");
const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const timeStr = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
const displayTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

const exportDir = resolve(process.env.TAB_EXPORTER_DIR ?? "exports");
const filename = `${exportDir}/tabs-${dateStr}-${timeStr}.md`;

const lines: string[] = [];
lines.push(`# Tab Export — ${dateStr} ${displayTime}`);
lines.push("");
const dupNote = duplicateCount > 0 ? `, ${duplicateCount} duplicate${duplicateCount !== 1 ? "s" : ""} removed` : "";
lines.push(`> ${uniqueCount} tab${uniqueCount !== 1 ? "s" : ""} across ${windowMap.size} window${windowMap.size !== 1 ? "s" : ""}${dupNote}`);

for (const [winIdx, winTabs] of [...windowMap.entries()].sort(([a], [b]) => a - b)) {
  lines.push("");
  lines.push(`## Window ${winIdx} (${winTabs.length} tab${winTabs.length !== 1 ? "s" : ""})`);
  for (const [i, tab] of winTabs.entries()) {
    lines.push("");
    lines.push(`### ${i + 1}. ${tab.title}`);
    lines.push(`**URL:** ${tab.url}`);
    const others = urlOccurrences.get(tab.url)!.filter((t) => t !== tab);
    if (others.length > 0) {
      const refs = others.map((t) => `Window ${t.window} · Tab ${t.index}`).join(", ");
      lines.push(`*Also open in: ${refs}*`);
    }
  }
}

mkdirSync(exportDir, { recursive: true });
await Bun.write(filename, lines.join("\n") + "\n");

console.log(`Exported ${uniqueCount} tabs to ${filename}`);
