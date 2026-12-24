import { expect, it, vi } from "vitest";
import { POST as create } from "@/app/api/metrics/route";
import { GET as history } from "@/app/api/metrics/[key]/route";
import { POST as record } from "@/app/api/points/route";

vi.mock("server-only", () => ({}));

// Exercise the actual handlers only on the scratch cluster started by scripts/test-postgres.
const scratch = process.env.DATABASE_URL === "postgres:///postgres" &&
  /^\/tmp\/floo-check\.[a-zA-Z0-9]{8}$/.test(process.env.PGHOST ?? "");

it.skipIf(!scratch)("keeps the latest reading when a scheduled report is backfilled and corrected", async () => {
  const key = "orders";
  const headers = {
    "Content-Type": "application/json",
    "X-Floo-Auth-Method": "api_key",
    "X-Floo-Api-Consumer-Id": "fixture",
    "X-Floo-Api-Key-Id": "local",
    "X-Floo-Api-Key-Scopes": "api",
  };
  const post = (path: string, body: unknown) => new Request("http://localhost/api/" + path, {
    method: "POST", headers, body: JSON.stringify(body),
  });
  const point = (time: string, value: number) => ({ metric: key, recordedAt: "2026-01-01T" + time, value });
  const write = (...points: ReturnType<typeof point>[]) => record(post("points", { points }));
  const read = async () => {
    const response = await history(new Request("http://localhost/api/metrics/" + key, { headers }),
      { params: Promise.resolve({ key }) });
    expect(response.status).toBe(200);
    return response.json();
  };

  expect((await create(post("metrics", { key, name: "Orders", direction: "higher" }))).status).toBe(201);
  const first = point("09:00:00Z", 100);
  const latest = point("09:10:00Z", 112);
  expect((await write(first, latest)).status).toBe(201);
  const late = point("09:05:00Z", 104);
  expect((await write(late)).status).toBe(201);
  const original = await read();
  expect(original.points).toMatchObject([{ value: 100 }, { value: 104 }, { value: 112 }]);

  // Both retries describe the same instant, including one in a different time zone.
  const retries = await Promise.all([write(late), write(point("04:05:00-05:00", 104))]);
  expect(retries.map(r => r.status)).toEqual([201, 201]);
  expect((await read()).points).toEqual(original.points);
  expect((await write({ ...late, value: 105 })).status).toBe(201);
  const corrected = await read();
  expect(corrected.points).toMatchObject([
    { value: 100 }, { id: original.points[1].id, value: 105 }, { value: 112 },
  ]);
  expect(corrected.metric).toMatchObject({ latest: { value: 112 }, previous: { value: 105 } });

  expect((await write({ ...first, value: 999 }, { ...latest, metric: "unknown" })).status).toBe(404);
  expect(await read()).toEqual(corrected);
});
