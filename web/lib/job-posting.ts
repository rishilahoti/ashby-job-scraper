import { employmentTypes } from "./employment-type.ts";
import { hasContent } from "./content.ts";
import type { JobDetail } from "./insights";

const SCHEMA_TYPES = { FullTime: "FULL_TIME", PartTime: "PART_TIME", Contract: "CONTRACTOR", Intern: "INTERN", Temporary: "TEMPORARY" };

// The Google Jobs data for a job page, or null when we can't state it truthfully.
// Rules: developers.google.com/search/docs/appearance/structured-data/job-posting
// Left out on purpose:
// - validThrough: no source gives an end date. A guessed one (45 days after posting)
//   told Google that 58% of our open, indexable jobs had expired (2027-01-02).
// - directApply: applying happens on the employer's site.
export function jobPosting(job: JobDetail, siteUrl: string): Record<string, unknown> | null {
  // Closed jobs must not carry the data. A country is required, so no country, no data.
  const places = job.places ?? [];
  const countries = places.filter((place) => !place.endsWith(")"));
  if (!hasContent(job) || countries.length === 0) return null;

  // The `remote` flag covers hybrid jobs too; Google's TELECOMMUTE is fully remote only.
  const fullyRemote = job.remote && !/hybrid/i.test(`${job.title} ${job.locationRaw ?? ""}`);
  // The first place's country, and its name only when it is the location we show:
  // later places are more often misread ("Bond Hill, Cincinnati" also gave "Al Hillah (Iraq)").
  const inCity = places[0].startsWith(`${job.location} (`);
  const types = employmentTypes(job.employmentType).map((type) => SCHEMA_TYPES[type]);

  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: job.description,
    identifier: { "@type": "PropertyValue", name: job.company, value: job.jobId },
    hiringOrganization: { "@type": "Organization", name: job.company },
    datePosted: job.publishedAt ? new Date(job.publishedAt).toISOString().slice(0, 10) : undefined,
    url: `${siteUrl}/jobs/${job.jobId}`,
    ...(types.length > 0 && { employmentType: types }),
    ...(fullyRemote
      ? {
        jobLocationType: "TELECOMMUTE",
        applicantLocationRequirements: countries.map((name) => ({ "@type": "Country", name })),
      }
      : {
        jobLocation: {
          "@type": "Place",
          address: {
            "@type": "PostalAddress",
            ...(inCity && { addressLocality: job.location }),
            addressCountry: countries[0],
          },
        },
      }),
    // Only with a currency, an amount and a period: Google flags a MonetaryAmount that
    // misses one, and guessing "per year" would misstate hourly pay.
    ...(job.compensationCurrency && job.compensationInterval && (job.compensationMin != null || job.compensationMax != null) && {
      baseSalary: {
        "@type": "MonetaryAmount",
        currency: job.compensationCurrency,
        value: {
          "@type": "QuantitativeValue",
          ...(job.compensationMin != null && { minValue: job.compensationMin }),
          ...(job.compensationMax != null && { maxValue: job.compensationMax }),
          unitText: job.compensationInterval,
        },
      },
    }),
  };
}
