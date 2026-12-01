import catalog from "../data/image-playground.json";
import { ordinalSuffix } from "./date";

export type AgentId = "claude-opus-5-5" | "gpt-6-2-sol";

export type Agent = {
  name: string;
  maker: string;
  pillClass: string;
};

// Same pattern as the technology pills on /projects: brand colour in light
// mode, a plain ring in dark mode.
export const agents = {
  "claude-opus-5-5": {
    name: "Claude Opus 5.5",
    maker: "Anthropic",
    pillClass:
      "bg-[#D97757] text-zinc-950 dark:bg-inherit dark:text-zinc-200 dark:ring-1 dark:ring-zinc-500",
  },
  "gpt-6-2-sol": {
    name: "GPT-6.2 Sol",
    maker: "OpenAI",
    pillClass:
      "bg-black text-zinc-100 dark:bg-inherit dark:text-zinc-200 dark:ring-1 dark:ring-zinc-500",
  },
} satisfies Record<AgentId, Agent>;

export type PlaygroundImage = {
  n: number;
  batch: number;
  slot: number;
  prompter: AgentId;
  renderer: AgentId;
  prompt: string;
  revisedPrompt: string | undefined;
  width: number;
  height: number;
  color: string;
  startedAt: Date;
  renderMs: number;
  related: Array<number>;
  href: string;
  thumb: string;
  full: string;
  fullWidth: number;
  fullHeight: number;
};

export const PLAYGROUND_PATH = "/ai/image-playground";
export const IMAGE_BASE = "https://images.lukeberrypi.com/image-playground";

function parseAgent(id: string): AgentId {
  if (id === "claude-opus-5-5" || id === "gpt-6-2-sol") {
    return id;
  }
  throw new Error(`Unknown agent in the image playground catalog: ${id}`);
}

const STOP_WORDS = new Set(
  "a an the of and with in on at to from by for into over under its their his her as is are be or that this each every one two three four five six seven eight nine ten through between above below behind while like near off out up down onto across along against around inside outside who which were was has have style look shot scene view image detailed high highly ultra very soft warm light lighting photo photograph photography illustration painting art render rendering cinematic dramatic".split(
    " ",
  ),
);

function terms(prompt: string): Array<string> {
  return (prompt.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []).flatMap(
    (word) => {
      if (word.length <= 2 || STOP_WORDS.has(word)) {
        return [];
      }
      return [
        word.length > 4 && word.endsWith("s") && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word,
      ];
    },
  );
}

// TF-IDF cosine similarity between prompts, for "More like this".
function relatedImages(
  items: ReadonlyArray<{ n: number; prompt: string }>,
  count: number,
): Map<number, Array<number>> {
  const documents = items.map((item) => new Set(terms(item.prompt)));
  const frequency = new Map<string, number>();
  for (const document of documents) {
    for (const term of document) {
      frequency.set(term, (frequency.get(term) ?? 0) + 1);
    }
  }
  const vectors = documents.map((document) => {
    const vector = new Map<string, number>();
    let norm = 0;
    for (const term of document) {
      const weight = Math.log(items.length / (frequency.get(term) ?? 1));
      vector.set(term, weight);
      norm += weight * weight;
    }
    return { vector, norm: Math.sqrt(norm) || 1 };
  });

  const result = new Map<number, Array<number>>();
  items.forEach((item, i) => {
    const scores = items.flatMap((other, j) => {
      if (i === j) {
        return [];
      }
      let dot = 0;
      for (const [term, weight] of vectors[i].vector) {
        dot += weight * (vectors[j].vector.get(term) ?? 0);
      }
      return [{ n: other.n, score: dot / (vectors[i].norm * vectors[j].norm) }];
    });
    scores.sort((a, b) => b.score - a.score);
    result.set(
      item.n,
      scores.slice(0, count).map(({ n }) => n),
    );
  });
  return result;
}

const related = relatedImages(catalog.images, 6);

export const images: ReadonlyArray<PlaygroundImage> = catalog.images.map(
  (entry) => {
    const scale = Math.min(1, 1280 / Math.max(entry.width, entry.height));
    return {
      n: entry.n,
      batch: entry.batch,
      slot: entry.slot,
      prompter: parseAgent(entry.prompter),
      renderer: parseAgent(entry.renderer),
      prompt: entry.prompt,
      revisedPrompt: entry.revisedPrompt,
      width: entry.width,
      height: entry.height,
      color: entry.color,
      startedAt: new Date(entry.startedAt),
      renderMs: entry.renderMs,
      related: related.get(entry.n) ?? [],
      href: `${PLAYGROUND_PATH}/${entry.n}`,
      thumb: `${IMAGE_BASE}/thumbs/${entry.n}.webp`,
      full: `${IMAGE_BASE}/full/${entry.n}.webp`,
      fullWidth: Math.round(entry.width * scale),
      fullHeight: Math.round(entry.height * scale),
    };
  },
);

export function getImage(n: number): PlaygroundImage | undefined {
  return images[n - 1];
}

const TIME_ZONE = "Europe/London";

const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
});

// 13:21
export function formatClock(date: Date): string {
  return clockFormat.format(date);
}

// Nov 30th
export function formatDay(date: Date): string {
  const parts = dayFormat.formatToParts(date);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${month} ${day}${ordinalSuffix(day)}`;
}

// 26s, 1m 04s
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString("en-GB");
}
