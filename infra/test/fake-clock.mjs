import { readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';

const clock = process.env.GAIA_TEST_CLOCK;
Date.now = () => Number(readFileSync(clock, 'utf8'));
timers.setTimeout = async (duration) => writeFileSync(clock, String(Date.now() + duration));
syncBuiltinESMExports();
