// ACS 5-year (2018–2022) variable codes. See addendum §2.1.
// PR is state FIPS 72; county = last 3 digits of municipio FIPS.

export const ACS_VINTAGE = "2022";
export const ACS_BASE_URL = `https://api.census.gov/data/${ACS_VINTAGE}/acs/acs5`;

/** Simple single-variable fields. */
export const ACS_SIMPLE_VARS = {
  population: "B01003_001E",
  households: "B11001_001E",
  vehiclesTotal: "B25046_001E",
  medianHhIncome: "B19013_001E",
} as const;

/** B01001 sex-by-age band suffixes (male / female) for age aggregation. */
const AGE_BANDS_25_74 = [
  "011", "012", "013", "014", "015", "016", // 25–54 male
  "017", "018", "019", "020", "021", "022", // 55–74 male
  "035", "036", "037", "038", "039", "040", // 25–54 female
  "041", "042", "043", "044", "045", "046", // 55–74 female
];

const AGE_BANDS_55_74 = [
  "017", "018", "019", "020", "021", "022", // 55–74 male
  "041", "042", "043", "044", "045", "046", // 55–74 female
];

export const ACS_AGE_VARS_25_74 = AGE_BANDS_25_74.map((s) => `B01001_${s}E`);
export const ACS_AGE_VARS_55_74 = AGE_BANDS_55_74.map((s) => `B01001_${s}E`);

/** All variables to request in one ACS call. */
export const ACS_ALL_VARS: string[] = [
  ...Object.values(ACS_SIMPLE_VARS),
  ...ACS_AGE_VARS_25_74, // superset of 55_74; dedupe below
].filter((v, i, a) => a.indexOf(v) === i);

/** Last 3 digits of a 5-digit municipio FIPS (e.g. "72051" → "051"). */
export function countyFromFips(fips: string): string {
  return fips.slice(-3);
}
