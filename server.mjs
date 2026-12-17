import { schedule } from './schedule.mjs';
import { api, start } from './runtime.mjs';
await start(api('/api/schedule', schedule), Number(process.env.PORT || 4210), 'SlotMatch');
