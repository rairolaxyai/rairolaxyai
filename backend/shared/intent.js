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

  function clean(s) {
    s = String(s || "").replace(/\bwhats?a+p+\b/gi, "whatsapp").replace(/\b(?:mesage|messge|massage|mesg)\b/gi, "message").replace(/[“”"‘’`]/g, " ").replace(/[,;!?।|]+/g, " ").replace(/\s+/g, " ").trim();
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
    t = t.replace(/\s+(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे|se|से)$/i, "").replace(/\s+(?:on whatsapp|whatsapp pe|whatsapp par)$/i, "").trim();
    return t;
  }

  /* ---- message-like sentences: returns {name,text,kind} ---- */
  function readMessage(s) {
    var m;
    s = s.replace(/^(?:whatsapp|व्हाट्सएप)\s+(?:pe|par|पर|पे|se|से)\s+(?=.+\s(?:ko|को)\s)/i, "");
    // English: send T to N on whatsapp / message N that T / text N T / tell N T / whatsapp N and say T
    if ((m = /^send\s+(.+?)\s+to\s+(.+?)(?:\s+on\s+whatsapp)?$/i.exec(s))) return { name: cleanName(m[2]), text: cleanText(m[1]) };
    if ((m = /^(?:message|msg|whatsapp)\s+(.+?)\s+(?:that|and say|saying|ki)\s+(.+)$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^whatsapp\s+(?!(?:app|pe|par|se|khol|kholo|open|chalao|chalu)\b)(\S+)\s+(?!(?:app|kholo)\b)(.+)$/i.exec(s)) && !/\bcall\b/i.test(s)) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^(?:sms|एसएमएस)\s+(\S+)\s+(.+)$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    if ((m = /^(?:text|tell)\s+(\S+(?:\s+(?:ji|jee))?)\s+(.+?)(?:\s+on\s+whatsapp)?$/i.exec(s))) return { name: cleanName(m[1]), text: cleanText(m[2]) };
    // Hinglish/Hindi:  N ko ... ki T  |  N ko ... T SENDV
    var ko = /^(?:whatsapp\s+(?:pe|par|se|से|पर|पे)\s+|व्हाट्सएप\s+(?:पर|पे|से)\s+)?(.+?)\s+(?:ko|को)\s+(.+)$/i.exec(s);
    if (ko) {
      var name = ko[1], rest = ko[2];
      var mk = new RegExp("^(?:(?:whatsapp|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप)\\s+(?:pe|par|पर|पे)\\s+)?(?:(?:whatsapp|व्हाट्सएप)\\s*|(?:message|msg|मैसेज|text|sms|एसएमएस)\\s*)?" + DO + "?\\s*" + KI + "\\s+(.+)$", "i").exec(rest);
      if (/^(?:message|msg|मैसेज|text|whatsapp|व्हाट्सएप|sms|एसएमएस)\s/i.test(rest) && (m = new RegExp("^(?:message|msg|मैसेज|text|whatsapp|व्हाट्सएप|sms|एसएमएस)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:whatsapp|व्हाट्सएप)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:message|msg|मैसेज|text|sms|एसएमएस|whatsapp|व्हाट्सएप)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
      if ((m = new RegExp("^(?:text|msg|message|मैसेज)\\s+" + DO + "\\s+" + KI + "\\s+(.+)$", "i").exec(rest))) return { name: cleanName(name), text: cleanText(m[1]) };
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
    var s = stripFill(clean(orig));
    if (!s) return null;
    var low = pad(s.toLowerCase());

    // 1. secrets are never sent
    if (SECRET_RE.test(low) && /(?:bhej|भेज|send|bata|बता|bol|बोल|whatsapp|व्हाट्सएप|message|मैसेज|do)/i.test(low)) return { intent: "secret_refuse", slots: {}, canonical: null };

    // 2. emergency numbers: need the full confirmation phrase (handled by the executor); never scheduled
    if (EMERG_RE.test(low) && (CALLV_RE.test(low) || /(?:bulao|बुलाओ)/.test(low))) {
      var em = EMERG_RE.exec(low)[1].toLowerCase();
      return { intent: "emergency", slots: { number: em }, canonical: em + " ko call karo" };
    }

    // 3. schedule: a clock/relative time + something to do
    var tm = findTime(s);
    var core = s, when = null;
    var koPos = s.search(/\s(?:ko|को|to)\s/i), future = /(?:bhejna|भेजना|karna|करना|likhna|लिखना|lagana|लगाना|bolna|बोलना|batana|बताना)\s*(?:whatsapp\s*(?:pe|par)|व्हाट्सएप\s*(?:पर|पे))?$/i.test(tm ? tm.rest.replace(END_FILL, "") : "");
    if (tm && !(tm.index < koPos || koPos < 0 || tm.kind === "rel" || future || /(?:\bat\b|\bremind)/i.test(s))) tm = null;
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

    // 6. alarm / timer
    var a = /(?:alarm|अलार्म)/i.test(lowc), t = /(?:timer|टाइमर)/i.test(lowc), wake = /(?:jaga|जगा)/i.test(lowc);
    if (a || wake) {
      var am = ABS_RE.exec(core);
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
    var OPENV = "(?:kholo|khol do|khol dena|khol|open karo|open kar do|open|chalu karo|chalu kar do|start karo|launch karo|launch|chalao|shuru karo|खोलो|खोल दो|खोल देना|चालू करो|चलाओ|शुरू करो|ओपन करो|le chalo)";
    var om;
    if ((om = new RegExp("^(?:open|launch)\\s+(.+)$", "i").exec(core)) || (om = new RegExp("^(.+?)\\s+(?:app\\s+|ऐप\\s+)?" + OPENV + "$", "i").exec(core)) || (om = /^(.+?)\s+pe\s+le\s+chalo$/i.exec(core))) {
      var app = om[1].replace(/\s+(?:app|ऐप)$/i, "").trim();
      for (var k = 0; k < APPS.length; k++) if (APPS[k][0].test(pad(app.toLowerCase()))) return { intent: "open_app", slots: { app: APPS[k][1] === "youtube" ? "youtube" : APPS[k][1] }, canonical: APPS[k][1] + " kholo" };
      if (app.split(/\s+/).length <= 2) return { intent: "open_app", slots: { app: app }, canonical: app + " kholo" };
    }
    return null;
  }

  return { read: read, findTime: findTime, version: 1 };
});
