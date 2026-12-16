/* Word-meaning layer. The rule reader (intent.js) knows whole sentence shapes; this one knows what each WORD means
   (action, app, person, link-word, filler) and builds the command from those meanings in any word order.
   read(text) -> {intent, slots, confidence, confirm, prompt, why} | null.  explain(text) -> [{w, meaning}] for debugging.
   Dependency-free; runs in Node and in the WebView. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RXLEX = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var M = {}; // word -> concept
  function add(c, list) { list.split(/\s+/).forEach(function (w) { if (w) M[w] = c; }); }

  // ---- actions ----
  add("CALL", "call कॉल phone फोन फ़ोन dial डायल ring milao मिलाओ baat बात karao कराओ");
  add("MSG", "message msg मैसेज sms text bhejo bhej भेजो भेज send सेंड likho likh लिखो bolo bol बोलो बोल bata bataao batao बता बताओ बताना keh kah kaho कहो कह puchho pucho पूछो पूछ de dedo");
  add("OPEN", "kholo khol खोलो खोल open launch ओपन start chalu चालू on ऑन jao jaao जाओ chalo चलो");
  add("PLAY", "play प्ले chalao chala चलाओ चला bajao baja बजाओ बजा sunao suna सुनाओ सुना lagao laga लगाओ लगा dikhao दिखाओ");
  add("SEARCH", "search सर्च khojo khoj खोजो खोज dhundo dhoondo ढूंढो ढूँढो ढूंढ find google dekho देखो pata पता");
  // ---- things ----
  add("SONG", "gaana gana gaane gane song songs music गाना गाने गीत म्यूजिक म्यूज़िक");
  add("VIDEO", "video videos वीडियो विडियो reel reels trailer ट्रेलर");
  add("YT", "youtube यूट्यूब यूटूब");
  add("WA", "whatsapp व्हाट्सएप व्हाट्सऐप वाट्सएप whatsap watsapp");
  add("BIZ", "business बिजनेस बिज़नेस");
  add("PERSON", "mummy mommy mom maa ma मम्मी मॉम माँ मां मम्मा papa pappa dad पापा पप्पा bhai bhaiya भाई भैया behen behan बहन didi दीदी dada दादा dadi दादी nana नाना nani नानी chacha चाचा chachi चाची mama मामा mami मामी bua बुआ fufa फूफा beta बेटा beti बेटी wife बीवी husband पति sasur ससुर saas सास boss बॉस sir सर madam मैडम");
  // ---- link words ----
  add("TO", "ko को se से to");
  add("THAT", "कि that saying");
  add("ON", "pe par पे पर on me mein में");
  add("POSS", "ka ki ke का की के");
  add("FILL", "please plz pls प्लीज़ प्लीज zara jara ज़रा जरा yaar यार na ना तो ek एक hi ही bas बस abhi अभी jaldi जल्दी kar karo करो कर kardo do दो dena देना de रहा rahi raha hai है hain हैं mujhe मुझे mere मेरे meri मेरी hum हम main मैं aap आप the a an and aur और then phir फिर");
  // person words that are really verbs when used as the 2nd word ("bol do") are handled by position

  var APP = {
    youtube: "youtube यूट्यूब", whatsapp: "whatsapp व्हाट्सएप", instagram: "instagram insta इंस्टाग्राम इंस्टा", facebook: "facebook fb फेसबुक",
    telegram: "telegram टेलीग्राम", snapchat: "snapchat स्नैपचैट", chrome: "chrome क्रोम browser ब्राउज़र ब्राउजर", gmail: "gmail जीमेल mail मेल",
    maps: "maps map मैप्स मैप", camera: "camera कैमरा", gallery: "gallery गैलरी photos फोटोज़", settings: "settings सेटिंग्स सेटिंग",
    calculator: "calculator कैलकुलेटर", clock: "clock घड़ी", phonepe: "phonepe फोनपे", gpay: "gpay paytm पेटीएम", spotify: "spotify स्पॉटिफाई",
    twitter: "twitter x ट्विटर", linkedin: "linkedin लिंक्डइन", amazon: "amazon अमेज़न", flipkart: "flipkart फ्लिपकार्ट", netflix: "netflix नेटफ्लिक्स",
    zoom: "zoom ज़ूम", meet: "meet मीट", playstore: "playstore प्लेस्टोर", files: "files फाइल्स", contacts: "contacts कॉन्टैक्ट्स", messages: "messages मैसेजेस"
  };
  var APPW = {}; Object.keys(APP).forEach(function (k) { APP[k].split(/\s+/).forEach(function (w) { APPW[w] = k; }); });

  function tok(text) {
    return String(text || "").normalize("NFKC").replace(/[०-९]/g, function (d) { return String(d.charCodeAt(0) - 0x966); })
      .replace(/[.,!?।"“”:;()]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  }
  function concept(w) {
    var l = w.toLowerCase();
    if (APPW[l]) return "APP";
    return M[l] || M[w] || null;
  }
  function explain(text) { return tok(text).map(function (w) { var l = w.toLowerCase(); return { w: w, meaning: APPW[l] ? "APP:" + APPW[l] : (M[l] || M[w] || "unknown") }; }); }

  function clean(a) { return a.join(" ").replace(/\s+/g, " ").trim(); }
  function pr(r) {
    var s = r.slots;
    if (r.intent === "whatsapp_message") return "क्या आप " + s.name + " को WhatsApp पर " + (s.text ? "\"" + s.text + "\" " : "") + "भेजना चाहते हैं?";
    if (r.intent === "sms") return "क्या आप " + s.name + " को SMS भेजना चाहते हैं?";
    if (r.intent === "phone_call") return "क्या आप " + s.name + " को कॉल करना चाहते हैं?";
    if (r.intent === "whatsapp_call") return "क्या आप " + s.name + " को WhatsApp पर कॉल करना चाहते हैं?";
    if (r.intent === "open_app") return "क्या आप " + s.app + " खोलना चाहते हैं?";
    if (r.intent === "play_youtube") return "क्या आप YouTube पर \"" + s.query + "\" चलाना चाहते हैं?";
    if (r.intent === "browse") return "क्या आप \"" + s.query + "\" सर्च करना चाहते हैं?";
    return "क्या आप यही करना चाहते हैं?";
  }
  function done(intent, slots, conf, why) {
    var r = { intent: intent, slots: slots, confidence: +Math.min(conf, 0.92).toFixed(2), why: why };
    r.confirm = r.confidence < 0.8; r.prompt = pr(r); return r;
  }

  function read(text) {
    var T = tok(text); if (T.length < 2 || T.length > 40) return null;
    var low = " " + T.join(" ").toLowerCase() + " ";
    if (/ (kya|kaise|kaisa|kaisi|kyun|kyu|kab|kaun|kitna|kitne|क्या|कैसे|कैसा|कैसी|क्यों|कब|कौन|कितना|कितने|what|why|how|who|when|where|which|is|are|does|do you|tell me about|explain|samjha|समझा) /.test(low) && !/ (ki|कि|that|saying) /.test(low)) return null;
    if (/ (joke|jokes|story|kahani|kahaani|shayari|chutkula|chutkule|poem|kavita|कहानी|चुटकुला|चुटकुले|शायरी|कविता|जोक|स्टोरी) /.test(low) && !/ youtube | यूट्यूब /.test(low)) return null;
    var C = T.map(concept), has = function (c) { return C.indexOf(c) >= 0; }, idx = function (c) { return C.indexOf(c); };
    var app = null; for (var i = 0; i < T.length; i++) if (C[i] === "APP") { app = APPW[T[i].toLowerCase()]; break; }
    var biz = has("BIZ"), wa = has("WA") || app === "whatsapp";
    var iTo = idx("TO"), iThat = -1;
    for (var j = 1; j < T.length; j++) if (C[j] === "THAT" || (/^(ki|कि)$/i.test(T[j]) && j >= 2)) { iThat = j; break; }
    var verbMsg = has("MSG"), verbCall = has("CALL"), verbOpen = has("OPEN"), verbPlay = has("PLAY"), verbSearch = has("SEARCH");

    // who: person word, else the 1-2 unknown words right before "ko"
    function who() {
      for (var k = 0; k < T.length; k++) if (C[k] === "PERSON") return { n: T[k], sure: true, at: k };
      if (iTo > 0) {
        var out = [], k2 = iTo - 1;
        while (k2 >= 0 && out.length < 2 && (C[k2] === null || C[k2] === undefined)) { out.unshift(T[k2]); k2--; }
        if (out.length) return { n: clean(out), sure: false, at: iTo - out.length };
      }
      return null;
    }
    // MESSAGE / CALL to somebody
    if ((verbMsg || verbCall || (iThat > 0 && iTo >= 0)) && !verbOpen) {
      var p = who();
      if (p) {
        var isCall = verbCall && !(verbMsg && iThat > 0 && !/^(call|कॉल)$/i.test(T[iThat - 1] || ""));
        if (verbCall && verbMsg && iThat > 0) isCall = false;
        if (isCall && !(verbMsg && iThat > 0)) {
          return done(wa ? "whatsapp_call" : "phone_call", { name: p.n }, p.sure ? 0.9 : 0.7, "call verb + person");
        }
        // payload: after "ki/that", else the plain words after the person (minus verbs/apps/filler)
        var text = "";
        if (iThat > 0) text = clean(T.slice(iThat + 1));
        else {
          var rest = [], start = iTo >= 0 ? iTo + 1 : p.at + 1;
          for (var m = start; m < T.length; m++) { var cc = C[m]; if (cc === "MSG" || cc === "FILL" || cc === "WA" || cc === "BIZ" || cc === "ON" || cc === "TO" || cc === "APP" || cc === "CALL") continue; rest.push(T[m]); }
          text = clean(rest);
        }
        var conf = (p.sure ? 0.85 : 0.65) + (text ? 0.07 : -0.1) + (wa ? 0.03 : 0);
        var it = /^(sms)$/i.test(T.join(" ")) || T.some(function (w) { return w.toLowerCase() === "sms"; }) ? "sms" : "whatsapp_message";
        var s = { name: p.n, text: text }; if (biz) s.business = true;
        return done(it, s, conf, "message verb + person" + (text ? " + payload" : ""));
      }
    }
    // OPEN an app
    if (verbOpen && !verbPlay) {
      if (app) return done("open_app", { app: app === "chrome" && /brows|ब्राउ/i.test(text) ? "chrome" : app }, 0.88, "open verb + known app");
      var left = []; for (var q = 0; q < T.length; q++) if (C[q] === null || C[q] === undefined) left.push(T[q]);
      if (left.length && left.length <= 2) return done("open_app", { app: clean(left) }, 0.58, "open verb + unknown word as app");
    }
    // PLAY something
    if (verbPlay && app && !has("SONG") && !has("VIDEO") && !has("YT") && T.length <= 3) return done("open_app", { app: app }, 0.8, "show/put + app");
    if (verbPlay || (has("SONG") && !verbSearch) || (has("YT") && T.length > 2)) {
      var qs = []; for (var z = 0; z < T.length; z++) { var c2 = C[z]; if (c2 === null || c2 === undefined || c2 === "PERSON") qs.push(T[z]); }
      var query = clean(qs);
      if (query || has("SONG") || has("VIDEO")) return done("play_youtube", { query: query || "trending new hindi songs" }, query ? 0.8 : 0.72, "play verb + what to play");
    }
    // SEARCH
    if (verbSearch) {
      var sq = []; for (var y = 0; y < T.length; y++) { var c3 = C[y]; if (c3 === null || c3 === undefined || c3 === "PERSON" || c3 === "SONG" || c3 === "VIDEO") sq.push(T[y]); }
      if (sq.length) return done("browse", { query: clean(sq) }, 0.78, "search verb + topic");
    }
    return null;
  }
  return { read: read, explain: explain, tok: tok, prompt: function (intent, slots) { return pr({ intent: intent, slots: slots || {} }); }, version: 1 };
});
