/** Browser voice for the in-app call: speech out (speechSynthesis), speech in (SpeechRecognition) and a ringtone. */

export function speak(text: string, onEnd?: () => void): void {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) { onEnd?.(); return; }
  synth.cancel();
  const say = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  say.voice = voices.find((v) => v.lang === "en-IN") ?? voices.find((v) => v.lang.startsWith("en-")) ?? null;
  say.lang = say.voice?.lang ?? "en-IN";
  say.rate = 1.02;
  say.onend = () => onEnd?.();
  say.onerror = () => onEnd?.();
  synth.speak(say);
}

export const stopSpeaking = () => window.speechSynthesis?.cancel();

type Recognition = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

export function canListen(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Listens for one sentence. Returns a stop function. */
export function listen(onText: (text: string) => void, onDone: () => void): () => void {
  const w = window as unknown as Record<string, new () => Recognition>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) { onDone(); return () => {}; }
  const rec = new Ctor();
  rec.lang = "en-IN";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => { const text = e.results[0]?.[0]?.transcript?.trim(); if (text) onText(text); };
  rec.onend = onDone;
  rec.onerror = onDone;
  rec.start();
  return () => rec.stop();
}

const MUTE_KEY = "onefold-ring-muted";
export const ringMuted = () => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } };
export const setRingMuted = (muted: boolean) => { try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* the choice lasts this visit */ } };

/** A soft two-tone ring every 2.4 s until stopped. Browsers may keep it silent until the page has been clicked once. */
export function startRing(): () => void {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  const ctx = new Ctx();
  const ring = () => {
    const t = ctx.currentTime;
    for (const [offset, freq] of [[0, 440], [0, 480], [0.5, 440], [0.5, 480]] as const) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t + offset);
      gain.gain.linearRampToValueAtTime(0.05, t + offset + 0.03);
      gain.gain.setValueAtTime(0.05, t + offset + 0.36);
      gain.gain.linearRampToValueAtTime(0, t + offset + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + offset);
      osc.stop(t + offset + 0.42);
    }
  };
  ring();
  const timer = window.setInterval(ring, 2400);
  return () => { window.clearInterval(timer); void ctx.close(); };
}

/** "Founder: ..." / "user: ..." lines as speaker and text, for captions and the call log. */
export function transcriptLines(transcript: string): { who: "ceo" | "founder"; text: string }[] {
  return transcript.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(ceo|assistant|agent|bot|founder|user|human|you)\s*:\s*(.*)$/i);
    if (!m) return { who: "ceo" as const, text: line };
    return { who: /^(founder|user|human|you)$/i.test(m[1]) ? "founder" as const : "ceo" as const, text: m[2] };
  });
}

export const callStatusWords: Record<string, string> = {
  queued: "Queued", initiated: "Dialling", ringing: "Ringing", "in-progress": "On call", live: "On call", "call-disconnected": "Ending",
  completed: "Ended", declined: "Declined", missed: "Missed", "no-answer": "No answer", busy: "Line busy", failed: "Failed",
  canceled: "Cancelled", stopped: "Stopped", error: "Error", "balance-low": "Bolna credits low", timeout: "No result", interrupted: "Interrupted",
};

export function durationWords(seconds: number | null): string {
  if (!seconds) return "under a minute";
  const s = Math.round(seconds), m = Math.floor(s / 60);
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}
