import type { ErrorHandler } from 'hono';
import type { Bindings } from '../config/env';
import { createTraceId, unexpectedErrorEvidence } from './engineering-trace';
import { AppError } from './errors';

/**
 * Global error handler, registered via app.onError() in index.ts. AppError
 * instances (AuthError, and anything future feature modules throw) map
 * straight to their declared status/code/details. Anything else is an
 * unexpected/programmer error: logged as bounded correlation evidence here, returned to
 * the client as a generic 500 with no internal message or stack trace.
 */
export const errorHandler: ErrorHandler<{ Bindings: Bindings }> = (err, c) => {
  if (err instanceof AppError) {
    return c.json(
      {
        success: false,
        error: { code: err.code, message: err.message, details: err.details },
      },
      err.status,
    );
  }

  const traceId = createTraceId();
  c.header('X-Tentaship-Error-Reference', traceId);
  console.error(JSON.stringify(unexpectedErrorEvidence(traceId)));
  return c.json(
    { success: false, error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.', reference: traceId } },
    500,
  );
};
