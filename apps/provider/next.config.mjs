// In the split development dashboard, the custom server records API completions
// without URLs or payloads. Keep Next's page/HMR/compiler traces in its own pane.
const splitLogs = process.argv.includes('--split-provider-logs');

export default splitLogs ? {
  logging: { incomingRequests: { ignore: [/^\/api(?:\/|\?|$)/] } },
} : {};
