#!/usr/bin/env node
/**
 * Stage 1 Performance Measurement Script (Before & After)
 *
 * Logs in with local Supabase test accounts (student, teacher, admin) and measures
 * every Student, Teacher, and Admin page:
 *   - click -> first visual change (ms)
 *   - click -> content ready (ms)
 *   - revisit time (ms)
 *   - total API calls (SSR + client)
 *   - total SQL queries (from backend structured http_request logs)
 *   - total backend server time & DB time (Server-Timing / duration_ms, db_ms)
 *
 * Usage:
 *   node scripts/perf/measure_pages.mjs --log <backend-log-path> --out <json-out-path> [--label before|after]
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(
  path.resolve("frontend/node_modules/@playwright/test"),
);

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const BASE_URL = process.env.PERF_BASE_URL || "http://127.0.0.1:3100";
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const BACKEND_LOG = getArg("--log", "");
const OUT_JSON = getArg("--out", "perf-results.json");
const LABEL = getArg("--label", "baseline");

function readBackendLogLines() {
  if (!BACKEND_LOG || !fs.existsSync(BACKEND_LOG)) return [];
  return fs.readFileSync(BACKEND_LOG, "utf8").split(/\r?\n/);
}

function parseHttpEvents(lines, startIndex) {
  const events = [];
  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("{")) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.event === "http_request" && String(obj.path || "").startsWith("/api/")) {
        events.push({
          method: obj.method,
          path: obj.path,
          status: obj.status_code,
          duration_ms: Number(obj.duration_ms || 0),
          db_ms: Number(obj.db_ms || 0),
          sql_queries: Number(obj.sql_queries || 0),
        });
      }
    } catch {
      // Ignore non-JSON log lines
    }
  }
  return events;
}

async function signup(page, email, password, fullName) {
  const res = await page.request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    data: { email, password, data: { full_name: fullName } },
  });
  if (!res.ok()) {
    throw new Error(`Signup failed for ${email}: ${res.status()} ${await res.text()}`);
  }
  const data = await res.json();
  return data.user?.id || data.id;
}

function markOnboardingCompleted(userId) {
  execSync(
    `docker exec supabase_db_think-first-codementor psql -U postgres -d postgres -c "UPDATE public.profiles SET onboarding_completed = true, full_name = 'Perf Student' WHERE id = '${userId}';"`,
    { stdio: "pipe" },
  );
}

function grantRole(userId, role) {
  execSync(
    `docker exec supabase_db_think-first-codementor psql -U postgres -d postgres -c "INSERT INTO public.user_roles (user_id, role, granted_by) VALUES ('${userId}', '${role}', '${userId}') ON CONFLICT DO NOTHING;"`,
    { stdio: "pipe" },
  );
}

async function login(page, portal, email, password, fullName) {
  await page.goto(`${BASE_URL}/login/${portal}`, { waitUntil: "networkidle" });
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL(new RegExp(`^${BASE_URL}/${portal}(?:/|$)`), {
    timeout: 30_000,
  });
  if (portal === "student") {
    await page.waitForLoadState("networkidle");
    if (page.url().includes("/student/onboarding")) {
      await page.getByLabel(/Full name/i).fill(fullName);
      await page
        .getByRole("button", { name: /Start My Learning Journey/i })
        .click();
      await page.waitForURL(new RegExp(`^${BASE_URL}/student(?:\\?|$)`), {
        timeout: 30_000,
      });
      await page.waitForLoadState("networkidle");
    }
  }
}

async function measureNavClick(page, href, label, { forceGoto = false } = {}) {
  const startLogIdx = readBackendLogLines().length;

  // Instrument first visual reaction on <main> or nav active state
  await page.evaluate(() => {
    window.__perfVisualTs = null;
    const obs = new MutationObserver(() => {
      if (window.__perfVisualTs === null) {
        window.__perfVisualTs = performance.now();
      }
    });
    obs.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-current", "aria-busy", "class"],
    });
    window.__perfObs = obs;
  });

  const navLink = page.locator(`aside nav a[href="${href}"], nav a[href="${href}"]`).first();
  const hasNavLink = !forceGoto && (await navLink.count()) > 0 && (await navLink.isVisible());

  const clickPerfNow = await page.evaluate(() => performance.now());
  const wallStart = Date.now();

  if (hasNavLink) {
    await navLink.click();
    await page.waitForURL((u) => u.pathname === href, { timeout: 30_000 });
  } else {
    await page.goto(`${BASE_URL}${href}`, { waitUntil: "domcontentloaded" });
  }

  // Wait for main content (first heading or main section) + network settle
  await page.locator("main h1, main h2").first().waitFor({
    state: "visible",
    timeout: 30_000,
  });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});

  const contentMs = Date.now() - wallStart;
  const visualDeltaMs = await page.evaluate((startTs) => {
    if (window.__perfObs) {
      window.__perfObs.disconnect();
      delete window.__perfObs;
    }
    if (typeof window.__perfVisualTs === "number") {
      return Math.max(0, Math.round(window.__perfVisualTs - startTs));
    }
    const fcp = performance
      .getEntriesByType("paint")
      .find((entry) => entry.name === "first-contentful-paint");
    if (fcp && typeof fcp.startTime === "number") {
      return Math.max(0, Math.round(fcp.startTime));
    }
    return null;
  }, clickPerfNow);

  // Brief settle for backend log flush
  await page.waitForTimeout(120);
  const events = parseHttpEvents(readBackendLogLines(), startLogIdx);
  const apiCalls = events.length;
  const sqlQueries = events.reduce((acc, e) => acc + e.sql_queries, 0);
  const serverMs = Math.round(
    events.reduce((acc, e) => acc + e.duration_ms, 0) * 10,
  ) / 10;
  const dbMs = Math.round(
    events.reduce((acc, e) => acc + e.db_ms, 0) * 10,
  ) / 10;

  return {
    route: href,
    label,
    navMethod: hasNavLink ? "sidebar-click" : "goto",
    firstVisualMs: visualDeltaMs ?? contentMs,
    contentMs,
    apiCalls,
    sqlQueries,
    serverMs,
    dbMs,
    endpoints: events.map((e) => `${e.method} ${e.path} (${e.duration_ms}ms, q=${e.sql_queries})`),
  };
}

const ROUTES = {
  student: [
    "/student",
    "/student/lessons",
    "/student/lessons/intro-to-programming",
    "/student/problems",
    "/student/daily-plan",
    "/student/diagnostic",
    "/student/dna",
    "/student/retention",
    "/student/history",
    "/student/classes",
    "/student/assignments",
    "/student/community",
    "/student/profile",
    "/student/settings",
  ],
  teacher: [
    "/teacher",
    "/teacher/classes",
    "/teacher/assignments",
    "/teacher/profile",
  ],
  admin: [
    "/admin",
    "/admin/problems",
    "/admin/curriculum",
    "/admin/diagnostics",
    "/admin/audit",
    "/admin/reports",
    "/admin/security",
    "/admin/operations",
    "/admin/profile",
  ],
};

async function main() {
  const browser = await chromium.launch();
  const suffix = Date.now().toString(36);
  const password = "TestPassword123!";
  const results = {
    label: LABEL,
    measuredAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    roles: {},
  };

  try {
    const setupCtx = await browser.newContext();
    const setupPage = await setupCtx.newPage();
    const emails = {
      student: `perf-stu-${suffix}@thinkfirst.test`,
      teacher: `perf-tch-${suffix}@thinkfirst.test`,
      admin: `perf-adm-${suffix}@thinkfirst.test`,
    };
    const studentId = await signup(setupPage, emails.student, password, "Perf Student");
    const teacherId = await signup(setupPage, emails.teacher, password, "Perf Teacher");
    const adminId = await signup(setupPage, emails.admin, password, "Perf Admin");
    markOnboardingCompleted(studentId);
    grantRole(teacherId, "teacher");
    grantRole(adminId, "admin");
    await setupCtx.close();

    for (const role of ["student", "teacher", "admin"]) {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
      });
      const page = await ctx.newPage();
      await login(page, role, emails[role], password, `Perf ${role}`);

      const rows = [];
      for (let i = 0; i < ROUTES[role].length; i++) {
        const route = ROUTES[role][i];
        // For the first route of each role (dashboard), force a fresh goto so we measure the real dashboard load
        const m = await measureNavClick(page, route, `${role}:${route}`, { forceGoto: i === 0 });
        rows.push(m);
        console.log(
          `[${role.padEnd(7)}] ${route.padEnd(40)} visual=${String(m.firstVisualMs).padStart(4)}ms content=${String(m.contentMs).padStart(5)}ms api=${String(m.apiCalls).padStart(2)} sql=${String(m.sqlQueries).padStart(3)} srv=${String(m.serverMs).padStart(6)}ms db=${String(m.dbMs).padStart(5)}ms`,
        );
      }

      // Measure revisit back to role home (tests client router cache / SWR)
      const homeRoute = `/${role}`;
      const revisit = await measureNavClick(page, homeRoute, `${role}:revisit:${homeRoute}`);
      rows.push({ ...revisit, isRevisit: true });
      console.log(
        `[revisit] ${homeRoute.padEnd(40)} visual=${String(revisit.firstVisualMs).padStart(4)}ms content=${String(revisit.contentMs).padStart(5)}ms api=${String(revisit.apiCalls).padStart(2)} sql=${String(revisit.sqlQueries).padStart(3)} srv=${String(revisit.serverMs).padStart(6)}ms`,
      );

      results.roles[role] = rows;
      await ctx.close();
    }

    fs.mkdirSync(path.dirname(path.resolve(OUT_JSON)), { recursive: true });
    fs.writeFileSync(OUT_JSON, JSON.stringify(results, null, 2));
    console.log(`\nSaved performance measurement to ${OUT_JSON}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
