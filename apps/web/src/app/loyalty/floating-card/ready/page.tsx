import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function FloatingCardReady() {
  if (process.env.CUSTOMER_FLOAT_ANDROID_ENABLED !== 'true') notFound();
  return <main><h1>Tentaship</h1><p>Return to the floating-card app to continue.</p></main>;
}
