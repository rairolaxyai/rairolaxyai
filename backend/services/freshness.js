// Decides whether a question needs live information (news, scores, prices, "today"...).
const FRESH = [
  /\b(news|headlines?|breaking|latest|today|tonight|yesterday|tomorrow|right now|currently|this (week|month|year)|live|score|scores|match result|weather|forecast|temperature|price of|rate of|stock|share price|sensex|nifty|bitcoin|exchange rate|election|results?|trending|released?|launch(ed)?|update on)\b/i,
  /\bwho (is|are) the (current |present )?(president|prime minister|pm|ceo|chief minister|cm|captain|governor)\b/i,
  /\b(aaj|abhi|kal|taaza|taza|khabar|samachar|mausam|bhav|kimat|ipl)\b/i,
  /(आज|अभी|ताज़ा|ताजा|खबर|ख़बर|समाचार|न्यूज़|न्यूज|मौसम|भाव|कीमत|लाइव|स्कोर|चुनाव|नतीजे|परिणाम|हाल ही|ट्रेंडिंग)/,
];
const NEWS = /\b(news|headlines?|breaking|khabar|samachar)\b|(खबर|ख़बर|समाचार|न्यूज़|न्यूज)/i;

function needsFresh(text) {
  const t = String(text || "").slice(0, 600);
  return FRESH.some((re) => re.test(t));
}
function isNews(text) {
  return NEWS.test(String(text || "").slice(0, 600));
}

module.exports = { needsFresh, isNews };
