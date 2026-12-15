const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { understand } = require("../services/understand");

function fakeService(handlers) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let b = ""; req.on("data", d => b += d); req.on("end", () => {
        const u = req.url.split("?")[0]; const h = handlers[u];
        if (!h) { rsp.statusCode = 404; return rsp.end(); }
        rsp.setHeader("content-type", "application/json"); rsp.end(JSON.stringify(h(b, req)));
      });
    }).listen(0, () => res(srv));
  });
}

test("client is off without SPEECH_SERVICE_URL", async () => {
  delete process.env.SPEECH_SERVICE_URL;
  const c = require("../services/speechClient");
  assert.strictEqual(c.configured(), false); assert.strictEqual(await c.detectLang("hi"), null);
});

test("client talks to the service and sends the token", async () => {
  let tok = null;
  const srv = await fakeService({ "/lang": (b, req) => { tok = req.headers["x-speech-token"]; return { lang: "ta", p: 0.99 }; } });
  process.env.SPEECH_SERVICE_URL = "http://127.0.0.1:" + srv.address().port; process.env.SPEECH_TOKEN = "s3cret";
  const c = require("../services/speechClient");
  const r = await c.detectLang("அம்மாவுக்கு போன் செய்");
  srv.close(); delete process.env.SPEECH_SERVICE_URL; delete process.env.SPEECH_TOKEN;
  assert.strictEqual(r.lang, "ta"); assert.strictEqual(tok, "s3cret");
});

test("Indian-language command: fastText + IndicTrans2 English lets the rules answer", async () => {
  const speech = { configured: () => true, INDIC: new Set(["ta"]), detectLang: async () => ({ lang: "ta", p: 0.99 }), translateToEnglish: async () => ({ text: "set a timer for ten minutes" }) };
  let called = 0;
  const o = await understand("பத்து நிமிடம் டைமர் வை", async () => { called++; return { answer: "{}" }; }, { speech });
  assert.strictEqual(o.source, "translate"); assert.strictEqual(o.intent.intent, "timer"); assert.strictEqual(called, 0);
});

test("messages are never taken from the translation; the model gets language + translation as hints", async () => {
  const speech = { configured: () => true, INDIC: new Set(["ta"]), detectLang: async () => ({ lang: "ta", p: 0.97 }), translateToEnglish: async () => ({ text: "send Rahul a message saying I will be late" }) };
  let sys = "";
  const o = await understand("ராகுலுக்கு நான் தாமதமாக வருவேன் என்று செய்தி அனுப்பு", async (m, op) => { sys = op.systemPrompt; return { answer: '{"intent":"whatsapp_message","name":"ராகுல்","text":"நான் தாமதமாக வருவேன்","confidence":0.9}' }; }, { speech });
  assert.strictEqual(o.source, "model"); assert.match(sys, /Detected language: ta/); assert.match(sys, /Machine English translation/);
  assert.strictEqual(o.intent.text, "நான் தாமதமாக வருவேன்");
});

test("service down: understanding still works without it", async () => {
  const speech = { configured: () => true, detectLang: async () => null, translateToEnglish: async () => null };
  const o = await understand("instagram kholo", async () => ({ answer: "{}" }), { speech });
  assert.strictEqual(o.intent.intent, "open_app");
});
