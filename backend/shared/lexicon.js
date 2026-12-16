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

  var TYPO = {}; // typo -> proper word
  function addT(canon, list) { list.split(/\s+/).forEach(function (w) { if (w) { TYPO[w] = canon; } }); }
  addT("message", "mesage mssg msge massage maseg messeg massege mesej mesaj masage");
  addT("youtube", "yutube youtub utube yotube youtbe yutub youtub");
  addT("whatsapp", "whatsap whtsapp watsap whatapp whatsaap wtsapp watsapp wtsap whatsapp_");
  addT("video", "vdo vidio vedio viedo vidoe");
  addT("search", "serch searh sarch seach");
  addT("play", "plae pley");
  addT("gaana", "gaanaa ganaa gaano");
  addT("kholo", "kholdo kholna");
  addT("open", "opn opne");
  addT("call", "cal kol");
  // ---- more vocabulary (synonyms, Hinglish spellings, STT variants) ----
  add("CALL", "kol कोल phonekro mila milado milana lagana ringkaro baatkaro baatkarao baatkaravo cal");
  add("MSG", "massege mesage mssg msge massage maseg messeg mesej likhdo likhna bhejdo bhejna bhijwao bhijwa batado bol_do sandesh सन्देश संदेश संदेशा लिख_दो भिजवाओ भेजना बताना कहो कह कहना keh kaho kehdo");
  add("OPEN", "kholna kholdo khulwao khulwa खोलना खुलवाओ चालू_करो शुरू shuru shuruu karo_open launch_karo opn opne ओपेन ओपन_करो");
  add("PLAY", "plae pley playkaro chalana chalado bajana bajado सुनना सुनादो बजाना चलाना चलादो dekhna देखना dikhana दिखाना");
  add("SEARCH", "serch searh sarch seach khojna dhundna ढूंढना खोजना तलाश talash check चेक janna जानना");
  add("SONG", "geet gaanaa songg sng gaano ganaa गाना_गाने भजन bhajan ghazal ग़ज़ल लोरी lori qawwali कव्वाली");
  add("VIDEO", "vdo vidio vedio viedo vidoe वीडियोज़ shorts शॉर्ट्स short clip क्लिप movie मूवी film फिल्म फ़िल्म episode एपिसोड serial सीरियल");
  add("YT", "yutube youtub utube yotube youtbe yt यू_ट्यूब यूट्यूब_पर");
  add("WA", "whatsap whtsapp watsap whatapp whatsaap wtsapp wa व्हाट्सअप वॉट्सऐप वाट्सअप व्हाट्सऐप्प वाट्सऐप");
  add("PERSON", "bhabhi भाभी jija जीजा jiju जीजू sasur ससुर saas सास chacha चाचा chachi चाची mama मामा mami मामी nana नाना nani नानी dada दादा dadi दादी bua बुआ fufa फूफा beta बेटा beti बेटी son daughter wife पत्नी biwi बीवी husband पति shohar शौहर dost दोस्त friend फ्रेंड yaar_ बॉस boss sir सर madam मैडम teacher टीचर doctor डॉक्टर aunty आंटी uncle अंकल neighbour पड़ोसी didi दीदी sister brother bro sis cousin कजिन devar देवर nanad ननद saali साली sala साला");
  add("FILL", "jee जी ji haan हाँ हां please_ krdo kardo karde kar_do kr krna kro karna करना करदो कर_दो thoda थोड़ा jra zra yr yar bhai_ arre अरे are oye ओए hey हे hello हेलो listen सुनो suno सुन_ना ok okay ओके ओकेy theek ठीक");
  // ---- link words ----
  add("TO", "ko को se से to");
  add("THAT", "कि that saying");
  add("ON", "pe par पे पर on me mein में");
  add("POSS", "ka ki ke का की के");
  add("FILL", "please plz pls प्लीज़ प्लीज zara jara ज़रा जरा yaar यार na ना तो ek एक hi ही bas बस abhi अभी jaldi जल्दी kar karo करो कर kardo do दो dena देना de रहा rahi raha hai है hain हैं mujhe मुझे mere मेरे meri मेरी hum हम main मैं aap आप the a an and aur और then phir फिर");
  // person words that are really verbs when used as the 2nd word ("bol do") are handled by position

  var APP = {
    zomato: "zomato zomatto जोमैटो ज़ोमैटो", swiggy: "swiggy swigy स्विगी", meesho: "meesho mesho मीशो", myntra: "myntra मिंत्रा", ola: "ola ओला", uber: "uber उबर", rapido: "rapido रैपिडो",
    irctc: "irctc आईआरसीटीसी railone रेलवन", hotstar: "hotstar हॉटस्टार jiohotstar जियोहॉटस्टार", jiocinema: "jiocinema जियोसिनेमा", primevideo: "primevideo prime प्राइम", sharechat: "sharechat शेयरचैट", moj: "moj मोज", josh: "josh जोश",
    discord: "discord डिस्कॉर्ड", teams: "teams टीम्स", canva: "canva कैनवा", capcut: "capcut कैपकट", chatgpt: "chatgpt चैटजीपीटी", gemini: "gemini जेमिनी", pinterest: "pinterest पिंटरेस्ट", reddit: "reddit रेडिट",
    truecaller: "truecaller ट्रूकॉलर", bhim: "bhim भीम", amazonpay: "amazonpay", paytm: "paytm पेटीएम", googlepay: "googlepay gpay जीपे", hotstar2: "disney डिज़्नी", zee5: "zee5 ज़ी5", sonyliv: "sonyliv सोनीलिव", gaana: "gaanaapp", wynk: "wynk विंक", jiosaavn: "jiosaavn saavn सावन", ytmusic: "ytmusic",
    drive: "drive ड्राइव", docs: "docs डॉक्स", sheets: "sheets शीट्स", calendar: "calendar कैलेंडर", notes: "notes नोट्स keep कीप", translate: "translate ट्रांसलेट", photos2: "snapseed स्नैपसीड", shareit: "shareit शेयरइट", xender: "xender", mxplayer: "mxplayer एमएक्स", vlc: "vlc",
    
    youtube: "youtube यूट्यूब", whatsapp: "whatsapp व्हाट्सएप", instagram: "instagram insta इंस्टाग्राम इंस्टा", facebook: "facebook fb फेसबुक",
    telegram: "telegram टेलीग्राम", snapchat: "snapchat स्नैपचैट", chrome: "chrome क्रोम browser ब्राउज़र ब्राउजर", gmail: "gmail जीमेल mail मेल",
    maps: "maps map मैप्स मैप", camera: "camera कैमरा", gallery: "gallery गैलरी photos फोटोज़", settings: "settings सेटिंग्स सेटिंग",
    calculator: "calculator कैलकुलेटर", clock: "clock घड़ी", phonepe: "phonepe फोनपे", gpay: "gpay paytm पेटीएम", spotify: "spotify स्पॉटिफाई",
    twitter: "twitter x ट्विटर", linkedin: "linkedin लिंक्डइन", amazon: "amazon अमेज़न", flipkart: "flipkart फ्लिपकार्ट", netflix: "netflix नेटफ्लिक्स",
    zoom: "zoom ज़ूम", meet: "meet मीट", playstore: "playstore प्लेस्टोर", files: "files फाइल्स", contacts: "contacts कॉन्टैक्ट्स", messages: "messages मैसेजेस"
  };
  var APPW = {}; Object.keys(APP).forEach(function (k) { APP[k].split(/\s+/).forEach(function (w) { APPW[w] = k; }); });


  // ---- fuzzy (typo / spelling variants), Latin script only ----
  function skel(w) { return w.replace(/aa+/g, "a").replace(/ee+|ii+/g, "i").replace(/oo+|uu+/g, "u").replace(/ph/g, "f").replace(/w/g, "v").replace(/z/g, "j").replace(/(.)\1+/g, "$1").replace(/h(?=.)/g, "").replace(/[aeiou]+/g, function (m) { return m[0]; }); }
  function lev(a, b, mx) {
    if (Math.abs(a.length - b.length) > mx) return mx + 1;
    var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) { var c = [i], mn = i; for (j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < mn) mn = c[j]; } if (mn > mx) return mx + 1; p = c; }
    return p[b.length];
  }
  var KEYS = null;
  function keys() { if (!KEYS) { KEYS = []; Object.keys(M).concat(Object.keys(APPW)).forEach(function (k) { if (/^[a-z]{4,}$/.test(k)) KEYS.push([k, skel(k)]); }); } return KEYS; }
  var FC = {};
  function fix(l) { // returns a known dictionary word for l, or l itself
    if (TYPO[l]) return TYPO[l];
    if (M[l] || APPW[l] || !/^[a-z]{4,}$/.test(l)) return l;
    if (FC[l] !== undefined) return FC[l];
    var sk = skel(l), mx = l.length >= 9 ? 2 : l.length >= 6 ? 1 : 0, best = null, bd = 9, K = keys();
    for (var i = 0; i < K.length; i++) {
      var d = Math.min(lev(l, K[i][0], mx), sk === K[i][1] ? 0 : 9); if (K[i][0].length < 4) continue;
      if (d < bd) { bd = d; best = K[i][0]; if (d === 0) break; }
    }
    return (FC[l] = (best && bd <= mx) ? (TYPO[best] || best) : l);
  }

  function tok(text) {
    return String(text || "").normalize("NFKC").replace(/[०-९]/g, function (d) { return String(d.charCodeAt(0) - 0x966); })
      .replace(/[.,!?।"“”:;()]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  }
  function concept(w) {
    var l = fix(w.toLowerCase());
    if (APPW[l]) return "APP";
    return M[l] || M[w] || null;
  }
  function explain(text) { return tok(text).map(function (w) { var l = fix(w.toLowerCase()); return { w: w, meaning: APPW[l] ? "APP:" + APPW[l] : (M[l] || M[w] || "unknown") }; }); }

  // correct(text): fixes misspelt command/app/person words before the command part ends; message text after "ki" is left alone
  var STOPC = { ki: 1, "कि": 1, that: 1, saying: 1 };
  function correct(text) {
    var raw = String(text || ""), parts = raw.split(/(\s+)/), n = 0, stop = false;
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i]; if (!w || /^\s+$/.test(w)) continue;
      var bare = w.replace(/[.,!?]+$/, ""), l = bare.toLowerCase();
      if (n >= 2 && STOPC[l]) stop = true;
      n++;
      if (stop) continue;
      var nx = (parts[i + 2] || "").toLowerCase(), isP = (nx === "ko" || nx === "को" || nx === "se" || nx === "से");
      var f = isP ? l : fix(l);
      if (f !== l) parts[i] = f + w.slice(bare.length);
    }
    return parts.join("");
  }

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
    var app = null; for (var i = 0; i < T.length; i++) if (C[i] === "APP") { app = APPW[fix(T[i].toLowerCase())]; break; }
    var biz = has("BIZ"), wa = has("WA") || app === "whatsapp";
    var iTo = idx("TO"), iThat = -1;
    for (var j = 1; j < T.length; j++) if (C[j] === "THAT" || (/^(ki|कि)$/i.test(T[j]) && j >= 2)) { iThat = j; break; }
    var CC = iThat > 0 ? C.slice(0, iThat) : C, hv = function (c) { return CC.indexOf(c) >= 0; }; // verbs only count before "ki" (the message text may contain any verb)
    var verbMsg = hv("MSG"), verbCall = hv("CALL"), verbOpen = hv("OPEN"), verbPlay = hv("PLAY"), verbSearch = hv("SEARCH");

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
  return { read: read, correct: correct, explain: explain, tok: tok, prompt: function (intent, slots) { return pr({ intent: intent, slots: slots || {} }); }, version: 1 };
});
