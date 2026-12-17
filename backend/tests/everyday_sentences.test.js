const test = require("node:test");
const assert = require("node:assert");
const { understand } = require("../services/understand");
const none = async () => { throw new Error("down"); };
// 78 everyday Hindi / Hinglish / Devanagari sentences: phone controls, calls, messages, apps, YouTube, alarms, search and plain chat
const T = [
["ब्लूटूथ ऑन करो","device","bluetooth"],["bluetooth on kar do","device","bluetooth"],["ब्लूटूथ चालू कर दो","device","bluetooth"],["blutooth band karo","device","bluetooth"],["ब्लू टूथ चालू करो","device","bluetooth"],["bluetooth ko on kar","device","bluetooth"],["बल्यूटूथ चालू कर","device","bluetooth"],
["वाईफाई चालू करो","device","wifi"],["wi-fi band kar do","device","wifi"],["वाई फाई ऑन कर दे","device","wifi"],["internet on karo","device","mobile_data"],["इंटरनेट चालू करो","device","mobile_data"],["net chalu kar do","device","mobile_data"],["मोबाइल डेटा बंद करो","device","mobile_data"],["data on karo","device","mobile_data"],
["hotspot on karo","device","hotspot"],["हॉटस्पॉट चालू कर दो","device","hotspot"],["airplane mode on karo","device","airplane"],["फ्लाइट मोड चालू करो","device","airplane"],["location on karo","device","location"],["gps chalu karo","device","location"],["लोकेशन बंद कर दो","device","location"],
["torch jalao","device","torch"],["टॉर्च बंद करो","device","torch"],["flashlight on karo","device","torch"],["light jala do","device","torch"],["tourch on","device","torch"],
["आवाज़ बढ़ाओ","device","volume"],["volume kam karo","device","volume"],["awaaz band karo","device","volume"],["sound full kar do","device","volume"],["phone ko silent kar do","device","volume"],
["brightness kam karo","device","brightness"],["screen ki roshni badha do","device","brightness"],["स्क्रीनशॉट ले लो","device","screenshot"],["screen shot lo","device","screenshot"],["notification dikhao","device","notifications"],["do not disturb on karo","device","dnd"],["डू नॉट डिस्टर्ब चालू करो","device","dnd"],["battery saver on karo","device","battery_saver"],["auto rotate band karo","device","rotation"],["nfc on karo","device","nfc"],["dark mode on karo","device","dark_mode"],
["mummy ko call karo","phone_call"],["पापा को फोन लगाओ","phone_call"],["rahul ko whatsapp pe message bhejo ki kal aana","whatsapp_message"],["दीदी को व्हाट्सएप करो कि मैं आ रहा हूँ","whatsapp_message"],["amit ko sms karo ki ghar aao","sms"],["rohit ko whatsapp call lagao","whatsapp_call"],["रोहित को वीडियो कॉल करो","whatsapp_call"],
["youtube kholo","open_app"],["इंस्टाग्राम खोलो","open_app"],["whatsapp business open karo","open_app"],["camera kholo","open_app"],["settings kholo","open_app"],["calculator chalao","open_app"],["gallery dikhao","open_app","gallery"],
["arijit singh ke gaane youtube pe chalao","play_youtube"],["यूट्यूब पर शाहरुख खान की मूवी चलाओ","play_youtube"],["bhajan lagao","play_youtube"],["kesariya gaana bajao","play_youtube"],
["subah 6 baje ka alarm lagao","alarm"],["alarm set karo 7:30 ka","alarm"],["10 minute ka timer lagao","timer"],["पाँच मिनट का टाइमर चालू करो","timer"],
["google par weather search karo","browse"],["chrome me cricket score dekho","browse"],["bharat ki rajdhani kya hai","chat"],["aaj kaisa mausam hai","chat"],["tum kaun ho","chat"],["mujhe ek joke sunao","chat"],["2 plus 2 kitna hota hai","chat"],["mera naam rahul hai","chat"],["thanks bhai","chat"],["kya haal hai","chat"],["mujhe neend aa rahi hai","chat"],["batao india ka PM kaun hai","chat"],["ek kahani sunao","chat"],
];
test("everyday sentences are understood without any AI model", async () => {
  const bad = [];
  for (const [t, i, k] of T) {
    const o = await understand(t, none, { noSpeech: true }), it = o.intent || {};
    const good = (i === "chat" ? (!it.intent || it.intent === "chat") : it.intent === i) && (!k || it.what === k || it.app === k || it.name === k);
    if (!good) bad.push(`${t} => ${it.intent}`);
  }
  assert.deepStrictEqual(bad, []);
});
