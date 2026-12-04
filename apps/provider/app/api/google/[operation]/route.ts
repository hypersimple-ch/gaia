import { providerRuntime } from '../../../../lib/runtime';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const broker = providerRuntime().googleBroker;
  return broker ? broker(request) : new Response(null, { status: 503 });
}

export async function POST(request: Request) {
  const broker = providerRuntime().googleBroker;
  return broker ? broker(request) : new Response(null, { status: 503 });
}
