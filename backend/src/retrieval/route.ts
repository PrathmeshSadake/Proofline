import { chatJson } from "./llm";

export type RouteDecision = {
  route: "direct" | "retrieve";
  reply: string;
  refined: string;
  paraphrases: string[];
};

const GREETING =
  /^(hi|hello|hey|hiya|yo|good (morning|afternoon|evening)|thanks|thank you|thx|bye|goodbye)[!.?\s]*$/i;
const ABOUT =
  /^(who are you|what are you|what can you do|how do you work|help)[?.!\s]*$/i;

function clip(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 400) : "";
}

// Greetings and questions about the bot never touch the documents.
function lexical(question: string): RouteDecision | null {
  if (GREETING.test(question)) {
    return {
      route: "direct",
      reply: "Hello. Ask me about the Northline documents your role can see.",
      refined: "",
      paraphrases: [],
    };
  }
  if (ABOUT.test(question)) {
    return {
      route: "direct",
      reply:
        "I answer from the Northline documents your role is allowed to read. Ask about policy, support, or the people that role includes.",
      refined: "",
      paraphrases: [],
    };
  }
  return null;
}

// The model only classifies. Company facts stay in retrieval.
export async function routeQuestion(question: string): Promise<RouteDecision> {
  const quick = lexical(question);
  if (quick) return quick;
  try {
    const raw = (await chatJson(
      [
        "Route a question for a document chatbot. Reply JSON with route, reply, refined, paraphrases.",
        "route is direct only for greetings, thanks, goodbye, or questions about this chatbot.",
        "Every company, policy, person, number, or how-to question is retrieve, even if it is short.",
        "For direct, reply is one or two sentences and does not state company facts.",
        "For retrieve, refined is one clear search query, and paraphrases is two other wordings of that query.",
      ].join(" "),
      question,
    )) as { route?: unknown; reply?: unknown; refined?: unknown; paraphrases?: unknown };
    if (raw.route === "direct") {
      return {
        route: "direct",
        reply: clip(raw.reply) || "Ask me about the documents your role can see.",
        refined: "",
        paraphrases: [],
      };
    }
    const refined = clip(raw.refined) || question;
    const paraphrases = Array.isArray(raw.paraphrases)
      ? raw.paraphrases
          .map(clip)
          .filter((line) => line.length > 0 && line.toLowerCase() !== refined.toLowerCase())
          .slice(0, 2)
      : [];
    return { route: "retrieve", reply: "", refined, paraphrases };
  } catch (error) {
    console.error("route failed, searching the original question", error);
    return { route: "retrieve", reply: "", refined: question, paraphrases: [] };
  }
}
