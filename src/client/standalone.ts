/** One self-contained page: the whole board in the browser, no server. Used for the claude.ai artifact and for opening from disk. */
import '@fontsource-variable/hanken-grotesk';
import './style.css';
import { boot } from './app.ts';
import { sampleModel } from './sample.ts';
import { LocalSession } from './session.ts';
const hosted = typeof (window as any).claude?.use === 'function'; let live: LocalSession | undefined;
const app = boot(document.getElementById('app')!, { key: 'chalk:page', downloads: !hosted, micNote: 'Using this browser’s speech recognition, which may send audio to the browser’s maker.', make: (on, onEntry) => (live = new LocalSession(on, { key: 'chalk:page', onEntry, predict: false })) });
if (hosted) { const c = (window as any).claude; void sampleModel().then(m => m && live?.setModel(m)); void c.use('downloads').then((d: any) => { if (d) app.saver((filename: string, data: Blob) => d.save({ filename, data })); }).catch(() => {}); }
