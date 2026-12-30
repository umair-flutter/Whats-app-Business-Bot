// Vercel entry point: every request is rewritten here (see vercel.json) and handled by the
// compiled Express app. The scheduler (cart reminders etc.) does not run on Vercel.
import { app } from '../dist/app.js';

export default app;
