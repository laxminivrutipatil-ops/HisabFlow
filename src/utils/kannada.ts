// Utilities for Kannada & Marathi script normalization, number words, and phonetic matching

const KANNADA_DIGITS = '೦೧೨೩೪೫೬೭೮೯';
const MARATHI_DIGITS = '०१२३४५६७८९';

export function normalizeKannadaDigits(input: string): string {
  return input
    .replace(/[೦-೯]/g, (d) => String(KANNADA_DIGITS.indexOf(d)))
    .replace(/[०-९]/g, (d) => String(MARATHI_DIGITS.indexOf(d)));
}

const KANNADA_NUMBER_WORDS: [RegExp, string][] = [
  [/(?<![\u0C80-\u0CFF])(?:ಒಂದು\s*ಸಾವಿರ|ಒಂದ್ಸಾವಿರ)(?![\u0C80-\u0CFF])/g, '1000'],
  [/(?<![\u0C80-\u0CFF])ಎರಡು\s*ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '2000'],
  [/(?<![\u0C80-\u0CFF])ಮೂರು\s*ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '3000'],
  [/(?<![\u0C80-\u0CFF])ನಾಲ್ಕು\s*ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '4000'],
  [/(?<![\u0C80-\u0CFF])ಐದು\s*ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '5000'],
  [/(?<![\u0C80-\u0CFF])ಹತ್ತು\s*ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '10000'],
  [/(?<![\u0C80-\u0CFF])ಒಂಬತ್ತು\s*ನೂರು(?![\u0C80-\u0CFF])/g, '900'],
  [/(?<![\u0C80-\u0CFF])ಎಂಟು\s*ನೂರು(?![\u0C80-\u0CFF])/g, '800'],
  [/(?<![\u0C80-\u0CFF])ಏಳು\s*ನೂರು(?![\u0C80-\u0CFF])/g, '700'],
  [/(?<![\u0C80-\u0CFF])ಆರು\s*ನೂರು(?![\u0C80-\u0CFF])/g, '600'],
  [/(?<![\u0C80-\u0CFF])ಐನೂರು(?![\u0C80-\u0CFF])/g, '500'],
  [/(?<![\u0C80-\u0CFF])ನಾಲ್ಕು\s*ನೂರು(?![\u0C80-\u0CFF])/g, '400'],
  [/(?<![\u0C80-\u0CFF])(?:ಮೂನ್ನೂರು|ಮೂರು\s*ನೂರು)(?![\u0C80-\u0CFF])/g, '300'],
  [/(?<![\u0C80-\u0CFF])(?:ಇನ್ನೂರು|ಎರಡು\s*ನೂರು)(?![\u0C80-\u0CFF])/g, '200'],
  [/(?<![\u0C80-\u0CFF])ನೂರೈವತ್ತು(?![\u0C80-\u0CFF])/g, '150'],
  [/(?<![\u0C80-\u0CFF])ನೂರು(?![\u0C80-\u0CFF])/g, '100'],
  [/(?<![\u0C80-\u0CFF])ಸಾವಿರ(?![\u0C80-\u0CFF])/g, '1000'],
  [/(?<![\u0C80-\u0CFF])ಒಂದೂವರೆ(?![\u0C80-\u0CFF])/g, '1.5'],
  [/(?<![\u0C80-\u0CFF])ಎರಡೂವರೆ(?![\u0C80-\u0CFF])/g, '2.5'],
  [/(?<![\u0C80-\u0CFF])ಮೂರುವರೆ(?![\u0C80-\u0CFF])/g, '3.5'],
  [/(?<![\u0C80-\u0CFF])ಅರ್ಧ(?![\u0C80-\u0CFF])/g, '0.5'],
  [/(?<![\u0C80-\u0CFF])ತೊಂಬತ್ತು(?![\u0C80-\u0CFF])/g, '90'],
  [/(?<![\u0C80-\u0CFF])ಎಂಬತ್ತು(?![\u0C80-\u0CFF])/g, '80'],
  [/(?<![\u0C80-\u0CFF])ಎಪ್ಪತ್ತು(?![\u0C80-\u0CFF])/g, '70'],
  [/(?<![\u0C80-\u0CFF])ಅರವತ್ತು(?![\u0C80-\u0CFF])/g, '60'],
  [/(?<![\u0C80-\u0CFF])ಐವತ್ತು(?![\u0C80-\u0CFF])/g, '50'],
  [/(?<![\u0C80-\u0CFF])ನಲವತ್ತು(?![\u0C80-\u0CFF])/g, '40'],
  [/(?<![\u0C80-\u0CFF])ಮೂವತ್ತು(?![\u0C80-\u0CFF])/g, '30'],
  [/(?<![\u0C80-\u0CFF])ಇಪ್ಪತ್ತು(?![\u0C80-\u0CFF])/g, '20'],
  [/(?<![\u0C80-\u0CFF])ಹನ್ನೆರಡು(?![\u0C80-\u0CFF])/g, '12'],
  [/(?<![\u0C80-\u0CFF])ಹತ್ತು(?![\u0C80-\u0CFF])/g, '10'],
  [/(?<![\u0C80-\u0CFF])ಒಂಬತ್ತು(?![\u0C80-\u0CFF])/g, '9'],
  [/(?<![\u0C80-\u0CFF])ಎಂಟು(?![\u0C80-\u0CFF])/g, '8'],
  [/(?<![\u0C80-\u0CFF])ಏಳು(?![\u0C80-\u0CFF])/g, '7'],
  [/(?<![\u0C80-\u0CFF])ಆರು(?![\u0C80-\u0CFF])/g, '6'],
  [/(?<![\u0C80-\u0CFF])ಐದು(?![\u0C80-\u0CFF])/g, '5'],
  [/(?<![\u0C80-\u0CFF])ನಾಲ್ಕು(?![\u0C80-\u0CFF])/g, '4'],
  [/(?<![\u0C80-\u0CFF])ಮೂರು(?![\u0C80-\u0CFF])/g, '3'],
  [/(?<![\u0C80-\u0CFF])ಎರಡು(?![\u0C80-\u0CFF])/g, '2'],
  [/(?<![\u0C80-\u0CFF])ಒಂದು(?![\u0C80-\u0CFF])/g, '1'],
];

const EN_SMALL: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const EN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const EN_SCALES: Record<string, number> = {
  thousand: 1000,
  lakh: 100000,
  lakhs: 100000,
  lac: 100000,
  lacs: 100000,
  crore: 10000000,
  crores: 10000000,
};

function evalEnglishNumberPhrase(phrase: string): number | null {
  const words = phrase.toLowerCase().replace(/-/g, ' ').trim().split(/\s+/);
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const w of words) {
    if (w === 'and') continue;
    if (/^\d+(?:\.\d+)?$/.test(w)) {
      current += parseFloat(w);
      matchedAny = true;
    } else if (EN_SMALL[w] !== undefined) {
      current += EN_SMALL[w];
      matchedAny = true;
    } else if (EN_TENS[w] !== undefined) {
      current += EN_TENS[w];
      matchedAny = true;
    } else if (w === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
    } else if (EN_SCALES[w] !== undefined) {
      total += (current === 0 ? 1 : current) * EN_SCALES[w];
      current = 0;
      matchedAny = true;
    }
  }

  return matchedAny ? total + current : null;
}

const SMALL_ALT =
  '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)';
const TENS_ALT = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const UNIT_NUM_ALT = `(?:${TENS_ALT}(?:[-\\s]+(?:one|two|three|four|five|six|seven|eight|nine))?|${SMALL_ALT})`;
const SCALE_ALT = '(?:hundred|thousand|lakhs?|lacs?|crores?)';

const ENGLISH_COMPOUND_NUM_RE = new RegExp(
  `\\b(?:${UNIT_NUM_ALT}|\\d+(?=\\s*${SCALE_ALT}\\b)|${SCALE_ALT})(?:\\s+${SCALE_ALT}(?:\\s+(?:and\\s+)?(?:${UNIT_NUM_ALT}|\\d+(?=\\s*(?:${SCALE_ALT}\\b|\\b))))?)*\\b`,
  'gi'
);

function normalizeEnglishNumberWords(input: string): string {
  let out = input
    .replace(/\b(?:one|1)\s+and\s+a\s+half\b/gi, '1.5')
    .replace(/\b(?:two|2)\s+and\s+a\s+half\b/gi, '2.5')
    .replace(/\b(?:three|3)\s+and\s+a\s+half\b/gi, '3.5')
    .replace(/\b(?:four|4)\s+and\s+a\s+half\b/gi, '4.5')
    .replace(/\b(?:five|5)\s+and\s+a\s+half\b/gi, '5.5')
    .replace(/\ba\s+dozen\b/gi, '12')
    .replace(/\bdozen\b/gi, '12')
    .replace(/\bhalf\b/gi, '0.5')
    .replace(/\ba\s+(hundred|thousand|lakh|lac|crore)\b/gi, 'one $1');

  out = out.replace(ENGLISH_COMPOUND_NUM_RE, (match) => {
    const val = evalEnglishNumberPhrase(match);
    return val !== null ? String(val) : match;
  });

  return out;
}

const KANGLISH_NUMBER_WORDS: [RegExp, string][] = [
  [/\bondu\s*(?:saavira|savira)\b/gi, '1000'],
  [/\beradu\s*(?:saavira|savira)\b/gi, '2000'],
  [/\b(?:mooru|muru)\s*(?:saavira|savira)\b/gi, '3000'],
  [/\b(?:naalku|nalku)\s*(?:saavira|savira)\b/gi, '4000'],
  [/\baidu\s*(?:saavira|savira)\b/gi, '5000'],
  [/\bhattu\s*(?:saavira|savira)\b/gi, '10000'],
  [/\bainooru\b/gi, '500'],
  [/\bmunnooru\b/gi, '300'],
  [/\binnooru\b/gi, '200'],
  [/\bnooraivattu\b/gi, '150'],
  [/\b(?:nooru|nuru)\b/gi, '100'],
  [/\b(?:saavira|savira)\b/gi, '1000'],
  [/\bonduvare\b/gi, '1.5'],
  [/\beraduvare\b/gi, '2.5'],
  [/\bmooruvare\b/gi, '3.5'],
  [/\bardha\b/gi, '0.5'],
  [/\bippattu\b/gi, '20'],
  [/\bmoovattu\b/gi, '30'],
  [/\bnalavattu\b/gi, '40'],
  [/\baivattu\b/gi, '50'],
  [/\bhanneradu\b/gi, '12'],
  [/\bhattu\b/gi, '10'],
  [/\bombattu\b/gi, '9'],
  [/\bentu\b/gi, '8'],
  [/\byelu\b/gi, '7'],
  [/\baaru\b/gi, '6'],
  [/\baidu\b/gi, '5'],
  [/\b(?:naalku|nalku)\b/gi, '4'],
  [/\b(?:mooru|muru)\b/gi, '3'],
  [/\beradu\b/gi, '2'],
  [/\bondu\b/gi, '1'],
];

const MARATHI_NUMBER_WORDS: [RegExp, string][] = [
  [/(?<![\u0900-\u097F])दहा\s*हजार(?![\u0900-\u097F])/g, '10000'],
  [/(?<![\u0900-\u097F])पाच\s*हजार(?![\u0900-\u097F])/g, '5000'],
  [/(?<![\u0900-\u097F])चार\s*हजार(?![\u0900-\u097F])/g, '4000'],
  [/(?<![\u0900-\u097F])तीन\s*हजार(?![\u0900-\u097F])/g, '3000'],
  [/(?<![\u0900-\u097F])दोन\s*हजार(?![\u0900-\u097F])/g, '2000'],
  [/(?<![\u0900-\u097F])एक\s*हजार(?![\u0900-\u097F])/g, '1000'],
  [/(?<![\u0900-\u097F])नऊशे(?![\u0900-\u097F])/g, '900'],
  [/(?<![\u0900-\u097F])आठशे(?![\u0900-\u097F])/g, '800'],
  [/(?<![\u0900-\u097F])सातशे(?![\u0900-\u097F])/g, '700'],
  [/(?<![\u0900-\u097F])सहाशे(?![\u0900-\u097F])/g, '600'],
  [/(?<![\u0900-\u097F])पाचशे(?![\u0900-\u097F])/g, '500'],
  [/(?<![\u0900-\u097F])चारशे(?![\u0900-\u097F])/g, '400'],
  [/(?<![\u0900-\u097F])तीनशे(?![\u0900-\u097F])/g, '300'],
  [/(?<![\u0900-\u097F])दोनशे(?![\u0900-\u097F])/g, '200'],
  [/(?<![\u0900-\u097F])दीडशे(?![\u0900-\u097F])/g, '150'],
  [/(?<![\u0900-\u097F])शंभर(?![\u0900-\u097F])/g, '100'],
  [/(?<![\u0900-\u097F])हजार(?![\u0900-\u097F])/g, '1000'],
  [/(?<![\u0900-\u097F])अडीच(?![\u0900-\u097F])/g, '2.5'],
  [/(?<![\u0900-\u097F])दीड(?![\u0900-\u097F])/g, '1.5'],
  [/(?<![\u0900-\u097F])(?:अर्धा|अर्धी|अर्धे)(?![\u0900-\u097F])/g, '0.5'],
  [/(?<![\u0900-\u097F])नव्वद(?![\u0900-\u097F])/g, '90'],
  [/(?<![\u0900-\u097F])ऐंशी(?![\u0900-\u097F])/g, '80'],
  [/(?<![\u0900-\u097F])सत्तर(?![\u0900-\u097F])/g, '70'],
  [/(?<![\u0900-\u097F])साठ(?![\u0900-\u097F])/g, '60'],
  [/(?<![\u0900-\u097F])पन्नास(?![\u0900-\u097F])/g, '50'],
  [/(?<![\u0900-\u097F])चाळीस(?![\u0900-\u097F])/g, '40'],
  [/(?<![\u0900-\u097F])तीस(?![\u0900-\u097F])/g, '30'],
  [/(?<![\u0900-\u097F])वीस(?![\u0900-\u097F])/g, '20'],
  [/(?<![\u0900-\u097F])पंधरा(?![\u0900-\u097F])/g, '15'],
  [/(?<![\u0900-\u097F])बारा(?![\u0900-\u097F])/g, '12'],
  [/(?<![\u0900-\u097F])अकरा(?![\u0900-\u097F])/g, '11'],
  [/(?<![\u0900-\u097F])दहा(?![\u0900-\u097F])/g, '10'],
  [/(?<![\u0900-\u097F])नऊ(?![\u0900-\u097F])/g, '9'],
  [/(?<![\u0900-\u097F])आठ(?![\u0900-\u097F])/g, '8'],
  [/(?<![\u0900-\u097F])सात(?![\u0900-\u097F])/g, '7'],
  [/(?<![\u0900-\u097F])सहा(?![\u0900-\u097F])/g, '6'],
  [/(?<![\u0900-\u097F])पाच(?![\u0900-\u097F])/g, '5'],
  [/(?<![\u0900-\u097F])चार(?![\u0900-\u097F])/g, '4'],
  [/(?<![\u0900-\u097F])तीन(?![\u0900-\u097F])/g, '3'],
  [/(?<![\u0900-\u097F])दोन(?![\u0900-\u097F])/g, '2'],
  [/(?<![\u0900-\u097F])एक(?![\u0900-\u097F])/g, '1'],
];

const MINGLISH_NUMBER_WORDS: [RegExp, string][] = [
  [/\bdaha\s*(?:hajar|hazaar)\b/gi, '10000'],
  [/\b(?:pach|paach)\s*(?:hajar|hazaar)\b/gi, '5000'],
  [/\bchar\s*(?:hajar|hazaar)\b/gi, '4000'],
  [/\b(?:tin|teen)\s*(?:hajar|hazaar)\b/gi, '3000'],
  [/\bdon\s*(?:hajar|hazaar)\b/gi, '2000'],
  [/\bek\s*(?:hajar|hazaar)\b/gi, '1000'],
  [/\b(?:pachshe|paachshe)\b/gi, '500'],
  [/\bcharshe\b/gi, '400'],
  [/\b(?:tinshe|teenshe)\b/gi, '300'],
  [/\bdonshe\b/gi, '200'],
  [/\bdidshe\b/gi, '150'],
  [/\bshambhar\b/gi, '100'],
  [/\b(?:hajar|hazaar)\b/gi, '1000'],
  [/\badich\b/gi, '2.5'],
  [/\bdid\b/gi, '1.5'],
  [/\b(?:ardha|ardhi)\b/gi, '0.5'],
  [/\bpannaas|pannas\b/gi, '50'],
  [/\bchalis\b/gi, '40'],
  [/\btis\b/gi, '30'],
  [/\bvis\b/gi, '20'],
  [/\bpandhra\b/gi, '15'],
  [/\bbara\b/gi, '12'],
  [/\bdaha\b/gi, '10'],
  [/\bnau\b/gi, '9'],
  [/\baath\b/gi, '8'],
  [/\bsaat\b/gi, '7'],
  [/\bsaha\b/gi, '6'],
  [/\b(?:paach|pach)\b/gi, '5'],
  [/\bchar\b/gi, '4'],
  [/\b(?:tin|teen)\b/gi, '3'],
  [/\bdon\b/gi, '2'],
  [/\bek\b/gi, '1'],
];

export function normalizeKannadaNumbers(input: string): string {
  let out = normalizeKannadaDigits(input);
  // Collapse thousands/lakhs comma separators inside numbers (e.g., 1,000 -> 1000, 1,00,000 -> 100000) without removing clause commas
  while (/(\d),(?=\d{2,3}(?:,\d{2,3})*(?!\d))/.test(out)) {
    out = out.replace(/(\d),(?=\d{2,3}(?:,\d{2,3})*(?!\d))/g, '$1');
  }
  for (const [pattern, replacement] of KANNADA_NUMBER_WORDS) {
    out = out.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of MARATHI_NUMBER_WORDS) {
    out = out.replace(pattern, replacement);
  }
  out = normalizeEnglishNumberWords(out);
  for (const [pattern, replacement] of KANGLISH_NUMBER_WORDS) {
    out = out.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of MINGLISH_NUMBER_WORDS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export const normalizeMultilingualNumbers = normalizeKannadaNumbers;

// Phonetic transliteration from Kannada script to approximate ASCII for customer/product matching
const VOWELS: Record<string, string> = {
  ಅ: 'a',
  ಆ: 'aa',
  ಇ: 'i',
  ಈ: 'ee',
  ಉ: 'u',
  ಊ: 'oo',
  ಋ: 'ru',
  ಎ: 'e',
  ಏ: 'e',
  ಐ: 'ai',
  ಒ: 'o',
  ಓ: 'o',
  ಔ: 'au',
};

const MATRAS: Record<string, string> = {
  'ಾ': 'a',
  'ಿ': 'i',
  'ೀ': 'ee',
  'ು': 'u',
  'ೂ': 'oo',
  'ೃ': 'ru',
  'ೆ': 'e',
  'ೇ': 'e',
  'ೈ': 'ai',
  'ೊ': 'o',
  'ೋ': 'o',
  'ೌ': 'au',
  '್': '', // Virama removes inherent 'a'
  'ಂ': 'm',
  'ಃ': 'h',
};

const CONSONANTS: Record<string, string> = {
  ಕ: 'k', ಖ: 'kh', ಗ: 'g', ಘ: 'gh', ಙ: 'ng',
  ಚ: 'ch', ಛ: 'chh', ಜ: 'j', ಝ: 'jh', ಞ: 'nj',
  ಟ: 't', ಠ: 'th', ಡ: 'd', ಢ: 'dh', ಣ: 'n',
  ತ: 't', ಥ: 'th', ದ: 'd', ಧ: 'dh', ನ: 'n',
  ಪ: 'p', ಫ: 'ph', ಬ: 'b', ಭ: 'bh', ಮ: 'm',
  ಯ: 'y', ರ: 'r', ಱ: 'r', ಲ: 'l', ವ: 'v',
  ಶ: 'sh', ಷ: 'sh', ಸ: 's', ಹ: 'h', ಳ: 'l', ೞ: 'l',
};

export function transliterateKannadaToLatin(text: string): string {
  const chars = Array.from(text);
  let result = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (VOWELS[ch] !== undefined) {
      result += VOWELS[ch];
      continue;
    }
    if (CONSONANTS[ch] !== undefined) {
      const base = CONSONANTS[ch];
      const next = chars[i + 1];
      if (next && MATRAS[next] !== undefined) {
        result += base + MATRAS[next];
        i++;
        // Check trailing anusvara/visarga right after vowel sign
        const after = chars[i + 1];
        if (after === 'ಂ' || after === 'ಃ') {
          result += MATRAS[after];
          i++;
        }
      } else {
        // Inherent 'a', unless end of word in modern Kannada names like ರಾಹುಲ್ / ಸುರೇಶ್
        const nextIsSpaceOrPunct = !next || /[\s,.'?!]/.test(next);
        result += nextIsSpaceOrPunct ? base + 'a' : base + 'a';
      }
      continue;
    }
    if (MATRAS[ch] !== undefined) {
      result += MATRAS[ch];
      continue;
    }
    result += ch;
  }
  return result.toLowerCase();
}

const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ru',
  ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o',
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ru',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', '्': '', 'ं': 'm', 'ः': 'h',
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'nj',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
};

export function transliterateDevanagariToLatin(text: string): string {
  const chars = Array.from(text);
  let result = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (DEVANAGARI_VOWELS[ch] !== undefined) {
      result += DEVANAGARI_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_CONSONANTS[ch] !== undefined) {
      const base = DEVANAGARI_CONSONANTS[ch];
      const next = chars[i + 1];
      if (next && DEVANAGARI_MATRAS[next] !== undefined) {
        result += base + DEVANAGARI_MATRAS[next];
        i++;
        const after = chars[i + 1];
        if (after === 'ं' || after === 'ः') {
          result += DEVANAGARI_MATRAS[after];
          i++;
        }
      } else {
        const nextIsEnd = !next || /[\s,.'?!]/.test(next);
        result += nextIsEnd ? base : base + 'a';
      }
      continue;
    }
    if (DEVANAGARI_MATRAS[ch] !== undefined) {
      result += DEVANAGARI_MATRAS[ch];
      continue;
    }
    result += ch;
  }
  return result.toLowerCase();
}

export function normalizeForNameComparison(name: string): string {
  const hasKn = /[\u0C80-\u0CFF]/.test(name);
  const hasMr = /[\u0900-\u097F]/.test(name);
  const latin = hasKn
    ? transliterateKannadaToLatin(name)
    : hasMr
    ? transliterateDevanagariToLatin(name)
    : name.toLowerCase();
  return latin
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/ph/g, 'p')
    .replace(/v/g, 'w')
    .replace(/y/g, 'i')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Strips trailing Kannada & Marathi case suffixes like ಅವರಿಗೆ / ಅವರ / ಗೆ / ने / ला / चा / ची / चे / कडून
export function stripKannadaNameSuffixes(token: string): string {
  return token
    .replace(/(?:ಅವರನ್ನು|ಅವರಿಗೆ|ಅವರ|ಗೆ|ಕ್ಕೆ|ನಿಂದ|ರಿಂದ|ನ್ನು|ಅನ್ನು|ಯ|ದ)$/u, '')
    .replace(/(?:कडून|च्या|ची|चे|चा|ला|ने|शी|ना)$/u, '')
    .trim();
}

export const stripIndicNameSuffixes = stripKannadaNameSuffixes;
