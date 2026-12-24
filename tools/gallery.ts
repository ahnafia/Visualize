/** Browser entry used by visual checks: builds a board from ops passed on window and exposes the stage. */
import '@fontsource-variable/hanken-grotesk';
import { Board } from '../src/core/index.ts';
import { Stage } from '../src/render/stage.ts';
(window as any).show = async (steps: any[][], theme: 'dark' | 'light' = 'dark', instant = true) => {
  await document.fonts.load('450 16px "Hanken Grotesk Variable"'); await document.fonts.load('600 16px "Hanken Grotesk Variable"');
  const cv = document.querySelector('canvas')!; const b = new Board(); const rej: any[] = [];
  for (const s of steps) { const r = b.transact(s, { by: 'test' } as any); rej.push(...r.rejected.map((x: any) => x.why)); }
  const st = new Stage(cv, b); st.theme = theme; st.setBoard(b); st.fitAll(instant); (window as any).stage = st; (window as any).board = b; return rej;
};
