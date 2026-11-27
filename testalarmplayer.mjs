import { isSoundTooLong, MAX_SOUND_SECONDS, DEFAULT_SILENCE_AFTER_SECONDS, resolvePlaybackParams, ensureRunning } from './src/lib/alarmPlayer.js';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS ' + n)) : (fail++, console.log('  FAIL ' + n + '  ' + d)); };

console.log('\nisSoundTooLong — the pure half of "5 second maximum, rejected at pick time":');
{
  ok('a 3 second sound is fine', isSoundTooLong(3) === false);
  ok('exactly 5 seconds is fine (the limit, not the exclusion)', isSoundTooLong(5) === false);
  ok('over 5 seconds is rejected', isSoundTooLong(5.1) === true);
  ok('a much longer sound is rejected', isSoundTooLong(60) === true);
  ok('a custom max is honoured', isSoundTooLong(3, 2) === true);
  ok('MAX_SOUND_SECONDS matches the spec value', MAX_SOUND_SECONDS === 5);
}

console.log('\nresolvePlaybackParams — a theme\'s playback fields, with the default theme\'s own fallbacks:');
{
  const r = resolvePlaybackParams({ rampSeconds: 4, vibrate: false, repeatIntervalSeconds: 3, silenceAfterSeconds: 30 });
  ok('a real theme\'s fields pass through', r.rampSeconds === 4 && r.vibrate === false && r.repeatIntervalSeconds === 3);
  ok('silenceAfterMs converts the theme\'s seconds field to ms', r.silenceAfterMs === 30_000);

  const missing = resolvePlaybackParams(null);
  ok('a missing theme (deleted out from under an alarm) falls back to rampSeconds 2', missing.rampSeconds === 2);
  ok('a missing theme falls back to vibrate true', missing.vibrate === true);
  ok('a missing theme falls back to repeatIntervalSeconds 0 (back to back)', missing.repeatIntervalSeconds === 0);
  ok('a missing theme falls back to the default silence-after', missing.silenceAfterMs === DEFAULT_SILENCE_AFTER_SECONDS * 1000);
  ok('the default silence-after is 2 minutes, per spec', DEFAULT_SILENCE_AFTER_SECONDS === 120);

  const partial = resolvePlaybackParams({ rampSeconds: 3 });
  ok('a theme missing vibrate falls back just for that field', partial.rampSeconds === 3 && partial.vibrate === true);
  ok('a theme missing repeatIntervalSeconds falls back just for that field', partial.repeatIntervalSeconds === 0);
  ok('a theme missing silenceAfterSeconds falls back just for that field', partial.silenceAfterMs === DEFAULT_SILENCE_AFTER_SECONDS * 1000);
}

console.log('\nensureRunning — reviving a keep-alive context Android stopped after Start:');
{
  // A fake AudioContext: resume() does whatever `onResume` says.
  const fakeCtx = (state, onResume) => {
    const ctx = { state, resumeCalls: 0 };
    ctx.resume = () => { ctx.resumeCalls++; return onResume(ctx); };
    return ctx;
  };
  // A timer that never fires unless the test fires it, so the timeout path is deterministic.
  const manualTimer = () => { const t = { fire: null }; t.set = (fn) => { t.fire = fn; }; return t; };

  const running = fakeCtx('running', () => Promise.resolve());
  ok('a running context reports true', await ensureRunning(running) === true);
  ok('a running context is not resumed again', running.resumeCalls === 0);

  const suspended = fakeCtx('suspended', (c) => { c.state = 'running'; return Promise.resolve(); });
  ok('a suspended context that resumes reports true', await ensureRunning(suspended) === true);
  ok('it was resumed exactly once', suspended.resumeCalls === 1);

  const refused = fakeCtx('suspended', () => Promise.reject(new Error('NotAllowedError')));
  ok('a refused resume reports false rather than throwing', await ensureRunning(refused) === false);

  const silentlyStuck = fakeCtx('suspended', () => Promise.resolve());
  ok('a resume that settles but leaves it suspended reports false (state is the truth, not the promise)', await ensureRunning(silentlyStuck) === false);

  // An interrupted context's resume() may not settle until the interruption
  // ends. The alarm path must not hang on it.
  const timer = manualTimer();
  const interrupted = fakeCtx('interrupted', () => new Promise(() => {}));
  const pending = ensureRunning(interrupted, { timeoutMs: 1000, setTimer: timer.set });
  ok('a never-settling resume arms the timeout', typeof timer.fire === 'function');
  timer.fire();
  ok('…and gives up with false when it fires', await pending === false);

  const closed = fakeCtx('closed', () => Promise.resolve());
  ok('a closed context reports false', await ensureRunning(closed) === false);
  ok('a closed context is not resumed (it cannot be)', closed.resumeCalls === 0);

  ok('no context at all reports false', await ensureRunning(null) === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
