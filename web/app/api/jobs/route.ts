import { NextRequest, NextResponse } from 'next/server';
import { getJobs, getCompanies, getLocations } from '@/lib/query';
import { POSITIVE_TAG_OPTIONS, EXPERIENCE_OPTIONS } from '@/lib/scoring';
import { DEPARTMENT_GROUPS } from '../../../../src/normalize/departments';
import countryNames from '../../../../src/normalize/country-names.json';
import { PROVIDERS } from '@/lib/providers';
import type { JobFilters } from '@/lib/types';
import { namesPlace, parseLocationValues, resolveLocations } from '@/lib/location-filter';
import { cleanSearch } from '@/lib/search-terms';
import { EMPLOYMENT_FILTERS, type EmploymentFilter } from '@/lib/employment-type';

const SOURCES = new Set<string>(PROVIDERS.map((p) => p.value));
const SORT_OPTIONS = new Set(['score', 'newest', 'oldest']);
const MAX_SEARCH_LEN = 200;
// Keeps the number sane; getJobs answers any page past MAX_DEPTH with an empty one.
const MAX_PAGE = 20000;
const MAX_LIMIT = 100;

// An hour at the edge, like the feed page: getJobs' data cache refreshes hourly anyway, and
// each deploy purges Cloudflare (deploy-web.yml).
const CACHED = {
	headers: {
		'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=300',
	},
};

const TAG_SET = new Set(POSITIVE_TAG_OPTIONS.map((t) => t.toLowerCase()));

// Comma list of known tags; unknown ones are dropped. The allowlist also caps
// the list's length, so a long ?match= can't bloat the query or the cache key.
function parseTags(value: string | null): string[] {
	if (!value) return [];
	return [
		...new Set(
			value
				.split(',')
				.map((t) => t.trim().toLowerCase())
				.filter((t) => TAG_SET.has(t))
		),
	];
}

function safeInt(value: string | null, def: number, max: number): number {
	if (value == null || value === '') return def;
	const n = parseInt(value, 10);
	if (!Number.isFinite(n) || n < 1) return def;
	return Math.min(n, max);
}

export async function GET(request: NextRequest) {
	try {
		const sp = request.nextUrl.searchParams;
		const filters: JobFilters = {};

		const searchRaw = sp.get('search');
		if (searchRaw != null) {
			const search = cleanSearch(searchRaw, MAX_SEARCH_LEN);
			if (search) filters.search = search;
		}

		const companyRaw = sp.get('company');
		if (companyRaw) {
			const company = companyRaw.trim();
			const companies = await getCompanies();
			const canonicalCompany = companies.find(
				(c) => c.toLowerCase() === company.toLowerCase()
			);
			if (!canonicalCompany) {
				return NextResponse.json(
					{ error: 'Invalid company filter' },
					{ status: 400 }
				);
			}
			filters.company = canonicalCompany;
		}

		const sourceParam = sp.get('source');
		if (sourceParam) {
			const sources = [
				...new Set(
					sourceParam
						.split(',')
						.map((s) => s.trim().toLowerCase())
						.filter((s) => SOURCES.has(s))
				),
			];
			if (sources.length > 0) filters.source = sources;
		}

		if (sp.get('remote') === 'true') filters.remote = true;

		filters.minScore = safeInt(sp.get('minScore'), 0, 1000);
		if (filters.minScore === 0) delete filters.minScore;

		const employmentType = sp.get('employmentType');
		if (employmentType && EMPLOYMENT_FILTERS.has(employmentType)) {
			filters.employmentType = employmentType as EmploymentFilter;
		}

		// Comma list of department groups, like location. Unknown names (old
		// links to a raw department) are dropped instead of failing the request.
		const departmentRaw = sp.get('department');
		if (departmentRaw) {
			const departments = parseLocationValues(departmentRaw)
				.map((d) => DEPARTMENT_GROUPS.find((g) => g.toLowerCase() === d.toLowerCase()))
				.filter((g): g is string => Boolean(g));
			if (departments.length > 0) filters.departments = departments;
		}

		const locationRaw = sp.get('location');
		if (parseLocationValues(locationRaw).length > 0) {
			const { locations, remote } = resolveLocations(locationRaw!, await getLocations());
			if (locations.length > 0) filters.locations = locations;
			else if (remote) filters.remote = true;
			else return NextResponse.json({ data: [], total: 0, page: 1, totalPages: 0 }, CACHED);
		}

		const tags = parseTags(sp.get('tags'));
		if (tags.length > 0) filters.tags = tags;

		const match = parseTags(sp.get('match'));
		if (match.length > 0) filters.match = match;

		const exp = sp.get('exp');
		if (EXPERIENCE_OPTIONS.some((o) => o.value === exp)) filters.maxYears = Number(exp);

		const sort = sp.get('sort');
		if (sort && SORT_OPTIONS.has(sort)) {
			filters.sort = sort as JobFilters['sort'];
		}

		// The visitor's country (FeedResults). In the URL, not read from Cloudflare's header here:
		// Cloudflare keeps one answer per URL, so the first visitor's country would order everyone's.
		// Left out where it changes nothing, so those searches still share one cached answer.
		const near = (countryNames as Record<string, string>)[sp.get('near')?.match(/^[A-Z]{2}$/)?.[0] ?? ''];
		if (
			near && filters.search && !filters.locations && (filters.sort ?? 'score') === 'score' &&
			!namesPlace(filters.search, await getLocations().catch(() => []))
		) {
			filters.near = near;
		}

		filters.page = safeInt(sp.get('page'), 1, MAX_PAGE);
		const limit = safeInt(sp.get('limit'), 40, MAX_LIMIT);
		filters.limit = limit;

		return NextResponse.json(await getJobs(filters), CACHED);
	} catch (err) {
		console.error('Job search failed:', err);
		return NextResponse.json(
			{ error: 'Something went wrong. Try again.' },
			{ status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } }
		);
	}
}
