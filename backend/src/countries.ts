/**
 * The countries a call may go to, by the prefix of their numbers: under which
 * code the phone companies know them, and what time it is there.
 */

interface Country {
  /** ISO 3166 codes. "+1" is two countries. */
  codes: string[];
  /**
   * Several where a country is wide: a "+1" number may be in New York or in
   * Los Angeles, and the number does not say (people keep theirs when they move).
   */
  zones: string[];
}

const country = (code: string, zone: string): Country => ({ codes: [code], zones: [zone] });

const COUNTRIES: Record<string, Country> = {
  '+1': { codes: ['US', 'CA'], zones: ['America/New_York', 'America/Los_Angeles'] },
  // The places far to the west and to the east of these two.
  '+1808': country('US', 'Pacific/Honolulu'),
  '+1907': country('US', 'America/Anchorage'),
  '+1709': country('CA', 'America/St_Johns'),
  '+1879': country('CA', 'America/St_Johns'),
  '+1428': country('CA', 'America/Halifax'),
  '+1506': country('CA', 'America/Halifax'),
  '+1782': country('CA', 'America/Halifax'),
  '+1902': country('CA', 'America/Halifax'),
  '+30': country('GR', 'Europe/Athens'),
  '+31': country('NL', 'Europe/Amsterdam'),
  '+32': country('BE', 'Europe/Brussels'),
  '+33': country('FR', 'Europe/Paris'),
  '+34': country('ES', 'Europe/Madrid'),
  '+351': country('PT', 'Europe/Lisbon'),
  '+352': country('LU', 'Europe/Luxembourg'),
  '+353': country('IE', 'Europe/Dublin'),
  '+354': country('IS', 'Atlantic/Reykjavik'),
  '+356': country('MT', 'Europe/Malta'),
  '+355': country('AL', 'Europe/Tirane'),
  '+357': country('CY', 'Asia/Nicosia'),
  '+358': country('FI', 'Europe/Helsinki'),
  '+359': country('BG', 'Europe/Sofia'),
  '+36': country('HU', 'Europe/Budapest'),
  '+370': country('LT', 'Europe/Vilnius'),
  '+371': country('LV', 'Europe/Riga'),
  '+372': country('EE', 'Europe/Tallinn'),
  '+373': country('MD', 'Europe/Chisinau'),
  '+380': country('UA', 'Europe/Kyiv'),
  '+381': country('RS', 'Europe/Belgrade'),
  '+382': country('ME', 'Europe/Podgorica'),
  '+385': country('HR', 'Europe/Zagreb'),
  '+386': country('SI', 'Europe/Ljubljana'),
  '+387': country('BA', 'Europe/Sarajevo'),
  '+389': country('MK', 'Europe/Skopje'),
  '+39': country('IT', 'Europe/Rome'),
  '+40': country('RO', 'Europe/Bucharest'),
  '+41': country('CH', 'Europe/Zurich'),
  '+420': country('CZ', 'Europe/Prague'),
  '+421': country('SK', 'Europe/Bratislava'),
  '+423': country('LI', 'Europe/Vaduz'),
  '+43': country('AT', 'Europe/Vienna'),
  '+44': country('GB', 'Europe/London'),
  '+45': country('DK', 'Europe/Copenhagen'),
  '+46': country('SE', 'Europe/Stockholm'),
  '+47': country('NO', 'Europe/Oslo'),
  '+48': country('PL', 'Europe/Warsaw'),
  '+49': country('DE', 'Europe/Berlin'),
  '+90': country('TR', 'Europe/Istanbul'),
};

/**
 * Area codes that start with "+1" but are not the US mainland or Canada: the
 * Caribbean, Bermuda and the Pacific territories.
 */
const NANP_ELSEWHERE = new Set([
  '242', '246', '264', '268', '284', '340', '345', '441', '473', '649', '658', '664', '670',
  '671', '684', '721', '758', '767', '784', '787', '809', '829', '849', '868', '869', '876',
  '939',
]);

/** Whether a number with "+1" rings somewhere else than in the US or Canada. */
export function isElsewhereBehindOne(number: string): boolean {
  return number.startsWith('+1') && NANP_ELSEWHERE.has(number.slice(2, 5));
}

/** The country of a number, or of the beginning of one. Undefined for one that is not listed. */
export function countryOf(number: string): Country | undefined {
  if (isElsewhereBehindOne(number)) return undefined;
  for (let length = 5; length >= 2; length -= 1) {
    const found = COUNTRIES[number.slice(0, length)];
    if (found) return found;
  }
  return undefined;
}

/** The codes of the countries behind a list of prefixes, and the prefixes nothing is known about. */
export function countryCodes(prefixes: string[]): { codes: string[]; unknown: string[] } {
  const codes = new Set<string>();
  const unknown: string[] = [];
  for (const prefix of prefixes) {
    const found = countryOf(prefix);
    if (found) for (const code of found.codes) codes.add(code);
    else unknown.push(prefix);
  }
  return { codes: [...codes], unknown };
}
