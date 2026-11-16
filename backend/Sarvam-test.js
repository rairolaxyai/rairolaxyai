import { SarvamAI } from "sarvamai";
import "dotenv/config";

const apiKey = process.env.SARVAM_API_KEY;

if (!apiKey) {
  console.error("Error: SARVAM_API_KEY is missing in .env");
  process.exit(1);
}

const client = new SarvamAI({
  apiSubscriptionKey: apiKey,
});

async function main() {
  try {
    const response = await client.chat.completions({
      model: "sarvam-105b",
      messages: [
        {
          role: "user",
          content: "Hello! Introduce yourself briefly."
        }
      ]
    });

    console.log("Sarvam AI reply:");
    console.log(response.choices?.[0]?.message?.content ?? response);
  } catch (error) {
    console.error("Sarvam API error:", error.message);
    process.exitCode = 1;
  }
}

main();
