/* Rairolaxy intent reader: one dependency-free file used by BOTH the backend and the Android app.
   read(text) -> { intent, slots, canonical, when } or null when the sentence is not a phone command.
   canonical is a clean command in the form the app's executor already understands
   ("<name> ko whatsapp pe <text> bhejo", "<name> ko call karo", "<n> minute ka timer laga do" ...).
   Tested against data/intent_corpus.jsonl (npm run test:intents). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RXINTENT = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var P = function (s) { return new RegExp(s, "i"); };
  var pad = function (s) { return " " + s + " "; };

  var START_FILL = /^(?:(?:suno|sunna|zara|jara|please|plz|pls|yaar|ok|okay|hey|hi|hello|ek kaam karo|ek kaam kar|aur|toh|to|acha|accha|achha|listen|kindly|ज़रा|जरा|प्लीज़|प्लीज|यार|सुनो|ठीक है|ओके|एक काम करो|अच्छा|तो|हे)\s+)+/i;
  var END_FILL = /(?:\s+(?:na|yaar|please|plz|jaldi|abhi|zara|jara|n|न|यार|प्लीज़|प्लीज|जल्दी|अभी|ज़रा|जरा))+$/i;

  var DO = "(?:karo|kar do|kar dena|karna|kijiye|kar de|kar dijiye|karen|kro|krdo|करो|कर दो|कर देना|करना|कीजिए|कर दीजिए|कर दे)";
  var SENDV = "(?:bhejo|bhej do|bhej dena|bhejna|bhej de|bhijwa do|bhej dijiye|bhej|likh do|likh dena|likhna|likho|likh de|भेजो|भेज दो|भेज देना|भेजना|भेज दीजिए|भेज|लिख दो|लिख देना|लिखना|लिखो|दे दो)";
  var TELLV = "(?:bol do|bol dena|bolna|bolo|bata do|bata dena|batana|batao|keh do|kehna|कह दो|बोल दो|बोल देना|बोलना|बोलो|बता दो|बता देना|बताना|बताओ)";
  var KI = "(?:ki|kii|ke|ke baare me|कि|के)";
  var WORDS_NUM = { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5, "छह": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "पंद्रह": 15, "बीस": 20, "तीस": 30 };

  var APPS = [
    [/(?:^|\s)(whatsapp\s*business|whatsapp\s*b|व्हाट्सएप\s*बिजनेस|व्हाट्सऐप\s*बिजनेस|व्हाट्सएप\s*बिज़नेस|वॉट्सऐप\s*बिजनेस)(?=\s|$)/i, "whatsapp business"],
    [/(?:^|\s)(instagram|insta|इंस्टाग्राम|इंस्टा)(?=\s|$)/i, "instagram"], [/(?:^|\s)(whatsapp|whats app|व्हाट्सएप|वॉट्सऐप|व्हाट्सऐप)(?=\s|$)/i, "whatsapp"],
    [/(?:^|\s)(youtube|यूट्यूब|यूट्यूब)(?=\s|$)/i, "youtube"], [/(?:^|\s)(facebook|fb|फेसबुक)(?=\s|$)/i, "facebook"], [/(?:^|\s)(camera|कैमरा)(?=\s|$)/i, "camera"],
    [/(?:^|\s)(gallery|गैलरी)(?=\s|$)/i, "gallery"], [/(?:^|\s)(calculator|कैलकुलेटर)(?=\s|$)/i, "calculator"], [/(?:^|\s)(chrome|क्रोम)(?=\s|$)/i, "chrome"],
    [/(?:^|\s)(maps|map|मैप्स|मैप)(?=\s|$)/i, "maps"], [/(?:^|\s)(gmail|जीमेल)(?=\s|$)/i, "gmail"], [/(?:^|\s)(settings|setting|सेटिंग्स|सेटिंग)(?=\s|$)/i, "settings"],
    [/(?:^|\s)(phonepe|phone pe|फोनपे)(?=\s|$)/i, "phonepe"], [/(?:^|\s)(paytm|पेटीएम)(?=\s|$)/i, "paytm"], [/(?:^|\s)(spotify|स्पॉटिफाई)(?=\s|$)/i, "spotify"],
    [/(?:^|\s)(telegram|टेलीग्राम)(?=\s|$)/i, "telegram"], [/(?:^|\s)(snapchat|स्नैपचैट)(?=\s|$)/i, "snapchat"], [/(?:^|\s)(amazon|अमेज़न|अमेजन)(?=\s|$)/i, "amazon"],
    [/(?:^|\s)(flipkart|फ्लिपकार्ट)(?=\s|$)/i, "flipkart"], [/(?:^|\s)(clock|घड़ी)(?=\s|$)/i, "clock"], [/(?:^|\s)(contacts|contact|कॉन्टैक्ट्स|कॉन्टैक्ट)(?=\s|$)/i, "contacts"]
  ];
  var SITES = [[/(amazon|अमेज़न|अमेजन)/i, "amazon"], [/(flipkart|फ्लिपकार्ट)/i, "flipkart"], [/(myntra|मिंत्रा)/i, "myntra"], [/(meesho|मीशो)/i, "meesho"], [/(irctc|आईआरसीटीसी)/i, "irctc"], [/(wikipedia|विकिपीडिया)/i, "wikipedia"], [/(github|गिटहब)/i, "github"]];

  var EMERG_RE = /(?:^|\s)(police|पुलिस|ambulance|एम्बुलेंस|एम्बुलैंस|fire\s*brigade|फायर\s*ब्रिगेड|दमकल|emergency|इमरजेंसी|100|101|102|108|112|1091|1098|1930)(?=\s|$)/i;
  var SECRET_RE = /(?:^|\s)(otp|ओटीपी|password|पासवर्ड|pin|cvv|पिन)(?=\s|$)/i;
  var CALLV_RE = /(?:^|\s)(call|कॉल|phone|फोन|dial|ring|milao|मिलाओ|lagao|लगाओ|lagana|लगाना|bulao|बुलाओ|dial)(?=\s|$)/i;
  var WA_RE = /(?:^|\s)(whatsapp|whats app|व्हाट्सएप|वॉट्सऐप|व्हाट्सऐप)(?=\s|$)/i;
  var VIDEO_RE = /(?:^|\s)(video|वीडियो)(?=\s|$)/i;
  var SMS_RE = /(?:^|\s)(sms|एसएमएस)(?=\s|$)/i;


  // ---- phone controls: torch, volume, brightness, wifi..., screenshot, back/home ----
  var DV = {
    torch: "tourch|torc|tarch|torch|flash\\s*light|flashlight|टॉर्च|टोर्च|फ्लैश\\s*लाइट|फ़्लैशलाइट|फ्लैशलाइट|टार्च|torchh?",
    volume: "volume|वॉल्यूम|वाल्यूम|awaz|awaaz|aawaz|आवाज़|आवाज|sound|साउंड|आवाज़ें",
    brightness: "brightness|ब्राइटनेस|roshni|रोशनी|चमक",
    wifi: "wi-?fi|वाई\\s*-?फाई|वाईफाई|वायफाय|वाई-फाई|wifi",
    bluetooth: "bluetooth|ब्लूटूथ|ब्लू\\s*टूथ|blutooth|bl[a-z]{0,3}\\s*t[ou]{1,2}th|बल्यूटूथ|ब्ल्यूटूथ|ब्लुटूथ|बलूटूथ|ब्लू\\s*टुथ",
    hotspot: "hotspot|हॉटस्पॉट|हॉट\\s*स्पॉट|tethering",
    airplane: "airplane\\s*mode|aeroplane\\s*mode|flight\\s*mode|एयरप्लेन|एरोप्लेन|फ्लाइट\\s*मोड|हवाई\\s*जहाज़?\\s*मोड",
    location: "location|gps|लोकेशन|जीपीएस",
    mobile_data: "mobile\\s*data|मोबाइल\\s*डेटा|मोबाइल\\s*डाटा|internet|इंटरनेट|net|नेट|data|डेटा|डाटा|net\\s+on|net\\s+off",
    dnd: "dnd|do\\s*not\\s*disturb|डू\\s*नॉट\\s*डिस्टर्ब|डीएनडी|disturb|डिस्टर्ब",
    battery_saver: "battery\\s*saver|बैटरी\\s*सेवर|power\\s*saving|पावर\\s*सेविंग",
    rotation: "auto\\s*rotate|rotation|ऑटो\\s*रोटेट|रोटेशन|autorotate",
    nfc: "nfc|एनएफसी",
    dark_mode: "dark\\s*mode|डार्क\\s*मोड|night\\s*mode|नाइट\\s*मोड",
    screenshot: "screen\\s*shot|screenshot|स्क्रीन\\s*शॉट|स्क्रीनशॉट|screen\\s*capture",
    notifications: "notifications?|नोटिफिकेशन|नोटिफ़िकेशन|सूचनाएं|सूचनाएँ|quick\\s*settings",
    recents: "recent\\s*apps?|recents|रीसेंट|रिसेंट|हाल\\s*के\\s*ऐप"
  };
  var ON_ = "(?:on|chalu|chaalu|jalao|jala|चालू|जलाओ|जला|ऑन|start|enable|khol|kholo|खोलो|खोल)", OFF_ = "(?:off|band|bandh|bujhao|bujha|बंद|बुझाओ|बुझा|ऑफ|stop|disable)";
  var UP_ = "(?:badhao|badha|badhana|bada|zyada|jyada|ज़्यादा|ज्यादा|बढ़ाओ|बढ़ा|बढ़ाना|बड़ा|increase|up|tez|तेज़|तेज|full|max|maximum|फुल|मैक्स|ऊँचा|unchi|ऊंचा)", DOWN_ = "(?:kam|कम|ghatao|ghata|घटाओ|घटा|decrease|down|dheere|धीरे|low|min|minimum|नीचे|छोटा)";
  function readDevice(txt) {
    var t = " " + String(txt || "").toLowerCase().replace(/[.,!?।]/g, " ").replace(/\s+/g, " ").trim() + " ";
    if (t.split(" ").length > 9) return null;
    function has(k) { return new RegExp("(?:^|\\s)(?:" + DV[k] + ")(?=\\s|$)", "i").test(t); }
    var on = new RegExp("(?:^|\\s)" + ON_ + "(?=\\s|$)", "i").test(t), off = new RegExp("(?:^|\\s)" + OFF_ + "(?=\\s|$)", "i").test(t);
    var up = new RegExp("(?:^|\\s)" + UP_ + "(?=\\s|$)", "i").test(t), down = new RegExp("(?:^|\\s)" + DOWN_ + "(?=\\s|$)", "i").test(t);
    var mute = /(?:^|\s)(?:mute|silent|म्यूट|साइलेंट|chup|चुप)(?=\s|$)/i.test(t), unmute = /(?:^|\s)(?:unmute|अनम्यूट)(?=\s|$)/i.test(t);
    function d(what, extra) { var sl = { what: what }; for (var k in extra) sl[k] = extra[k]; return { intent: "device", slots: sl, canonical: what }; }
    if (has("screenshot")) return d("screenshot", {});
    if (has("torch")) return d("torch", { state: off ? "off" : "on" });
    if (has("brightness")) return d("brightness", { dir: down ? "down" : "up" });
    if (has("volume") || mute || unmute) { if (/(?:^|\s)(?:phone|फोन|फ़ोन)\s+(?:silent|साइलेंट)/i.test(t) || mute) return d("volume", { dir: "mute" }); if (unmute) return d("volume", { dir: "unmute" }); if (/(?:^|\s)(?:full|max|maximum|फुल|मैक्स)(?=\s|$)/i.test(t)) return d("volume", { dir: "max" }); if (up || down) return d("volume", { dir: down ? "down" : "up" }); if (off) return d("volume", { dir: "mute" }); }
    var set = ["airplane", "hotspot", "wifi", "bluetooth", "dnd", "battery_saver", "rotation", "nfc", "dark_mode", "mobile_data", "location"];
    for (var i = 0; i < set.length; i++) if (has(set[i])) { if (set[i] === "mobile_data" && !(on || off)) continue; return d(set[i], { state: off ? "off" : on ? "on" : "toggle" }); }
    if ((on || off) && /(?:^|\s)(?:light|लाइट|batti|बत्ती)(?=\s|$)/.test(t)) return d("torch", { state: off ? "off" : "on" });
    if (has("notifications") && /(?:dikhao|dikha|kholo|khol|दिखाओ|दिखा|खोलो|खोल|show|open|pull)/i.test(t)) return d("notifications", {});
    if (has("recents")) return d("recents", {});
    if (/^ (?:back|वापस|पीछे|peeche|wapas|piche) (?:jao|jaao|chalo|karo|जाओ|चलो|करो|ja|जा)? ?$/i.test(t) || /^ (?:go )?back ?$/.test(t)) return d("back", {});
    if (/^ (?:home|होम)(?: (?:screen|स्क्रीन))?(?: (?:pe|par|पे|पर))?(?: (?:jao|jaao|chalo|karo|जाओ|चलो|करो|ja|जा))? ?$/i.test(t) || /^ go home ?$/.test(t)) return d("home", {});
    if (/^ (?:screen|स्क्रीन|phone|फोन|फ़ोन) (?:ko )?(?:lock|लॉक)(?: (?:karo|kar do|करो|कर दो))? ?$/i.test(t)) return d("lock", {});
    return null;
  }
  function clean(s) {
    s = String(s || "").replace(/\btel\b/gi, "tell").replace(/\bwhats?a+p+\b/gi, "whatsapp").replace(/\b(?:mesage|messge|massage|mesg)\b/gi, "message").replace(/[“”"‘’`]/g, " ").replace(/[,;!?।|]+/g, " ").replace(/\s+/g, " ").trim();
    return s;
  }
  function stripFill(s) {
    var prev;
    do { prev = s; s = s.replace(START_FILL, "").replace(END_FILL, "").trim(); } while (s !== prev);
    return s;
  }

  /* ---- time: returns {text, rest} where text is a phrase the app's schedule parser understands ---- */
  var REL_RE = /(\d+|ek|do|teen|char|paanch|das|एक|दो|तीन|चार|पाँच|पांच|दस|बीस|तीस|पंद्रह)\s*(minute|min|mins|मिनट|ghante|ghanta|ghantay|घंटे|घंटा|hour|hours|hr)\s*(baad|बाद|me|में|mein|later)/i;
  var ABS_RE = /(?:(kal|कल|aaj|आज|parso|परसों|परसो)\s*)?(?:(subah|सुबह|savere|dopahar|दोपहर|shaam|शाम|raat|रात)\s*)?(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(baje|बजे|am|pm)(?=\s|$)/i;
  function findTime(s) {
    var m = REL_RE.exec(s), kind = "rel";
    if (!m) { m = ABS_RE.exec(s); kind = "abs"; }
    if (!m) return null;
    var before = s.slice(0, m.index);
    // a time that comes after "ki ..." / "bolo ..." belongs to the message text, not to a schedule
    if (before.trim().length && new RegExp("(?:^|\\s)(?:ki|kii|ke|कि|के|bolo|bol do|likho|likh do|लिखो|बोलो|लिख दो|बोल दो|that)(?:\\s|$)", "i").test(before)) return null;
    // "alarm lagao 7 baje" is not a schedule either
    return { text: m[0].trim(), rest: (before + " " + s.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(), index: m.index, kind: kind };
  }

  /* ---- helpers ---- */
  function cleanName(n) {
    n = String(n || "").trim();
    n = n.replace(/^(?:to|ko|को|se|से|on|pe|par|पर|पे|and|aur)\s+/i, "").replace(/\s+(?:ko|को|se|से|ka|ki|ke|का|की|के)$/i, "").trim();
    return n;
  }
  function cleanText(t) {
    t = String(t || "").replace(END_FILL, "").trim();
    t = t.replace(/\s+(?:sms|एसएमएस)$/i, "").replace(/\s+(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे|se|से)$/i, "").replace(/\s+(?:on whatsapp|whatsapp pe|whatsapp par)$/i, "").trim();
    return t;
  }

  /* ---- message-like sentences: returns {name,text,kind} ---- */
  function readMessage(s) {
    var m;
    s = s.replace(/^(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे|se|से)\s+(?=.+\s(?:ko|को)\s)/i, "");
    // English: send T to N on whatsapp / message N that T / text N T / tell N T / whatsapp N and say T
    if ((m = /^send\s+(.+?)\s+to\s+(.+?)(?:\s+on\s+whatsapp)?$/i.exec(s))) return { name: cleanName(m[2]), text: cleanText(m[1]) };
    if ((m = /^(?:message|msg|whatsapp)\s+(.+?)\s+(?:that|and say|saying|ki)\s+(.+)$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^whatsapp\s+(?!(?:app|pe|par|se|khol|kholo|open|chalao|chalu|start|launch|shuru|on|business)\b)(\S+)\s+(?!(?:app|kholo)\b)(.+)$/i.exec(s)) && !/\bcall\b/i.test(s)) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^(?:sms|एसएमएस)\s+(\S+)\s+(.+)$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^(?:text|tell)\s+(\S+(?:\s+(?:ji|jee))?)\s+(.+?)(?:\s+on\s+whatsapp)?$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    // Hinglish/Hindi:  N ko ... ki T  |  N ko ... T SENDV
    var ko = /^(?:whatsapp\s+(?:pe|par|se|से|पर|पे)\s+|व्हाट्सएप\s+(?:पर|पे|से)\s+)?(.+?)\s+(?:ko|को)\s+(.+)$/i.exec(s);
    if (ko) {
      var name = ko[1], rest = ko[2];
      var mk = new RegExp("^(?:(?:whatsapp|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप)\\s+(?:pe|par|पर|पे)\\s+)?(?:(?:whatsapp|व्हाट्सएप)\\s*|(?:message|msg|मैसेज|text|sms|एसएमएस)\\s*)?" + DO + "?\\s*" + KI + "\\s+(.+)$", "i").exec(rest);
      if (/^(?:message|msg|मैसेज|text|whatsapp|व्हाट्सएप|sms|एसएमएस)\s/i.test(rest) && (m = new RegExp("^(?:message|msg|मैसेज|text|whatsapp|व्हाट्सएप|sms|एसएमएस)\\s+" + "(?:" + DO + "|" + SENDV + ")\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:whatsapp|व्हाट्सएप)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:message|msg|मैसेज|text|sms|एसएमएस|whatsapp|व्हाट्सएप)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:text|msg|message|मैसेज)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:likh do|likh dena|likhna|likho|bhej do|bhej dena|bhejo|लिख दो|लिख देना|लिखो|भेज दो|भेजो)\\s+(.+)$", "i").exec(rest)) && !/^(?:ki|कि)\\s/i.test(rest.replace(/^\\S+\\s+\\S*\\s*/, "")) ) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^" + TELLV + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:sms|एसएमएस)\\s+" + SENDV + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:sms|एसएमएस)\\s+" + SENDV + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:whatsapp|व्हाट्सएप)\\s+(?:pe|par|पर|पे)\\s+(.+?)\\s+" + SENDV + "$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(.+?)\\s+" + SENDV + "(?:\\s+(?:whatsapp|व्हाट्सएप)\\s+(?:pe|par|पर|पे))?$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1].replace(/^(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे)\s+/i, "")) };
      if ((m = new RegExp("^(.+?)\\s+(?:sms|एसएमएस)\\s+" + SENDV + "$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:" + TELLV + ")\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(.+?)\\s+" + TELLV + "$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
    }
    // "whatsapp pe N ko T bhejo"
    if ((m = new RegExp("^(?:whatsapp|व्हाट्सएप)\\s+(?:pe|par|पर|पे)\\s+(.+?)\\s+(?:ko|को)\\s+(.+?)\\s+" + SENDV + "$", "i").exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    return null;
  }

  function readCall(s) {
    var m;
    s = s.replace(/^(?:whatsapp|व्हाट्सएप)\s+(?:se|से|pe|par|पर|पे)\s+/i, "");
    if ((m = /^(?:video\s+call|whatsapp\s+call|call|phone|dial)\s+(.+)$/i.exec(s)) && !/\s(?:ko|को)\s/i.test(s)) return { name: cleanName(m[1]) };
    if ((m = /^(.+?)\s+(?:ko|को)\s+(?:(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|se|से|पर|पे)\s+)?(?:(?:whatsapp|व्हाट्सएप|video|वीडियो)\s+)?(?:call|कॉल|phone|फोन|dial)(?:\s+.*)?$/i.exec(s))) return { name: cleanName(m[1]) };
    if ((m = /^(?:whatsapp|व्हाट्सएप)\s+(?:se|से)\s+(.+?)\s+(?:ko|को)\s+(?:video\s+|वीडियो\s+)?(?:call|कॉल|phone|फोन)/i.exec(s))) return { name: cleanName(m[1]) };
    if ((m = /^(.+?)\s+(?:se|से)\s+(?:baat|बात)\s+/i.exec(s))) return { name: cleanName(m[1]) };
    if ((m = /^(.+?)\s+(?:ka|का)\s+number\s+(?:lagao|लगाओ|milao|मिलाओ|dial)/i.exec(s))) return { name: cleanName(m[1]) };
    if ((m = /^(.+?)\s+(?:ko|को)\s+(?:bulao|बुलाओ)$/i.exec(s))) return { name: cleanName(m[1]) };
    if ((m = /^(.+?)\s+(?:ko|को)\s+(?:फोन|phone)\s+(?:करो|लगाओ|मिलाओ|karo|lagao|milao|kar|कर)/i.exec(s))) return { name: cleanName(m[1]) };
    return null;
  }

  function hourFromMatch(m) {
    var h = parseInt(m[3], 10), mi = parseInt(m[4] || "0", 10), per = (m[2] || "").toLowerCase(), u = (m[5] || "").toLowerCase();
    var pm = u === "pm" || /dopahar|दोपहर|shaam|शाम/.test(per) || (/raat|रात/.test(per) && h >= 6 && h <= 11);
    if (u === "am" || /subah|सुबह|savere/.test(per)) pm = false;
    if (h >= 13) return { hour: h % 24, minute: mi };
    return { hour: (h % 12) + (pm ? 12 : 0), minute: mi };
  }

  // "kuch gaana laga do" has no title: play something popular instead of searching for the word "gaana"
  function genericSong(q) { return /^(?:kuch|koi|ek|कुछ|कोई|एक)?\s*(?:accha|achha|acha|अच्छा|naya|new|नया|hindi|हिंदी)?\s*(?:gaana|gana|gaane|song|songs|music|गाना|गाने|सॉन्ग|म्यूज़िक|म्यूजिक)$/i.test(q) ? "trending new hindi songs" : q; }
  function two(n) { return (n < 10 ? "0" : "") + n; }

  /* ---- main ---- */
  function read(input) {
    var orig = String(input || "").trim();
    if (!orig || orig.length > 300) return null;
    var s = stripFill(clean(orig.replace(/[०-९]/g, function (d) { return "०१२३४५६७८९".indexOf(d); })));
    if (!s) return null;
    // questions / advice about something are conversation, not commands
    if (/(?:\bkya hai|क्या है|\bkaun hai|कौन है|\bkya hota hai|क्या होता है|\bkaise (?:kaam|bante|banate|karte)|कैसे (?:काम|बनाते|करते))\s*\??$/i.test(s) || (/(?:\bkya|क्या|chahiye|चाहिए)\s*\??$/i.test(s) && !/(?:bhej|likh|bol|bata|send|भेज|लिख|बोल|बता|karo|kar do|करो|कर दो|lagao|लगाओ|chalao|चलाओ)/i.test(s))) return null;
    var low = pad(s.toLowerCase());

    // 1. secrets are never sent
    if (SECRET_RE.test(low) && /(?:bhej|भेज|send|bata|बता|bol|बोल|whatsapp|व्हाट्सएप|message|मैसेज|do)/i.test(low)) return { intent: "secret_refuse", slots: {}, canonical: null };

    // 2. emergency numbers: need the full confirmation phrase (handled by the executor); never scheduled
    if (EMERG_RE.test(low) && (CALLV_RE.test(low) || /(?:bulao|बुलाओ)/.test(low))) {
      var em = EMERG_RE.exec(low)[1].toLowerCase();
      return { intent: "emergency", slots: { number: em }, canonical: em + " ko call karo" };
    }

    // 2b. phone controls (torch, volume, wifi, screenshot, back/home ...)
    var dvr = readDevice(s); if (dvr) return dvr;
    var bi = /^(gallery|camera|photos|contacts|messages|settings|calculator|clock|calendar|files|maps|notes|गैलरी|कैमरा|कॉन्टैक्ट्स|सेटिंग्स|कैलकुलेटर|घड़ी)\s+(?:dikhao|dikha\s*do|dikhana|दिखाओ|दिखा\s*दो|दिखाना)$/i.exec(s.trim());
    if (bi) return { intent: "open_app", slots: { app: bi[1].toLowerCase() }, canonical: bi[1] + " kholo" };

    // 3. schedule: a clock/relative time + something to do
    var tm = findTime(s);
    var core = s, when = null;
    var koM = /\s(?:ko|को|to)\s/i.exec(s), koPos = koM ? koM.index : -1;
    if (tm) {
      var sched;
      if (tm.kind === "rel" || /(?:\bat|\bin|\bafter|\bremind\w*)\s*$/i.test(s.slice(0, tm.index)) || tm.index === 0) sched = true;
      else if (koPos < 0 || /^\s(?:to)\s$/i.test(koM[0])) sched = false;
      else if (tm.index < koPos) sched = true;                                    // "kal 7 baje mummy ko ..."
      else sched = s.slice(koPos + koM[0].length, tm.index).trim() === "";         // "mummy ko kal 7 baje ..." ; a time after other words belongs to the text
      if (!sched) tm = null;
    }
    if (tm && /(?:message|msg|मैसेज|bhej|भेज|send|likh|लिख|whatsapp|व्हाट्सएप|call|कॉल|phone|फोन|bol|बोल|bata|बता|text|sms|एसएमएस)/i.test(tm.rest) && !/(?:alarm|अलार्म|timer|टाइमर|jaga|जगा)/i.test(tm.rest)) {
      when = tm.text; core = stripFill(tm.rest);
    }
    core = core.replace(/\s+at$/i, "").replace(/^remind(?: me)?\s+(?:and|to)\s+/i, "").trim();
    var lowc = pad(core.toLowerCase());

    // 4. message (whatsapp / sms)
    var isSms = SMS_RE.test(lowc);
    var msg = null;
    msg = readMessage(core);
    if (msg && msg.name && msg.text) {
      var nm = msg.name, tx = msg.text;
      var canon = nm + " ko " + (isSms ? "sms bhejo ki " : "whatsapp pe ") + tx + (isSms ? "" : " bhejo");
      if (when) return { intent: "schedule_message", slots: { name: nm, text: tx, at: when }, when: when, canonical: when + " " + nm + " ko whatsapp pe message karna ki " + tx };
      return { intent: isSms ? "sms" : "whatsapp_message", slots: { name: nm, text: tx }, canonical: canon };
    }

    // 5. call
    if (CALLV_RE.test(lowc) || /(?:baat|बात)\s+(?:kar|kij|कर|कीज)/i.test(lowc)) {
      var cl = readCall(core);
      if (cl && cl.name) {
        var video = VIDEO_RE.test(lowc), wa = WA_RE.test(lowc);
        if (when) return { intent: "schedule_call", slots: { name: cl.name, at: when }, when: when, canonical: when + " " + cl.name + " ko call karna" };
        if (video) return { intent: "whatsapp_call", slots: { name: cl.name, mode: "video" }, canonical: cl.name + " ko whatsapp pe video call karo" };
        if (wa) return { intent: "whatsapp_call", slots: { name: cl.name, mode: "voice" }, canonical: cl.name + " ko whatsapp pe call karo" };
        return { intent: "phone_call", slots: { name: cl.name }, canonical: cl.name + " ko call karo" };
      }
    }

    // 5b. "send Rahul a WhatsApp message saying I will be late" / "राहुल को व्हाट्सएप पर मैसेज भेजो कि ..."
    var em = /^(?:please\s+)?(?:send|text|message|whatsapp)\s+([a-zऀ-ॿ][^\s]*(?:\s+[a-zऀ-ॿ][^\s]*)?)\s+(?:a\s+|an\s+)?(?:whatsapp\s+)?(?:message|msg|text)\s+(?:saying|that says|saying that|to say|that|telling (?:him|her|them) (?:that)?)\s+(.+)$/i.exec(s);
    if (em && !SECRET_RE.test(low)) { var enm = cleanName(em[1]); return { intent: "whatsapp_message", slots: { name: enm, text: cleanText(em[2]) }, canonical: enm + " ko whatsapp pe " + cleanText(em[2]) + " bhejo" }; }
    var hm0 = /^([^\s]+(?:\s+[^\s]+)?)\s+(?:ko|को)\s+(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे)\s+(?:message|msg|मैसेज)\s+(?:bhejo|bhej do|भेजो|भेज दो)\s+(?:ki|कि)\s+(.+)$/i.exec(s);
    if (hm0 && !SECRET_RE.test(low)) { var hn = cleanName(hm0[1]); return { intent: "whatsapp_message", slots: { name: hn, text: cleanText(hm0[2]) }, canonical: hn + " ko whatsapp pe " + cleanText(hm0[2]) + " bhejo" }; }

    // 6. alarm / timer
    if (/(?:alarm|अलार्म|timer|टाइमर|jaga|जगा|utha|उठा)/i.test(lowc)) {
      var EN = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
      core = core.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\b/gi, function (w) { return EN[w.toLowerCase()]; })
        .replace(/(\d{1,2})\s+(?:in the morning|in the evening|at night|in the afternoon)/i, function (x, n) { return n + (/morning/i.test(x) ? " am" : " pm"); })
        .replace(/(?:^|\s)(ek|do|teen|char|chaar|paanch|panch|chhe|saat|aath|nau|das|gyarah|barah|एक|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|ग्यारह|बारह)(?=\s*(?:baje|बजे|minute|min|मिनट|ghante|घंटे))/gi, function (x, w) { return " " + WORDS_NUM[w.toLowerCase()]; });
      lowc = pad(core.toLowerCase());
    }
    var a = /(?:alarm|अलार्म)/i.test(lowc), t = /(?:timer|टाइमर)/i.test(lowc), wake = /(?:jaga|जगा|utha|उठा)/i.test(lowc);
    if (a || wake) {
      var am = ABS_RE.exec(core);
      if (!am) { var hm2 = /(?:(subah|सुबह|savere|dopahar|दोपहर|shaam|शाम|raat|रात)\s*)?(\d{1,2})\s*[:.]\s*(\d{2})/i.exec(core); if (hm2) am = [hm2[0], null, hm2[1], hm2[2], hm2[3], ""]; if (hm2) am = [hm2[0], null, hm2[1] || "", hm2[2], hm2[3], ""]; }
      if (am) { var hm = hourFromMatch(am); return { intent: "alarm", slots: hm, canonical: two(hm.hour) + ":" + two(hm.minute) + " baje ka alarm laga do" }; }
    }
    if (t) {
      var tmm = /(\d+|ek|do|teen|char|paanch|das|एक|दो|तीन|चार|पाँच|दस)\s*(minute|min|मिनट|second|sec|सेकंड|ghante|ghanta|घंटे|hour|hours|hours|minutes|seconds)/i.exec(core);
      if (tmm) {
        var n = /^\d+$/.test(tmm[1]) ? +tmm[1] : (WORDS_NUM[tmm[1].toLowerCase()] || 0), u = tmm[2].toLowerCase();
        var sec = /^(sec|second|सेकंड)/.test(u) ? n : /^(ghant|घंट|hour)/.test(u) ? n * 3600 : n * 60;
        var label = /^(sec|second|सेकंड)/.test(u) ? n + " second" : /^(ghant|घंट|hour)/.test(u) ? n + " ghanta" : n + " minute";
        return { intent: "timer", slots: { seconds: sec }, canonical: label + " ka timer laga do" };
      }
    }

    // 7. play on YouTube
    var PLAYV = "(?:chalao|bajao|sunao|play karo|play kar do|play|laga do|lagao|laga de|chala do|baja do|suna do|चलाओ|बजाओ|सुनाओ|प्ले करो|लगा दो|लगाओ|चला दो|बजा दो|सुना दो|laga|लगा)";
    var pm;
    var PV2 = "(?:play|प्ले|chalao|चलाओ|bajao|बजाओ|sunao|सुनाओ|laga do|लगा दो|lagao|लगाओ|laga|लगा|chala do|चला दो|baja do|बजा दो)";
    var KIND = "(?:gaana|gana|gaane|song|songs|music|गाना|गाने|म्यूज़िक|म्यूजिक|सॉन्ग|सोंग|bhajan|भजन)";
    if ((pm = new RegExp("^" + KIND + "\\s+" + PV2 + "(?:\\s+(?:karo|kar do|करो|कर दो))?\\s+(?!(?:youtube|यूट्यूब)(?:\\s|$))(.+)$", "i").exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = new RegExp("^(?:play|प्ले|chalao|चलाओ|bajao|बजाओ)(?:\\s+(?:karo|करो))?\\s+(.+?)(?:\\s+(?:on\\s+)?(?:youtube|यूट्यूब)(?:\\s+(?:pe|par|पर|पे))?)?$", "i").exec(core)) && !CALLV_RE.test(lowc) && pm[1].length > 1) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = new RegExp("^(?:youtube|यूट्यूब)\\s+(?:pe|par|पर|पे)\\s+(.+?)\\s+" + PLAYV + "$", "i").exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = new RegExp("^(.+?)\\s+" + PLAYV + "\\s+(?:youtube|यूट्यूब)\\s+(?:pe|par|पर|पे)$", "i").exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = /^play\s+(.+?)\s+on\s+youtube$/i.exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = /^(?:youtube|यूट्यूब)\s+(?:par|पर|pe|पे)\s+(.+?)\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)\s+(?:chalao|चलाओ)$/i.exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    if ((pm = new RegExp("^(.+?)\\s+(?:ka\\s+gaana|का\\s+गाना)\\s+" + PLAYV + "$", "i").exec(core))) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));
    function isApp(q) { var lq = pad(q.toLowerCase()); for (var z = 0; z < APPS.length; z++) if (APPS[z][0].test(lq)) return true; return false; }
    if ((pm = new RegExp("^(.+?)\\s+" + PLAYV + "$", "i").exec(core)) && !isApp(pm[1]) && !/^(?:mujhe|mujhko|hume|humein|meri|mera|mere|apna|मुझे|मुझको|हमें|मेरी|मेरा)(?:\s|$)/i.test(pm[1]) && !/(?:joke|chutkula|kahani|story|shayari|poem|चुटकुला|कहानी|शायरी|कविता)/i.test(pm[1]) && !CALLV_RE.test(lowc) && !/(?:ko|को)\\s/.test(pm[1]) && pm[1].split(/\\s+/).length <= 8 && pm[1].length > 1) return { intent: "play_youtube", slots: { query: genericSong(pm[1].trim()) }, canonical: "youtube pe " + genericSong(pm[1].trim()) + " chalao" };
    if ((pm = new RegExp("^(.+?)\\s+" + PLAYV + "$", "i").exec(core)) && /(?:gaane|gaana|bhajan|song|songs|aarti|chalisa|गाने|गाना|भजन|आरती|चालीसा|केसरिया|kesariya|tum hi ho|तुम ही हो|lofi|लोफी|shape of you|trending)/i.test(pm[1])) return (function (q) { q = genericSong(q); return { intent: "play_youtube", slots: { query: q }, canonical: "youtube pe " + q + " chalao" }; })(pm[1].trim().replace(/\s+(?:search karo|search kar|सर्च करो)\s+(?:aur|और)$/i, ""));

    // 8. browse / search
    var SRCH = "(?:search karo|search kar do|search kar|search|dhundo|dhoondo|khojo|google karo|google kar|dikhao|dikha do|browser me dikhao|सर्च करो|ढूंढो|खोजो|गूगल करो|दिखाओ|दिखा दो)";
    var site = null; for (var i = 0; i < SITES.length; i++) if (SITES[i][0].test(core)) { site = SITES[i][1]; break; }
    var sm;
    if ((sm = new RegExp("^(?:browser\\s+(?:me|mein|में)\\s+|ब्राउज़र\\s+में\\s+)(.+?)\\s+" + SRCH + "$", "i").exec(core))) return { intent: "browse", slots: { query: sm[1].trim() }, canonical: "browser me " + sm[1].trim() + " search karo" };
    if ((sm = new RegExp("^(?:search|google|गूगल)\\s+(.+)$", "i").exec(core))) return { intent: "browse", slots: { query: sm[1].trim() }, canonical: "browser me " + sm[1].trim() + " search karo" };
    if (!site && (sm = new RegExp("^(.+?)\\s+" + SRCH + "$", "i").exec(core)) && !CALLV_RE.test(lowc)) return { intent: "browse", slots: { query: sm[1].replace(/^(?:browser\s+me\s+|ब्राउज़र\s+में\s+)/i, "").trim() }, canonical: "browser me " + sm[1].replace(/^(?:browser\s+me\s+|ब्राउज़र\s+में\s+)/i, "").trim() + " search karo" };
    if (site || /(?:\.com|\.org|\.in|\.gov\.in|\.net)(?:\s|$)/i.test(core)) {
      var opn = /(?:kholo|khol do|khol|open karo|open|dikhao|दिखाओ|खोलो|खोल दो|ओपन करो)/i.test(core);
      if (site && !/(?:ko|को)\s/.test(core) && !/(?:^|\s)(?:app|ऐप)(?:\s|$)/i.test(core) && (opn || new RegExp(SRCH, "i").test(core))) return { intent: "browse", slots: { site: site }, canonical: core };
      if (!site && opn) return { intent: "browse", slots: { url: (/(\S+\.(?:com|org|in|net))/i.exec(core) || [])[1] || core }, canonical: core };
    }

    // 9. open an app
    var OPENV = "(?:kholo|khol do|khol dena|khol|on karo|on kar do|on|ऑन करो|ऑन कर दो|open karo|open kar do|open|chalu karo|chalu kar do|start karo|launch karo|launch|chalao|shuru karo|खोलो|खोल दो|खोल देना|चालू करो|चलाओ|शुरू करो|ओपन करो|le chalo)";
    var om;
    if ((om = new RegExp("^(?:open|launch)\\s+(.+)$", "i").exec(core)) || (om = new RegExp("^(.+?)\\s+(?:app\\s+|ऐप\\s+)?" + OPENV + "$", "i").exec(core)) || (om = /^(.+?)\s+pe\s+le\s+chalo$/i.exec(core))) {
      var app = om[1].replace(/\s+(?:app|ऐप)$/i, "").trim();
      for (var k = 0; k < APPS.length; k++) if (APPS[k][0].test(pad(app.toLowerCase()))) return { intent: "open_app", slots: { app: APPS[k][1] === "youtube" ? "youtube" : APPS[k][1] }, canonical: APPS[k][1] + " kholo" };
      if (app.split(/\s+/).length <= 2) return { intent: "open_app", slots: { app: app }, canonical: app + " kholo" };
    }
    return null;
  }


  /* ---- steps inside an app that is already on screen ("second video play karo", "mummy ko search karo", "send") ---- */
  var ORD = { pehli: 1, pehla: 1, pehle: 1, first: 1, "1st": 1, "पहली": 1, "पहला": 1, "पहले": 1, dusri: 2, dusra: 2, doosri: 2, doosra: 2, dusre: 2, second: 2, "2nd": 2, "दूसरी": 2, "दूसरा": 2, "दूसरे": 2, teesri: 3, teesra: 3, third: 3, "3rd": 3, "तीसरी": 3, "तीसरा": 3, chauthi: 4, chautha: 4, fourth: 4, "4th": 4, "चौथी": 4, "चौथा": 4, paanchvi: 5, panchvi: 5, paanchva: 5, fifth: 5, "5th": 5, "पांचवी": 5, "पाँचवी": 5, "पांचवा": 5, "छठी": 6, sixth: 6, "6th": 6, "सेकंड": 2, "सैकंड": 2, "सेकेंड": 2, "थर्ड": 3, "फर्स्ट": 1, "फ़र्स्ट": 1, "फोर्थ": 4, "फिफ्थ": 5, last: -1, aakhri: -1, "आखिरी": -1 };
  var ORDRE = "(pehli|pehla|pehle|first|1st|पहली|पहला|पहले|dusri|dusra|doosri|doosra|dusre|second|2nd|दूसरी|दूसरा|दूसरे|teesri|teesra|third|3rd|तीसरी|तीसरा|chauthi|chautha|fourth|4th|चौथी|चौथा|paanchvi|panchvi|paanchva|fifth|5th|पांचवी|पाँचवी|पांचवा|छठी|sixth|6th|last|aakhri|आखिरी|सेकंड|सैकंड|सेकेंड|थर्ड|फर्स्ट|फ़र्स्ट|फोर्थ|फिफ्थ)";
  function readStep(input) {
    var s = stripFill(clean(String(input || ""))).replace(/^(?:ab|abhi|ab ke|ab to|अब|फिर|phir|fir|uske baad|उसके बाद|ok|ji|जी)\s+/i, "").replace(/\s+(?:ji|जी)$/i, "").trim();
    if (!s || s.length > 180) return null;
    var m, low = s.toLowerCase();
    var s0 = clean(String(input || "")).replace(/^(?:ab|abhi|ab ke|ab to|अब|फिर|phir|fir|uske baad|उसके बाद|ok|ji|जी)\s+/i, "").trim();   // keeps words like "hello" that are message text
    var PLAY = "(?:play|प्ले|chalao|चलाओ|kholo|खोलो|lagao|लगाओ|laga do|लगा दो|chala do|चला दो|dikhao|दिखाओ|open|khol do|खोल दो|sunao|सुनाओ|bajao|बजाओ)";
    // "ye second wali jo Shahrukh Khan ka trailer ki video chal rahi hai us par tap karo" -> Nth video (+ words of its title)
    var TAPV = "(?:tap|taap|टैप|click|क्लिक|dabao|dabana|दबाओ|दबाना|chalao|chala do|play|प्ले|kholo|khol do|open|खोलो|चलाओ|चला दो|select|चुनो|चुन लो|lagao|लगाओ)";
    if (new RegExp("(?:^|\\s)" + ORDRE + "(?=\\s|$)", "i").test(s) && /(video|वीडियो|reel|trailer|ट्रेलर|song|गाना|gaana|result|रिजल्ट)/i.test(s) && new RegExp(TAPV + "(?:\\s+(?:karo|kar do|kijiye|करो|कर दो|कीजिए|do|दो))?\\s*$", "i").test(s) && !/^(?:search|सर्च)/i.test(s)) {
      var om2 = new RegExp("(?:^|\\s)" + ORDRE + "(?=\\s|$)", "i").exec(s), w2 = om2[1].toLowerCase();
      var STOPW = {}; ("wali wala vali वाली वाला ye yeh is us uspar par pe पर पे ko को ki ka ke की का के ho hai है रही rahi chal चल video वीडियो videos trailer ट्रेलर result रिजल्ट song गाना reel jo जो upar ऊपर screen स्क्रीन me में mein aur और karo kar do करो कर दो tap taap टैप click क्लिक dabao दबाओ chalao चलाओ play प्ले kholo खोलो open select chala khol lagao लगाओ चला रहा raha रहा उस us").split(/\s+/).forEach(function (x) { STOPW[x] = 1; });
      for (var ok2 in ORD) STOPW[ok2] = 1;
      var after = s.split(/\s+(?:jo|जो)\s+/i); var tw = (after.length > 1 ? after.slice(1).join(" ") : s).split(/\s+/).filter(function (x) { return x && !STOPW[x.toLowerCase()]; });
      var title = tw.join(" ").trim();
      var sl2 = { n: ORD[w2] || ORD[om2[1]] || 1 }; if (title && tw.length <= 6 && title.length >= 3) sl2.text = title;
      return { intent: "ui_step", op: "nth_video", slots: sl2, needs: "video" };
    }
    // "King trailer par tap karo" / "Settings ko dabao" -> tap the thing with those words
    if ((m = new RegExp("^(.{2,60}?)\\s+(?:(?:par|pe|पर|पे|ko|को|on)\\s+)?" + TAPV + "(?:\\s+(?:karo|kar do|kijiye|करो|कर दो|कीजिए|do|दो))?$", "i").exec(s)) && !/^(?:play|प्ले|gaana|गाना|video|वीडियो|song)\b/i.test(m[1]) && !/\b(?:whatsapp|व्हाट्सएप|message|मैसेज|call|कॉल)\b/i.test(m[1]) && /(?:tap|taap|टैप|click|क्लिक|dabao|दबाओ|dabana|दबाना)/i.test(s)) {
      var tx = m[1].replace(/\s+(?:par|pe|पर|पे|ko|को|on)$/i, "").trim();
      if (tx.split(/\s+/).length <= 7) return { intent: "ui_step", op: "tap", slots: { text: tx }, needs: "screen" };
    }
    // 2nd video / video number 3
    if ((m = new RegExp("^" + ORDRE + "\\s*(?:wali|wala|vali|waali|वाली|वाला|ki|ka|की|का)?\\s*(?:video|वीडियो|song|गाना|gaana|reel|short)(?:\\s+" + PLAY + ")?(?:\\s+(?:karo|करो|kar do|कर दो))?$", "i").exec(s)) || (m = new RegExp("^(?:" + PLAY + "\\s+)?(?:" + ORDRE + ")\\s*(?:wali|wala|vali|waali|वाली|वाला)?\\s*(?:video|वीडियो|song|गाना)\\s*" + PLAY + "?(?:\\s+(?:karo|करो|kar do|कर दो))?$", "i").exec(s)))
      { var w = m[1].toLowerCase(); return { intent: "ui_step", op: "nth_video", slots: { n: ORD[w] || ORD[m[1]] || 1 }, needs: "video" }; }
    if ((m = new RegExp("^(?:video|वीडियो)\\s*(?:number|नंबर|no\\.?)\\s*(\\d+)(?:\\s+" + PLAY + ")?(?:\\s+(?:karo|करो))?$", "i").exec(s)) || (m = new RegExp("^(\\d+)\\s*(?:number|नंबर|no\\.?)\\s*(?:wali|wala|वाली|वाला)?\\s*(?:video|वीडियो)(?:\\s+" + PLAY + ")?(?:\\s+(?:karo|करो))?$", "i").exec(s)))
      return { intent: "ui_step", op: "nth_video", slots: { n: parseInt(m[1], 10) }, needs: "video" };
    if (/^(?:next|agli|agla|अगली|अगला|अगले)\s*(?:video|वीडियो|song|गाना)?(?:\s+(?:play|chalao|karo|चलाओ|करो))?$/i.test(s)) return { intent: "ui_step", op: "next_video", slots: {}, needs: "video" };
    // send / back / scroll / like
    if (/^(?:send|sand|सेंड|भेज|bhej|bhejo|भेजो)(?:\s+(?:kar|karo|kardo|kar do|कर|करो|कर दो|do|दो|dena|देना))*$/i.test(s) || /^(?:bhej do|भेज दो|send kar do|सेंड कर दो|message bhej do|मैसेज भेज दो)$/i.test(s)) return { intent: "ui_step", op: "send", slots: {}, needs: "chat" };
    if (/^(?:peeche|piche|back|vapas|wapas|वापस|पीछे)(?:\s+(?:jao|chalo|karo|jaao|जाओ|चलो|करो))?$/i.test(s)) return { intent: "ui_step", op: "back", slots: {} };
    if ((m = /^(?:(neeche|niche|down|नीचे|upar|ऊपर|up)\s+)?scroll(?:\s+(neeche|niche|down|नीचे|upar|ऊपर|up))?(?:\s+(?:karo|kar do|करो))?$|^(neeche|niche|नीचे|upar|ऊपर)\s+(?:jao|karo|जाओ|करो|scroll karo|स्क्रॉल करो)$|^(?:नीचे|ऊपर)\s+स्क्रॉल\s+करो$/i.exec(s))) { var dd = (m[1] || m[2] || m[3] || s.split(/\s+/)[0]).toLowerCase(); return { intent: "ui_step", op: "scroll", slots: { dir: /upar|ऊपर|up/.test(dd) ? "up" : "down" } }; }
    // reels / shorts: "reel scroll karo", "agli reel", "5 reels scroll karo", "reel dekhte raho", "next short"
    if (/(?:^|\s)(?:reels?|रील्स?|रील|shorts?|शॉर्ट्स?)(?=\s|$)/i.test(s) && /(?:scroll|स्क्रॉल|next|agl[ie]|agla|अगली|अगला|badlo|बदलो|dekh|देख|dikhao|दिखाओ|skip|swipe|chalao|चलाओ|chalte|चलते|karte raho|करते रहो)/i.test(s) && !/(?:like|लाइक|share|शेयर|comment|कमेंट|save|सेव|follow|फॉलो)/i.test(s)) {
      var nm = /(\d{1,2})/.exec(s), keep = /(?:raho|rahna|रहो|रहना|lagatar|लगातार|continuous|keep)/i.test(s);
      return { intent: "ui_step", op: "scroll", slots: { dir: "down", n: nm ? Math.min(30, +nm[1]) : keep ? 10 : 1, keep: keep ? 1 : 0, reel: 1 } };
    }
    if (/^(?:like|लाइक)(?:\s+(?:karo|kar do|करो|कर दो))?$/i.test(s)) return { intent: "ui_step", op: "like", slots: {}, needs: "video" };
    if (/^(?:subscribe|सब्सक्राइब)(?:\s+(?:karo|kar do|करो|कर दो))?$/i.test(s)) return { intent: "ui_step", op: "subscribe", slots: {}, needs: "video" };
    if ((m = new RegExp("^" + ORDRE + "\\s*(?:wala|wali|vala|वाला|वाली)?\\s*(?:result|रिजल्ट|option|ऑप्शन)\\s*(?:kholo|open|खोलो|karo|करो)?$", "i").exec(s))) return { intent: "ui_step", op: "nth", slots: { n: ORD[m[1].toLowerCase()] || ORD[m[1]] || 1 } };
    // open the Nth result / the chat of someone already searched
    if ((m = new RegExp("^" + ORDRE + "\\s*(?:wali|wala|vali|वाली|वाला)?\\s*(?:chat|चैट|contact|कॉन्टैक्ट)\\s*(?:kholo|open|खोलो|karo|करो)?$", "i").exec(s))) return { intent: "ui_step", op: "pick", slots: { n: ORD[m[1].toLowerCase()] || ORD[m[1]] || 1 }, needs: "chat" };
    if ((m = /^(?:search\s+(?:me|mein|में)\s+)?(.+?)\s+(?:wali|wala|वाली|वाला|ki|ka|की|का)\s+(?:chat|चैट)\s*(?:kholo|open|खोलो|karo|करो)?$/i.exec(s))) return { intent: "ui_step", op: "pick", slots: { name: cleanName(m[1]) }, needs: "chat" };
    // search inside the app (WhatsApp contact search)
    if ((m = /^(.+?)\s+(?:ko\s+)?(?:search|dhundo|dhoondo|khojo|सर्च|ढूंढो|खोजो)\s*(?:karo|kar do|kar|करो|कर दो|कर)?$/i.exec(s)) || (m = /^(?:search|सर्च)\s+(?:(?:karo|kar do|करो|कर दो)\s+)?(.+?)(?:\s+(?:karo|kar do|करो|कर दो))?$/i.exec(s))) {
      var nmv = cleanName(m[1]); if (nmv && nmv.split(/\s+/).length <= 3) return { intent: "ui_step", op: "search", slots: { text: nmv }, needs: "search" };
    }
    // type text into the open chat
    s = s0;
    if ((m = /^(?:(?:ye|yeh|is|ise|इसे|ये|यह)\s+)?(?:message|msg|मैसेज)?\s*(?:likho|likh do|likh|type karo|type kar do|टाइप करो|लिखो|लिख दो)\s*[:\-]?\s*(.+)$/i.exec(s)) || (m = /^(?:message|msg|मैसेज)\s*[:\-]\s*(.+)$/i.exec(s))) { var tt = cleanText(m[1]); if (tt) return { intent: "ui_step", op: "write", slots: { text: tt }, needs: "chat" }; }
    // fill a named field: "username me abc dalo", "password mein xyz daal do", "email field me a@b.com likho"
    if ((m = /^(user\s*name|username|यूजर\s*नेम|यूज़र\s*नेम|नाम|name|email|ईमेल|e-?mail|password|पासवर्ड|pass|mobile|phone|number|नंबर|otp)\s*(?:field|box|में|me|mein)?\s*(?:me|mein|में)?\s+(.+?)\s+(?:dalo|daalo|daal do|dal do|daal|dalna|डालो|डाल दो|डाल|likho|likh do|लिखो|लिख दो|bharo|bhar do|भरो|भर दो|type karo|टाइप करो|enter karo|dedo|de do|दे दो)$/i.exec(s)) && !/^(?:otp)$/i.test(m[1]))
      return { intent: "ui_step", op: "fill", slots: { field: m[1].replace(/\s+/g, "").toLowerCase().replace(/^यू[जज़]र?नेम$|^username$/, "username"), text: m[2].replace(/\s+(?:at the rate|at)\s+/ig, "@").trim() }, needs: "form" };
    // buttons and navigation on screen
    if (/^(?:log\s*in|login|sign\s*in|लॉग\s*इन|लॉगिन|साइन\s*इन)(?:\s+(?:button|बटन))?(?:\s+(?:karo|kar do|dabao|dabado|press karo|click karo|करो|कर दो|दबाओ))?$/i.test(s)) return { intent: "ui_step", op: "tap", slots: { text: "Log in" }, needs: "form" };
    if (/^(?:log\s*out|logout|sign\s*out|lock\s*out|lockout|लॉग\s*आउट|लॉगआउट|लॉक\s*आउट|साइन\s*आउट)(?:\s+(?:karo|kar do|kardo|करो|कर दो))?$/i.test(s)) return { intent: "ui_step", op: "tap", slots: { text: "Log out" }, needs: "form" };
    if ((m = /^(?:settings|सेटिंग्स?|सेटिंग)\s*(?:me|mein|में|pe|par|पर)\s*(?:jao|chalo|jaao|जाओ|चलो)$/i.exec(s))) return { intent: "ui_step", op: "tap", slots: { text: "Settings" }, needs: "app" };
    if (/^(?:screen|स्क्रीन|phone|फोन|फ़ोन)\s*(?:ko\s*)?(?:lock|लॉक)\s*(?:karo|kar do|kardo|करो|कर दो)?$|^(?:lock|लॉक)\s*(?:karo|kar do|kardo|करो|कर दो)$/i.test(s)) return { intent: "ui_step", op: "lock", slots: {}, needs: "any" };
    if (/^(?:home|होम)\s*(?:pe|par|पर)?\s*(?:jao|chalo|जाओ|चलो|karo|करो)?$/i.test(s)) return { intent: "ui_step", op: "home", slots: {}, needs: "any" };
    // "instagram pe jao" / "browser pe jao" / "browser me jao"
    if ((m = /^(.+?)\s+(?:pe|par|me|mein|में|पर|पे)\s+(?:jao|chalo|jaao|ja|जाओ|चलो|जा)$/i.exec(s)) && m[1].split(/\s+/).length <= 3 && !/^(?:youtube|instagram)?\s*(?:video|reel)/i.test(m[1])) {
      var ap = m[1].trim(); if (/^(?:browser|ब्राउज़र|ब्राउजर|chrome|क्रोम)$/i.test(ap)) return { intent: "open_app", slots: { app: "chrome" }, canonical: "chrome kholo" };
      return { intent: "open_app", slots: { app: ap }, canonical: ap + " kholo" };
    }
    if ((m = /^(.+?)\s+(?:likho|likh do|type karo|लिखो|लिख दो|टाइप करो)$/i.exec(s)) && m[1].split(/\s+/).length <= 14 && !/\s(?:ko|को)\s/.test(s)) return { intent: "ui_step", op: "write", slots: { text: cleanText(m[1].replace(/^(?:ye|yeh|ये|यह)\s+/i, "")) }, needs: "chat" };
    return null;
  }
  // "whatsapp business kholo, mummy ko search karo, hello likho, send karo" -> steps; null unless EVERY part is understood
  function readSteps(input) {
    var t = String(input || "").trim(); if (!t || t.length > 300) return null;
    var parts = t.split(/\s*(?:,|;|\bphir\b|\bfir\b|\buske baad\b|\bus ke baad\b|\bphir se\b|\band then\b|\bthen\b|\baur\b|फिर|उसके बाद|और फिर|\bऔर\b)\s*/i).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2 || parts.length > 8) return null;
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var st = readStep(parts[i]), r = st ? null : read(parts[i]);
      if (st) out.push(st);
      else if (r && r.intent !== "chat" && !/^schedule_|emergency|secret_refuse/.test(r.intent) && !/^(?:whatsapp_message|whatsapp_call|phone_call|sms)$/.test(r.intent)) out.push(r);
      else return null;
    }
    return out;
  }

  return { read: read, readStep: readStep, readSteps: readSteps, findTime: findTime, version: 2 };
});
