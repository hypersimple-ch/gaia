export declare const GOOGLE_OAUTH_SECRET_KEYS: readonly [
  'GOOGLE_LOGIN_CLIENT_ID',
  'GOOGLE_LOGIN_CLIENT_SECRET',
  'GOOGLE_TOOLS_CLIENT_ID',
  'GOOGLE_TOOLS_CLIENT_SECRET',
];

export function isGoogleBrokerOrigin(value: string): boolean;
export function isLocalGoogleBrokerOrigin(value: string): boolean;
export const localGoogleBrokerContainerDir: string;
export const localGoogleBrokerSocketName: string;
export const localGoogleBrokerContainerSocket: string;
export function localGoogleBrokerSocketDir(origin: string, uid: number): string;
export function isLocalGoogleBrokerTransport(value: string): boolean;
