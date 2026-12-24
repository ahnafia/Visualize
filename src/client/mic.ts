/** Microphone input. Audio goes to the server's recogniser when it has one, otherwise the browser's own speech recognition is used. */
export interface Mic { stop(): void }
export interface MicEvents { level(v: number): void; partial(t: string): void; final(t: string): void; audio(p: Int16Array): void; ended(why?: string): void }
export const browserSpeech = (): any => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
const why = (e: any) => (/NotAllowed|not-allowed|service-not-allowed|Permission/i.test(e?.name ?? e) ? 'Microphone access is blocked. Allow it in the browser’s site settings, then try again.' : /NotFound|audio-capture/i.test(e?.name ?? e) ? 'No microphone was found.' : /network/i.test(String(e)) ? 'The browser’s speech service could not be reached.' : 'The microphone could not be started.');
export async function serverMic(on: MicEvents): Promise<Mic> {
  let stream: MediaStream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, autoGainControl: true, echoCancellation: true } }); } catch (e) { throw new Error(why(e)); }
  const ctx = new AudioContext({ sampleRate: 16000 }); await ctx.audioWorklet.addModule('/mic-worklet.js'); const node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 }); ctx.createMediaStreamSource(stream).connect(node); node.port.onmessage = e => { on.level(e.data.peak); on.audio(e.data.pcm); }; await ctx.resume(); let live = true; const stop = (w?: string) => { if (!live) return; live = false; for (const t of stream.getTracks()) t.stop(); ctx.close(); on.level(0); on.ended(w); }; stream.getAudioTracks()[0].onended = () => stop('The microphone was disconnected.'); return { stop: () => stop() };
}
export function browserMic(on: MicEvents): Mic {
  const R = browserSpeech(); if (!R) throw new Error('This browser has no speech recognition. Use Chrome, Edge or Safari, or type instead.'); const r = new R(); r.continuous = true; r.interimResults = true; r.lang = 'en-US'; let live = true, fatal: string | undefined, beat = 0;
  r.onresult = (e: any) => { let part = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) { on.final(x[0].transcript.trim()); part = ''; } else part += x[0].transcript; } if (part) { on.partial(part.trim()); on.level(0.5); clearTimeout(beat); beat = window.setTimeout(() => on.level(0.05), 400); } };
  r.onerror = (e: any) => { if (e.error !== 'no-speech' && e.error !== 'aborted') fatal = why(e.error); }; r.onend = () => { if (live && !fatal) { try { r.start(); return; } catch { /* already running */ } } live = false; on.level(0); on.ended(fatal); }; r.start(); on.level(0.05); return { stop() { live = false; r.stop(); } };
}
