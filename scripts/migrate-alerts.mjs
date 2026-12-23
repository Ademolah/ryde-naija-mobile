import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = path.resolve("src");
const WRITE_MODE = process.argv.includes("--write");
const EXT_RE = /\.(tsx?|jsx?)$/;

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".expo") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, out);
    } else if (EXT_RE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(fullPath);
    }
  }
  return out;
}

function skipQuote(src, start) {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\") {
      i += 2;
      continue;
    }
    if (src[i] === quote) return i + 1;
    i++;
  }
  return src.length;
}

function skipBalanced(src, start, openCh, closeCh) {
  let depth = 1;
  let i = start;
  while (i < src.length && depth > 0) {
    const next = skipNoise(src, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (src[i] === openCh) depth++;
    else if (src[i] === closeCh) depth--;
    i++;
  }
  return i;
}

function skipTemplate(src, start) {
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\") {
      i += 2;
      continue;
    }
    if (src[i] === "`") return i + 1;
    if (src[i] === "$" && src[i + 1] === "{") {
      i = skipBalanced(src, i + 2, "{", "}");
      continue;
    }
    i++;
  }
  return src.length;
}

function skipNoise(src, i) {
  const ch = src[i];
  if (ch === "/" && src[i + 1] === "/") {
    const nl = src.indexOf("\n", i + 2);
    return nl === -1 ? src.length : nl + 1;
  }
  if (ch === "/" && src[i + 1] === "*") {
    const end = src.indexOf("*/", i + 2);
    return end === -1 ? src.length : end + 2;
  }
  if (ch === "'" || ch === '"') return skipQuote(src, i);
  if (ch === "`") return skipTemplate(src, i);
  return i;
}

function matchAlertCall(src, i) {
  if (!src.startsWith("Alert", i)) return null;
  const prev = i > 0 ? src[i - 1] : "";
  if (/[A-Za-z0-9_$.]/.test(prev)) return null;

  let j = i + 5;
  while (j < src.length && /\s/.test(src[j])) j++;
  if (src[j] !== ".") return null;
  j++;
  while (j < src.length && /\s/.test(src[j])) j++;
  if (!src.startsWith("alert", j)) return null;
  j += 5;
  if (/[A-Za-z0-9_$]/.test(src[j] ?? "")) return null;
  while (j < src.length && /\s/.test(src[j])) j++;
  if (src[j] !== "(") return null;

  return { start: i, openParen: j };
}

function parseCallArgs(src, openParen) {
  const args = [];
  let depth = 1;
  let argStart = openParen + 1;
  let i = openParen + 1;

  while (i < src.length && depth > 0) {
    const next = skipNoise(src, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const ch = src[i];
    if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) {
        const raw = src.slice(argStart, i).trim();
        if (raw.length > 0) args.push(raw);
        return { args, closeParen: i };
      }
    } else if (ch === "," && depth === 1) {
      const raw = src.slice(argStart, i).trim();
      if (raw.length > 0) args.push(raw);
      argStart = i + 1;
    }
    i++;
  }
  return null;
}

function findAlertCalls(src) {
  const calls = [];
  let i = 0;
  while (i < src.length) {
    const next = skipNoise(src, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const match = matchAlertCall(src, i);
    if (match) {
      const parsed = parseCallArgs(src, match.openParen);
      if (parsed) {
        calls.push({ ...match, ...parsed });
        i = parsed.closeParen + 1;
        continue;
      }
    }
    i++;
  }
  return calls;
}

function inferTone(titleRaw, messageRaw = "") {
  const title = titleRaw.toLowerCase();
  const combined = `${titleRaw} ${messageRaw}`.toLowerCase();

  if (/(error|failed|failure|could not|unable to|exception|denied)/.test(title)) {
    return "error";
  }
  if (/(success|saved|created|updated|completed|verified|submitted|sent|assigned|unassigned|added|copied|done)/.test(title)) {
    return "success";
  }
  if (/(check|invalid|missing|required|mismatch|do not match|not match|unavailable|warning|cannot|duplicate|empty|select|expired|insufficient|limit)/.test(title)) {
    return "warning";
  }
  if (/(error|failed|could not|unable to)/.test(combined)) return "error";
  if (/(success|saved|verified|completed)/.test(combined)) return "success";
  if (/(invalid|required|missing|must be|do not match)/.test(combined)) return "warning";
  return "info";
}

function hasAlertIdentifier(src) {
  let i = 0;
  while (i < src.length) {
    const next = skipNoise(src, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (src.startsWith("Alert", i)) {
      const prev = i > 0 ? src[i - 1] : "";
      const after = src[i + 5] ?? "";
      if (!/[A-Za-z0-9_$.]/.test(prev) && !/[A-Za-z0-9_$]/.test(after)) {
        return true;
      }
    }
    i++;
  }
  return false;
}

function removeAlertImport(src) {
  const importRe = /import\s*\{([^}]*\bAlert\b[^}]*)\}\s*from\s*(['"])react-native\2\s*;?/;
  const match = src.match(importRe);
  if (!match) return src;

  const withoutImport =
    src.slice(0, match.index) + src.slice(match.index + match[0].length);
  if (hasAlertIdentifier(withoutImport)) return src;

  const specs = match[1].split(",").map((s) => s.trim()).filter(Boolean);
  const kept = specs.filter((s) => s !== "Alert");
  if (kept.length === specs.length) return src;

  if (kept.length === 0) {
    let end = match.index + match[0].length;
    if (src[end] === "\r") end++;
    if (src[end] === "\n") end++;
    return src.slice(0, match.index) + src.slice(end);
  }

  const isMultiline = match[1].includes("\n");
  const quote = match[2];
  const semi = match[0].trimEnd().endsWith(";") ? ";" : "";
  const replacement = isMultiline
    ? `import {\n  ${kept.join(",\n  ")},\n} from ${quote}react-native${quote}${semi}`
    : `import { ${kept.join(", ")} } from ${quote}react-native${quote}${semi}`;

  return (
    src.slice(0, match.index) +
    replacement +
    src.slice(match.index + match[0].length)
  );
}

function findLastImportEnd(src) {
  let i = 0;
  let lastEnd = 0;
  const len = src.length;

  while (i < len) {
    while (
      i < len &&
      (/\s/.test(src[i]) ||
        (src[i] === "/" && (src[i + 1] === "/" || src[i + 1] === "*")))
    ) {
      if (src[i] === "/" && src[i + 1] === "/") {
        const nl = src.indexOf("\n", i + 2);
        i = nl === -1 ? len : nl + 1;
      } else if (src[i] === "/" && src[i + 1] === "*") {
        const end = src.indexOf("*/", i + 2);
        i = end === -1 ? len : end + 2;
      } else {
        i++;
      }
    }

    if (src.startsWith("import", i) && /[\s'"*{]/.test(src[i + 6] ?? "")) {
      let j = i + 6;
      let inBrace = false;
      let completed = false;

      while (j < len) {
        const ch = src[j];
        if (ch === "'" || ch === '"') {
          j = skipQuote(src, j);
          if (!inBrace) {
            while (j < len && (src[j] === " " || src[j] === "\t")) j++;
            if (src[j] === ";") j++;
            while (j < len && (src[j] === " " || src[j] === "\t")) j++;
            if (src[j] === "/" && src[j + 1] === "/") {
              const nl = src.indexOf("\n", j + 2);
              j = nl === -1 ? len : nl;
            }
            if (src[j] === "\r") j++;
            if (src[j] === "\n") j++;
            lastEnd = j;
            i = j;
            completed = true;
            break;
          }
        } else if (ch === "{") {
          inBrace = true;
          j++;
        } else if (ch === "}") {
          inBrace = false;
          j++;
        } else {
          j++;
        }
      }
      if (!completed) break;
    } else {
      break;
    }
  }

  return lastEnd;
}

function ensureToastImport(src) {
  const feedbackRe = /import\s*\{([^}]+)\}\s*from\s*(['"])@\/lib\/feedback\2\s*;?/;
  const match = src.match(feedbackRe);
  if (match) {
    const specs = match[1].split(",").map((s) => s.trim()).filter(Boolean);
    const hasToast = specs.some((s) => s === "toast" || s.endsWith(" as toast"));
    if (hasToast) return src;
    specs.push("toast");
    const quote = match[2];
    const semi = match[0].trimEnd().endsWith(";") ? ";" : "";
    return (
      src.slice(0, match.index) +
      `import { ${specs.join(", ")} } from ${quote}@/lib/feedback${quote}${semi}` +
      src.slice(match.index + match[0].length)
    );
  }

  const insertAt = findLastImportEnd(src);
  const importLine = `import { toast } from "@/lib/feedback";\n`;
  if (insertAt === 0) return importLine + src;
  const prefix = src[insertAt - 1] === "\n" ? "" : "\n";
  return src.slice(0, insertAt) + prefix + importLine + src.slice(insertAt);
}

function lineNumberAt(src, index) {
  return src.slice(0, index).split("\n").length;
}

if (!fs.existsSync(ROOT_DIR)) {
  console.error(`Could not find ${ROOT_DIR}. Run this from rydenaija-mobile/.`);
  process.exit(1);
}

const files = collectFiles(ROOT_DIR);
let totalAuto = 0;
let totalManual = 0;
let touchedFiles = 0;

for (const file of files) {
  const original = fs.readFileSync(file, "utf8");
  const rel = path.relative(process.cwd(), file);
  const calls = findAlertCalls(original);
  if (calls.length === 0) continue;

  const autoCalls = [];
  const manualCalls = [];

  for (const call of calls) {
    const hasSpread = call.args.some((a) => a.startsWith("..."));
    if (call.args.length >= 1 && call.args.length <= 2 && !hasSpread) {
      autoCalls.push({
        ...call,
        line: lineNumberAt(original, call.start),
        tone: inferTone(call.args[0], call.args[1] ?? ""),
      });
    } else {
      manualCalls.push({
        ...call,
        line: lineNumberAt(original, call.start),
        snippet: original.slice(call.start, call.closeParen + 1).replace(/\s+/g, " ").slice(0, 120),
      });
    }
  }

  if (autoCalls.length > 0) {
    console.log(`\n${rel}`);
    for (const c of autoCalls) {
      console.log(`  [AUTO -> toast.${c.tone}] line ${c.line}: ${c.args[0].replace(/\s+/g, " ")}`);
    }
  }

  if (manualCalls.length > 0) {
    if (autoCalls.length === 0) console.log(`\n${rel}`);
    for (const m of manualCalls) {
      console.log(`  [MANUAL -> confirmAction] line ${m.line}: ${m.snippet}`);
    }
  }

  totalAuto += autoCalls.length;
  totalManual += manualCalls.length;

  if (autoCalls.length === 0) continue;

  let updated = original;
  for (const call of [...autoCalls].sort((a, b) => b.start - a.start)) {
    const argsText = updated.slice(call.openParen, call.closeParen + 1);
    updated =
      updated.slice(0, call.start) +
      `toast.${call.tone}${argsText}` +
      updated.slice(call.closeParen + 1);
  }

  updated = removeAlertImport(updated);
  updated = ensureToastImport(updated);

  if (updated !== original) {
    touchedFiles++;
    if (WRITE_MODE) {
      fs.writeFileSync(file, updated, "utf8");
    }
  }
}

console.log(
  `\n${WRITE_MODE ? "Applied" : "Dry run"}: ${totalAuto} auto-migrated across ${touchedFiles} file(s), ${totalManual} flagged for manual confirmAction review.`
);
if (!WRITE_MODE && totalAuto > 0) {
  console.log("Run with --write to apply changes.");
}