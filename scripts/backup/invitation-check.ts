import { isGatewayError } from '../../src/sync/gateway.ts';

export async function expectInvitationForbidden(attempt: Promise<unknown>, teamId: string): Promise<void> {
  try {
    await attempt;
  } catch (error: unknown) {
    if (isGatewayError(error, 'forbidden')) return;
    throw error;
  }
  throw new Error(`outsider invitation call resolved for team ${teamId}; expected a typed forbidden denial`);
}
