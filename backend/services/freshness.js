// Decides whether a question needs live information (news, scores, prices, "today"...).
const FRESH = [
  /\b(news|headlines?|breaking|latest|today|tonight|yesterday|tomorrow|right now|currently|this (week|month|year)|live|score|scores|match result|weather|forecast|temperature|price of|rate of|stock|share price|sensex|nifty|bitcoin|exchange rate|election|results?|trending|released?|launch(ed)?|update on)\b/i,
  /\bwho (is|are) the (current |present )?(president|prime minister|pm|ceo|chief minister|cm|captain|governor)\b/i,
  /\b(will|forecast|predict(ion)?s?|outlook|future|next (year|month|week|decade)|by 20\d\d|in 20\d\d|202[5-9]|20[3-9]\d)\b/i,
  /\b(kya hoga|hoga kya|bhavishya|bhavishyavani|aane wale|agle (saal|mahine|hafte)|aage kya)\b|(भविष्य|क्या होगा|आने वाले|अगले (साल|महीने|हफ्ते)|भविष्यवाणी)/i,
  /\b(diwali|deepavali|holi|dussehra|dusshera|navratri|raksha ?bandhan|rakhi|janmashtami|ganesh (chaturthi|utsav)|maha ?shivratri|shivaratri|ram navami|hanuman jayanti|karwa chauth|dhanteras|bhai dooj|chhath|makar sankranti|lohri|pongal|onam|baisakhi|eid|ramzan|ramadan|muharram|christmas|good friday|easter|ekadashi|purnima|amavasya|muhurat|panchang|holiday|long weekend)\b|(दिवाली|दीपावली|होली|दशहरा|नवरात्रि|रक्षाबंधन|राखी|जन्माष्टमी|गणेश चतुर्थी|महाशिवरात्रि|रामनवमी|हनुमान जयंती|करवा चौथ|धनतेरस|भाई दूज|छठ|मकर संक्रांति|लोहड़ी|पोंगल|ओणम|बैसाखी|ईद|रमज़ान|मुहर्रम|क्रिसमस|मुहूर्त|एकादशी|पूर्णिमा|अमावस्या|पंचांग|छुट्टी)/i,
  /\b(aaj|abhi|kal|taaza|taza|khabar|samachar|mausam|bhav|kimat|ipl)\b/i,
  /(आज|अभी|ताज़ा|ताजा|खबर|ख़बर|समाचार|न्यूज़|न्यूज|मौसम|भाव|कीमत|लाइव|स्कोर|चुनाव|नतीजे|परिणाम|हाल ही|ट्रेंडिंग)/,
];
const NEWS = /\b(news|headlines?|breaking|khabar|samachar)\b|(खबर|ख़बर|समाचार|न्यूज़|न्यूज)/i;

// The user explicitly asks to look something up online.
const SEARCH_ASK = [
  /\b(search|google|look ?up|find online|check online|on the (web|internet)|web ?search|browse)\b/i,
  /\b(search|serch|khoj|dhundh|dhoondh|dhundo|google)\s*(kar|karo|karna|karke|kr|krna)\b|\b(web|internet|net)\s*(pe|par|per|se|mein|me)\b/i,
  /(सर्च|खोज|ढूंढ|ढूँढ|गूगल|इंटरनेट|वेब)/,
];

function wantsSearch(text) {
  return SEARCH_ASK.some((re) => re.test(String(text || "").slice(0, 600)));
}

function needsFresh(text) {
  const t = String(text || "").slice(0, 600);
  return FRESH.some((re) => re.test(t));
}
function isNews(text) {
  return NEWS.test(String(text || "").slice(0, 600));
}

module.exports = { needsFresh, isNews, wantsSearch };
