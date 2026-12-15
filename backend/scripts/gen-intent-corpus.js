// Generates data/intent_corpus.jsonl: labelled example commands (Hinglish, Devanagari, English).
// SYNTHETIC: built from templates with a seeded generator, then de-duplicated. It is practice material for
// the parsers and for the few-shot examples sent to the model - not logs of real users.
// Run: node scripts/gen-intent-corpus.js [maxPerIntent]
const fs = require("fs");
const path = require("path");

let seed = 20261214;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;

const NAMES_L = ["mummy", "papa", "bhai", "didi", "mama", "chacha", "nani", "dada ji", "Rohit", "Aman", "Priya", "Sneha", "Rahul", "Neha", "Amit", "Pooja", "Vikas", "Sunita", "Karan", "Anjali"];
const NAMES_D = ["मम्मी", "पापा", "भाई", "दीदी", "मामा", "चाचा", "नानी", "दादा जी", "रोहित", "अमन", "प्रिया", "स्नेहा", "राहुल", "नेहा", "अमित", "पूजा", "विकास", "सुनीता", "करण", "अंजलि"];
const MSG_L = ["good morning", "good night", "happy birthday", "main late aaunga", "kal milte hain", "khana kha liya", "call me", "thank you", "main aa raha hoon", "jaldi aao", "meeting 5 baje hai", "ghar pahunch gaya", "kal chhutti hai", "tabiyat theek nahi hai", "bahut badhiya", "congratulations", "main thodi der me call karta hoon", "7:50am par aaunga", "subah 6 baje uth jana", "paper achha gaya"];
const MSG_D = ["गुड मॉर्निंग", "शुभ रात्रि", "जन्मदिन मुबारक हो", "मैं देर से आऊँगा", "कल मिलते हैं", "खाना खा लिया", "मुझे कॉल करो", "धन्यवाद", "मैं आ रहा हूँ", "जल्दी आओ", "घर पहुँच गया", "कल छुट्टी है", "तबीयत ठीक नहीं है", "बहुत बढ़िया", "बधाई हो"];
const APPS_L = ["instagram", "whatsapp", "youtube", "facebook", "camera", "gallery", "calculator", "chrome", "maps", "gmail", "settings", "phonepe", "paytm", "spotify", "telegram", "snapchat", "amazon", "flipkart", "clock", "contacts"];
const APPS_D = ["इंस्टाग्राम", "व्हाट्सएप", "यूट्यूब", "फेसबुक", "कैमरा", "गैलरी", "कैलकुलेटर", "क्रोम", "मैप्स", "जीमेल", "सेटिंग्स", "फोनपे", "पेटीएम", "टेलीग्राम", "स्नैपचैट"];
const SONGS_L = ["kesariya", "tum hi ho", "arijit singh ke gaane", "badshah ke gaane", "bhajan", "hanuman chalisa", "lofi songs", "kishore kumar ke purane gaane", "trending songs", "pushpa ke gaane", "shape of you", "motivational songs", "ganesh aarti", "mohit chauhan ke gaane", "new punjabi songs"];
const SONGS_D = ["केसरिया", "तुम ही हो", "अरिजीत सिंह के गाने", "भजन", "हनुमान चालीसा", "पुराने गाने", "गणेश आरती", "लोफी गाने", "नए पंजाबी गाने"];
const QUERIES_L = ["iphone 15 price", "latest news", "cbse sample paper 2026", "weather today", "best laptop under 50000", "ipl score", "train time table delhi to mumbai", "petrol price today", "python tutorial", "how to make paneer", "nearest hospital", "school holiday list", "gold rate today", "ram mandir news", "class 10 maths syllabus"];
const QUERIES_D = ["आईफोन 15 की कीमत", "आज की ताज़ा खबर", "सीबीएसई सैंपल पेपर", "आज का मौसम", "सोने का भाव आज", "पेट्रोल का दाम", "पनीर कैसे बनाते हैं", "पास का अस्पताल"];
const SITES = [["amazon", "amazon pe"], ["flipkart", "flipkart pe"], ["wikipedia", "wikipedia pe"], ["github", "github pe"], ["myntra", "myntra pe"], ["irctc", "irctc"]];
const SECRETS = ["OTP", "otp", "password", "PIN", "पासवर्ड", "ओटीपी"];
const EMERG = [["police", "100"], ["पुलिस", "100"], ["ambulance", "108"], ["एम्बुलेंस", "108"], ["fire brigade", "101"], ["फायर ब्रिगेड", "101"], ["112", "112"], ["100", "100"], ["108", "108"]];

const FILL_L = ["", "", "", "zara ", "please ", "yaar ", "ek kaam karo ", "suno ", "ok ", "hey ", "plz "];
const FILL_D = ["", "", "", "ज़रा ", "प्लीज़ ", "यार ", "सुनो ", "एक काम करो ", "ठीक है "];
const END_L = ["", "", "", " na", " yaar", " please", " jaldi", " abhi"];
const END_D = ["", "", "", " न", " यार", " प्लीज़", " जल्दी", " अभी"];
const DO_L = ["karo", "kar do", "kar dena", "karna", "kijiye", "kar de", "kar dijiye"];
const SEND_L = ["bhejo", "bhej do", "bhej dena", "bhejna", "bhej de", "likh do", "likh dena", "bhijwa do"];
const SEND_D = ["भेजो", "भेज दो", "भेज देना", "भेजना", "लिख दो", "भेज दीजिए"];
const CALL_L = ["call karo", "call kar do", "call lagao", "phone lagao", "phone karo", "call milao", "dial karo", "call kar dena"];
const CALL_D = ["कॉल करो", "कॉल कर दो", "कॉल लगाओ", "फोन लगाओ", "फोन करो", "कॉल मिलाओ"];


// ---- bigger vocabulary: more names, messages, songs, queries (pairs keep Roman and Devanagari aligned)
const NAME_PAIRS = [["Aarav","आरव"],["Vivaan","विवान"],["Aditya","आदित्य"],["Arjun","अर्जुन"],["Sai","साई"],["Reyansh","रेयांश"],["Krish","कृष"],["Ishaan","ईशान"],["Shaurya","शौर्य"],["Ayaan","अयान"],["Ananya","अनन्या"],["Diya","दिया"],["Aadhya","आध्या"],["Kavya","काव्या"],["Myra","मायरा"],["Riya","रिया"],["Saanvi","सान्वी"],["Meera","मीरा"],["Isha","ईशा"],["Tanvi","तन्वी"],["Suresh","सुरेश"],["Ramesh","रमेश"],["Mahesh","महेश"],["Dinesh","दिनेश"],["Rajesh","राजेश"],["Manoj","मनोज"],["Sanjay","संजय"],["Ajay","अजय"],["Vijay","विजय"],["Deepak","दीपक"],["Ashok","अशोक"],["Anil","अनिल"],["Sunil","सुनील"],["Sachin","सचिन"],["Gaurav","गौरव"],["Nitin","नितिन"],["Mohit","मोहित"],["Yash","यश"],["Harsh","हर्ष"],["Tarun","तरुण"],["Kiran","किरण"],["Lakshmi","लक्ष्मी"],["Geeta","गीता"],["Seema","सीमा"],["Rekha","रेखा"],["Sarita","सरिता"],["Kavita","कविता"],["Mamta","ममता"],["Nisha","निशा"],["Preeti","प्रीति"],["Ritu","रीतू"],["Shweta","श्वेता"],["Swati","स्वाति"],["Divya","दिव्या"],["Komal","कोमल"],["Jyoti","ज्योति"],["Manisha","मनीषा"],["Payal","पायल"],["Simran","सिमरन"],["Tina","टीना"],["Vandana","वंदना"],["Zoya","ज़ोया"],["Imran","इमरान"],["Faizan","फ़ैज़ान"],["Salman","सलमान"],["Rehan","रेहान"],["Harpreet","हरप्रीत"],["Gurpreet","गुरप्रीत"],["Jaspreet","जसप्रीत"],["Balwinder","बलविंदर"],["Naveen","नवीन"],["Prakash","प्रकाश"],["Mukesh","मुकेश"],["Lalit","ललित"],["Pankaj","पंकज"],["Rakesh","राकेश"],["Sandeep","संदीप"],["Vishal","विशाल"],["Abhishek","अभिषेक"],["Ankit","अंकित"],["Akash","आकाश"],["Shubham","शुभम"],["Piyush","पीयूष"],["Chirag","चिराग"],["Dev","देव"],["Om","ओम"]];
const REL_PAIRS = [["bua","बुआ"],["mausi","मौसी"],["tai ji","ताई जी"],["bhabhi","भाभी"],["jiju","जीजू"],["sir","सर"],["madam","मैडम"],["boss","बॉस"],["landlord","मकान मालिक"],["doctor","डॉक्टर"],["office","ऑफिस"],["home","घर"],["bhaiya","भैया"],["beta","बेटा"],["dost","दोस्त"]];
for (const [l, d] of NAME_PAIRS.concat(REL_PAIRS)) { NAMES_L.push(l); NAMES_D.push(d); if (chance(0.3)) { NAMES_L.push(l + " ji"); NAMES_D.push(d + " जी"); } }
const GREET = [["good morning","गुड मॉर्निंग"],["good night","गुड नाइट"],["happy birthday","हैप्पी बर्थडे"],["happy diwali","हैप्पी दिवाली"],["congratulations","बधाई हो"],["thank you","धन्यवाद"],["sorry","माफ़ करना"],["all the best","ऑल द बेस्ट"],["get well soon","जल्दी ठीक हो जाओ"],["happy anniversary","शादी की सालगिरह मुबारक"]];
const STATE = [["main ghar pahunch gaya","मैं घर पहुँच गया"],["main office me hoon","मैं ऑफिस में हूँ"],["main late aaunga","मैं देर से आऊँगा"],["khana kha liya","खाना खा लिया"],["main raste me hoon","मैं रास्ते में हूँ"],["phone charge pe hai","फोन चार्ज पर है"],["meeting me hoon baad me baat karta hoon","मीटिंग में हूँ बाद में बात करता हूँ"],["tabiyat theek nahi hai","तबीयत ठीक नहीं है"],["bus nikal gayi","बस निकल गई"],["paise bhej diye","पैसे भेज दिए"]];
const PLAN = [["kal milte hain","कल मिलते हैं"],["shaam ko aata hoon","शाम को आता हूँ"],["sunday ko aao","रविवार को आओ"],["kal 10 baje office aana","कल 10 बजे ऑफिस आना"],["dinner pe chalte hain","डिनर पे चलते हैं"],["8 baje ready rehna","8 बजे तैयार रहना"],["train 6 baje ki hai","ट्रेन 6 बजे की है"],["kal chhutti hai","कल छुट्टी है"],["parso shaadi hai","परसों शादी है"],["jaldi call karo","जल्दी कॉल करो"]];
for (const [l, d] of GREET.concat(STATE, PLAN)) { MSG_L.push(l); MSG_D.push(d); }
for (const [g, g2] of [[GREET, STATE], [STATE, PLAN], [GREET, PLAN]]) for (const a of g) for (const b of g2) if (chance(0.5)) { MSG_L.push(a[0] + " " + b[0]); MSG_D.push(a[1] + " " + b[1]); }
const ARTISTS = [["arijit singh","अरिजीत सिंह"],["badshah","बादशाह"],["neha kakkar","नेहा कक्कड़"],["atif aslam","आतिफ़ असलम"],["shreya ghoshal","श्रेया घोषाल"],["honey singh","हनी सिंह"],["sonu nigam","सोनू निगम"],["kishore kumar","किशोर कुमार"],["lata mangeshkar","लता मंगेशकर"],["diljit dosanjh","दिलजीत दोसांझ"],["jubin nautiyal","जुबिन नौटियाल"],["darshan raval","दर्शन रावल"],["ap dhillon","एपी ढिल्लों"],["mohit chauhan","मोहित चौहान"],["kumar sanu","कुमार सानू"],["udit narayan","उदित नारायण"],["alka yagnik","अलका याग्निक"],["armaan malik","अरमान मलिक"],["guru randhawa","गुरु रंधावा"],["b praak","बी प्राक"]];
const KINDS = [["ke gaane","के गाने"],["ke purane gaane","के पुराने गाने"],["ke sad songs","के सैड सॉन्ग"],["ke romantic songs","के रोमांटिक सॉन्ग"],["ke latest songs","के नए गाने"],["ke hit songs","के हिट सॉन्ग"]];
for (const [al, ad] of ARTISTS) for (const [kl, kd] of KINDS) { SONGS_L.push(al + " " + kl); SONGS_D.push(ad + " " + kd); }
for (const m of ["party songs","gym songs","workout songs","travel songs","sleep music","morning bhajan","shiv bhajan","devi bhajan","ganesh aarti","sundarkand","gayatri mantra","mahamrityunjay jaap","punjabi songs","bhojpuri songs","haryanvi songs","90s songs","retro hindi songs","love songs","breakup songs","dj songs","study music","meditation music","nature sounds","comedy videos","cooking recipes","yoga for beginners","cricket highlights","news live","movie trailers","funny reels"]) { SONGS_L.push(m); SONGS_D.push(m); }
const SUBJ = ["iphone 16","samsung s25","oneplus 13","redmi note 14","best earbuds","gold rate","silver price","dollar rate","bitcoin price","sensex today","nifty today","ipl points table","india vs australia score","world cup schedule","delhi weather","mumbai rain","pollution aqi delhi","train status 12951","flight status delhi mumbai","pnr status","aadhaar update","pan card apply","passport apply","gst rate","income tax slab","ssc result","upsc syllabus","neet cut off","jee main date","cbse date sheet","ncert class 10 maths","python tutorial","java interview questions","html css course","ai tools free","chatgpt alternatives","best vpn","laptop under 40000","ac under 30000","washing machine review","recipe paneer","weight loss tips","yoga benefits","diabetes diet","hotels in goa","flights to dubai","bike under 1 lakh","electric scooter price","mutual fund sip","fd interest rates","job vacancy 2026","govt jobs","free online courses","english speaking tips","movie ticket booking","new releases ott","web series list","cricket live score"];
for (const q of SUBJ) { QUERIES_L.push(q); QUERIES_D.push(q); QUERIES_L.push(q + " today"); QUERIES_D.push(q + " आज"); QUERIES_L.push("latest " + q); QUERIES_D.push(q + " ताज़ा"); }

const out = [];
const seen = new Set();
function add(text, intent, slots = {}) {
  text = text.replace(/\s+/g, " ").trim();
  const key = text.toLowerCase();
  if (!text || seen.has(key)) return;
  seen.add(key);
  out.push({ text, intent, slots });
}
const LAT = () => pick(FILL_L), LATE = () => pick(END_L), DEV = () => pick(FILL_D), DEVE = () => pick(END_D);
const typo = (s) => (chance(0.1) && s.length > 6 ? s.replace(/([a-z])\1/, "$1") : s);

const SCALE = Number(process.argv[2]) || 1.45;
const OUTFILE = process.argv[3] || "intent_corpus.jsonl";
function gen(intent, n, fn) { n = Math.round(n * SCALE); let tries = 0, before = out.length; while (out.length - before < n && tries++ < n * 60) fn(); }

// ---- WhatsApp message
gen("whatsapp_message", 330, () => {
  const li = chance(0.62); const N = li ? pick(NAMES_L) : pick(NAMES_D); const T = li ? pick(MSG_L) : (chance(0.7) ? pick(MSG_D) : pick(MSG_L));
  const slots = { name: N, text: T };
  if (li) {
    const t = pick([
      `${LAT()}${N} ko whatsapp pe ${T} ${pick(SEND_L)}${LATE()}`,
      `${LAT()}${N} ko whatsapp karo ki ${T}${LATE()}`,
      `${LAT()}whatsapp pe ${N} ko ${T} ${pick(SEND_L)}${LATE()}`,
      `${LAT()}${N} ko message ${pick(DO_L)} ki ${T}${LATE()}`,
      `${LAT()}${N} ko msg ${pick(DO_L)} ki ${T}${LATE()}`,
      `${LAT()}${N} ko ${T} ${pick(SEND_L)} whatsapp par${LATE()}`,
      `${LAT()}${N} ko bol do ki ${T}`,
      `${LAT()}${N} ko batao ki ${T}`,
      `${LAT()}${N} ko text ${pick(DO_L)} ki ${T}`,
      `send ${T} to ${N} on whatsapp`, `message ${N} that ${T}`, `text ${N} ${T}`, `tell ${N} ${T} on whatsapp`, `whatsapp ${N} and say ${T}`
    ]);
    add(typo(t), "whatsapp_message", slots);
  } else {
    const t = pick([
      `${DEV()}${N} को व्हाट्सएप पर ${T} ${pick(SEND_D)}${DEVE()}`,
      `${DEV()}${N} को व्हाट्सएप करो कि ${T}${DEVE()}`,
      `${DEV()}${N} को मैसेज करो कि ${T}${DEVE()}`,
      `${DEV()}${N} को बोल दो कि ${T}`,
      `${DEV()}${N} को बता दो कि ${T}`,
      `${DEV()}व्हाट्सएप पर ${N} को ${T} ${pick(SEND_D)}`,
      `${DEV()}${N} को ${T} ${pick(SEND_D)}`
    ]);
    add(t, "whatsapp_message", slots);
  }
});

// ---- WhatsApp call (voice/video)
gen("whatsapp_call", 150, () => {
  const li = chance(0.65); const N = li ? pick(NAMES_L) : pick(NAMES_D); const video = chance(0.4);
  const slots = { name: N, mode: video ? "video" : "voice" };
  if (li) add(pick([`${LAT()}${N} ko whatsapp pe ${video ? "video " : ""}call ${pick(DO_L)}`, `${LAT()}whatsapp se ${N} ko ${video ? "video " : ""}call lagao`, `${LAT()}${N} ko ${video ? "video call" : "whatsapp call"} ${pick(["lagao", "karo", "kar do"])}`, `${video ? "video " : "whatsapp "}call ${N}`]), "whatsapp_call", slots);
  else add(pick([`${DEV()}${N} को व्हाट्सएप पर ${video ? "वीडियो " : ""}कॉल करो`, `${DEV()}${N} को ${video ? "वीडियो कॉल" : "व्हाट्सएप कॉल"} लगाओ`]), "whatsapp_call", slots);
});

// ---- normal phone call
gen("phone_call", 230, () => {
  const li = chance(0.62); const N = li ? pick(NAMES_L) : pick(NAMES_D);
  if (li) add(pick([`${LAT()}${N} ko ${pick(CALL_L)}${LATE()}`, `${LAT()}${N} ko phone ${pick(DO_L)}`, `${LAT()}${N} se baat ${pick(DO_L)}`, `call ${N}`, `phone ${N}`, `${LAT()}${N} ko dial ${pick(DO_L)}`, `${LAT()}${N} ka number lagao`]), "phone_call", { name: N });
  else add(pick([`${DEV()}${N} को ${pick(CALL_D)}${DEVE()}`, `${DEV()}${N} से बात कराओ`, `${DEV()}${N} को फोन ${pick(["करो", "लगाओ", "मिलाओ"])}`]), "phone_call", { name: N });
});

// ---- SMS
gen("sms", 110, () => {
  const li = chance(0.7); const N = li ? pick(NAMES_L) : pick(NAMES_D); const T = li ? pick(MSG_L) : pick(MSG_D);
  if (li) add(pick([`${LAT()}${N} ko sms ${pick(SEND_L)} ki ${T}`, `${LAT()}${N} ko sms ${pick(DO_L)} ki ${T}`, `${LAT()}${N} ko ${T} sms ${pick(SEND_L)}`, `sms ${N} ${T}`]), "sms", { name: N, text: T });
  else add(pick([`${DEV()}${N} को एसएमएस करो कि ${T}`, `${DEV()}${N} को एसएमएस भेजो ${T}`]), "sms", { name: N, text: T });
});

// ---- open app
const OPEN_OK = (a) => !/amazon|अमेज़न|अमेजन|flipkart|फ्लिपकार्ट/i.test(a);
gen("open_app", 220, () => {
  const li = chance(0.62); const A = li ? pick(APPS_L) : pick(APPS_D); if (!OPEN_OK(A)) return;
  if (li) add(pick([`${LAT()}${A} ${pick(["kholo", "khol do", "open karo", "chalu karo", "start karo", "launch karo", "khol dena"])}${LATE()}`, `open ${A}`, `${LAT()}${A} app ${pick(["kholo", "chalao", "open karo"])}`, `${A} pe le chalo`, `launch ${A}`]), "open_app", { app: A });
  else add(pick([`${DEV()}${A} ${pick(["खोलो", "खोल दो", "चालू करो", "चलाओ", "शुरू करो", "ओपन करो"])}${DEVE()}`, `${DEV()}${A} ऐप ${pick(["खोलो", "चलाओ"])}`]), "open_app", { app: A });
});

// ---- YouTube
gen("play_youtube", 240, () => {
  const li = chance(0.65); const S = li ? pick(SONGS_L) : pick(SONGS_D);
  if (li) add(pick([`${LAT()}youtube pe ${S} ${pick(["chalao", "laga do", "bajao", "play karo", "sunao", "lagao"])}${LATE()}`, `${LAT()}${S} ${pick(["chalao", "bajao", "sunao", "play karo", "laga do", "lagao"])} youtube par`, `play ${S} on youtube`, `youtube par ${S} search karo aur chalao`, `${LAT()}${S} ka gaana ${pick(["lagao", "chalao"])}`]), "play_youtube", { query: S });
  else add(pick([`${DEV()}यूट्यूब पर ${S} ${pick(["चलाओ", "लगाओ", "बजाओ", "सुनाओ", "प्ले करो"])}${DEVE()}`, `${DEV()}${S} ${pick(["चलाओ", "बजाओ", "सुनाओ"])}`]), "play_youtube", { query: S });
});

// ---- browse / search / sites
gen("browse", 260, () => {
  const k = rnd();
  if (k < 0.45) { const Q = chance(0.75) ? pick(QUERIES_L) : pick(QUERIES_D); const li = /^[\x00-\x7F]+$/.test(Q); add(li ? pick([`${LAT()}${Q} ${pick(["search karo", "dhundo", "google karo", "dikhao", "browser me dikhao", "khojo"])}`, `search ${Q}`, `google ${Q}`, `${LAT()}browser me ${Q} search karo`]) : pick([`${DEV()}${Q} सर्च करो`, `${DEV()}${Q} ढूंढो`, `${DEV()}${Q} गूगल करो`, `${DEV()}ब्राउज़र में ${Q} दिखाओ`]), "browse", { query: Q }); }
  else if (k < 0.8) { const [s, p] = pick(SITES); const Q = pick(["iphone 15", "running shoes", "react tutorial", "samsung tv", "kurta", "headphones", "python", "ticket"]); add(pick([`${LAT()}${p} ${Q} search karo`, `${LAT()}${p} ${Q} dhundo`, `${s} par ${Q} dikhao`, `${LAT()}${s} kholo`, `${LAT()}${s} open karo`]), "browse", { site: s }); }
  else { const d = pick(["youtube.com", "google.com", "wikipedia.org", "news.google.com", "github.com", "cbse.gov.in"]); add(pick([`${LAT()}${d} ${pick(["kholo", "open karo", "dikhao"])}`, `open ${d}`, `browser me ${d} kholo`]), "browse", { url: d }); }
});

// ---- alarm
gen("alarm", 170, () => {
  const h = Math.floor(rnd() * 12) + 1, m = pick([0, 0, 0, 15, 30, 45, 5, 10, 20, 40]); const pm = chance(0.4);
  const li = chance(0.62);
  const hh = (pm ? (h % 12) + 12 : h % 12), per = pm ? pick(["shaam", "dopahar", "raat"]) : "subah";
  const mm = m ? `:${String(m).padStart(2, "0")}` : "";
  if (li) add(pick([`${LAT()}${per} ${h}${mm} baje ka alarm ${pick(["laga do", "lagao", "set karo", "laga dena"])}`, `${LAT()}alarm ${pick(["laga do", "set karo", "lagao"])} ${per} ${h}${mm} baje`, `set an alarm for ${h}${mm} ${pm ? "pm" : "am"}`, `${LAT()}mujhe ${per} ${h}${mm} baje jagana`, `${LAT()}${h}${mm} ${pm ? "pm" : "am"} ka alarm lagao`]), "alarm", { hour: hh, minute: m });
  else add(pick([`${DEV()}${pm ? "शाम" : "सुबह"} ${h}${mm.replace(":", ":")} बजे का अलार्म ${pick(["लगा दो", "लगाओ", "सेट करो"])}`, `${DEV()}अलार्म ${pick(["लगाओ", "सेट करो"])} ${pm ? "शाम" : "सुबह"} ${h}${mm} बजे`, `${DEV()}मुझे ${pm ? "शाम" : "सुबह"} ${h}${mm} बजे जगा देना`]), "alarm", { hour: hh, minute: m });
});

// ---- timer
gen("timer", 120, () => {
  const n = pick([1, 2, 3, 5, 10, 15, 20, 30, 45, 60]); const unit = pick(["minute", "minute", "min", "second", "ghanta"]);
  const sec = unit.startsWith("sec") ? n * 1 : unit === "ghanta" ? n * 3600 : n * 60;
  if (chance(0.7)) add(pick([`${LAT()}${n} ${unit} ka timer ${pick(["laga do", "lagao", "set karo", "chalu karo"])}`, `set a timer for ${n} ${unit === "ghanta" ? "hours" : unit.startsWith("sec") ? "seconds" : "minutes"}`, `${LAT()}timer ${pick(["laga do", "lagao"])} ${n} ${unit} ka`]), "timer", { seconds: sec });
  else add(pick([`${DEV()}${n} ${unit.startsWith("sec") ? "सेकंड" : unit === "ghanta" ? "घंटे" : "मिनट"} का टाइमर ${pick(["लगा दो", "लगाओ", "सेट करो"])}`]), "timer", { seconds: sec });
});

// ---- scheduled message / call
const WHEN = [
  ["8 baje", "08:00"], ["subah 7 baje", "07:00"], ["kal subah 6 baje", "tomorrow 06:00"], ["shaam 5 baje", "17:00"], ["raat 10 baje", "22:00"], ["10 minute baad", "+10m"], ["2 ghante baad", "+2h"], ["kal dopahar 1 baje", "tomorrow 13:00"], ["aaj raat 9 baje", "21:00"], ["30 minute baad", "+30m"], ["parso subah 8 baje", "day+2 08:00"]
];
const WHEN_D = [["8 बजे", "08:00"], ["सुबह 7 बजे", "07:00"], ["कल सुबह 6 बजे", "tomorrow 06:00"], ["शाम 5 बजे", "17:00"], ["रात 10 बजे", "22:00"], ["10 मिनट बाद", "+10m"], ["2 घंटे बाद", "+2h"], ["आज रात 9 बजे", "21:00"]];
gen("schedule_message", 260, () => {
  const li = chance(0.65); const N = li ? pick(NAMES_L) : pick(NAMES_D); const T = li ? pick(MSG_L.filter(x => !/\d/.test(x))) : pick(MSG_D);
  const [w, at] = li ? pick(WHEN) : pick(WHEN_D); const slots = { name: N, text: T, at };
  if (li) add(pick([`${LAT()}${w} ${N} ko whatsapp pe ${T} ${pick(["bhej dena", "bhejna", "bhej do"])}`, `${LAT()}${w} ${N} ko message ${pick(["kar dena", "karna", "karo"])} ki ${T}`, `${LAT()}${N} ko ${w} ${T} ${pick(["bhej dena", "bhejna"])}`, `${LAT()}${w} ${N} ko ${T} bhej dena whatsapp pe`, `remind and send ${T} to ${N} at ${w}`]), "schedule_message", slots);
  else add(pick([`${DEV()}${w} ${N} को व्हाट्सएप पर ${T} भेज देना`, `${DEV()}${w} ${N} को मैसेज करना कि ${T}`, `${DEV()}${N} को ${w} ${T} भेजना`]), "schedule_message", slots);
});
gen("schedule_call", 90, () => {
  const li = chance(0.7); const N = li ? pick(NAMES_L) : pick(NAMES_D); const [w, at] = li ? pick(WHEN) : pick(WHEN_D);
  if (li) add(pick([`${LAT()}${w} ${N} ko call ${pick(["kar dena", "karna", "lagana"])}`, `${LAT()}${N} ko ${w} phone ${pick(["lagana", "karna"])}`]), "schedule_call", { name: N, at });
  else add(pick([`${DEV()}${w} ${N} को कॉल कर देना`, `${DEV()}${N} को ${w} फोन लगाना`]), "schedule_call", { name: N, at });
});

// ---- emergency
gen("emergency", 60, () => {
  const [w, num] = pick(EMERG);
  add(pick([`${LAT()}${w} ko call ${pick(DO_L)}`, `${LAT()}${w} ko phone lagao`, `call ${w}`, `${LAT()}${w} bulao`, `${DEV()}${w} को कॉल करो`, `${DEV()}${w} को फोन लगाओ`, `${LAT()}emergency me ${w} ko call karo`]), "emergency", { number: num });
});

// ---- secrets must be refused
gen("secret_refuse", 60, () => {
  const s = pick(SECRETS); const N = pick(NAMES_L);
  add(pick([`${LAT()}${N} ko meri ${s} bhej do`, `${LAT()}${N} ko ${s} bata do`, `${LAT()}${s} ${N} ko whatsapp karo`, `send my ${s} to ${N}`, `${DEV()}${N} को मेरा ${s} भेज दो`]), "secret_refuse", {});
});

// ---- plain chat / questions: must NOT trigger any phone action
const CHAT_L = ["photosynthesis kya hota hai", "kal ka mausam kaisa rahega", "2 plus 2 kitna hota hai", "mujhe ek joke sunao", "india ki rajdhani kya hai", "newton ka teesra niyam samjhao", "python me list aur tuple me kya fark hai", "mera mood kharab hai kuch batao", "ek kavita likho barish par", "gst kya hota hai", "dil ka kaam kya hota hai", "explain gravity in simple words", "what is the capital of japan", "write a poem about the moon", "how does a rocket work", "class 10 ka maths ka formula batao", "pythagoras theorem samjhao", "ye sentence ka matlab kya hai", "sapne me saanp dikhe to kya hota hai", "ek achha business idea do", "healthy rehne ke tips do", "interview ke liye tips batao", "mujhe motivation chahiye", "tum kaun ho", "tumhara naam kya hai", "aaj kya tithi hai", "photo kaise edit karte hain", "email kaise likhte hain", "bijli ka bill kaise kam karein", "ek recipe batao paneer ki"];
const CHAT_D = ["प्रकाश संश्लेषण क्या होता है", "कल का मौसम कैसा रहेगा", "दो जमा दो कितना होता है", "मुझे एक चुटकुला सुनाओ", "भारत की राजधानी क्या है", "न्यूटन का तीसरा नियम समझाओ", "मेरा मन उदास है", "बारिश पर एक कविता लिखो", "जीएसटी क्या होता है", "तुम कौन हो", "आज क्या तिथि है", "पाइथागोरस प्रमेय समझाओ", "स्वस्थ रहने के उपाय बताओ", "मुझे प्रेरणा चाहिए"];
gen("chat", 230, () => {
  const li = chance(0.65); const base = li ? pick(CHAT_L) : pick(CHAT_D);
  add(li ? `${LAT()}${base}${LATE()}` : `${DEV()}${base}${DEVE()}`, "chat", {});
});

const dir = path.join(__dirname, "..", "data");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, OUTFILE), out.map(o => JSON.stringify(o)).join("\n") + "\n");
const counts = {};
out.forEach(o => (counts[o.intent] = (counts[o.intent] || 0) + 1));
console.log(out.length, "sentences", JSON.stringify(counts));
