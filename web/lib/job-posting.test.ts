import test from "node:test";
import assert from "node:assert/strict";
import { jobPosting } from "./job-posting.ts";
import type { JobDetail } from "./insights";

const job = (over: Partial<JobDetail> = {}) => ({
  jobId: "1", title: "Engineer", company: "Acme", description: "x".repeat(600), isActive: true,
  publishedAt: "2026-01-05T00:00:00Z", employmentType: "FullTime", remote: false,
  location: "Berlin", locationRaw: "Berlin, Germany",
  places: ["Berlin (Germany)", "State of Berlin (Germany)", "Germany"],
  ...over,
}) as JobDetail;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- free-form JSON-LD
const data = (over?: Partial<JobDetail>) => jobPosting(job(over), "https://x.test") as Record<string, any>;

test("an open job never claims an end date or direct apply, however old it is", () => {
  const posting = data();
  assert.equal(posting.datePosted, "2026-01-05");
  assert.ok(!("validThrough" in posting) && !("directApply" in posting));
});

test("no data for closed, thin or country-less jobs", () => {
  assert.equal(data({ isActive: false }), null);
  assert.equal(data({ description: "short" }), null);
  assert.equal(data({ places: [] }), null);
  assert.equal(data({ places: null }), null);
});

test("location: country always, city only when it is the place we show", () => {
  const address = (over?: Partial<JobDetail>) => data(over).jobLocation.address;
  assert.deepEqual(address(), { "@type": "PostalAddress", addressLocality: "Berlin", addressCountry: "Germany" });
  assert.deepEqual(address({ location: "Unknown" }), { "@type": "PostalAddress", addressCountry: "Germany" });
  assert.deepEqual(address({ location: "Singapore", places: ["Singapore"] }), { "@type": "PostalAddress", addressCountry: "Singapore" });
  assert.equal(address({ location: "Cincinnati", places: ["Cincinnati (United States)", "United States", "Al Hillah (Iraq)", "Iraq"] }).addressCountry, "United States");
});

test("only fully remote jobs are TELECOMMUTE, with their countries", () => {
  const remote = data({ remote: true, places: ["India", "Germany"] });
  assert.equal(remote.jobLocationType, "TELECOMMUTE");
  assert.deepEqual(remote.applicantLocationRequirements.map((c: { name: string }) => c.name), ["India", "Germany"]);
  assert.ok(!("jobLocation" in remote));
  for (const hybrid of [{ locationRaw: "Berlin (Hybrid)" }, { title: "Engineer - hybrid" }]) {
    const posting = data({ remote: true, ...hybrid });
    assert.ok("jobLocation" in posting && !("jobLocationType" in posting));
  }
});

test("salary needs a currency, an amount and a period", () => {
  const pay = { compensationCurrency: "USD", compensationMin: 40, compensationMax: null };
  assert.equal(data({ ...pay, compensationInterval: "HOUR" }).baseSalary.value.unitText, "HOUR");
  assert.ok(!("baseSalary" in data({ ...pay, compensationInterval: null })));
});
