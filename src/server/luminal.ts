/** Luminal: a chat service with its address and an example model filled in. Any other service: chat.ts with CHALK_BASE_URL. */
import { chat, type ChatOptions } from './chat.ts';
export { Thoughts } from './chat.ts';
export const LUMINAL = 'https://flash.luminal.cloud/v1';
export const luminal = (o: Partial<ChatOptions>): ReturnType<typeof chat> => chat({ ...o, service: 'Luminal', base: o.base ?? LUMINAL, plan: o.plan ?? 'deepseek-slow' });
