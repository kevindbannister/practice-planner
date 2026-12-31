// Talking to the app's AI writing bridge (/api/ai, which holds the OpenAI key). The demo build
// uses a stand-in that writes canned text, so the screens can be tried without a key.

export type AiKind = "letter" | "email";
export type AiRequest = {
  kind: AiKind;
  mode: "draft" | "amend";
  brief?: string;
  instruction?: string;
  current?: { subject: string; body: string };
  context?: Record<string, unknown>;
  style?: string;
  model?: string;
};
export type AiAnswer = { subject: string; body: string; model?: string };
export type AiStatus = { configured: boolean; taxRead?: boolean; keyAccepted?: boolean; model?: string; models?: string[] };

/** A past return's PDFs as text, page by page, and what the AI read from them. */
export type TaxReadFile = { name: string; pages: string[][] };
export type TaxReadAnswer = { ret: Record<string, unknown>; totals: Record<string, number>; model?: string; chars?: number };

export type MeetingAction = { text: string; who: string; due: string };
/** What else the AI noticed in a meeting's notes. Everything here is a suggestion for the person to check. */
export type Insights = { proposals: string[]; risks: string[]; concerns: string[]; opportunities: string[]; objectives: string[]; changes: string[]; questions: string[] };
export const INSIGHT_LABELS: [keyof Insights, string][] = [
  ["proposals", "Suggested but not agreed"], ["risks", "Risks"], ["concerns", "Financial concerns"], ["opportunities", "Advisory opportunities"],
  ["objectives", "The client's objectives and plans"], ["changes", "Changes in their circumstances"], ["questions", "Questions for next time"],
];
export const emptyInsights = (): Insights => ({ proposals: [], risks: [], concerns: [], opportunities: [], objectives: [], changes: [], questions: [] });
export function readInsights(v: unknown): Insights {
  const out = emptyInsights();
  let o: unknown = v;
  if (typeof v === "string") { try { o = JSON.parse(v || "{}"); } catch { o = {}; } }
  if (!o || typeof o !== "object") return out;
  for (const [k] of INSIGHT_LABELS) { const a = (o as Record<string, unknown>)[k]; if (Array.isArray(a)) out[k] = a.filter((x) => typeof x === "string" && x.trim()).map((x) => String(x)); }
  return out;
}
export type MeetingTidy = { summary: string; decisions: string[]; actions: MeetingAction[]; insights?: Insights };
/** A recorded meeting written up: what was talked about (as agenda items with notes), plus the usual tidy-up. */
export type MeetingRecap = MeetingTidy & { topics: { item: string; notes: string }[] };
/** The transcript lives only in memory for this one request; the planned agenda's titles let the write-up reuse them. */
export type RecapRequest = {
  meeting: { title: string; when: string; kind: string; attendees: string; agenda: string[]; transcript: string };
  context?: Record<string, unknown>; style?: string; model?: string;
};
/** A note's pages as images for the AI to read (JPEG, PNG or WebP, base64). */
export type ReadNoteRequest = { images: { type: string; data: string }[]; model?: string };
export type MeetingRequest = {
  meeting: { title: string; when: string; kind: string; attendees: string; agenda: { item: string; notes: string }[]; notes: string };
  context?: Record<string, unknown>;
  style?: string;
  model?: string;
};

export type AssistTurn = { role: "user" | "assistant"; content: string };
export type AssistRequest = { message: string; context: Record<string, unknown>; history?: AssistTurn[]; model?: string };
export type AssistAnswer = { reply: string; actions: unknown[]; model?: string };

export type BankItem = { id: string; detail: string; type?: string; bankCategory?: string; amount: number };
export type BankRequest = { company: string; business?: string; categories: { key: string; name: string; hint: string }[]; items: BankItem[]; model?: string };
export type BankVerdict = { id: string; cat: string; why?: string };

/** Voice in the composer: a recording becomes text, then either tidied dictation or a draft. */
export type VoiceMode = "dictate" | "draft";
export type VoiceRequest = { mode: VoiceMode; kind: AiKind; transcript: string; clientKey?: string; context?: Record<string, unknown>; style?: string; model?: string };
export type VoiceAnswer = { text?: string; subject?: string; body?: string; review?: string[]; mismatch?: string };

/** A section of a report as figures only (see lib/reportCommentary): no client name. */
export type CommentaryRequest = { period: string; periodKind: string; section: string; focus: string[]; figures: { key: string; label: string; unit: string; this?: number; prior?: number; lastYear?: number }[]; lines?: { group: string; name: string; this: number; prior: number }[]; length: "short" | "medium"; model?: string };
export type EmailVerdict = { id: string; needsAction: boolean; title?: string; due?: string; hours?: number; why?: string };

/** The model and effort chosen in Settings, added to every request that doesn't name its own. */
export const aiDefaults: { model?: string; effort?: string } = {};

export class AiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface AiApi {
  status(model?: string): Promise<AiStatus>;
  write(req: AiRequest): Promise<AiAnswer>;
  tidyMeeting(req: MeetingRequest): Promise<MeetingTidy>;
  recapMeeting(req: RecapRequest, signal?: AbortSignal): Promise<MeetingRecap>;
  readNote(req: ReadNoteRequest): Promise<{ text: string }>;
  assist(req: AssistRequest): Promise<AssistAnswer>;
  emails(req: { today: string; emails: Record<string, unknown>[]; model?: string }): Promise<{ emails: EmailVerdict[] }>;
  bank(req: BankRequest): Promise<{ items: BankVerdict[] }>;
  taxRead(req: { files: TaxReadFile[]; model?: string }): Promise<TaxReadAnswer>;
  transcribe(audio: { base64: string; mime: string }, signal?: AbortSignal): Promise<{ text: string }>;
  voice(req: VoiceRequest, signal?: AbortSignal): Promise<VoiceAnswer>;
  commentary(req: CommentaryRequest): Promise<{ text: string; model?: string }>;
}

export class HttpAi implements AiApi {
  constructor(private token: () => Promise<string>) {}

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    let res: Response;
    if (typeof init.body === "string") {
      try {
        const b = JSON.parse(init.body);
        if (b && typeof b === "object" && !Array.isArray(b)) {
          if (aiDefaults.effort && !b.effort) b.effort = aiDefaults.effort;
          if (aiDefaults.model && !b.model) b.model = aiDefaults.model;
          init = { ...init, body: JSON.stringify(b) };
        }
      } catch {
        /* send as it is */
      }
    }
    try {
      res = await fetch(`/api/ai/${path}`, {
        ...init,
        headers: { "X-PP-Token": await this.token(), Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
      });
    } catch (e) {
      if (init.signal?.aborted) throw new AiError("cancelled", "Cancelled.");
      throw new AiError("unreachable", "Couldn't reach the app's server. Check your internet connection.");
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON: the bridge isn't deployed yet */
    }
    if (res.ok && body) return body;
    // the Azure gateway answers in HTML when a request runs past its 45 seconds
    if (!body && (res.status === 504 || res.status === 502)) throw new AiError("timeout", "The server took too long to answer (its limit is 45 seconds). Try again, or bring in the calculation and the summaries as separate files.");
    if (!body || !body.error) throw new AiError("no-bridge", "The AI connection isn't on the server yet. It arrives with the next deployment.");
    throw new AiError(body.error, body.message || "The AI couldn't write that. Try again.");
  }

  status(model?: string): Promise<AiStatus> {
    return this.call(`status${model ? `?model=${encodeURIComponent(model)}` : ""}`);
  }
  write(req: AiRequest): Promise<AiAnswer> {
    return this.call("write", { method: "POST", body: JSON.stringify(req) });
  }
  commentary(req: CommentaryRequest): Promise<{ text: string; model?: string }> {
    return this.call("commentary", { method: "POST", body: JSON.stringify(req) });
  }
  emails(req: { today: string; emails: Record<string, unknown>[]; model?: string }): Promise<{ emails: EmailVerdict[] }> {
    return this.call("emails", { method: "POST", body: JSON.stringify(req) });
  }
  bank(req: BankRequest): Promise<{ items: BankVerdict[] }> {
    return this.call("bank", { method: "POST", body: JSON.stringify(req) });
  }
  taxRead(req: { files: TaxReadFile[]; model?: string }): Promise<TaxReadAnswer> {
    return this.call("taxread", { method: "POST", body: JSON.stringify(req) });
  }
  assist(req: AssistRequest): Promise<AssistAnswer> {
    return this.call("assist", { method: "POST", body: JSON.stringify(req) });
  }
  transcribe(audio: { base64: string; mime: string }, signal?: AbortSignal): Promise<{ text: string }> {
    return this.call("transcribe", { method: "POST", body: JSON.stringify({ audio: audio.base64, mime: audio.mime }), signal });
  }
  voice(req: VoiceRequest, signal?: AbortSignal): Promise<VoiceAnswer> {
    return this.call("voice", { method: "POST", body: JSON.stringify(req), signal });
  }
  tidyMeeting(req: MeetingRequest): Promise<MeetingTidy> {
    return this.call("write", { method: "POST", body: JSON.stringify({ kind: "meeting", mode: "tidy", ...req }) });
  }
  recapMeeting(req: RecapRequest, signal?: AbortSignal): Promise<MeetingRecap> {
    return this.call("write", { method: "POST", body: JSON.stringify({ kind: "meeting", mode: "transcript", ...req }), signal });
  }
  readNote(req: ReadNoteRequest): Promise<{ text: string }> {
    return this.call("readnote", { method: "POST", body: JSON.stringify(req) });
  }
}

/** Demo stand-in: writes plausible text from the brief, and applies a few simple changes. */
/** Demo only: lets the demo (and its screen checks) say what was "heard" and make a step fail. Never used with a real server. */
type VoiceDemo = { transcript?: string; fail?: "transcribe" | "voice"; delayMs?: number; named?: string };
const voiceDemo = (): VoiceDemo => (typeof window !== "undefined" && (window as unknown as { __ppVoiceDemo?: VoiceDemo }).__ppVoiceDemo) || {};
const demoWait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(new AiError("cancelled", "Cancelled.")); });
});

export class FakeAi implements AiApi {
  /** Demo stand-in: a fixed-shape draft from the first figures, using tags so the app fills in the numbers. */
  async commentary(req: CommentaryRequest): Promise<{ text: string; model?: string }> {
    await demoWait(700);
    const f = req.figures.filter((x) => x.unit === "money" && x.this !== undefined).slice(0, 3);
    const change = (x: (typeof f)[number]) => (x.prior ? Math.round(((x.this! - x.prior) / Math.abs(x.prior)) * 100) : 0);
    const lines = f.map((x) => `- ${x.label} was {{${x.key}}} for ${req.period}, ${change(x) >= 0 ? "up" : "down"} ${Math.abs(change(x))}% on the period before ({{${x.key}:prior}}).`);
    return { text: `**Demo draft.** With OpenAI connected this is written from the figures.\n\n${lines.join("\n")}`, model: "demo" };
  }
  /** Demo stand-in: whatever was "said" is a fixed sentence (or the one the demo sets). */
  async transcribe(_audio: { base64: string; mime: string }, signal?: AbortSignal): Promise<{ text: string }> {
    const d = voiceDemo();
    await demoWait(d.delayMs ?? 500, signal);
    if (d.fail === "transcribe") throw new AiError("upstream", "Transcription failed (503). Try again.");
    return { text: d.transcript || "um chase the client for their november bank statements and the finance agreement for the van keep it friendly and ask if they can send them by friday" };
  }
  /** Demo stand-in: tidies by capitalising and adding a full stop; drafts a fixed-shape email or letter from the words. */
  async voice(req: VoiceRequest, signal?: AbortSignal): Promise<VoiceAnswer> {
    const d = voiceDemo();
    await demoWait(d.delayMs ?? 600, signal);
    if (d.fail === "voice") throw new AiError("upstream", "The AI returned an error (500).");
    const said = req.transcript.replace(/\b(um|er|uh)\b\s*/gi, "").trim();
    const sentence = said.charAt(0).toUpperCase() + said.slice(1) + (/[.!?]$/.test(said) ? "" : ".");
    if (req.mode === "dictate") return { text: sentence };
    const ctx = (req.context || {}) as Record<string, unknown>;
    const first = String(ctx.salutation || "").replace(/^(Dear|Hi)\s+/i, "").replace(/,$/, "") || "there";
    const sender = String(ctx.sender || "").split(" ")[0] || "[your name]";
    const ask = "I hope you're well. To keep things moving, could you send over your November bank statements and the finance agreement for the van?\n\nIt would be a great help if you could send them by Friday.";
    const out: VoiceAnswer = req.kind === "email"
      ? { subject: "November bank statements and van finance agreement", body: `Hi ${first},\n\n${ask}\n\nMany thanks,\n${sender}`, review: ["Demo: the draft is a fixed example; with OpenAI connected it follows what you say."] }
      : { subject: "Information we need", body: ask, review: ["Demo: the draft is a fixed example; with OpenAI connected it follows what you say."] };
    if (d.named) out.mismatch = `You said "${d.named}", but this ${req.kind} is for ${String(ctx.client || "the client")}. The recipient hasn't been changed; check the draft is for the right client.`;
    return out;
  }
  /** The demo has no AI behind it, so past returns are read by the local reader only. */
  async taxRead(): Promise<TaxReadAnswer> {
    throw new AiError("demo", "Reading past returns with the AI isn't available in the demo.");
  }
  /** Demo stand-in: money in is sales, everything else is sundry. */
  async bank(req: BankRequest): Promise<{ items: BankVerdict[] }> {
    await new Promise((r) => setTimeout(r, 300));
    return { items: req.items.map((t) => ({ id: t.id, cat: t.amount > 0 ? "sales" : "sundry", why: "Demo: the AI would judge this from the description" })) };
  }
  /** Demo stand-in: says every email needs action, tidying the title. */
  async emails(req: { emails: Record<string, unknown>[] }): Promise<{ emails: EmailVerdict[] }> {
    await new Promise((r) => setTimeout(r, 300));
    return { emails: req.emails.map((e) => ({ id: String(e.id), needsAction: !/lunch/i.test(String(e.subject)), why: "Demo: the AI would judge this from the preview" })) };
  }
  /** Demo stand-in for the chat: understands "add a task to …" and "what's urgent". */
  async assist(req: AssistRequest): Promise<AssistAnswer> {
    await new Promise((r) => setTimeout(r, 400));
    const m = req.message.trim();
    const ctx = req.context as { today?: string; work?: { key: string; title: string; deadline?: string }[] };
    const add = /^(?:please )?(?:add|create|new)(?: a)? task(?: to| for|:)?\s+(.+)/i.exec(m);
    if (add) return { reply: `I'll add a task: ${add[1]}.`, actions: [{ type: "create_task", title: add[1].replace(/\.$/, ""), planned: ctx.today }], model: "demo-assistant" };
    if (/urgent|first|next|today/i.test(m)) {
      const top = (ctx.work || []).filter((w) => w.deadline).slice(0, 3);
      return { reply: top.length ? `The nearest deadlines are: ${top.map((w) => `${w.title} (${w.deadline})`).join("; ")}.` : "Nothing has a deadline coming up.", actions: [], model: "demo-assistant" };
    }
    return { reply: "In the demo I can add a task (try \"add a task to ring the bank\") or tell you what's urgent. The real assistant understands much more.", actions: [], model: "demo-assistant" };
  }
  async tidyMeeting(req: MeetingRequest): Promise<MeetingTidy> {
    await new Promise((r) => setTimeout(r, 400));
    const items = req.meeting.agenda.filter((a) => a.notes.trim());
    const lines = [...items.flatMap((a) => a.notes.split("\n")), ...req.meeting.notes.split("\n")].map((l) => l.trim()).filter(Boolean);
    const actions = lines
      .filter((l) => /^(action|todo|to do)\b/i.test(l))
      .map((l) => {
        const text = l.replace(/^(action|todo|to do)\s*[:-]?\s*/i, "");
        return { text, who: /\bclient\b/i.test(text) ? "client" : "me", due: (text.match(/\d{4}-\d{2}-\d{2}/) || [""])[0] };
      });
    const decisions = lines.filter((l) => /^(agreed|decided|decision)\b/i.test(l)).map((l) => l.replace(/^(agreed|decided|decision)\s*[:-]?\s*/i, ""));
    const pick = (re: RegExp) => lines.filter((l) => re.test(l)).map((l) => l.replace(re, "").replace(/^\s*[:-]?\s*/, ""));
    const insights: Insights = { ...emptyInsights(), risks: pick(/^risk\b/i), opportunities: pick(/^opportunit(y|ies)\b/i), questions: pick(/^(question|ask)\b/i), changes: pick(/^change\b/i), proposals: pick(/^(maybe|suggested|proposal)\b/i) };
    const summary = items.length
      ? `We talked about ${items.map((a) => a.item.toLowerCase()).join(", ")}. ${lines.filter((l) => !/^(action|todo|to do|agreed|decided|decision)\b/i.test(l)).slice(0, 3).join(" ")}`.trim()
      : lines.slice(0, 3).join(" ");
    return { summary, decisions, actions, insights };
  }
  /** Demo stand-in: a fixed write-up of a short call (the demo's recordings are silent), reusing a planned agenda title. */
  async recapMeeting(req: RecapRequest, signal?: AbortSignal): Promise<MeetingRecap> {
    const d = voiceDemo();
    await demoWait(d.delayMs ?? 500, signal);
    if (d.fail === "voice") throw new AiError("upstream", "The AI returned an error (500).");
    const first = req.meeting.agenda[0] || "New starter on payroll";
    return {
      topics: [
        { item: first, notes: "- Tom starts on 4 January on £26,000 a year\n- His P45 is on its way\nAgreed: add him in the January pay run" },
        { item: "Buying a van", notes: "- Looking at a £32k electric van on finance\n- Asked whether it can go through the company" },
      ],
      summary: "We talked about the new starter and buying a van.",
      decisions: ["Add Tom in the January pay run"],
      actions: [{ text: "Add Tom to January payroll", who: "me", due: "" }, { text: "Send the P45 for Tom", who: "client", due: "" }],
      insights: { ...emptyInsights(), opportunities: ["Possibly: advice on van finance and capital allowances"] },
    };
  }
  /** Demo: "reads" pages by saying how many there were (or the text the demo sets). */
  async readNote(req: ReadNoteRequest): Promise<{ text: string }> {
    await new Promise((r) => setTimeout(r, 300));
    const set = typeof window !== "undefined" ? (window as unknown as { __ppReadDemo?: string }).__ppReadDemo : undefined;
    return { text: set ?? `Demo reading of ${req.images.length} page${req.images.length === 1 ? "" : "s"}.\nAgreed: pay a dividend in March\nAction: send the dividend paperwork\nRisk: one customer is most of the income` };
  }
  async status(): Promise<AiStatus> {
    return { configured: true, keyAccepted: true, model: "demo-writer", models: ["demo-writer"] };
  }
  async write(req: AiRequest): Promise<AiAnswer> {
    await new Promise((r) => setTimeout(r, 400));
    const ctx = (req.context || {}) as any;
    const first = String(ctx.salutation || "").replace(/^(Dear|Hi)\s+/i, "").replace(/,$/, "") || "there";
    const work = (ctx.about && ctx.about.work) || "your accounts";
    if (req.mode === "amend" && req.current) {
      const i = (req.instruction || "").toLowerCase();
      let body = req.current.body;
      if (/short/.test(i)) body = body.split(/\n\s*\n/).slice(0, 2).join("\n\n");
      else if (/formal/.test(i)) body = body.replace(/I'm/g, "I am").replace(/you'll/g, "you will").replace(/don't/g, "do not");
      else body = `${body}\n\n[Changed as asked: ${req.instruction}]`;
      return { subject: req.current.subject, body, model: "demo-writer" };
    }
    const paras = [
      `I'm writing about ${work}. ${req.brief ? `You asked me to cover: ${req.brief.trim()}.` : ""}`.trim(),
      "Here's what happens next:\n- I'll finish the work once I have everything I need\n- I'll send it to you to check before anything is filed",
      `Please let me know by [date] if you have any questions.`,
    ];
    if (req.kind === "email") {
      return { subject: `About ${work}`, body: [`Hi ${first},`, ...paras, `Kind regards,\n${ctx.sender || "Kevin"}`].join("\n\n"), model: "demo-writer" };
    }
    return { subject: `${work[0].toUpperCase()}${work.slice(1)}`, body: paras.join("\n\n"), model: "demo-writer" };
  }
}
