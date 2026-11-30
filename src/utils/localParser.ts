import type {
  ConversationTurn, Customer, ExpenseCategory, LangMode, ParsedLineItem, ParsedUtterance, Product, TransactionDraft,
} from '../types/hisab.ts';
import {
  normalizeForNameComparison,
  normalizeKannadaNumbers,
  stripKannadaNameSuffixes,
  transliterateDevanagariToLatin,
  transliterateKannadaToLatin,
} from './kannada.ts';

const KANNADA_RANGE = /[\u0C80-\u0CFF]/;
const MARATHI_RANGE = /[\u0900-\u097F]/;
const INDIC_RANGE = /[\u0C80-\u0CFF\u0900-\u097F]/;

const PRODUCT_SYNONYMS: Record<string, string[]> = {
  'Sona Masoori Rice': [
    'rice', 'akki', 'ಅಕ್ಕಿ', 'ಅಕ್ಕಿಯ', 'ಅಕ್ಕಿಯನ್ನು', 'sona masoori',
    'तांदूळ', 'तांदुळ', 'तांदळाचे', 'तांदळाचा', 'तांदळाची', 'tandul', 'tandula', 'chawal',
  ],
  Sugar: [
    'sugar', 'sakkare', 'ಸಕ್ಕರೆ', 'ಸಕ್ಕರೆಯ', 'ಸಕ್ಕರೆಯನ್ನು',
    'साखर', 'साखरेचे', 'साखरेची', 'sakhar', 'sakhare',
  ],
  'Toor Dal': [
    'toor dal', 'togari bele', 'dal', 'bele', 'ತೊಗರಿ ಬೇಳೆ', 'ತೊಗರಿ', 'ಬೇಳೆ', 'ಬೇಳೆಯ',
    'तूर डाळ', 'तुर डाळ', 'डाळ', 'डाळीचे', 'toor', 'tur dal',
  ],
  'Sunflower Oil': [
    'sunflower oil', 'cooking oil', 'oil', 'enne', 'ಎಣ್ಣೆ', 'ಎಣ್ಣೆಯ', 'ಅಡುಗೆ ಎಣ್ಣೆ',
    'तेल', 'तेलाचे', 'तेलाचा', 'तेलाची', 'खाण्याचे तेल', 'tel', 'telache',
  ],
  'Nandini Milk': [
    'nandini milk', 'milk', 'haalu', 'ಹಾಲು', 'ಹಾಲಿನ', 'ನಂದಿನಿ ಹಾಲು',
    'दूध', 'दुध', 'दुधाचे', 'दुधाची', 'dudh', 'doodh',
  ],
  'Milk Bread': [
    'milk bread', 'bread', 'ಬ್ರೆಡ್',
    'पाव', 'ब्रेड', 'pav',
  ],
  Cardamom: [
    'cardamom', 'yelakki', 'elakki', 'elaichi', 'ಏಲಕ್ಕಿ', 'ಏಲಕ್ಕಿಯ', 'ಯಾಲಕ್ಕಿ',
    'वेलची', 'वेलदोडे', 'velchi',
  ],
  Soap: ['soap', 'soaps', 'saboonu', 'ಸಾಬೂನು', 'साबण', 'saban'],
  Biscuits: ['biscuit', 'biscuits', 'biskat', 'ಬಿಸ್ಕತ್', 'ಬಿಸ್ಕಟ್', 'बिस्कीट', 'बिस्किटे'],
  'Tea Powder': ['tea powder', 'tea', 'chaha', 'ಚಹಾ', 'चहा', 'चहा पावडर'],
  Coffee: ['coffee', 'kaapi', 'ಕಾಫಿ', 'कॉफी'],
  Salt: ['salt', 'uppu', 'ಉಪ್ಪು', 'मीठ', 'mith', 'namak'],
  'General Items': [
    'सामान', 'समान', 'साहित्य', 'माल', 'किराणा', 'samaan', 'saaman', 'saman', 'kirana',
    'goods', 'groceries', 'items', 'stuff',
    'ಸಾಮಾನು', 'ಸರಕು', 'ದಿನಸಿ', 'ಕಿರಾಣಿ', 'saamaanu', 'samanu', 'dinasi',
  ],
};

const UNIT_PATTERN =
  '(kg|kilo|kilos|g|gm|gram|grams|l|ltr|litre|liter|litres|liters|ml|pkt|pkts|packet|packets|pack|packs|pcs|pc|piece|pieces|pair|pairs|set|sets|bottle|bottles|box|boxes|bag|bags|dozen|ಕೆಜಿಗಳು|ಕೆಜಿ|ಕಿಲೋ|ಗ್ರಾಂ|ಲೀಟರ್|ಮಿಲಿ|ಪ್ಯಾಕೆಟ್‌ಗಳು|ಪ್ಯಾಕೆಟ್ಗಳು|ಪ್ಯಾಕೆಟ್ಸ್|ಪ್ಯಾಕೆಟ್|ಪೀಸ್|ಜೋಡಿಗಳು|ಜೋಡಿ|ಬಾಟಲ್‌ಗಳು|ಬಾಟಲ್ಗಳು|ಬಾಟಲ್|ಬಾಕ್ಸ್‌ಗಳು|ಬಾಕ್ಸ್ಗಳು|ಬಾಕ್ಸ್|ಡಜನ್|किलो|ग्रॅम|लिटर|लीटर|मिली|पॅकेट्स|पॅकेट|पुडे|पुडा|पिशव्या|पिशवी|जोड्या|जोडी|नग|बाटल्या|बाटली|डबे|डबा|डझन|pude|puda|pishvi|nag)';

const SALE_VERBS_RE =
  /(?:ತೆಗೆದುಕೊಂಡಿದ್ದಾನೆ|ತೆಗೆದುಕೊಂಡಿದ್ದಾಳೆ|ತೆಗೆದುಕೊಂಡಿದಾನೆ|ತೆಗೆದುಕೊಂಡಿದ್ದಾರೆ|ತೆಗೆದುಕೊಂಡಳು|ತೆಗೆದುಕೊಂಡೆ|ತೆಗೆದುಕೊಂಡರು|ತೆಗೆದುಕೊಂಡ|ತಗೊಂಡಿದ್ದಾನೆ|ತಗೊಂಡಿದ್ದಾಳೆ|ತಗೊಂಡಿದಾನೆ|ತಗೊಂಡಿದ್ದಾರೆ|ತಗೊಂಡಾಳೆ|ತಗೊಂಡಾಳ|ತಗೊಂಡೀನಿ|ತಗೊಂಡಿದ್ದೀನಿ|ತಗೊಂಡಳು|ತಗೊಂಡೆ|ತಗೊಂಡರು|ತಗೊಂಡು|ತಗೊಂಡಾನೆ|ತಗೊಂಡ|ಖರೀದಿಸಿದ್ದಾರೆ|ಖರೀದಿಸಿದ್ದಾನೆ|ಖರೀದಿಸಿದ|ಕೊಂಡಿದ್ದಾನೆ|ಕೊಂಡಿದ್ದಾರೆ|ಕೊಂಡಿದ್ದಾಳೆ|ಕೊಂಡ|ತಂದ|घेतलंय|घेतलाय|घेतलीय|घेतलय|घेतलेत|घेतल्यात|घेतलं|घेतले|घेतला|घेतली|घेतल|खरेदी\s*केलंय|खरेदी\s*केले|खरेदी\s*केला|खरेदी\s*केली|विकत\s*घेतलंय|विकत\s*घेतले|brought|brings|bring|bought|purchased|taken|takes|took|got|sold|wants|want|togdana|togondana|togondane|togondidane|togondiddane|togondidare|togondiddare|togondidale|togondru|togondu|togond|thogondana|thogondiddane|thogond|thagondu|tagondiddare|tagondiddane|tagond|tegedukondiddane|tegedukondidane|tegedukond|kondiddane|kondidane|kharedisidane|ghetlay|ghetliy|ghetley|ghetlet|ghetle|ghetla|ghetli|ghetal|vikat\s*ghetle)/gi;

const KANGLISH_HINTS_RE =
  /\b(togdana|togondana|togondane|togondidane|togondiddane|togondidare|togondiddare|togondidale|togondru|togondu|togond|thogondana|thogondiddane|thogond|thagondu|tagondiddane|tagondiddare|tagond|tegedukondiddane|tegedukondidane|tegedukond|kondiddane|kondidane|kharedisidane|kotta|kottida|kottiddane|kottiddare|kottaru|kottidale|kottidare|kodabeku|kodbeku|kodri|kodi|madana|madidane|madidare|madida|madbeku|madi|haki|hakri|serisi|helu|heli|eshtu|torisu|ivattina|indina|ottu|udhari|udari|baaki|baki|kharchu|karchu|akki|sakkare|haalu|enne|bele|yelakki|elakki|saboonu|biskat|eradu|ondu|mooru|muru|naalku|nalku|aidu|rupayi|rupai|khatige|khatege|khata-ge|houdu|howdu|beda|sari|illa|ondakke|tala|avara|avarige|ulida|hana|nodu)\b/gi;

const MINGLISH_HINTS_RE =
  /\b(ghetle|ghetla|ghetli|ghetlet|ghetal|dile|dila|dili|dilet|khatyat|khatyavar|khatyamadhe|khatyaat|udhar|baki|kiti|kitna|kitni|sanga|sang|ekun|prati|pratyeki|ekala|rupaye|tandul|sakhar|tel|dudh|velchi|aajchi|vikri|hisab|kharch|bhade|pagar|ahe|aahe|hai|tyane|tine|tyanni|urlele|rahilele|hoy|ho|nako|chalel|taka|tak|liha|kara|mhanje|cha|chi|che|ne)\b/gi;

export function detectUtteranceLanguage(text: string, preferredLang?: LangMode): LangMode {
  const hasKn = KANNADA_RANGE.test(text);
  const hasMr = MARATHI_RANGE.test(text);

  if (hasMr) {
    const englishClauseWords =
      text
        .toLowerCase()
        .match(
          /\b(bought|worth|total|remaining|amount|balance|outstanding|paid|pay|add|tell|show|please|change|make|rice|sugar|oil|milk|bread|cardamom|packets|packs|each|rupees|credit|account|open|dress|clothes|set|sets|another|new|name|khata|so)\b/g
        ) || [];
    const mrWords = text.match(/[\u0900-\u097F]+/g) || [];
    if (englishClauseWords.length >= 3 && englishClauseWords.length * 2 >= mrWords.length) {
      return 'minglish';
    }
    return 'mr';
  }

  if (hasKn) {
    const englishClauseWords =
      text
        .toLowerCase()
        .match(
          /\b(bought|worth|total|remaining|amount|balance|outstanding|paid|pay|add|tell|show|please|change|make|rice|sugar|oil|milk|bread|cardamom|packets|packs|each|rupees|credit|account|open|dress|clothes|set|sets|another|new|name|khata|so)\b/g
        ) || [];
    const kannadaWords = text.match(/[\u0C80-\u0CFF]+/g) || [];
    if (englishClauseWords.length >= 3 && englishClauseWords.length * 2 >= kannadaWords.length) {
      return 'kanglish';
    }
    return 'kn';
  }

  const kanglishMatches = text.match(KANGLISH_HINTS_RE) || [];
  const minglishMatches = text.match(MINGLISH_HINTS_RE) || [];
  if (kanglishMatches.length > 0 || minglishMatches.length > 0) {
    if (minglishMatches.length > kanglishMatches.length) return 'minglish';
    if (kanglishMatches.length > minglishMatches.length) return 'kanglish';
    return preferredLang === 'mr' || preferredLang === 'minglish' ? 'minglish' : 'kanglish';
  }

  // Preserve active conversation language when follow-up is short/neutral (numbers, yes/no/ok, cash/upi, quick replies)
  if (
    preferredLang &&
    preferredLang !== 'en' &&
    /^(?:yes|yeah|yep|no|nope|ok|okay|confirm|save|cancel|cash|upi|total|each|per\s+\w+|add\s+to\s+khata|paid\s+full\s*(?:cash|upi)?|(?:paid\s+)?(?:₹|rs\.?)?\s*[\d.,]+(?:\s*(?:rs\.?|rupees|per\s+\w+|each|total|only|cash|upi))?)$/i.test(
      text.trim()
    )
  ) {
    return preferredLang;
  }

  return 'en';
}

function normalizeUnit(u: string): string {
  const lower = u.toLowerCase();
  if (/^(ಕೆಜಿಗಳು|ಕೆಜಿ|ಕಿಲೋ|किलो|kilo|kilos|kg)$/.test(lower)) return 'kg';
  if (/^(ಗ್ರಾಂ|ग्रॅम|gram|grams|gm|g)$/.test(lower)) return 'g';
  if (/^(ಲೀಟರ್|लिटर|लीटर|ltr|litre|liter|litres|liters|l)$/.test(lower)) return 'L';
  if (/^(ಮಿಲಿ|मिली|ml)$/.test(lower)) return 'ml';
  if (
    /^(ಪ್ಯಾಕೆಟ್‌ಗಳು|ಪ್ಯಾಕೆಟ್ಗಳು|ಪ್ಯಾಕೆಟ್|ಪ್ಯಾಕೆಟ್ಸ್|पॅकेट्स|पॅकेट|पुडे|पुडा|पिशव्या|पिशवी|pude|puda|pishvi|packet|packets|pack|packs|pkts|pkt)$/.test(
      lower
    )
  )
    return 'pkt';
  if (/^(ಪೀಸ್|नग|nag|piece|pieces|pc|pcs)$/.test(lower)) return 'pcs';
  if (/^(ಜೋಡಿಗಳು|ಜೋಡಿ|जोड्या|जोडी|pair|pairs)$/.test(lower)) return 'pair';
  if (/^(set|sets)$/.test(lower)) return 'set';
  if (/^(ಬಾಟಲ್‌ಗಳು|ಬಾಟಲ್ಗಳು|ಬಾಟಲ್|बाटल्या|बाटली|bottle|bottles)$/.test(lower)) return 'bottle';
  if (/^(ಬಾಕ್ಸ್‌ಗಳು|ಬಾಕ್ಸ್ಗಳು|ಬಾಕ್ಸ್|डबे|डबा|box|boxes)$/.test(lower)) return 'box';
  if (/^(bag|bags)$/.test(lower)) return 'bag';
  if (/^(ಡಜನ್|डझन|dozen)$/.test(lower)) return 'dozen';
  return u;
}

function matchesSynonym(lowerText: string, syn: string): boolean {
  const s = syn.toLowerCase();
  if (INDIC_RANGE.test(s) || s.includes(' ')) {
    return lowerText.includes(s);
  }
  const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s,.])${escaped}(?:$|[\\s,.])`, 'i').test(lowerText);
}

function findProductMention(text: string, products: Product[]): string | null {
  const lower = text.toLowerCase();

  for (const p of products) {
    if (matchesSynonym(lower, p.name)) return p.name;
    for (const aliasField of [p.kannadaName, p.marathiName]) {
      if (aliasField) {
        const tokens = aliasField
          .toLowerCase()
          .replace(/[()]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2);
        if (tokens.some((tok) => matchesSynonym(lower, tok))) return p.name;
      }
    }
  }

  for (const [canonical, words] of Object.entries(PRODUCT_SYNONYMS)) {
    if (words.some((w) => matchesSynonym(lower, w))) {
      const existing = products.find((p) => p.name.toLowerCase() === canonical.toLowerCase());
      return existing ? existing.name : canonical;
    }
  }

  return null;
}

function extractDynamicProductName(segmentRemainder: string, products: Product[]): string | null {
  const known = findProductMention(segmentRemainder, products);
  if (known) return known;

  const cleaned = segmentRemainder
    .replace(SALE_VERBS_RE, ' ')
    .replace(new RegExp(`\\b${UNIT_PATTERN}\\b`, 'gi'), ' ')
    .replace(
      /(?<![\u0C80-\u0CFF])(?:ಕೆಜಿಗಳು|ಕೆಜಿ|ಕಿಲೋ|ಗ್ರಾಂ|ಲೀಟರ್|ಮಿಲಿ|ಪ್ಯಾಕೆಟ್‌ಗಳು|ಪ್ಯಾಕೆಟ್ಗಳು|ಪ್ಯಾಕೆಟ್ಸ್|ಪ್ಯಾಕೆಟ್|ಪೀಸ್|ಬಾಟಲ್‌ಗಳು|ಬಾಟಲ್ಗಳು|ಬಾಟಲ್|ಬಾಕ್ಸ್‌ಗಳು|ಬಾಕ್ಸ್ಗಳು|ಬಾಕ್ಸ್|ಡಜನ್)(?![\u0C80-\u0CFF])/g,
      ' '
    )
    .replace(
      /(?<![\u0900-\u097F])(?:किलो|ग्रॅम|लिटर|लीटर|मिली|पॅकेट्स|पॅकेट|पुडे|पुडा|पिशव्या|पिशवी|नग|बाटल्या|बाटली|डबे|डबा|डझन)(?![\u0900-\u097F])/g,
      ' '
    )
    .replace(
      /(?:ರೂಪಾಯಿಯ|ರೂಪಾಯಿಗಳ|ರೂಪಾಯಿಗೆ|ರೂಪಾಯಿ|ರೂ\.?|ರುಪಾಯಿ|रुपयांचे|रुपयांचं|रुपयांची|रुपयांचा|रुपयाचे|रुपयाचं|रुपयाला|रुपये|रुपया|रु\.?|rupees|rupee|rupayi|rupaye|rupai|rs\.?|₹)/gi,
      ' '
    )
    .replace(
      /(?:^|\s)(?:worth|for|of|at|in|on|to|his|her|their|he|she|they|has|have|had|is|was|were|are|be|been|being|did|do|does|already|just|still|whatever|what|when|where|while|which|that|this|these|those|its|out|from|into|over|under|about|then|because|before|after|left|owes?|bill|the|a|an|each|apiece|per|costing|priced|price|cost|rate|total|totalling|totaling|only|and|also|with|plus|remaining|amount|rest|balance|outstanding|current|tell|me|add|put|open|create|new|account|named|name|save|keep|tomorrow|later|going|will|khata|khatige|khatege|khatyat|khatyavar|credit|udhari|udari|udhar|haki|hakri|serisi|taka|liha|helu|heli|sanga|sang|eshtu|kiti|kitna|ide|aagide|ahe|aahe|hai|pay|paid|gave|given|madana|madidane|madidare|madida|madi|dile|dila|dili|dilet|ulida|urlele|urlet|rahilele|rahilet|hana|paise|motta|change|make|actually|sorry|wrong|prati|pratyeki|ekala|ekun|tyane|tine|ani)(?=\s|$)/gi,
      ' '
    )
    .replace(
      /(?<![\u0C80-\u0CFF])(?:ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|ಅಂತೆ|ಒಟ್ಟು|ಬೆಲೆಯ|ಮೊತ್ತದ|ಮೊತ್ತ|ಉಳಿದ|ಉಳಿದಿದೆ|ಹಣ|ಹಣವನ್ನು|ಖಾತೆಗೆ|ಖಾತಾಕ್ಕೆ|ಖಾತಾ|ಖಾತೆ|ಅಕೌಂಟ್|ಹೊಸ|ಓಪನ್|ತೆರೆಯಿರಿ|ಹೆಸರು|ಇಡಿ|ಸೇವ್|ನಾಳೆ|ನಂತರ|ಕೊಡುತ್ತಾರೆ|ಕೊಡ್ತಾರೆ|ಹಾಕಿ|ಸೇರಿಸಿ|ಬಾಕಿ|ಇದೆ|ಇರುವ|ಎಷ್ಟು|ಹೇಳು|ಹೇಳಿ|ಅವನ|ಅವನು|ಅವಳು|ಅವರ|ಅವರು|ಅದನ್ನು|ಇದು|ಮಾಡಿ|ಬದಲಾಯಿಸಿ|ಇಲ್ಲ)(?![\u0C80-\u0CFF])/g,
      ' '
    )
    .replace(
      /(?<![\u0900-\u097F])(?:प्रत्येकी|प्रति|दर|एकाला|एकूण|एकून|उरलेले|उरलेत|उरलंय|उरले|राहिलेले|राहिलेत|राहिलंय|राहिले|पैसे|रक्कम|खात्यावर|खात्यात|खातेमध्ये|खाते|खातं|अकाउंटमध्ये|अकाउंटवर|अकाउंट|ओपन|उघड|उघडा|नवीन|नवा|नाव|ठेव|ठेवा|सेव्ह|जतन|कर|करा|टाका|लिहा|जोडा|बाकी|आहे|आहेत|होते|किती|सांगा|सांग|त्याने|तिने|त्यांनी|त्याचं|त्याचा|त्याची|तिचं|तिचा|तिची|जे|जी|जो|ती|तो|ते|हे|ही|हा|उद्या|नंतर|देणार|देईल|भरणार|पे|केलेत|केलंय|केलय|केले|केलं|आणि|नाही|बदला)(?![\u0900-\u097F])/g,
      ' '
    )
    .replace(/(?:चे|चा|ची|चं|च्या|ने|नी|ला)(?![\u0900-\u097F\u200C\u200D])/g, ' ')
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(/[,.;:?!@/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;

  const stopWords = new Set([
    'worth', 'rupees', 'rupee', 'rupayi', 'rupaye', 'rupai', 'rs', 'for', 'and', 'ani', 'paid', 'pay', 'on', 'in', 'to',
    'credit', 'khata', 'khatige', 'khatege', 'khatyat', 'khatyavar', 'udhari', 'udari', 'udhar', 'total', 'ekun',
    'each', 'apiece', 'per', 'prati', 'pratyeki', 'costing', 'priced', 'price', 'cost', 'rate', 'has', 'have', 'had',
    'is', 'was', 'were', 'are', 'did', 'do', 'does', 'already', 'just', 'still', 'whatever', 'what', 'when', 'where',
    'while', 'which', 'that', 'this', 'these', 'those', 'its', 'there', 'out', 'from', 'into', 'over', 'under', 'about',
    'then', 'because', 'before', 'after', 'left', 'owe', 'owes', 'bill', 'put', 'remaining', 'amount', 'rest', 'there', 'given',
    'balance', 'outstanding', 'current', 'tell', 'me', 'he', 'she', 'his', 'her', 'they', 'their', 'add',
    'open', 'create', 'new', 'account', 'named', 'name', 'save', 'keep', 'tomorrow', 'later', 'going', 'will',
    'haki', 'hakri', 'serisi', 'taka', 'liha', 'helu', 'heli', 'sanga', 'sang', 'eshtu', 'kiti', 'kitna', 'ide',
    'aagide', 'aahe', 'ahe', 'hai', 'madana', 'madidane', 'madidare', 'madida', 'madi', 'dile', 'dila', 'dili', 'dilet',
    'ulida', 'urlele', 'urlet', 'rahilele', 'rahilet', 'hana', 'paise', 'change', 'make', 'customer', 'actually', 'sorry', 'wrong',
    'illa', 'nahi', 'no', 'yes', 'ho', 'hoy', 'tyane', 'tine', 'hundred', 'thousand', 'lakh', 'lakhs', 'crore',
    'dozen', 'half', 'cash', 'upi', 'online',
    'ನ', 'ಯ', 'ಗೆ', 'ಅನ್ನು', 'ಇಂದ', 'ಉಳಿದ', 'ಉಳಿದಿದೆ', 'ಹಣ', 'ಮೊತ್ತ', 'ಖಾತೆಗೆ', 'ಖಾತಾ', 'ಖಾತೆ', 'ಅಕೌಂಟ್',
    'ಹೊಸ', 'ಓಪನ್', 'ಹೆಸರು', 'ಇಡಿ', 'ಸೇವ್', 'ನಾಳೆ', 'ಹಾಕಿ', 'ಸೇರಿಸಿ', 'ಬಾಕಿ', 'ಇದೆ', 'ಹೇಳು', 'ಹೇಳಿ', 'ಎಷ್ಟು',
    'ಒಟ್ಟು', 'ಅವನು', 'ಅವಳು', 'ಅವರು', 'ಮಾಡಿ', 'ಇಲ್ಲ',
    'उरलेले', 'उरलेत', 'उरलंय', 'उरले', 'राहिलेले', 'राहिलेत', 'राहिले', 'पैसे', 'रक्कम', 'खात्यावर', 'खात्यात',
    'खाते', 'खातं', 'अकाउंटमध्ये', 'अकाउंट', 'ओपन', 'नवीन', 'नाव', 'ठेव', 'सेव्ह', 'कर', 'करा', 'टाका', 'लिहा',
    'बाकी', 'आहे', 'आहेत', 'किती', 'सांगा', 'सांग', 'एकूण', 'त्याने', 'तिने', 'त्यांनी', 'त्याचं', 'तिचं',
    'उद्या', 'देणार', 'पे', 'केलेत', 'केलंय', 'केले', 'जे', 'ती', 'तो', 'ते', 'हे', 'आणि', 'नाही', 'हो', 'होय',
    'चे', 'चा', 'ची', 'चं', 'च्या', 'ने', 'ला',
  ]);
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/(?:ಅನ್ನು|ನ್ನು|मध्ये|(?:चे|चा|ची|चं|च्या|ने|नी|ला))$/u, '').trim())
    .filter((t) => t.length >= 2 && !stopWords.has(t.toLowerCase()));

  if (tokens.length === 0 || tokens.length > 4) return null;

  const joined = tokens.join(' ');
  if (INDIC_RANGE.test(joined)) return joined;
  return joined.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

export function matchCustomerFromText(text: string, customers: Customer[]): string | null {
  const lower = text.toLowerCase();
  const sorted = [...customers].sort((a, b) => b.name.length - a.name.length);

  // 1. Direct Latin match (also tolerates Kanglish/Minglish suffixes like Rahulge / Rahulne / Rahulla / Rahulcha)
  for (const c of sorted) {
    const escaped = c.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(
      `(^|\\s|[,.])${escaped}(?:'s|’s|-?ge|-?ige|-?na|-?ne|-?la|-?cha|-?chi|-?che|-?chya|s)?($|\\s|[,.?])`,
      'i'
    );
    if (regex.test(lower)) return c.name;
  }

  // 2. First-name Latin match (supports disambiguation like "Suresh")
  for (const c of sorted) {
    const first = c.name.split(/\s+/)[0].toLowerCase();
    if (first.length >= 2) {
      const regex = new RegExp(
        `(^|\\s)${first}(?:'s|’s|-?ge|-?ige|-?na|-?ne|-?la|-?cha|-?chi|-?che|-?chya)?($|\\s|[,.?])`,
        'i'
      );
      if (regex.test(lower)) return c.name.split(/\s+/)[0];
    }
  }

  // 3. Phonetic Kannada & Marathi token match against saved customers
  const tokens = text
    .split(/[\s,?.!]+/)
    .map((t) => stripKannadaNameSuffixes(t))
    .filter((t) => t.length >= 2);

  for (const tok of tokens) {
    if (!INDIC_RANGE.test(tok)) continue;
    const normTok = normalizeForNameComparison(tok);
    if (!normTok || normTok.length < 2) continue;

    for (const c of sorted) {
      const normFull = normalizeForNameComparison(c.name);
      const normFirst = normalizeForNameComparison(c.name.split(/\s+/)[0]);
      if (normTok === normFull || normTok === normFirst) {
        const sameFirstCount = customers.filter(
          (x) => normalizeForNameComparison(x.name.split(/\s+/)[0]) === normFirst
        ).length;
        return sameFirstCount > 1 ? c.name.split(/\s+/)[0] : c.name;
      }
      if (
        normTok.length >= 4 &&
        normFirst.length >= 4 &&
        (normTok.startsWith(normFirst.slice(0, 4)) || normFirst.startsWith(normTok.slice(0, 4)))
      ) {
        const sameFirstCount = customers.filter(
          (x) => normalizeForNameComparison(x.name.split(/\s+/)[0]) === normFirst
        ).length;
        return sameFirstCount > 1 ? c.name.split(/\s+/)[0] : c.name;
      }
    }
  }

  const PRONOUN_OR_NON_NAME = new Set([
    'i', 'we', 'you', 'he', 'she', 'it', 'they', 'his', 'her', 'him', 'them', 'their', 'this', 'that',
    'these', 'those', 'someone', 'somebody', 'anyone', 'customer', 'walkin', 'walk-in',
  ]);

  // 4. Explicit "customer is X" / "change customer to X" patterns
  const custAssignMatch = text.match(
    /(?:customer(?:\s+is|\s+to)?|ಗ್ರಾಹಕರು|ग्राहक)\s+([a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+(?:\s+[a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+)?)/i
  );
  if (custAssignMatch) {
    const raw = stripKannadaNameSuffixes(custAssignMatch[1].trim());
    if (!PRONOUN_OR_NON_NAME.has(raw.toLowerCase())) {
      return KANNADA_RANGE.test(raw)
        ? transliterateKannadaToLatin(raw).replace(/^\w/, (c) => c.toUpperCase())
        : MARATHI_RANGE.test(raw)
        ? transliterateDevanagariToLatin(raw).replace(/^\w/, (c) => c.toUpperCase())
        : raw.replace(/^\w/, (c) => c.toUpperCase());
    }
  }

  // 4b. Account naming / creation patterns ("त्याचं नाव ठेव पूजा", "Create an account for Pooja", "पूजासाठी नवीन अकाउंट")
  const namingMatch =
    text.match(
      /(?:त्याचं|त्याचा|तिचं|तिचा|खात्याचं|अकाउंटचं|अदर|ಅದರ|ಖಾತೆಯ)?\s*(?:नाव\s+(?:ठेव|ठेवा|म्हणजे)?|ಹೆಸರು)\s+([a-zA-Z\u0C80-\u0CFF\u0900-\u097F]{2,24})/i
    ) ||
    text.match(
      /(?:(?:create|open|start|make|add)\s+(?:(?:an?|one|\d+)\s+)?(?:one|\d+)?\s*(?:new\s+)?(?:customer\s+)?(?:account|khata|ledger)\s+(?:for|named|called|of)|name(?:d)?\s+(?:it\s+as|it|as|is)|naav\s+(?:thev|theva)|hesaru)\s+([a-zA-Z\u0C80-\u0CFF\u0900-\u097F]{2,24})/i
    ) ||
    text.match(
      /([a-zA-Z\u0900-\u097F]{2,24})(?:साठी|च्या\s+नावाने)\s+(?:एक\s+)?(?:नवीन\s+)?(?:अकाउंट|खाते|खातं)/i
    ) ||
    text.match(
      /([a-zA-Z\u0C80-\u0CFF]{2,24})\s+(?:ಅವರಿಗೆ|ಅವರ|ಗೆ)?\s*(?:ಹೊಸ\s+)?(?:ಅಕೌಂಟ್|ಖಾತೆ|ಖಾತಾ)\s*(?:ಓಪನ್|ತೆರೆಯಿರಿ|ತೆರೆ|ಮಾಡಿ)/i
    );
  if (namingMatch) {
    const rawNamed = stripKannadaNameSuffixes(namingMatch[1].trim());
    const badCaptures = new Set([
      'अकाउंट', 'खाते', 'खातं', 'नवीन', 'ठेव', 'ठेवा', 'आहे', 'कर', 'करा', 'एक',
      'account', 'khata', 'new', 'ಇಡಿ', 'ಮಾಡಿ', 'ಹೊಸ', 'ಒಂದು',
    ]);
    if (rawNamed && !badCaptures.has(rawNamed.toLowerCase()) && !PRONOUN_OR_NON_NAME.has(rawNamed.toLowerCase())) {
      const normNamed = normalizeForNameComparison(rawNamed);
      const existing = customers.find(
        (c) =>
          normalizeForNameComparison(c.name) === normNamed ||
          normalizeForNameComparison(c.name.split(/\s+/)[0]) === normNamed
      );
      if (existing) return existing.name;
      return KANNADA_RANGE.test(rawNamed)
        ? transliterateKannadaToLatin(rawNamed).replace(/^\w/, (c) => c.toUpperCase())
        : MARATHI_RANGE.test(rawNamed)
        ? transliterateDevanagariToLatin(rawNamed).replace(/^\w/, (c) => c.toUpperCase())
        : rawNamed.replace(/^\w/, (c) => c.toUpperCase());
    }
  }

  // 5. Extract new customer name from English, Kannada, or Marathi patterns
  const enSubject = text.match(
    /^([A-Z][a-zA-Z]{1,20}(?:\s+[A-Z][a-zA-Z]{1,20})?)\s+(?:bought|took|purchased|paid|gave|owes|balance|khata|wants)/
  );
  if (enSubject && !PRONOUN_OR_NON_NAME.has(enSubject[1].trim().toLowerCase())) {
    return enSubject[1].trim();
  }

  const howMuchMatch = text.match(
    /how much does\s+([a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+(?:\s+[a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+)?)\s+owe/i
  );
  if (howMuchMatch && !PRONOUN_OR_NON_NAME.has(howMuchMatch[1].trim().toLowerCase())) {
    return howMuchMatch[1].trim();
  }

  const showKhataMatch = text.match(
    /(?:show|open|check)\s+([a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+(?:\s+[a-zA-Z\u0C80-\u0CFF\u0900-\u097F]+)?)'?s?\s+(?:khata|balance|ledger|account)/i
  );
  if (showKhataMatch && !PRONOUN_OR_NON_NAME.has(showKhataMatch[1].trim().toLowerCase())) {
    return showKhataMatch[1].trim();
  }

  const firstWord = stripKannadaNameSuffixes(text.trim().split(/[\s,]+/)[0] || '');
  const nonNames = new Set([
    'i', 'we', 'he', 'she', 'they', 'okay', 'ok', 'today', 'total', 'show', 'how', 'what', 'record', 'add', 'paid', 'pay',
    'yes', 'no', 'cancel', 'confirm', 'save', 'open', 'create', 'new', 'account', 'khata', 'rent', 'electricity', 'transport', 'expense',
    'rice', 'oil', 'sugar', 'dal', 'milk', 'bread', 'cardamom', 'two', 'three', 'four', 'five',
    'ivattina', 'indina', 'ottu', 'illa', 'houdu', 'beda', 'change', 'make', 'actually', 'sorry',
    'akki', 'sakkare', 'haalu', 'enne', 'bele', 'yelakki', 'eradu', 'ondu', 'mooru',
    'tandul', 'sakhar', 'dudh', 'tel', 'velchi', 'aajchi', 'ekun', 'nahi', 'hoy', 'nako', 'ek', 'don', 'tin',
    'ಇವತ್ತಿನ', 'ಇಂದಿನ', 'ಒಟ್ಟು', 'ಎಲ್ಲಾ', 'ಬಾಡಿಗೆ', 'ಕರೆಂಟ್', 'ಇಲ್ಲ', 'ಬದಲಾಯಿಸಿ',
    'ಹೌದು', 'ಬೇಡ', 'ಸರಿ', 'ರದ್ದು', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಹೊಸ', 'ಅಕೌಂಟ್', 'ಖಾತೆ', 'ಇದು',
    'ಅಕ್ಕಿ', 'ಎಣ್ಣೆ', 'ಸಕ್ಕರೆ', 'ಬೇಳೆ', 'ಹಾಲು', 'ಬ್ರೆಡ್', 'ಏಲಕ್ಕಿ', 'ಉಳಿದ', 'ಗ್ರಾಹಕರು',
    'आजची', 'आजचा', 'एकूण', 'सगळ्यांची', 'भाडे', 'वीज', 'खर्च', 'नाही', 'बदला', 'हो', 'होय', 'नको',
    'रद्द', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'नवीन', 'नवा', 'अकाउंट', 'खाते', 'खातं', 'हे', 'ती', 'तो', 'त्याचं', 'तिचं',
    'तांदूळ', 'तेल', 'साखर', 'डाळ', 'दूध', 'पाव', 'वेलची', 'उरलेले', 'ग्राहक',
  ]);
  if (
    firstWord &&
    firstWord.length >= 2 &&
    !nonNames.has(firstWord.toLowerCase()) &&
    !/^\d/.test(firstWord)
  ) {
    if (
      /(?:bought|paid|pay|gave|khata|khatige|khatege|khatyat|khatyavar|udhari|udari|udhar|balance|togdana|togond|thogond|thagondu|tagond|madana|kotta|ghetle|ghetla|ghetli|ghetlay|dile|dila|dili|ಕೊಟ್ಟ|ತಗೊಂಡ|ತೆಗೆದುಕೊಂಡ|ಖರೀದಿಸ|ಕೊಂಡ|ಖಾತಾ|ಖಾತೆ|ಬಾಕಿ|ಕೊಡಬೇಕು|घेतले|घेतला|घेतली|घेतलंय|दिले|दिला|दिली|खात्यात|खात्यावर|बाकी|किती)/i.test(
        text
      )
    ) {
      return KANNADA_RANGE.test(firstWord)
        ? transliterateKannadaToLatin(firstWord).replace(/^\w/, (c) => c.toUpperCase())
        : MARATHI_RANGE.test(firstWord)
        ? transliterateDevanagariToLatin(firstWord).replace(/^\w/, (c) => c.toUpperCase())
        : firstWord.replace(/['’]s$/i, '').replace(/[,?.]/g, '');
    }
  }
  return null;
}

function stripLeadingCustomerToken(text: string, matchedCustomer: string | null): string {
  if (!matchedCustomer) return text;
  let out = text.trim();
  const escaped = matchedCustomer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  out = out.replace(
    new RegExp(
      `^${escaped}(?:'s|’s|-?ge|-?ige|-?na|-?ne|-?la|-?cha|-?chi|-?che|-?chya)?\\s+(?:(?:has|have|had)\\s+)?`,
      'i'
    ),
    ''
  );

  // If first word in Kannada or Marathi matches matchedCustomer phonetically, strip it + optional pronoun
  const parts = out.split(/\s+/);
  if (parts.length > 1 && INDIC_RANGE.test(parts[0])) {
    const tokNorm = normalizeForNameComparison(stripKannadaNameSuffixes(parts[0]));
    const custFirstNorm = normalizeForNameComparison(matchedCustomer.split(/\s+/)[0]);
    if (
      tokNorm &&
      custFirstNorm &&
      (tokNorm === custFirstNorm ||
        (tokNorm.length >= 4 &&
          custFirstNorm.length >= 4 &&
          (tokNorm.startsWith(custFirstNorm.slice(0, 4)) ||
            custFirstNorm.startsWith(tokNorm.slice(0, 4)))))
    ) {
      parts.shift();
      if (parts[0] && /^(?:ಅವರು|ಅವರ|ಅವರಿಗೆ|त्यांनी|त्याने|तिने|यांनी)$/u.test(parts[0])) {
        parts.shift();
      }
      out = parts.join(' ');
    }
  }
  return out;
}

function stripNonItemClauses(text: string): string {
  let out = text;

  out = out.replace(/^\s*(?:okay|ok|well|right|sure)[,.\s]+/i, '');

  // Strip account opening, customer naming, and save-to-account instructions
  out = out
    .replace(
      /(?:^|[.?!]\s*|\s+)(?:(?:\d+|एक)\s+)?(?:नवीन|नवा)?\s*(?:अकाउंट|खाते|खातं)\s*(?:ओपन|उघड|उघडा|तयार|सुरू)\s*(?:कर|करा)?(?:\s*(?:आणि|,)?\s*(?:त्याचं|त्याचा|तिचं|तिचा|त्याला)?\s*नाव\s+(?:ठेव|ठेवा|द्या)?\s*[^\s,.?!]+)?/gi,
      ' . '
    )
    .replace(/(?:त्याचं|त्याचा|तिचं|तिचा|खात्याचं|अकाउंटचं)?\s*नाव\s+(?:ठेव|ठेवा)?\s*[^\s,.?!]+/gi, ' . ')
    .replace(
      /(?:हे|ही|हा|ते|सर्व|सगळं)?\s*(?:अकाउंटमध्ये|अकाउंटवर|खात्यात|खात्यावर|खातेमध्ये)?\s*(?:सेव्ह|जतन)\s*(?:कर|करा)?/gi,
      ' . '
    )
    .replace(
      /(?:^|[.?!]\s*|\s+)(?:(?:\d+|ಒಂದು)\s+)?(?:ಹೊಸ)?\s*(?:ಅಕೌಂಟ್|ಖಾತೆ|ಖಾತಾ)\s*(?:ಓಪನ್|ತೆರೆಯಿರಿ|ತೆರೆ|ಮಾಡಿ)(?:\s*(?:ಮತ್ತು|,)?\s*(?:ಅದರ\s+)?ಹೆಸರು\s*[^\s,.?!]+(?:\s*(?:ಇಡಿ|ಅಂತ\s*ಇಡಿ))?)?/gi,
      ' . '
    )
    .replace(
      /(?:ಇದನ್ನು|ಇದು|ಎಲ್ಲಾ)?\s*(?:ಅಕೌಂಟ್‌ನಲ್ಲಿ|ಅಕೌಂಟಲ್ಲಿ|ಖಾತೆಯಲ್ಲಿ|ಖಾತೆಗೆ)?\s*(?:ಸೇವ್|ಸೇರಿಸಿ)\s*(?:ಮಾಡಿ|ಇಡಿ)?/gi,
      ' . '
    )
    .replace(
      /(?:^|[.?!]\s*|\s+)(?:(?:\d+|a|an|one)\s+)?(?:one|\d+)?\s*(?:new\s+)?(?:account|khata)\s+(?:open|create|make|start)(?:\s*(?:,\s*)?(?:and\s+)?(?:name\s+(?:it\s+as|it|as)?|called|named)\s+[^\s,.?!]+)?/gi,
      ' . '
    )
    .replace(
      /(?:open|create|make|start)\s+(?:(?:a|an|one|\d+)\s+)?(?:one|\d+)?\s*(?:new\s+)?(?:customer\s+)?(?:account|khata)(?:\s*(?:,\s*)?(?:and\s+)?(?:name\s+(?:it\s+as|it|as|is)?|called|named|for)\s+[^\s,.?!]+)?/gi,
      ' . '
    )
    .replace(/\bname\s+(?:it\s+as|it|as|is)\s+[^\s,.?!]+/gi, ' . ')
    .replace(
      /(?:save|record|store)\s+(?:it|this|everything)\s+(?:in|to|into|on)\s+(?:the\s+|this\s+|his\s+|her\s+)?(?:account|khata|ledger)/gi,
      ' . '
    );

  // Strip remaining-balance future-payment statements ("1000 रुपये उरलेत जे ती उद्या देणार आहे", etc.)
  out = out
    .replace(
      /(?:\d+(?:\.\d+)?\s*(?:₹|rs\.?|rupees|रुपये|रु\.?)?\s*(?:अजून\s+)?(?:उरलेत|उरले\s*आहेत|उरलंय|राहिलेत|राहिले\s*आहेत|राहिलंय|बाकी\s*(?:आहेत|आहे|राहिले))(?:\s*(?:जे|ते|ती|जे\s*तो|जे\s*ती)?\s*(?:ती|तो|ते|त्यांनी)?\s*(?:उद्या|नंतर|पुढे|लवकरच|येत्या\s*\S+)?\s*(?:देणार|देईल|भरणार|भरेल|पे\s*करणार)(?:\s*(?:आहे|आहेत))?)?)/gi,
      ' . '
    )
    .replace(
      /(?:\d+(?:\.\d+)?\s*(?:₹|rs\.?|rupees|ರೂಪಾಯಿ|ರೂ\.?)?\s*(?:ಇನ್ನೂ\s+)?(?:ಉಳಿದಿದೆ|ಬಾಕಿ\s*ಇದೆ|ಬಾಕಿ\s*ಉಳಿದಿದೆ)(?:\s*(?:ಅದನ್ನು\s+)?(?:ಅವನು|ಅವಳು|ಅವರು)?\s*(?:ನಾಳೆ|ನಂತರ|ಆಮೇಲೆ)?\s*(?:ಕೊಡುತ್ತಾರೆ|ಕೊಡ್ತಾರೆ|ಕೊಡುತ್ತಾನೆ|ಕೊಡ್ತಾನೆ|ಕೊಡುತ್ತಾಳೆ|ಕೊಡ್ತಾಳೆ))?)/gi,
      ' . '
    )
    .replace(
      /(?:\d+(?:\.\d+)?\s*(?:₹|rs\.?|rupees)\s*(?:is\s+|are\s+)?(?:remaining|left|balance|pending)(?:\s+(?:which|that)\s+(?:he|she|they)\s+(?:will|is\s+going\s+to)\s+(?:pay|give)(?:\s+(?:tomorrow|later|soon))?)?)/gi,
      ' . '
    )
    .replace(
      /(?:\d+(?:\.\d+)?\s*(?:rs\.?|rupaye)?\s*(?:urlet|urlele|rahilet|rahilele|baki\s+ahet?)(?:\s*(?:je\s+)?(?:ti|to)?\s*(?:udya|nantar)?\s*(?:denar|deil))?)/gi,
      ' . '
    )
    .replace(
      /(?:\d+(?:\.\d+)?\s*(?:rs\.?|rupayi)?\s*(?:ulidide|baki\s+ide)(?:\s*(?:nale|nantara)?\s*(?:kodtare|kodtane))?)/gi,
      ' . '
    );

  // Strip credit / khata instructions across English, Kannada, Marathi, Kanglish, and Minglish
  out = out
    .replace(
      /(?:and\s+)?(?:please\s+)?(?:add|put|record|credit)\s+(?:the\s+)?(?:remaining|rest|balance|whatever(?:\s+is|'s)?\s+left|what(?:\s+is|'s)?\s+left|leftover|unpaid|pending)(?:\s+amount)?\s+(?:to|in|into|on)\s+(?:his|her|their|[a-z]+'s)?\s*(?:khata|account|credit|ledger)/gi,
      ' . '
    )
    .replace(
      /(?:add|put)\s+(?:it|this|that)\s+(?:to|in|into|on)\s+(?:his|her|their|[a-z]+'s)?\s*(?:khata|account|credit|ledger)/gi,
      ' . '
    )
    .replace(/\b(?:on\s*credit|udhari|udari|udhar)\b/gi, ' . ')
    .replace(
      /(?:remaining(?:\s+amount)?\s+(?:khatige|khatege|khata(?:\s*-?ge)?)\s*(?:haki|hakri|serisi|add\s*madi)?|(?:khatige|khatege)\s*(?:haki|hakri|serisi))/gi,
      ' . '
    )
    .replace(
      /(?:(?:urlele|rahilele|baki)(?:\s+(?:paise|rakam|amount))?\s*(?:tyachya|tichya)?\s*(?:khatyat|khatyavar|khata)\s*(?:taka|liha|kara|add\s*kara)?|(?:khatyat|khatyavar)\s*(?:taka|liha|kara))/gi,
      ' . '
    )
    .replace(
      /(?:ಉಳಿದ\s*(?:ಹಣ|ಮೊತ್ತ)(?:ವನ್ನು)?\s*(?:ಖಾತೆಗೆ|ಖಾತಾಕ್ಕೆ)\s*(?:ಹಾಕಿ|ಸೇರಿಸಿ)|ಖಾತೆಗೆ\s*(?:ಹಾಕಿ|ಸೇರಿಸಿ)|ಉದರಿ|ಬಾಕಿ\s*ಇಡಿ)/g,
      ' . '
    )
    .replace(
      /(?:(?:उरलेले|राहिलेले|बाकी)(?:\s*(?:पैसे|रक्कम))?\s*(?:त्याच्या|तिच्या)?\s*(?:खात्यावर|खात्यात)\s*(?:टाका|लिहा|जोडा|करा)|(?:खात्यावर|खात्यात)\s*(?:टाका|लिहा|जोडा)|उधारी|उधार|बाकी\s*ठेवा)/g,
      ' . '
    );

  // Strip trailing or embedded balance questions across all languages
  out = out
    .replace(
      /(?:and\s+)?(?:please\s+)?(?:tell\s+me|let\s+me\s+know|what\s+is|check|show)\s+(?:how\s+much\s+(?:does\s+|do\s+)?(?:he|she|they|[a-z]+)\s+(?:still\s+)?(?:owes?|is\s+remaining)|what\s+(?:is|'s)\s+remaining|(?:his|her|their)?\s*(?:total\s+|current\s+|new\s+|updated\s+)?(?:outstanding\s+)?(?:balance|khata|dues?|remaining))\??/gi,
      ' . '
    )
    .replace(
      /(?:how\s+much\s+(?:(?:does\s+|do\s+)?(?:he|she|they|[a-z]+)\s+(?:still\s+)?owes?|is\s+remaining)\??)/gi,
      ' . '
    )
    .replace(
      /(?:total\s+|current\s+)?(?:outstanding\s+)?balance\s+(?:eshtu|yen|yenu)\s*(?:ide|aagide)?\s*(?:helu|heli)?\??/gi,
      ' . '
    )
    .replace(
      /(?:(?:ani|and)\s+)?(?:kiti|kitna)\s*(?:baki|baaki)\s*(?:aahe|ahe|hai)?\s*(?:sanga|sang|batao)?\??/gi,
      ' . '
    )
    .replace(
      /(?:(?:ಒಟ್ಟು|ಪ್ರಸ್ತುತ|ಇನ್ನೂ)?\s*(?:ಎಷ್ಟು\s*ಬಾಕಿ|ಬಾಕಿ\s*ಎಷ್ಟು)\s*(?:ಇದೆ|ಆಗಿದೆ)?\s*(?:ಹೇಳು|ಹೇಳಿ)?\??)/g,
      ' . '
    )
    .replace(
      /(?:(?:आणि\s+)?(?:एकूण|आता|अजून)?\s*(?:किती\s*बाकी|बाकी\s*किती|किती\s*राहिले)\s*(?:आहे|आहेत)?\s*(?:सांगा|सांग)?\??)/g,
      ' . '
    );

  return out;
}

function splitIntoItemSegments(itemsText: string): string[] {
  const modifierAttached = itemsText.replace(
    /,\s*(?=(?:each|apiece|costing|priced|worth|at\s*(?:₹|rs\.?|rupees|\d)|@|per\b|in\s+total\b|total(?:\s+bill|\s+amount)?\b|ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|प्रत्येकी|प्रति|दर|(?:₹|rs\.?)\s*\d|\d+(?:\.\d+)?\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai|ರೂಪಾಯಿಯ|ರೂಪಾಯಿ|ರೂ\.?|रुपयांचे|रुपये|रु\.?)?\s*(?:each|apiece|per\b|in\s+total|total|worth|ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|प्रत्येकी|प्रति)?\s*(?:$|[.,;]|and\b|आणि(?![\u0900-\u097F]))))/gi,
    ' '
  );

  // Insert delimiter after Kannada/Marathi SOV purchase verbs when multiple items are chained
  const verbSplit = modifierAttached.replace(
    /(ತೆಗೆದುಕೊಂಡಿದ್ದಾನೆ|ತೆಗೆದುಕೊಂಡಿದ್ದಾಳೆ|ತೆಗೆದುಕೊಂಡಿದ್ದಾರೆ|ತೆಗೆದುಕೊಂಡಳು|ತಗೊಂಡಿದ್ದಾನೆ|ತಗೊಂಡಿದ್ದಾಳೆ|ತಗೊಂಡಿದ್ದಾರೆ|ಖರೀದಿಸಿದ್ದಾರೆ|ಖರೀದಿಸಿದ್ದಾನೆ|घेतलंय|घेतलाय|घेतलीय|घेतलय|घेतलेत|घेतलं|घेतले|घेतला|घेतली|togdana|togondana|togondidane|togondiddane|togondidare|ghetlay|ghetle|ghetla|ghetli)\s+(?=[^\s,;.|])/gi,
    '$1 | '
  );

  const rawSegments = verbSplit
    .split(
      /\s*(?:(?<!\d)\.(?!\d)|,|;|\||\band\b|&|\bplus\b|\balso\b|(?<![\u0C80-\u0CFF])(?:ಮತ್ತು|ಹಾಗೂ|ಮತ್ತೆ|ಜೊತೆಗೆ)(?![\u0C80-\u0CFF])|(?<![\u0900-\u097F])(?:आणि|व)(?![\u0900-\u097F])|\bani\b)\s*/gi
    )
    .map((s) => s.replace(/[.?!]+$/g, '').trim())
    .filter((s) => s.length > 0);

  return rawSegments.filter((seg) => {
    const withoutVerbsAndAux = seg
      .replace(SALE_VERBS_RE, ' ')
      .replace(
        /\b(?:he|she|they|it|has|have|had|is|was|did|already|just|still|only|also|tyane|tine|tyanni|to|ti|te)\b|(?<![\u0900-\u097F])(?:त्याने|तिने|त्यांनी|त्याचं|तिचं|ती|तो|ते|हे|ही|हा)(?![\u0900-\u097F])|(?<![\u0C80-\u0CFF])(?:ಅವನು|ಅವಳು|ಅವರು|ಅದು|ಇದು)(?![\u0C80-\u0CFF])/gi,
        ' '
      )
      .trim();
    return withoutVerbsAndAux.length >= 2;
  });
}

function parseItemSegment(segment: string, products: Product[]): ParsedLineItem | null {
  let working = segment.replace(SALE_VERBS_RE, ' ').replace(/\s+/g, ' ').trim();
  if (!working) return null;

  const perUnitRe =
    /(?:each|apiece|per\s*(?:kg|kilo|g|gm|l|ltr|litre|liter|ml|pkt|packet|pack|piece|pcs|bottle|box|bag|dozen|unit)?|@\s*|\/(?:kg|g|l|ltr|litre|pkt|packet|pack|pc|pcs|bottle|box|unit)|ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ(?:\s+\S+)?|ಅಂತೆ|ondakke|प्रत्येकी|प्रति(?:\s+\S+)?|दर(?:\s+\S+)?|एकाला|prati|pratyeki|ekala)/i;
  const hasPerUnitMarker = perUnitRe.test(working);
  const hasExplicitTotalMarker =
    /\b(?:worth|in\s+total|total\s+bill|total\s+amount|total|totalling|totaling|altogether|ekun|milun)\b|ಒಟ್ಟು|एकूण|एकून|मिळून/i.test(
      working
    );
  const hasTotalAmountMarker =
    /\b(?:in\s+total|total\s+bill|total\s+amount|total|totalling|totaling|altogether|ekun|milun)\b|ಒಟ್ಟು|एकूण|एकून|मिळून/i.test(
      working
    );
  const hasGenitiveRupeeMarker =
    /\d+(?:\.\d+)?\s*(?:ರೂಪಾಯಿಯ|ರೂಪಾಯಿಗಳ|रुपयांचे|रुपयांचं|रुपयांची|रुपयांचा|रुपयाचे|रुपयाचं|(?:चं|चा|ची|चे)(?![\u0900-\u097F]))/i.test(
      working
    );

  // Step 1: Extract explicit price phrase first (recording position before removing)
  let priceNum: number | null = null;
  let priceSpan = '';
  let priceIndex = -1;

  const pricePatterns: RegExp[] = [
    /\bworth\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai)?\s*(\d+(?:\.\d+)?)(?:\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai))?(?:\s*(?:in\s+total|total|only))?/i,
    /(?:(?:each|apiece)\s+)?(?:costing|priced\s+at)\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai)?\s*(\d+(?:\.\d+)?)(?:\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai|each|apiece|per\s*\w+)?)?/i,
    /(?:total\s+(?:bill|amount)\s*(?:is|of)?\s*)(?:₹|rs\.?|rupees|rupayi|rupaye|rupai)?\s*(\d+(?:\.\d+)?)(?:\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai))?/i,
    /(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai|ರೂಪಾಯಿಯ|ರೂಪಾಯಿಗಳ|ರೂಪಾಯಿಗೆ|ರೂಪಾಯಿ|ರೂ\.?|ರುಪಾಯಿ|रुपयांचे|रुपयांचं|रुपयांची|रुपयांचा|रुपयाचे|रुपयाचं|रुपयाला|रुपये|रुपया|रु\.?|(?:चं|चा|ची|चे)(?![\u0900-\u097F]))(?:\s*(?:worth|in\s+total|total|each|apiece|per\s*(?:kg|kilo|pkt|packet|pack|piece|pcs|bottle|box|l|ltr|unit)|prati|pratyeki|प्रत्येकी|प्रति))?/i,
    /(?:at|@|ತಲಾ|ಒಂದಕ್ಕೆ|ondakke|ಪ್ರತಿ(?:\s+\S+)?|प्रत्येकी|प्रति(?:\s+\S+)?|दर(?:\s+\S+)?|prati|pratyeki)\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai)?\s*(\d+(?:\.\d+)?)(?:\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai|ರೂಪಾಯಿಯ|ರೂಪಾಯಿ|ರೂ\.?|रुपयांचे|रुपये|रु\.?|each|apiece|per\s*\w+)?)?/i,
    /(?:for|of)?\s*(?:₹|rs\.?|rupees|rupayi|rupaye|rupai)\s*(\d+(?:\.\d+)?)(?:\s*(?:worth|in\s+total|total|each|apiece|per\s*\w+)?)?/i,
    /(\d+(?:\.\d+)?)\s*(?:each|apiece|per\s*(?:kg|kilo|pkt|packet|pack|piece|pcs|bottle|box|l|ltr|unit))/i,
  ];

  for (const pat of pricePatterns) {
    const m = working.match(pat);
    if (m) {
      const rawVal = m[1] ?? m[2];
      const parsedVal = parseFloat(rawVal);
      if (Number.isFinite(parsedVal) && parsedVal > 0) {
        priceNum = parsedVal;
        priceSpan = m[0];
        priceIndex = m.index ?? -1;
        break;
      }
    }
  }

  const originalBeforePriceStrip = working;
  if (priceSpan) {
    working = working.replace(priceSpan, ' ').replace(/\s+/g, ' ').trim();
  }

  // Step 2: Extract quantity + unit from remaining segment
  let quantity: number | null = null;
  let unit: string | null = null;
  let qtyIndexInOrig = -1;

  // 2a: Direct number + unit ("2 kg", "3 packs", "2 pkt", "2 ಕೆಜಿ", "2 ಪ್ಯಾಕೆಟ್")
  const directQtyRe = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT_PATTERN}(?![a-zA-Z])`, 'i');
  const directQtyMatch = working.match(directQtyRe);
  if (directQtyMatch) {
    quantity = parseFloat(directQtyMatch[1]);
    unit = normalizeUnit(directQtyMatch[2]);
    qtyIndexInOrig = originalBeforePriceStrip.indexOf(directQtyMatch[0]);
    working = working.replace(directQtyMatch[0], ' ').replace(/\s+/g, ' ').trim();
  } else {
    // 2b: Number separated from trailing container/unit by 1-2 product words ("2 oil packets", "3 तेलाचे पॅकेट")
    const separatedQtyRe = new RegExp(
      `(\\d+(?:\\.\\d+)?)\\s+(?:of\\s+)?(?:[a-zA-Z\\u0C80-\\u0CFF\\u0900-\\u097F\\u200C\\u200D]+\\s+){1,2}(${UNIT_PATTERN.slice(1, -1)})(?![a-zA-Z])`,
      'i'
    );
    const sepMatch = working.match(separatedQtyRe);
    if (sepMatch) {
      quantity = parseFloat(sepMatch[1]);
      unit = normalizeUnit(sepMatch[2]);
      qtyIndexInOrig = originalBeforePriceStrip.indexOf(sepMatch[0]);
      working = working
        .replace(new RegExp(`${sepMatch[1]}\\s*(?:of\\s+)?`, 'i'), ' ')
        .replace(new RegExp(`${sepMatch[2]}(?![a-zA-Z])`, 'i'), ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  // Step 3: Remaining standalone number
  const remainingNumMatch = working.match(/(\d+(?:\.\d+)?)/);
  if (remainingNumMatch) {
    const val = parseFloat(remainingNumMatch[1]);
    const idx = remainingNumMatch.index ?? 0;
    const beforeNum = working.slice(0, idx).replace(/^(?:of|worth|for|at)\s+/i, '').trim();
    const afterNum = working.slice(idx + remainingNumMatch[0].length).trim();

    if (priceNum === null && beforeNum.length >= 2 && /[a-zA-Z\u0C80-\u0CFF\u0900-\u097F]/.test(beforeNum)) {
      priceNum = val;
      priceIndex = originalBeforePriceStrip.indexOf(remainingNumMatch[0]);
      working = working.replace(remainingNumMatch[0], ' ').replace(/\s+/g, ' ').trim();
    } else if (quantity === null && afterNum.length >= 2 && /[a-zA-Z\u0C80-\u0CFF\u0900-\u097F]/.test(afterNum)) {
      quantity = val;
      unit = unit || 'pcs';
      qtyIndexInOrig = originalBeforePriceStrip.indexOf(remainingNumMatch[0]);
      working = working.replace(remainingNumMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // Strip leftover "per <unit>" / "at per <unit>" fragments so they don't leak into dynamic product names
  working = working
    .replace(new RegExp(`(?:at\\s+)?(?:per|each|apiece)\\s*${UNIT_PATTERN}?`, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Step 4: Extract product name dynamically (never turn question/command leftovers into products)
  const productName = extractDynamicProductName(working, products);
  if (!productName) return null;

  // Step 5: Assign unitPrice vs totalPrice vs ambiguous cleanly
  if (priceNum !== null) {
    if (hasPerUnitMarker && hasTotalAmountMarker) {
      return {
        productName,
        quantity,
        unit,
        unitPrice: null,
        totalPrice: null,
        ambiguousPrice: priceNum,
        priceType: 'ambiguous',
      };
    }

    const pairPriceMeansPerUnit =
      quantity !== null &&
      quantity > 1 &&
      unit === 'pair' &&
      /\bworth\b/i.test(originalBeforePriceStrip) &&
      !hasTotalAmountMarker;

    if (hasPerUnitMarker || pairPriceMeansPerUnit) {
      return {
        productName,
        quantity,
        unit,
        unitPrice: priceNum,
        totalPrice: null,
        priceType: 'per_unit',
      };
    }

    const priceBeforeQty = priceIndex >= 0 && qtyIndexInOrig >= 0 && priceIndex < qtyIndexInOrig;
    const isClearTotal =
      hasExplicitTotalMarker ||
      hasGenitiveRupeeMarker ||
      !quantity ||
      quantity <= 1 ||
      priceBeforeQty;

    if (isClearTotal) {
      return {
        productName,
        quantity,
        unit,
        unitPrice: null,
        totalPrice: priceNum,
        priceType: 'total',
      };
    }

    // Multiple units (> 1) with trailing price and no explicit "each/per" OR "total/worth" -> ask instead of guessing!
    return {
      productName,
      quantity,
      unit,
      unitPrice: null,
      totalPrice: null,
      ambiguousPrice: priceNum,
      priceType: 'ambiguous',
    };
  }

  return {
    productName,
    quantity,
    unit,
    unitPrice: null,
    totalPrice: null,
    priceType: 'unspecified',
  };
}

function detectExpenseCategory(text: string): ExpenseCategory {
  const lower = text.toLowerCase();
  if (/rent|ಬಾಡಿಗೆ|baadige|भाडे|bhade/.test(lower)) return 'Rent';
  if (/electric|electricity|power|bill|current|bescom|ಕರೆಂಟ್|ವಿದ್ಯುತ್|वीज|लाईट|vij/.test(lower))
    return 'Electricity';
  if (/transport|auto|tempo|diesel|petrol|delivery|freight|ಸಾರಿಗೆ|ಆಟೋ|ಟೆಂಪೋ|प्रवास|भाडं/.test(lower))
    return 'Transport';
  if (/staff|salary|wages|helper|worker|ಸಂಬಳ|पगार|pagar/.test(lower)) return 'Staff';
  if (/bag|bags|supplies|pack|stationery|cleaning|ಸಾಮಗ್ರಿ|साहित्य/.test(lower)) return 'Supplies';
  return 'Other';
}

function extractExpectedPaymentNote(text: string): string | null {
  if (/\b(?:उद्या|udya|udyaa)\b|(?<![\u0900-\u097F])उद्या(?![\u0900-\u097F])/i.test(text)) {
    return 'उद्या (Tomorrow)';
  }
  if (/\b(?:ನಾಳೆ|nale)\b|(?<![\u0C80-\u0CFF])ನಾಳೆ(?![\u0C80-\u0CFF])/i.test(text)) {
    return 'ನಾಳೆ (Tomorrow)';
  }
  if (/\btomorrow\b/i.test(text)) return 'Tomorrow';
  if (/(?<![\u0900-\u097F])परवा(?![\u0900-\u097F])|\bparva\b/i.test(text)) {
    return 'परवा (Day after tomorrow)';
  }
  if (/\bday\s+after\s+tomorrow\b/i.test(text)) return 'Day after tomorrow';
  if (/\bnext\s+week\b|पुढच्या\s+आठवड्यात|ಮುಂದಿನ\s+ವಾರ/i.test(text)) return 'Next week';
  return null;
}

function detectAccountCreationRequest(text: string): boolean {
  return (
    /(?:create|open|start|make|add)\s+(?:(?:an?|one|\d+)\s+)?(?:one|\d+)?\s*(?:new\s+)?(?:customer\s+)?(?:account|khata|ledger)\b/i.test(text) ||
    /(?:ಹೊಸ\s+)?account\s+(?:open|create|start)\b/i.test(text) ||
    /(?:(?:\d+|एक|नवीन|नवा)\s*)?(?:अकाउंट|खाते|खातं)\s*(?:ओपन|उघड|उघडा|तयार|सुरू)\s*(?:कर|करा)?/i.test(text) ||
    /(?:(?:\d+|ಒಂದು|ಹೊಸ)\s*)?(?:ಅಕೌಂಟ್|ಖಾತೆ|ಖಾತಾ)\s*(?:ಓಪನ್|ತೆರೆಯಿರಿ|ತೆರೆ|ಮಾಡಿ)/i.test(text) ||
    /(?:navin|hosa|new)\s+(?:account|khata)\s+(?:open|mad|kar|banav)/i.test(text)
  );
}

function hasCustomerPronoun(text: string): boolean {
  return (
    /\b(?:he|she|her|his|him|they|their|tyane|tine|tyanni|avaru|avanu|avalu)\b/i.test(text) ||
    /(?<![\u0900-\u097F])(?:तो|ती|त्याने|तिने|त्यांनी|त्याला|तिला|त्याच्या|तिच्या)(?![\u0900-\u097F])/i.test(text) ||
    /(?<![\u0C80-\u0CFF])(?:ಅವನು|ಅವಳು|ಅವರು|ಅವರಿಗೆ|ಅವರ)(?![\u0C80-\u0CFF])/i.test(text)
  );
}

function buildConversationalFallbackReply(rawText: string, lang: LangMode): string {
  const lower = rawText.toLowerCase().trim();

  if (/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|namaste|namaskar|namaskara|नमस्कार|हॅलो|ಹಲೋ|ನಮಸ್ಕಾರ)[!.,\s]*$/i.test(lower) || /^(?:hi|hello|hey|namaskar|namaskara|नमस्कार|ನಮಸ್ಕಾರ)\b/i.test(lower)) {
    return lang === 'mr'
      ? 'नमस्कार! मी तुमचा HisabFlow व्यवसाय सहाय्यक आहे. आपण ग्राहकांचे खाते उघडू शकतो, विक्री किंवा पेमेंट नोंदवू शकतो, किंवा आजचा हिशोब पाहू शकतो. आज कशी मदत करू?'
      : lang === 'kn'
      ? 'ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ HisabFlow ವ್ಯಾಪಾರ ಸಹಾಯಕ. ಹೊಸ ಗ್ರಾಹಕರ ಖಾತೆ ತೆರೆಯಲು, ಮಾರಾಟ ಅಥವಾ ಪಾವತಿ ದಾಖಲಿಸಲು, ಅಥವಾ ಇಂದಿನ ಹಿಸಾಬ್ ನೋಡಲು ಹೇಳಿ. ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?'
      : lang === 'kanglish'
      ? 'Namaskara! Naanu nimma HisabFlow shop assistant. Sales, khata payment, new account athava balance check madoke heli — hege help madli?'
      : lang === 'minglish'
      ? 'Namaskar! Mi tumcha HisabFlow shop assistant ahe. Sales, payment, navin account kinva baki check karayla sanga — kashi madat karu?'
      : "Hello! I'm your HisabFlow assistant. I can create customer accounts, record multi-item sales or khata payments, track expenses, and answer shop questions in English, Marathi, or Kannada. How can I help you today?";
  }

  if (/(?:how\s+are\s+you|kaise\s+ho|कसे\s+आहात|कसा\s+आहेस|ಹೇಗಿದ್ದೀರಿ|hegiddiri|kase\s+aahat)/i.test(lower)) {
    return lang === 'mr'
      ? 'मी अगदी मजेत आहे, धन्यवाद! तुमच्या दुकानाचा हिशोब ठेवायला मी तयार आहे. काय मदत करू?'
      : lang === 'kn'
      ? 'ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ, ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಅಂಗಡಿಯ ಹಿಸಾಬ್ ನೋಡಿಕೊಳ್ಳಲು ಸಿದ್ಧನಿದ್ದೇನೆ. ಏನು ಸಹಾಯ ಬೇಕು?'
      : "I'm doing great, thank you! Ready to help with your shop's accounts, sales, or khata whenever you are.";
  }

  if (/(?:who\s+are\s+you|what\s+can\s+you\s+do|help|तुम्ही\s+कोण|काय\s+करू\s+शकता|मदत|ನೀವು\s+ಯಾರು|ಏನು\s+ಮಾಡಬಹುದು)/i.test(lower)) {
    return lang === 'mr'
      ? 'मी HisabFlow सहाय्यक आहे. मी मराठी, कन्नड आणि इंग्रजीमधून ग्राहकांचे खाते उघडतो, विक्री आणि उधारी नोंदवतो, आणि पेमेंट्सची खात्री करून अचूक हिशोब ठेवतो.'
      : lang === 'kn'
      ? 'ನಾನು HisabFlow ಸಹಾಯಕ. ಕನ್ನಡ, ಮರಾಠಿ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಗ್ರಾಹಕರ ಖಾತೆ, ಮಾರಾಟ, ಪಾವತಿ, ಖರ್ಚು ಮತ್ತು ಬಾಕಿ ಹಿಸಾಬ್ ಅನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ನಿರ್ವಹಿಸುತ್ತೇನೆ.'
      : "I'm HisabFlow, your shopkeeping assistant. Just speak or type naturally in English, Marathi, or Kannada to open customer accounts, record sales or payments, check balances, or ask general questions.";
  }

  if (/(?:thank\s*you|thanks|धन्यवाद|आभार|ಧನ್ಯವಾದ|thx)/i.test(lower)) {
    return lang === 'mr'
      ? 'स्वागत आहे! आणखी काही मदत हवी असल्यास सांगा.'
      : lang === 'kn'
      ? 'ಧನ್ಯವಾದಗಳು! ಮತ್ತೇನಾದರೂ ಸಹಾಯ ಬೇಕಿದ್ದರೆ ಕೇಳಿ.'
      : "You're welcome! Let me know whenever you need help with your shop or khata.";
  }

  if (/(?:what\s+is\s+khata|khata\s+mean|उधारी|खाते\s+म्हणजे|ಖಾತೆ\s+ಅಂದರೆ)/i.test(lower)) {
    return lang === 'mr'
      ? 'खाते (उधारी) म्हणजे ग्राहकाचे बाकी राहिलेले पैसे नोंदवणे. ग्राहक नंतर पैसे देतो तेव्हा ते खात्यातून वजा होतात. तुम्हाला कोणाचे खाते उघडायचे किंवा तपासायचे आहे का?'
      : lang === 'kn'
      ? 'ಖಾತಾ ಎಂದರೆ ಗ್ರಾಹಕರು ನಂತರ ಕೊಡಬೇಕಾದ ಬಾಕಿ ಹಣದ ಲೆಕ್ಕ. ಅವರು ಹಣ ಪಾವತಿಸಿದಾಗ ಬಾಕಿ ಕಡಿಮೆಯಾಗುತ್ತದೆ. ಯಾರಾದರೂ ಗ್ರಾಹಕರ ಖಾತೆ ನೋಡಬೇಕೇ?'
      : 'Khata is a customer credit ledger that tracks unpaid balances when customers pay later and reduces their balance when they settle dues. Would you like to check or open a customer account?';
  }

  return lang === 'mr'
    ? 'मी ऐकत आहे! आपण सामान्य गप्पा मारू शकता, किंवा मला ग्राहकाचे खाते उघडायला, विक्री/पेमेंट नोंदवायला, किंवा आजचा हिशोब सांगायला सांगू शकता.'
    : lang === 'kn'
    ? 'ನಾನು ಕೇಳುತ್ತಿದ್ದೇನೆ! ನೀವು ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆ ಕೇಳಬಹುದು, ಅಥವಾ ಗ್ರಾಹಕರ ಖಾತೆ ತೆರೆಯಲು, ಮಾರಾಟ/ಪಾವತಿ ದಾಖಲಿಸಲು ಅಥವಾ ಬಾಕಿ ಕೇಳಲು ಹೇಳಬಹುದು.'
    : "I'm here to help! Feel free to chat or ask me anything, or tell me if you'd like to open a customer account, record a sale/payment, or check balances.";
}

function isExpenseLikeForAccount(text: string): boolean { return /\b(expense|spent|rent|electricity|transport|salary|kharch|kharchu)\b|खर्च|ಖರ್ಚು/i.test(text); }

export function parseUtteranceLocally(
  rawText: string,
  customers: Customer[],
  products: Product[],
  pendingDraft?: TransactionDraft | null,
  preferredLang?: LangMode,
  _conversationHistory?: ConversationTurn[],
  activeCustomerName?: string | null
): ParsedUtterance {
  const text = normalizeKannadaNumbers(rawText.trim());
  const lower = text.toLowerCase();
  const language = detectUtteranceLanguage(rawText, pendingDraft?.language || preferredLang);
  if (pendingDraft?.kind === 'customer' && pendingDraft.stage === 'needs_customer_name') {
    const candidate = rawText.trim().replace(/[.!?]+$/, '');
    if (candidate.length >= 2 && candidate.length <= 40 && !/^(?:cancel|no|skip)$/i.test(candidate)) return { intent: 'provide_followup', language, customerName: candidate };
  }
  if (pendingDraft?.createAccountRequested && pendingDraft.stage === 'needs_phone_number') {
    const digits = rawText.replace(/\D/g, '');
    if (/^(?:skip|none|no|no number|i do not have (?:one|a number)|don't have (?:one|a number)|not available|ನಂಬರ್ ಇಲ್ಲ|ಬೇಡ|ಇಲ್ಲ|नको|नाही|नंबर नाही)$/i.test(rawText.trim())) return { intent: 'provide_followup', language, phoneNumber: '' };
    if (digits.length >= 10) return { intent: 'provide_followup', language, phoneNumber: digits.slice(-10) };
    return { intent: 'unclear', language, chatReply: 'I still need a valid 10-digit mobile number. Please say all 10 digits, or say skip.' };
  }

  if (!text || text.length < 2 || /^[\s.,?!।]+$/.test(text)) {
    return { intent: 'unclear', language, reason: 'Empty or too short' };
  }

  // ========================
  // STAGE 1: CONVERSATIONAL & INTENT UNDERSTANDING
  // ========================

  // 1. Standalone / Natural Confirmation & Cancellation when a draft is pending
  if (pendingDraft) {
    const hasCorrectionHint =
      /(?:\b(?:change|update|make|instead|actually|wrong|paid|pay|but|nahi|badal)\b|ಬದಲಾಯಿಸಿ|ತಪ್ಪು|ಅಲ್ಲ|ಬೇರೆ|नाही|बदल|बदला|चुकीचे)/i.test(
        lower
      );
    const isDirectConfirm =
      /^(?:yes|yeah|yep|ok|okay|confirm|save|save it|do it|sure|correct|right|go ahead|ಹೌದು|ಸರಿ|ಸೇವ್|ಸೇವ್ ಮಾಡಿ|ಸೇರಿಸಿ|ಹಾಕಿ|ಓಕೆ|हो|होय|चालेल|जतन करा|सेव्ह करा|टाका|लिहा|houdu|howdu|sari|add madi|save madi|hoy|chalel|save kara|taka)[,.!\s]*$/i.test(
        lower
      );
    const isExpandedConfirm =
      !hasCorrectionHint &&
      pendingDraft.stage === 'ready_to_confirm' &&
      /^(?:yes|yeah|yep|ok|okay|sure|confirm|ಹೌದು|ಸರಿ|ಓಕೆ|हो|होय|चालेल|houdu|howdu|sari|hoy)(?:[,\s]+(?:please|save(?:\s+it)?|confirm(?:\s+it)?|go ahead|add(?:\s+it)?(?:\s+to\s+(?:his|her|their|(?:[a-z]+(?:\s+[a-z]+)*)(?:'s|’s)?)?\s*khata)?|add\s+(?:₹|rs\.?)?\s*\d+(?:\.\d+)?\s*(?:to\s+(?:his|her|their|(?:[a-z]+(?:\s+[a-z]+)*)(?:'s|’s)?)?\s*khata)?|ಖಾತೆಗೆ\s*(?:ಸೇರಿಸಿ|ಹಾಕಿ)|ಸೇವ್\s*ಮಾಡಿ|ಸೇರಿಸಿ|ಹಾಕಿ|खात्यावर\s*(?:टाका|लिहा)|सेव्ह\s*करा|khatige\s*haki|khatyat\s*taka|add\s*madi|save\s*madi|save\s*kara))?[,.!\s]*$/i.test(
        lower
      );

    if (isDirectConfirm || isExpandedConfirm) {
      return { intent: 'confirm_pending', language };
    }
    if (
      /^(?:no|nope|cancel|cancel it|stop|abort|discard|don't save|dont save|ಬೇಡ|ರದ್ದು|ರದ್ದು ಮಾಡಿ|ಕ್ಯಾನ್ಸಲ್|नको|रद्द|रद्द करा|थांबवा|beda|cancel madi|nako|radd kara)[,.!\s]*$/i.test(
        lower
      )
    ) {
      return { intent: 'cancel_pending', language };
    }
  }

  // 2. Queries on saved business data (daily/weekly/monthly sales & profit, total credit)
  const hasSalesOrProfitQueryCue =
    /(?:\b(?:sales?|revenue|profit|margin|earnings|income|vikri|nafa|kamai|hisab)\b|ಮಾರಾಟ|ಸೇಲ್ಸ್?|ಲಾಭ|ಗಳಿಕೆ|ವ್ಯಾಪಾರ|विक्री|नफा|लाभ|कमाई|सेल|हिशोब)/i.test(
      lower
    );
  const isPurchaseActionForQueryGuard =
    /(brought|brings|bring|bought|purchased|taken|takes|took|got|togdana|togond|thogond|thagondu|tagond|tegedukond|ghetlay|ghetliy|ghetley|ghetlet|ghetle|ghetla|ghetli|ಕೊಂಡ|ತಗೊಂಡ|ತೆಗೆದುಕೊಂಡ|ಖರೀದಿಸ|घेतलंय|घेतलाय|घेतलीय|घेतलय|घेतलेत|घेतलं|घेतले|घेतला|घेतली|खरेदी)/i.test(
      lower
    );
  if (
    /(today'?s?\s+sales?|today\s+sale|ivattina\s+sale|aajchi\s+vikri|aaj\s+ka\s+hisab|ಇವತ್ತಿನ\s*(?:ಸೇಲ್|ಸೇಲ್ಸ್|ಮಾರಾಟ|ವ್ಯಾಪಾರ)|ಇಂದಿನ\s*(?:ಸೇಲ್|ಸೇಲ್ಸ್|ಮಾರಾಟ|ವ್ಯಾಪಾರ)|आजची\s*(?:विक्री|सेल)|आजचा\s*(?:हिशोब|सेल))/i.test(
      lower
    ) ||
    (hasSalesOrProfitQueryCue &&
      !isPurchaseActionForQueryGuard &&
      !/(expense|rent|electricity|transport|salary|record\s+)/i.test(lower) &&
      (/(?:what|how\s+much|show|tell|check|total|this\s+week|week'?s?|weeks|weekly|last\s+7|this\s+month|month'?s?|monthly|today|daily|profit|margin|nafa|लाभ|नफा|ಲಾಭ|किती|काय|ಎಷ್ಟು|ಏನು|दाखवा|सांगा|ಹೇಳು|ತೋರಿಸು|या\s+आठवड|आठवड्या|ಈ\s+ವಾರ|ವಾರದ|ವಾರ|या\s+महिन|महिन्या|ಈ\s+ತಿಂಗಳ|ತಿಂಗಳ|ತಿಂಗಳು|varada|aathavd|mahin)/i.test(
        lower
      ) ||
        !matchCustomerFromText(text, customers)))
  ) {
    const reportPeriod: 'daily' | 'weekly' | 'monthly' =
      /(?:week|weekly|7\s*days|आठवड|हप्त|सप्ताह|ವಾರ|aathavd|varada)/i.test(lower)
        ? 'weekly'
        : /(?:month|monthly|30\s*days|महिन|ತಿಂಗಳ|ತಿಂಗಳು|mahin|tingala|tingalu)/i.test(lower)
        ? 'monthly'
        : 'daily';
    const includeProfit =
      /(?:\b(?:profit|margin|nafa|earnings|income|kamai)\b|लाभ|नफा|कमाई|ಲಾಭ|ಗಳಿಕೆ)/i.test(lower);
    return {
      intent: 'query_today_sales',
      language,
      reportPeriod,
      includeProfit,
    };
  }

  if (
    /(pending\s+overall|overall\s+credit|total\s+credit|total\s+pending|total\s+khata|total\s+udhari|ottu\s+(?:udhari|baaki|baki|khata)|ekun\s+(?:udhari|udhar|baki|khata)|ಒಟ್ಟು\s*(?:ಬಾಕಿ|ಉದರಿ|ಖಾತಾ)|ಎಲ್ಲಾ\s*ಗ್ರಾಹಕರ\s*ಬಾಕಿ|एकूण\s*(?:बाकी|उधारी|खाते)|सगळ्यांची\s*बाकी|सर्व\s*ग्राहकांची\s*बाकी)/i.test(
      lower
    )
  ) {
    return { intent: 'query_total_credit', language };
  }

  let matchedCustomer = matchCustomerFromText(text, customers);
  const matchedProduct = findProductMention(text, products);
  const createAccountRequested = detectAccountCreationRequest(text);
  const expectedPaymentNote = extractExpectedPaymentNote(text);
  const accountNameMatch = text.match(/(?:called|named|for)\s+([A-Za-z\u0C80-\u0CFF\u0900-\u097F][A-Za-z\u0C80-\u0CFF\u0900-\u097F'-]{1,28})/i);
  const openingBalanceMatch = text.match(/(?:save|add|put|keep|start(?:ing)?(?:\s+balance)?|opening\s+balance(?:\s+of)?)\s*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*(?:rupees?)?\s*(?:in|into|to|on)\s+(?:(?:her|his|their|the)\s+)?(?:account|khata|ledger)/i)
    || text.match(/(?:account|khata|ledger)[^.!?]{0,35}(?:₹|rs\.?\s*)([\d,]+(?:\.\d+)?)/i);
  if (createAccountRequested && !isExpenseLikeForAccount(text) && !/(?:brought|bring|bought|purchase|purchased|taken|took|sold|ghet|togond|ತಗೊಂಡ|ಖರೀದಿ|घेत|खरेदी)/i.test(text)) {
    const accountName = accountNameMatch?.[1]?.trim() || null;
    const openingBalance = openingBalanceMatch ? Number(openingBalanceMatch[1].replace(/,/g, '')) : 0;
    return { intent: 'create_customer', language, customerName: accountName, openingBalance: Number.isFinite(openingBalance) ? openingBalance : 0, createAccountRequested: true };
  }

  // Resolve third-person pronouns ("she/he/ती/तो/त्याने/तिने/अವನು/अವಳು") via active draft or conversation customer context
  if (!matchedCustomer && hasCustomerPronoun(text)) {
    matchedCustomer = pendingDraft?.customerName || activeCustomerName || null;
  }

  const isPurchaseOrPayAction =
    /(brought|brings|bring|bought|purchased|taken|takes|took|got|worth|togdana|togond|thogond|thagondu|tagond|tegedukond|kond|ghetlay|ghetliy|ghetley|ghetlet|ghetle|ghetla|ghetli|dilet|dile|dila|dili|ಕೊಂಡ|ತಗೊಂಡ|ತೆಗೆದುಕೊಂಡ|ಖರೀದಿಸ|ಕೊಟ್ಟ|ನೀಡಿದ|ಪಾವತಿಸ|घेतलंय|घेतलाय|घेतलीय|घेतलय|घेतलेत|घेतलं|घेतले|घेतला|घेतली|पे\s*केलेत|पे\s*केलंय|पे\s*केलय|पे\s*केले|पे\s*केलं|भरलेत|भरलंय|दिलंय|दिलाय|दिलेत|दिले|दिला|दिली|खरेदी|pay|paid|gave|given|madana|madidane|madidare|madida|kott)/i.test(
      lower
    );

  const wantsBalanceInfo =
    /(how much.*(?:owes?|remaining)|owe me|outstanding\s*balance|current\s*balance|balance\s*eshtu|eshtu\s*kodabeku|eshtu\s*kodbeku|baaki\s*eshtu|baki\s*eshtu|eshtu\s*baki|eshtu\s*baaki|kiti\s*baki|baki\s*kiti|kitna\s*baki|baki\s*kitna|ಬಾಕಿ\s*ಎಷ್ಟು|ಎಷ್ಟು\s*ಕೊಡಬೇಕು|ಎಷ್ಟು\s*ಬಾಕಿ|किती\s*बाकी|बाकी\s*किती|किती\s*देणे|किती\s*राहिले|कितना\s*बाकी|tell\s+me\s+(?:his|her|their)?\s*(?:outstanding\s+|remaining\s+)?(?:balance|remaining)|balance\s+helu|baki\s+helu|baki\s+sanga|ಬಾಕಿ\s*(?:ಇದೆ\s*)?ಹೇಳು|बाकी\s*(?:आहे\s*)?सांगा)/i.test(
      lower
    );

  if (matchedCustomer && wantsBalanceInfo && !isPurchaseOrPayAction) {
    return { intent: 'query_customer_balance', language, customerName: matchedCustomer };
  }

  if (
    matchedCustomer &&
    /(khata|ledger|history|account|torisu|nodu|dakhva|ತೋರಿಸು|ನೋಡು|ಖಾತಾ|ಖಾತೆ|खाते|हिशोब|दाखवा)/i.test(
      lower
    ) &&
    !isPurchaseOrPayAction &&
    !createAccountRequested &&
    !/(add|to .*khata|khatige|khatege|khatyat|khatyavar|ಸೇರಿಸ|ಹಾಕಿ|haki|टाका|लिहा|taka|सेव्ह|जतन|save)/i.test(
      lower
    )
  ) {
    return { intent: 'query_customer_khata', language, customerName: matchedCustomer };
  }

  if (
    matchedProduct &&
    /(stock|available|how much .* left|price of|rate of|ಎಷ್ಟು\s*ಇದೆ|ಬೆಲೆ\s*ಎಷ್ಟು|भाव\s*काय|किंमत\s*किती|स्टॉक\s*किती|rate eshtu|bhav kay)/i.test(
      lower
    ) &&
    !isPurchaseOrPayAction
  ) {
    return { intent: 'query_product_stock', language, productName: matchedProduct };
  }

  const hasCurrencyCue =
    /(?:₹|\brs\.?\b|\brupees?\b|\brupayi\b|\brupaye\b|\brupai\b|ರೂಪಾಯಿ|ರೂ|रुपये|रुपया|रु\.?)/i.test(
      text
    );
  const hasExpenseCue =
    /(expense|spent|rent|electricity|transport|salary|kharchu|karchu|kharch|bhade|pagar|ಖರ್ಚು|ಬಾಡಿಗೆ|ಕರೆಂಟ್|ವಿದ್ಯುತ್|ಸಂಬಳ|ಸಾರಿಗೆ|खर्च|भाडे|वीज|लाईट बिल|पगार|(?:electricity|power|water|current|phone|internet|wifi)\s+bill)/i.test(
      lower
    );
  const hasNumericCue = /\d/.test(text);
  const hasKhataCreditCue =
    /(khata|khatige|khatege|khatyat|khatyavar|credit|udhari|udari|udhar|later|add to khata|paid\s*full|full\s*paid|full\s*pay|no payment|nothing paid|didn't pay|did not pay|ಉದರಿ|ಖಾತಾ|ಖಾತೆಗೆ|ಪೂರ್ತಿ|ಎಲ್ಲಾ\s*ಹಣ|उधारी|उधार|खात्यावर|खात्यात|पूर्ण\s*दिले|सगळे\s*दिले)/i.test(
      lower
    );

  // Explicit Stage 1 General Conversation Gate:
  // If user is greeting, asking general questions, explaining something, or making unrelated non-business chatter
  // (and it's NOT a pending draft clarification answer like a bare name/number/"per pack"), respond as a chatbot without accounting extraction!
  const isDraftNameAnswer =
    Boolean(pendingDraft && pendingDraft.stage === 'needs_customer_name') &&
    text.split(/\s+/).length <= 3 &&
    !/\?|^(?:hi|hello|hey|how|what|why|who|thanks|नमस्कार|कसे|तुम्ही|ಹೇಗಿದ್ದೀರಿ)/i.test(lower);

  const hasBusinessSignal =
    Boolean(matchedProduct) ||
    isPurchaseOrPayAction ||
    hasCurrencyCue ||
    hasExpenseCue ||
    createAccountRequested ||
    wantsBalanceInfo ||
    Boolean(pendingDraft && (hasNumericCue || hasKhataCreditCue || isDraftNameAnswer || /^(?:no|nope|actually|sorry|wrong|change|update|make|instead|ಇಲ್ಲ|ಬದಲಾಯಿಸಿ|नाही|बदल)/i.test(lower)));

  if (!hasBusinessSignal) {
    return {
      intent: 'general_chat',
      language,
      chatReply: buildConversationalFallbackReply(rawText, language),
    };
  }

  // ========================
  // STAGE 2: ACCOUNTING & ENTITY SLOT EXTRACTION
  // ========================

  // Pure standalone customer creation (e.g. "Create an account for Pooja." / "पूजासाठी नवीन अकाउंट ओपन कर")
  if (
    createAccountRequested &&
    !isPurchaseOrPayAction &&
    !matchedProduct &&
    !hasCurrencyCue &&
    !hasNumericCue &&
    !hasExpenseCue
  ) {
    return {
      intent: 'create_customer',
      language,
      customerName: matchedCustomer,
      createAccountRequested: true,
    };
  }

  // 3. Follow-up & Correction handling when a draft is pending
  if (pendingDraft) {
    const qtyUnitMatch = lower.match(
      new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT_PATTERN}(?![a-zA-Z])`, 'i')
    );
    const rupeeMatch = lower.match(
      /(?:rs\.?|rupees|rupayi|rupaye|rupai|₹|ರೂಪಾಯಿಯ|ರೂಪಾಯಿ|ರೂ\.?|रुपयांचे|रुपये|रु\.?)?\s*(\d+(?:\.\d+)?)\s*(?:rs\.?|rupees|rupayi|rupaye|rupai|₹|ರೂಪಾಯಿಯ|ರೂಪಾಯಿ|ರೂ\.?|रुपये|रु\.?)?/i
    );
    const numVal = rupeeMatch ? parseFloat(rupeeMatch[1]) : null;
    const isPerUnitFollowup =
      /(?:each|apiece|per|@|ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|ondakke|प्रत्येकी|प्रति|दर|एकाला|prati|pratyeki)/i.test(
        lower
      ) && !/\b(?:worth|total|ekun)\b|ಒಟ್ಟು|एकूण/i.test(lower);
    const isCredit =
      /(khata|khatige|khatege|khatyat|khatyavar|credit|udhari|udari|udhar|later|add to khata|no payment|nothing paid|paid nothing|didn't pay|did not pay|ಉದರಿ|ಖಾತಾ|ಖಾತೆಗೆ|ಬಾಕಿ|ಆಮೇಲೆ|ನಂತರ|ಹಾಕಿ|उधारी|उधार|खात्यावर|खात्यात|बाकी|टाका|लिहा)/i.test(
        lower
      );
    const isFullPaid =
      /(paid\s*full|full\s*paid|paid\s*cash|paid\s*upi|fully\s*paid|paid\s*all|full\s*pay|ಪೂರ್ತಿ|ಎಲ್ಲಾ\s*ಹಣ|ಪೂರ್ತಿ\s*ಕೊಟ್ಟ|पूर्ण\s*दिले|सगळे\s*दिले|full pay mad)/i.test(
        lower
      );
    const isUpi = /\b(upi|gpay|phonepe|paytm|online)\b|ಯುಪಿಐ|ಫೋನ್‌ಪೇ|ಗೂಗಲ್ ಪೇ|यूपीआय|फोनपे/i.test(lower);
    const isExplicitCorrectionPrefix =
      /^(?:no|nope|actually|sorry|wrong|change|update|make|instead|ಇಲ್ಲ|ಅಲ್ಲ|ಬದಲಾಯಿಸಿ|ತಪ್ಪು|नाही|बदल|बदला|चुकीचे|illa|nahi|change madi|alla)/i.test(
        lower
      );
    const hasSaleVerb = SALE_VERBS_RE.test(text);
    SALE_VERBS_RE.lastIndex = 0;

    const isDifferentCustomerAction =
      Boolean(
        matchedCustomer &&
          pendingDraft.customerName &&
          normalizeForNameComparison(matchedCustomer) !==
            normalizeForNameComparison(pendingDraft.customerName)
      ) &&
      pendingDraft.stage !== 'needs_customer_name' &&
      pendingDraft.stage !== 'needs_customer_disambiguation' &&
      !isExplicitCorrectionPrefix;

    // Crucial: When pendingDraft is waiting for purchased items on a newly created / named customer
    // (items is empty, stage === 'needs_amount_or_quantity'), "She purchased goods worth ₹1,500"
    // is a direct follow-up for THAT customer — NOT a brand-new customerless sale!
    const isDraftAwaitingInitialItems =
      pendingDraft.kind === 'sale' &&
      pendingDraft.stage === 'needs_amount_or_quantity' &&
      (!pendingDraft.items || pendingDraft.items.length === 0) &&
      !isDifferentCustomerAction;

    const isBrandNewTransaction =
      !isExplicitCorrectionPrefix &&
      !isDraftAwaitingInitialItems &&
      (hasSaleVerb ||
        (Boolean(matchedCustomer) && Boolean(matchedProduct)) ||
        isDifferentCustomerAction);

    if (!isBrandNewTransaction) {
      if (pendingDraft.stage === 'needs_customer_disambiguation' && matchedCustomer) {
        return { intent: 'provide_followup', language, customerName: matchedCustomer };
      }

      if (pendingDraft.stage === 'needs_customer_name') {
        const cleanName = matchedCustomer || text.replace(/^(it'?s|for|customer|name\s+(?:is|it))\s+/i, '').trim();
        return { intent: 'provide_followup', language, customerName: cleanName };
      }

      if (isDraftAwaitingInitialItems) {
        const itemsText = stripNonItemClauses(stripLeadingCustomerToken(text, matchedCustomer));
        const segs = splitIntoItemSegments(itemsText);
        const extracted: ParsedLineItem[] = [];
        for (const s of segs) {
          const item = parseItemSegment(s, products);
          if (item) extracted.push(item);
        }
        if (extracted.length > 0) {
          const first = extracted[0];
          return {
            intent: 'provide_followup',
            language,
            customerName: pendingDraft.customerName,
            items: extracted,
            productName: first.productName,
            quantity: first.quantity ?? null,
            unit: first.unit ?? null,
            unitPrice: first.unitPrice ?? null,
            explicitTotal: first.totalPrice ?? null,
            expectedPaymentNote,
          };
        }
      }

      if (
        pendingDraft.stage === 'ready_to_confirm' &&
        !hasSaleVerb &&
        (isExplicitCorrectionPrefix ||
          /^(?:he|she|they|customer|ಗ್ರಾಹಕರು|ग्राहक|paid|pay|change|make|update|ಕೊಟ್ಟ|दिले)/i.test(lower) ||
          /\b(?:paid|pay madid|pay madana|kott|dile|dila|ಕೊಟ್ಟ|ಪಾವತಿ|दिले)\b/i.test(lower) ||
          (matchedProduct && numVal !== null))
      ) {
        if (
          matchedCustomer &&
          !numVal &&
          /(?:customer|ಗ್ರಾಹಕರು|ग्राहक|actually|instead|change|to\s+|ಅಲ್ಲ|ಇಲ್ಲ|illa|नाही|nahi)/i.test(
            lower
          )
        ) {
          return { intent: 'provide_followup', language, customerName: matchedCustomer };
        }
        if (matchedProduct && (numVal !== null || qtyUnitMatch)) {
          return {
            intent: 'provide_followup',
            language,
            productName: matchedProduct,
            quantity: qtyUnitMatch ? parseFloat(qtyUnitMatch[1]) : null,
            unit: qtyUnitMatch ? normalizeUnit(qtyUnitMatch[2]) : null,
            unitPrice: isPerUnitFollowup && numVal ? numVal : null,
            explicitTotal: !isPerUnitFollowup && !qtyUnitMatch && numVal ? numVal : null,
            expectedPaymentNote,
          };
        }
        if (isCredit && numVal === null) {
          return {
            intent: 'provide_followup',
            language,
            paymentStatus: 'credit',
            amountPaid: 0,
            expectedPaymentNote,
          };
        }
        if (isFullPaid && numVal === null) {
          return {
            intent: 'provide_followup',
            language,
            paymentStatus: 'paid',
            paymentMode: isUpi ? 'upi' : 'cash',
          };
        }
        if (
          numVal !== null &&
          /(paid|pay|gave|received|ಕೊಟ್ಟ|ಪಾವತಿ|दिले|दिला|kott|dile|dila|madid|madana|actually|change|make|no|ಇಲ್ಲ|illa|नाही|nahi)/i.test(
            lower
          )
        ) {
          return {
            intent: 'provide_followup',
            language,
            amountPaid: numVal,
            paymentStatus: numVal === 0 ? 'credit' : 'partial',
            paymentMode: isUpi ? 'upi' : 'cash',
            expectedPaymentNote,
          };
        }
      }

      if (pendingDraft.stage === 'needs_amount_or_quantity') {
        const activeIdx = pendingDraft.activeItemIndex ?? 0;
        const activeItem = pendingDraft.items?.[activeIdx];
        const itemNeedsPrice =
          activeItem &&
          typeof activeItem.quantity === 'number' &&
          activeItem.quantity > 0 &&
          !activeItem.unitPrice &&
          !activeItem.totalPrice;

        if (activeItem?.ambiguousPrice && activeItem.ambiguousPrice > 0) {
          const chosenVal = numVal && numVal > 0 ? numVal : activeItem.ambiguousPrice;
          if (isPerUnitFollowup) {
            return { intent: 'provide_followup', language, unitPrice: chosenVal };
          }
          if (/(?:total|all\s*\d*|altogether|bill|ಒಟ್ಟು|एकूण|एकून|ekun)/i.test(lower)) {
            return { intent: 'provide_followup', language, explicitTotal: chosenVal };
          }
        }

        if (qtyUnitMatch && !itemNeedsPrice) {
          return {
            intent: 'provide_followup',
            language,
            quantity: parseFloat(qtyUnitMatch[1]),
            unit: normalizeUnit(qtyUnitMatch[2]),
          };
        }
        if (numVal && numVal > 0) {
          if (isPerUnitFollowup) {
            return { intent: 'provide_followup', language, unitPrice: numVal };
          }
          if (
            itemNeedsPrice ||
            /(worth|rupees|rupayi|rupaye|rupai|rs|₹|ರೂಪಾಯಿ|ರೂ|रुपये|रु|amount|total|ಮೊತ್ತ|एकूण|रक्कम)/i.test(
              lower
            ) ||
            !(activeItem?.unitPrice || pendingDraft.unitPrice)
          ) {
            return { intent: 'provide_followup', language, explicitTotal: numVal };
          }
          return { intent: 'provide_followup', language, numericValue: numVal };
        }
      }

      if (pendingDraft.stage === 'needs_payment_info') {
        if (isCredit && !/\d/.test(lower)) {
          return {
            intent: 'provide_followup',
            language,
            paymentStatus: 'credit',
            amountPaid: 0,
            expectedPaymentNote,
          };
        }
        if (isFullPaid && !/\d/.test(lower)) {
          return {
            intent: 'provide_followup',
            language,
            paymentStatus: 'paid',
            paymentMode: isUpi ? 'upi' : 'cash',
          };
        }
        if (
          numVal !== null &&
          /(paid|pay|gave|received|ಕೊಟ್ಟ|ಪಾವತಿ|दिले|दिला|दिली|पे\s*(?:केलेत|केले)|kottiddane|kottiddare|kottaru|kottida|kotta|dile|dila|dili|madidane|madidare|madana|madi)/i.test(
            lower
          )
        ) {
          return {
            intent: 'provide_followup',
            language,
            amountPaid: numVal,
            paymentStatus: numVal === 0 ? 'credit' : 'partial',
            paymentMode: isUpi ? 'upi' : 'cash',
            expectedPaymentNote,
          };
        }
        if (
          numVal !== null &&
          /^\s*(?:rs\.?|₹|ರೂ\.?|रु\.?)?\s*\d+(?:\.\d+)?\s*(?:rs\.?|rupees|rupayi|rupaye|rupai|₹|ರೂಪಾಯಿ|ರೂ|रुपये|रु)?\s*$/i.test(
            lower
          )
        ) {
          return {
            intent: 'provide_followup',
            language,
            amountPaid: numVal,
            paymentStatus: numVal === 0 ? 'credit' : 'partial',
            paymentMode: isUpi ? 'upi' : 'cash',
            expectedPaymentNote,
          };
        }
      }
    }
  }

  // 4. Expense intent
  const isExpense =
    hasExpenseCue &&
    !matchedProduct &&
    !/(bought|took|purchased|sold|ತೆಗೆದುಕೊಂಡ|ತಗೊಂಡ|ಖರೀದಿಸ|togdana|togond|thogond|tagond|घेतले|घेतला|घेतली|घेतलंय|ghetle|ghetla|ghetli)/i.test(
      lower
    );

  if (isExpense) {
    const amtMatch = text.match(/(\d+(?:\.\d+)?)/);
    const expenseAmount = amtMatch ? parseFloat(amtMatch[1]) : null;
    const category = detectExpenseCategory(text);
    const cleanTitle = text
      .replace(/(?:record|add|log)\s+/i, '')
      .replace(
        /(?:expense|kharchu|karchu|kharch|ಖರ್ಚು|खर्च|rs\.?|rupees|rupayi|rupaye|₹|ರೂಪಾಯಿ|ರೂ|रुपये|रु\.?|\d+(?:\.\d+)?)/gi,
        ''
      )
      .trim();
    return {
      intent: 'expense',
      language,
      expenseCategory: category,
      expenseTitle: cleanTitle || `${category} Expense`,
      expenseAmount,
      paymentMode: /\b(upi|gpay|phonepe|paytm|online)\b|ಯುಪಿಐ|यूपीआय/i.test(lower) ? 'upi' : 'cash',
    };
  }

  // 5. Sale vs Payment Collection (Multi-item aware across 5 language modes)
  const isSaleVerb = SALE_VERBS_RE.test(text);
  SALE_VERBS_RE.lastIndex = 0;

  let amountPaid: number | null = null;
  let paymentSpan = '';

  const paidAfterMatch = text.match(
    /(?:,\s*|\s+and\s+|\.\s*|\s+)?(?:(?:he|she|they|customer|ಅವನು|ಅವರು|त्याने|तिने|त्यांनी)\s+)?(?:(?:has|have|had)\s+)?(?:(?:already|just|only)\s+)?\b(?:paid|gave|given|received|pay)\s*(?:only\s+)?(?:rs\.?|₹|rupees|rupayi|rupaye|rupai)?\s*(\d+(?:\.\d+)?)(?:\s*(?:rs\.?|rupees|rupayi|rupaye|rupai|₹))?(?:\s*(?:only|in\s+cash|cash|by\s+upi|upi))?/i
  );
  const paidBeforeMatch = text.match(
    /(?:,\s*|\.\s*|\s+)?(?:(?:he|she|they|ಅವನು|ಅವರು|त्याने|तिने|त्यांनी|tyane|tine)\s+)?(?:(?:ಒಟ್ಟು|एकूण|total|ekun)\s+)?(\d+(?:\.\d+)?)\s*(?:rs\.?|rupees|rupayi|rupaye|rupai|₹|ರೂಪಾಯಿಯ|ರೂಪಾಯಿಗಳ|ರೂಪಾಯಿ|ರೂ\.?|रुपये|रुपया|रु\.?)?\s*(?:ಹಣ|ಅನ್ನು|पैसे|रक्कम)?\s*(?:ಕೊಟ್ಟಿದ್ದಾರೆ|ಕೊಟ್ಟಿದ್ದಾನೆ|ಕೊಟ್ಟಿದ್ದಾಳೆ|ಕೊಟ್ಟಿದಾನೆ|ಕೊಟ್ಟಳು|ಕೊಟ್ಟೆ|ಕೊಟ್ಟರು|ಕೊಟ್ಟ|ನೀಡಿದ್ದಾರೆ|ನೀಡಿದ್ದಾನೆ|ಪಾವತಿಸಿದ್ದಾರೆ|ಪಾವತಿಸಿದ್ದಾನೆ|ಪಾವತಿ|पे\s*(?:केलेत|केलंय|केलय|केले|केलं|केल|केला|केली)|भरलेत|भरलंय|भरले|भरला|भरली|दिलंय|दिलाय|दिलेत|दिले|दिला|दिली|रोख दिले|नगद दिले|pay\s*(?:kelet|kelay|keley|kele|madana|madidane|madidare|madida|madi)|kottiddane|kottiddare|kottaru|kottida|kotta|dilet|dile|dila|dili|paid|gave|given)/i
  );
  const paidMixedMatch = text.match(
    /(?:₹|rs\.?\s*)([\d,]+(?:\.\d+)?)\s*(?:pay|paid|gave|given)\s*(?:(?:ಮಾಡ[\u0C80-\u0CFF]+)|(?:mad\w+))?/i
  );

  if (paidAfterMatch) {
    amountPaid = parseFloat(paidAfterMatch[1]);
    paymentSpan = paidAfterMatch[0];
  } else if (paidBeforeMatch) {
    amountPaid = parseFloat(paidBeforeMatch[1]);
    paymentSpan = paidBeforeMatch[0];
  } else if (paidMixedMatch) {
    amountPaid = parseFloat(paidMixedMatch[1].replace(/,/g, ''));
    paymentSpan = paidMixedMatch[0];
  }

  const isUpi = /\b(upi|gpay|phonepe|paytm|online)\b|ಯುಪಿಐ|ಫೋನ್‌ಪೇ|ಗೂಗಲ್ ಪೇ|यूपीआय|फोनपे/i.test(lower);
  const mentionsKhataCredit =
    /\b(khata|khatige|khatege|khatyat|khatyavar|credit|udhari|udari|udhar|later)\b|ಉದರಿ|ಖಾತಾ|ಖಾತೆಗೆ|ಬಾಕಿ ಇಡಿ|ಆಮೇಲೆ|ನಂತರ|उधारी|उधार|खात्यावर|खात्यात|बाकी ठेवा|(?:did\s*not|didn't|has\s*not|hasn't)\s+pay|paid\s+nothing/i.test(
      lower
    );
  const mentionsPaidFull =
    /(paid\s*(?:full|all|in\s*full|by\s*(?:cash|upi|gpay|phonepe))|full\s*payment|cash\s*paid|ಪೂರ್ತಿ\s*(?:ಹಣ|ಕೊಟ್ಟ)|ಎಲ್ಲಾ\s*ಹಣ|पूर्ण\s*(?:पैसे|दिले)|सगळे\s*दिले)/i.test(
      lower
    );

  const setDressMatch = text.match(
    /\b(\d+(?:\.\d+)?)\s*sets?\s+(?:of\s+)?(dress(?:es)?|clothes?|garments?)\b/i
  );
  if (setDressMatch) {
    const quantity = Number(setDressMatch[1]);
    const paymentIndex = paymentSpan ? text.indexOf(paymentSpan) : text.length;
    const beforePayment = paymentSpan
      ? text.slice(0, paymentIndex)
      : text;
    const priceMatches = [
      ...beforePayment.matchAll(
        /(?:₹|rs\.?\s*|worth\s+)([\d,]+(?:\.\d+)?)/gi
      ),
    ];
    const prices = priceMatches
      .map((match) => Number(match[1].replace(/,/g, '')))
      .filter((price) => Number.isFinite(price) && price > 0);
    const grandTotalMatch = text.match(
      /(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*(?:ಆಯ್ತು|ಆಯಿತು|ಒಟ್ಟು|total(?:led)?)/i
    );
    const grandTotal = grandTotalMatch
      ? Number(grandTotalMatch[1].replace(/,/g, ''))
      : undefined;
    const hasPerSetPrice =
      /(?:each|per\s+set|ತಲಾ|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|प्रत्येकी|प्रति)/i.test(text);
    const productName = /dress/i.test(setDressMatch[2])
      ? 'Dress'
      : /clothes/i.test(setDressMatch[2])
      ? 'Clothes'
      : 'Cloth';

    let unitPrice: number | null = null;
    let totalPrice: number | null = null;
    let ambiguousPrice: number | null = null;
    let priceType: ParsedLineItem['priceType'] = 'unspecified';
    if (grandTotal && grandTotal > 0) {
      totalPrice = grandTotal;
      priceType = 'total';
    } else if (prices.length >= quantity && prices.every((price) => price === prices[0])) {
      unitPrice = prices[0];
      priceType = 'per_unit';
    } else if (prices.length === 1 && hasPerSetPrice) {
      unitPrice = prices[0];
      priceType = 'per_unit';
    } else if (prices.length === 1 && quantity > 1) {
      ambiguousPrice = prices[0];
      priceType = 'ambiguous';
    } else if (prices.length > 0) {
      totalPrice = prices.reduce((sum, price) => sum + price, 0);
      priceType = 'total';
    }

    const item: ParsedLineItem = {
      productName,
      quantity,
      unit: 'set',
      unitPrice,
      totalPrice,
      ambiguousPrice,
      priceType,
    };
    const inferredPaymentStatus =
      amountPaid !== null
        ? amountPaid > 0
          ? 'partial'
          : 'credit'
        : mentionsKhataCredit
        ? 'credit'
        : 'unspecified';

    return {
      intent: pendingDraft?.kind === 'sale' ? 'provide_followup' : 'sale',
      language,
      customerName:
        matchedCustomer ||
        pendingDraft?.customerName ||
        pendingDraft?.customerQuery ||
        activeCustomerName ||
        null,
      createAccountRequested:
        createAccountRequested || pendingDraft?.createAccountRequested || undefined,
      expectedPaymentNote: expectedPaymentNote || undefined,
      productName,
      quantity,
      unit: 'set',
      unitPrice,
      explicitTotal: totalPrice,
      items: [item],
      amountPaid,
      paymentStatus: inferredPaymentStatus,
      paymentMode: isUpi ? 'upi' : 'cash',
    };
  }

  // Strip payment clause, khata instructions, and questions before extracting line items
  let itemsText = paymentSpan ? text.replace(paymentSpan, ' . ') : text;
  itemsText = stripNonItemClauses(itemsText);
  itemsText = stripLeadingCustomerToken(itemsText, matchedCustomer);

  const segments = splitIntoItemSegments(itemsText);
  const extractedItems: ParsedLineItem[] = [];
  for (const seg of segments) {
    const item = parseItemSegment(seg, products);
    if (item) extractedItems.push(item);
  }
  const detailedProductNames = new Set(
    extractedItems
      .filter(
        (item) =>
          (typeof item.quantity === 'number' && item.quantity > 0) ||
          (typeof item.unitPrice === 'number' && item.unitPrice > 0) ||
          (typeof item.totalPrice === 'number' && item.totalPrice > 0) ||
          (typeof item.ambiguousPrice === 'number' && item.ambiguousPrice > 0)
      )
      .map((item) => normalizeForNameComparison(item.productName))
  );
  const parsedItems = extractedItems.filter((item) => {
    const hasDetails =
      (typeof item.quantity === 'number' && item.quantity > 0) ||
      (typeof item.unitPrice === 'number' && item.unitPrice > 0) ||
      (typeof item.totalPrice === 'number' && item.totalPrice > 0) ||
      (typeof item.ambiguousPrice === 'number' && item.ambiguousPrice > 0);
    return hasDetails || !detailedProductNames.has(normalizeForNameComparison(item.productName));
  });

  const hasAnyShopSignal =
    Boolean(matchedProduct) ||
    Boolean(matchedCustomer) ||
    isSaleVerb ||
    hasCurrencyCue ||
    parsedItems.some((it) => Boolean(it.totalPrice || it.unitPrice || it.ambiguousPrice || it.quantity));

  if ((parsedItems.length > 0 && hasAnyShopSignal) || matchedProduct || isSaleVerb) {
    let paymentStatus: ParsedUtterance['paymentStatus'] = 'unspecified';
    if (amountPaid !== null) {
      paymentStatus = amountPaid === 0 ? 'credit' : 'partial';
    } else if (mentionsKhataCredit) {
      paymentStatus = 'credit';
      amountPaid = 0;
    } else if (mentionsPaidFull) {
      paymentStatus = 'paid';
    }

    const firstItem = parsedItems[0];
    return {
      intent: 'sale',
      language,
      customerName: matchedCustomer,
      createAccountRequested: createAccountRequested || undefined,
      expectedPaymentNote,
      productName: firstItem?.productName || matchedProduct || null,
      quantity: firstItem?.quantity ?? null,
      unit: firstItem?.unit ?? null,
      unitPrice: firstItem?.unitPrice ?? null,
      explicitTotal: firstItem?.totalPrice ?? null,
      items: parsedItems.length > 0 ? parsedItems : null,
      amountPaid,
      paymentStatus,
      paymentMode: isUpi ? 'upi' : 'cash',
      includeBalanceSummary: wantsBalanceInfo || undefined,
    };
  }

  const isPaymentVerb =
    /(paid|pay|gave|given|settled|cleared|returned|ಕೊಟ್ಟ|ನೀಡಿದ|ಪಾವತಿ|ಸಂದಾಯ|पे\s*(?:केलेत|केलंय|केलय|केले|केलं)|भरलेत|भरलंय|दिलंय|दिलाय|दिलेत|दिले|दिला|दिली|जमा|परत|kottiddane|kottiddare|kottaru|kottida|kotta|dilet|dile|dila|dili|madidane|madidare|madana)/i.test(
      lower
    );
  if (isPaymentVerb && matchedCustomer) {
    const anyNum = text.match(/(\d+(?:\.\d+)?)/);
    return {
      intent: 'payment',
      language,
      customerName: matchedCustomer,
      amountPaid: amountPaid ?? (anyNum ? parseFloat(anyNum[1]) : null),
      paymentMode: isUpi ? 'upi' : 'cash',
      includeBalanceSummary: wantsBalanceInfo || undefined,
    };
  }

  return {
    intent: 'general_chat',
    language,
    chatReply: buildConversationalFallbackReply(rawText, language),
    customerName: matchedCustomer,
    productName: matchedProduct,
  };
}
