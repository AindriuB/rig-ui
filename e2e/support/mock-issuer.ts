// Mock OIDC issuer (oauth2-mock-server): authorize redirects straight back with a code.
import { OAuth2Server } from 'oauth2-mock-server';

export const MOCK_SUBJECT = 'e2e-user';
export const MOCK_NAME = 'E2E User';
export const MOCK_CLIENT_ID = 'rig-ui-e2e';

export interface MockIssuer {
  url: string;
  close(): Promise<void>;
}

export async function startMockIssuer(): Promise<MockIssuer> {
  const server = new OAuth2Server();
  await server.issuer.keys.generate('RS256');
  server.service.on('beforeTokenSigning', (token: { payload: Record<string, unknown> }) => {
    token.payload.sub = MOCK_SUBJECT;
    token.payload.name = MOCK_NAME;
  });
  await server.start(0, '127.0.0.1');
  const url = server.issuer.url;
  if (!url) throw new Error('mock issuer did not report its URL');
  return { url, close: () => server.stop() };
}
