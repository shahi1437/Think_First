import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "./support";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const API_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8100";
const PASSWORD = "DeleteMe-Pass123!";

const sql = (query: string) =>
  execSync(
    `docker exec -i supabase_db_think-first-codementor psql -v ON_ERROR_STOP=1 -At -U postgres -d postgres`,
    { input: query },
  )
    .toString()
    .trim();

test("a student deletes the account: login and data go, the shared group stays", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  test.skip(!SUPABASE_ANON_KEY, "needs the local Supabase stack");
  const suffix = Date.now().toString(36);

  const signUp = async (label: string) => {
    const email = `del-${label}-${suffix}@thinkfirst.test`;
    const res = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
      headers: { apikey: SUPABASE_ANON_KEY },
      data: { email, password: PASSWORD, data: { full_name: `Del ${label}` } },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as {
      access_token: string;
      user: { id: string };
    };
    return { email, id: body.user.id, token: body.access_token };
  };
  const api = (token: string) => ({ Authorization: `Bearer ${token}` });

  const owner = await signUp("owner");
  const friend = await signUp("friend");

  const created = await request.post(`${API_URL}/api/v1/social/study-groups`, {
    headers: api(owner.token),
    data: { name: `Del Group ${suffix}`, description: "" },
  });
  expect(created.ok()).toBeTruthy();
  const group = (await created.json()) as {
    id: string;
    invite_code_plain: string;
  };
  const joined = await request.post(
    `${API_URL}/api/v1/social/study-groups/join`,
    {
      headers: api(friend.token),
      data: { invite_code: group.invite_code_plain },
    },
  );
  expect(joined.ok()).toBeTruthy();

  await page.goto("/login/student");
  await page.getByLabel(/Email address/i).fill(owner.email);
  await page.getByLabel(/Password/i).fill(PASSWORD);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL("**/student/onboarding", { timeout: 25_000 });
  await page.getByLabel(/Full name/i).fill("Del Owner");
  await page
    .getByRole("button", { name: /Start My Learning Journey/i })
    .click();
  await page.waitForURL("**/student", { timeout: 25_000 });

  await page.goto("/student/profile");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download my data" }).click();
  const file = await (await downloading).path();
  const mine = JSON.parse(readFileSync(file, "utf8")) as {
    account: { email: string };
    data: Record<string, unknown[]>;
  };
  expect(mine.account.email).toBe(owner.email);
  expect(mine.data.study_group_members).toHaveLength(1);
  expect(JSON.stringify(mine)).not.toContain(friend.email);

  const reported = await request.post(`${API_URL}/api/v1/social/reports`, {
    headers: api(friend.token),
    data: { group_id: group.id, reason: "Rude group name" },
  });
  expect(reported.status()).toBe(201);
  const forbidden = await request.get(`${API_URL}/api/v1/social/reports`, {
    headers: api(friend.token),
  });
  expect(forbidden.status()).toBe(403);

  await page.getByRole("button", { name: "Delete my account" }).click();

  // A wrong password must change nothing.
  await page.getByLabel(/Type your password to confirm/i).fill("not-it");
  await page.getByRole("button", { name: "Delete for good" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /password is not correct/i }),
  ).toBeVisible();
  expect(sql(`SELECT count(*) FROM auth.users WHERE id = '${owner.id}'`)).toBe("1");

  await page.getByLabel(/Type your password to confirm/i).fill(PASSWORD);
  await page.getByRole("button", { name: "Delete for good" }).click();
  await page.waitForURL("**/delete-account?done=1", { timeout: 30_000 });
  await expect(page.getByText(/Your account and its data have been deleted/i)).toBeVisible();

  const again = await request.post(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      headers: { apikey: SUPABASE_ANON_KEY },
      data: { email: owner.email, password: PASSWORD },
    },
  );
  expect(again.ok()).toBeFalsy();
  expect(
    sql(`SELECT (SELECT count(*) FROM auth.users WHERE id = '${owner.id}')
              + (SELECT count(*) FROM public.profiles WHERE id = '${owner.id}')
              + (SELECT count(*) FROM public.study_group_members WHERE user_id = '${owner.id}')`),
  ).toBe("0");
  expect(
    sql(`SELECT study_group.owner_user_id || ' ' || member.role
         FROM public.study_groups AS study_group
         JOIN public.study_group_members AS member ON member.group_id = study_group.id
         WHERE study_group.id = '${group.id}'`),
  ).toBe(`${friend.id} owner`);

  await page.goto("/student");
  await expect(page).toHaveURL(/\/login/);
});
