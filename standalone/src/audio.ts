// Short synthesized tones. There is no music and no sampled audio pack.
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  ctx ??= new Ctx();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

const TONE: Record<string, number> = {
  place: 392,
  sell: 262,
  wave: 330,
  hit: 520,
  leak: 140,
  win: 660,
  lose: 110,
  ability: 494,
  buy: 587,
};

export function tone(kind: string, enabled: boolean): void {
  if (!enabled) return;
  const audio = context();
  if (!audio) return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = kind === "leak" || kind === "lose" ? "sawtooth" : "triangle";
  osc.frequency.value = TONE[kind] ?? 300;
  const now = audio.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.045, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(now);
  osc.stop(now + 0.17);
}
