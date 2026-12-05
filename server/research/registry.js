// Registry of official sources and the rules RentRight draws from them.
//
// Each rule records WHERE its supporting passage lives (source + a locator) and a
// verbatim SEED passage captured from the live page on 2026-12-04. At analysis time the
// research module re-fetches the source and re-extracts the passage; the seed is used
// only if the live fetch fails, and the evidence record then says retrieval = "snapshot".
//
// Sources whose publishers block automated access (leginfo.legislature.ca.gov and
// codelibrary.amlegal.com return HTTP 403 / a bot challenge to plain HTTP clients) can only
// be retrieved live through Context.dev. Without that key they are reference links with
// passageKind = "paraphrase" and retrieval = "reference" — never presented as retrieved text.

export const SEED_DATE = '2026-12-04';

export const SOURCES = {
  learnIncreases: {
    url: 'https://www.sf.gov/learn-about-rent-increases-san-francisco',
    title: 'Learn about rent increases in San Francisco | SF.gov',
    publisher: 'San Francisco Rent Board',
  },
  banked: {
    url: 'https://www.sf.gov/information--banked-rent-increases',
    title: 'Banked rent increases | SF.gov',
    publisher: 'San Francisco Rent Board',
  },
  currentRates: {
    url: 'https://www.sf.gov/reports--current-rates-including-rent-increase-relocation-sec-deposit',
    title: 'Current Rates, including Rent Increase, Relocation, Sec. Deposit | SF.gov',
    publisher: 'San Francisco Rent Board',
  },
  rateTablePdf: {
    // Discovered live from the current-rates page; this is the last known location.
    url: 'https://www.sf.gov/documents/34344/571_Allowable_Annual_Increases_27-28_11.26.pdf',
    title: '571 Allowable Annual Rent Increases (11/26)',
    publisher: 'San Francisco Rent Board',
    binary: true,
  },
  rentalLaws: {
    url: 'https://www.sf.gov/learn-about-san-francisco-rental-laws/',
    title: 'Learn about San Francisco rental laws | SF.gov',
    publisher: 'San Francisco Rent Board',
  },
  rentBoardHome: {
    url: 'https://www.sf.gov/departments/rent-board',
    title: 'Rent Board | SF.gov',
    publisher: 'San Francisco Rent Board',
    referenceOnly: true,
  },
  ordinance: {
    url: 'https://codelibrary.amlegal.com/codes/san_francisco/latest/sf_admin/0-0-0',
    title: 'San Francisco Administrative Code, Chapter 37 (Residential Rent Stabilization and Arbitration Ordinance)',
    publisher: 'American Legal Publishing (official SF code library)',
    blocksBots: true,
  },
  civ1947_12: {
    url: 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1947.12',
    title: 'California Civil Code § 1947.12 (Tenant Protection Act of 2019)',
    publisher: 'California Legislative Information',
    blocksBots: true,
  },
  civ827: {
    url: 'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=827',
    title: 'California Civil Code § 827 (notice of rent change)',
    publisher: 'California Legislative Information',
    blocksBots: true,
  },
};

// find: { start: RegExp, end?: RegExp, max?: number } — locate the passage in live text.
export const RULES = {
  base_rent_only: {
    title: 'Increase is calculated on base rent only; no rounding up',
    source: 'learnIncreases',
    find: { start: /Landlords must calculate the rent increase on the tenant.s base rent only\./i, end: /rounded up to the nearest dollar\./i },
    seed: 'Landlords must calculate the rent increase on the tenant’s base rent only. This includes any housing services like parking or storage. It does not include any temporary passthroughs or fluctuating charges. Rent increases cannot be rounded up to the nearest dollar.',
  },
  twelve_month: {
    title: 'One increase per 12 months; anniversary date',
    source: 'learnIncreases',
    find: { start: /Once a landlord has increased a tenant.s rent, the date of the increase becomes known as the tenant.s .anniversary date\./i, end: /at least 12 months later\./i },
    seed: 'Once a landlord has increased a tenant’s rent, the date of the increase becomes known as the tenant’s “anniversary date.” The landlord cannot increase the rent again until at least 12 months later.',
  },
  notice_period: {
    title: 'Notice periods and what the notice should state',
    source: 'learnIncreases',
    find: { start: /A landlord must give a tenant:/i, end: /not the percentage in effect on the date they serve the notice\./i, max: 900 },
    seed: 'A landlord must give a tenant: 30-day written notice of the proposed rent increase; 90-day written notice if the increase (either by itself or combined with another increase in the same year) is more than 10%. If the notice is mailed, the landlord must give the tenant 5 more days. The rent increase notice should include the: Dollar amount of the increase; Percentage amount of the increase; Date the increase will go into effect. The landlord should use the percentage that will be in effect on the date of the increase, not the percentage in effect on the date they serve the notice.',
  },
  rent_increase_license: {
    title: 'Landlord must hold a rent increase license',
    source: 'learnIncreases',
    find: { start: /A landlord must get a rent increase license before imposing annual allowable and\/or banked rent increases on a tenant\./i, end: /1-9 residential units\)\./i },
    seed: 'A landlord must get a rent increase license before imposing annual allowable and/or banked rent increases on a tenant. To get a rent increase license, a landlord must first report into the Rent Board Housing Inventory. This is effective July 1, 2022 (or March 1, 2023 for condominiums and buildings with 1-9 residential units).',
  },
  passthroughs: {
    title: 'Additional claims beyond the annual allowable amount',
    source: 'learnIncreases',
    find: { start: /Learn about the different claims you may file to increase a tenant.s rent in addition to the annual allowable amount\./i },
    seed: 'Learn about the different claims you may file to increase a tenant’s rent in addition to the annual allowable amount.',
  },
  banking_24_months: {
    title: 'Banking requires at least 24 full months without an increase',
    source: 'banked',
    find: { start: /A skipped increase is only banked if at least 24 full months pass without any rent increase\./i, end: /cannot be imposed at a later date\./i },
    seed: 'A skipped increase is only banked if at least 24 full months pass without any rent increase. If less than 24 months pass, the skipped increase is lost and cannot be imposed at a later date.',
  },
  banking_calculation: {
    title: 'Banked percentages are added, not compounded or prorated',
    source: 'banked',
    find: { start: /Banked increases do not have to be approved by the Rent Board, but must be calculated correctly\./i, end: /multiply the banked percentage amount by the tenant.s current base rent\./i },
    seed: 'Banked increases do not have to be approved by the Rent Board, but must be calculated correctly. They cannot be compounded or prorated. To calculate the total banked rent increase, add the percentage amounts for each year banked together. Then multiply the banked percentage amount by the tenant’s current base rent.',
  },
  banking_notice_content: {
    title: 'Notice should state which part of the increase is banked',
    source: 'banked',
    find: { start: /The rent increase notice should include the:/i, end: /Which part of the increase is banked/i, max: 400 },
    seed: 'The rent increase notice should include the: Dollar amount of the increase; Percentage amount of the increase; Date the increase will go into effect; Which part of the increase is banked',
  },
  pending_cap: {
    title: 'Proposed 10% cap on banked and capital-improvement increases (NOT enacted)',
    source: 'banked',
    find: { start: /Notice: Proposed Changes to Rent Increase Limitations/i, end: /This legislation has not been enacted and is subject to change\./i, max: 1200 },
    seed: 'Notice: Proposed Changes to Rent Increase Limitations Posted November 9, 2026 The San Francisco Board of Supervisors is considering legislation (File No. 261020) that would temporarily limit the combined amount of banked rent increases and capital improvement rent increases that may be imposed on rent-controlled units to 10% per year. If enacted as currently proposed, the legislation would apply to banked rent increases noticed on or after September 15, 2026, and capital improvement rent increases based on petitions filed with the Rent Board on or after September 15, 2026. This legislation has not been enacted and is subject to change.',
  },
  coverage_built_before_1979: {
    title: 'Units built on or before June 13, 1979 may have rent control',
    source: 'rentalLaws',
    find: { start: /If your unit was built before June 14, 1979, and is not used as a single family dwelling/i, end: /Some units are hard to classify\./i, max: 900 },
    seed: 'If your unit was built before June 14, 1979, and is not used as a single family dwelling, it may have both: Rent control means that landlords can typically only increase the rent by a certain percentage each year. Some units are hard to classify.',
  },
  coverage_eviction_only: {
    title: 'Units with eviction protection but without rent control',
    source: 'rentalLaws',
    find: { start: /Some units have eviction protections, but do not have rent control protections:/i, end: /controlled or regulated by another government unit or agency/i, max: 500 },
    seed: 'Some units have eviction protections, but do not have rent control protections: Units built after June 13, 1979 Most single-family homes and condos (if you moved in on or after Jan 1, 1996) Units that have undergone substantial rehabilitation Units controlled or regulated by another government unit or agency',
  },
  ab1482_note: {
    title: 'Units without rent control may still be covered by AB 1482',
    source: 'rentalLaws',
    find: { start: /Some units may still be covered by the California Tenant Protection Act \(AB 1482\) even if it does not have rent control\./i },
    seed: 'Some units may still be covered by the California Tenant Protection Act (AB 1482) even if it does not have rent control.',
  },
  exempt_units: {
    title: 'Units entirely exempt from the Rent Ordinance',
    source: 'rentalLaws',
    find: { start: /Commercial units and the following types of residential units are entirely exempt from the Rent Ordinance:/i, max: 700 },
    seed: 'Commercial units and the following types of residential units are entirely exempt from the Rent Ordinance: Units in hotels, motels, inns, tourist houses, rooming and boarding houses, where the unit has not been occupied by the same tenant for 32 or more continuous days; Dwelling units in non-profit cooperatives owned, occupied and controlled by a majority of the residents; Housing accommodations in any hospital, convent, monastery, extended care facility, asylum, residential care or licensed adult day health care facility for the elderly; Housing accommodations in dormitories owned and operated by an institution of higher education, a high school, or an elementary school; Certain dwelling units whose rents are controlled or regulated by another government unit, agency or authority.',
  },
  over_allowable: {
    title: 'Increases above the allowable percentage are possible only in some circumstances',
    source: 'rentalLaws',
    find: { start: /In some circumstances a landlord can increase rent over the allowable percentage\./i, end: /follow rent increase laws\./i },
    seed: 'In some circumstances a landlord can increase rent over the allowable percentage. However, the landlord will need to follow rent increase laws.',
  },
  roommate: {
    title: 'No extra rent merely because of a new roommate',
    source: 'learnIncreases',
    find: { start: /A landlord cannot charge additional rent simply because a new \(or additional\) roommate/i, end: /provides for the additional charge\./i },
    seed: 'A landlord cannot charge additional rent simply because a new (or additional) roommate has moved into a unit with the existing tenant. This is an unlawful rent increase, even if the lease or rental agreement provides for the additional charge.',
  },
  // ---- Reference-only rules: publisher blocks automated retrieval (see header) ----
  ordinance_reference: {
    title: 'San Francisco Rent Ordinance (Admin. Code ch. 37)',
    source: 'ordinance',
    reference: true,
    paraphrase: 'The Residential Rent Stabilization and Arbitration Ordinance (San Francisco Administrative Code Chapter 37) is the local law that governs annual allowable increases, banking, petitions and exemptions for covered units. RentRight did not retrieve its text; the Rent Board pages cited above are the retrieved sources for the rules applied.',
  },
  state_cap_reference: {
    title: 'California Tenant Protection Act — statewide cap (Civil Code § 1947.12)',
    source: 'civ1947_12',
    reference: true,
    // Used only when Context.dev can retrieve the statute text; otherwise the paraphrase is shown.
    find: { start: /an owner of residential real property shall not, over the course of any 12-month period, increase/i, end: /whichever is lower[^.]{0,200}\./i, max: 700 },
    paraphrase: 'Paraphrase, not retrieved text: for units it covers, Civil Code § 1947.12 limits rent increases over any 12-month period to 5% plus the percentage change in the cost of living, or 10%, whichever is lower. It contains exemptions (for example, newer buildings and certain single-family homes and condominiums).',
  },
  state_notice_reference: {
    title: 'California Civil Code § 827 — notice of rent change',
    source: 'civ827',
    reference: true,
    paraphrase: 'Paraphrase, not retrieved text: Civil Code § 827 sets the notice periods for rent increases under state law (generally 30 days, or 90 days for increases above 10%). The Rent Board page cited above states the same periods for San Francisco tenants.',
  },
};
