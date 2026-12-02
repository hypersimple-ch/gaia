// The custom server and Next run in one Node process. Explicit provider-owned events
// use the launcher's IPC channel in dashboard mode, not stdout/stderr classification.
export function providerLog(text: string, level: 'info' | 'error' = 'info', done?: () => void) {
  if (process.argv.includes('--split-provider-logs') && process.send) {
    process.send({ type: 'gaia-provider-log', text, level }, () => done?.());
  } else {
    (level === 'error' ? process.stderr : process.stdout).write(`${text}\n`, done);
  }
}
