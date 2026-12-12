import { spawn } from 'node:child_process';

const quote = (arg) => `'${arg.replaceAll("'", "'\\''")}'`;

// Starts a command (`args`: the program, then its arguments) in a pseudo-terminal of its own, through
// script(1), which Linux and macOS both have. The returned child is script: what is written to its stdin is
// typed in that terminal, where \x03 is Ctrl-C and \x04 Ctrl-D; its stdout carries what the terminal shows;
// it exits with the command's status. Killing it hangs the terminal up, which stops the command.
export function spawnInTerminal(args, options = {}) {
  const stdio = ['pipe', 'pipe', 'pipe'];
  if (process.platform !== 'darwin') {
    return spawn('script', ['-qefc', `exec ${args.map(quote).join(' ')}`, '/dev/null'], { ...options, stdio });
  }
  // The script of macOS takes the command as it is and always exits with its status. It refuses the socket
  // Node gives a child as stdin (tcgetattr): bash feeds it through cat and a real pipe instead. cat ends
  // with that stdin, which Node closes as soon as script exits or is killed.
  return spawn('/bin/bash', ['-c', 'exec script -q /dev/null "$@" < <(exec cat 2>/dev/null)', 'bash', ...args],
    { ...options, stdio });
}
