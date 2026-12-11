import 'fastify';

declare module 'fastify' {
  interface FastifyContextConfig {
    passiveBrowserSession?: boolean;
    readOnlyMcpPost?: boolean;
  }

  interface FastifyRequest {
    auth?: {
      userId: string;
      sessionId?: string;
      expiresAt?: Date;
      source?: 'session' | 'personalAccessToken' | 'mcpToken';
      tokenScope?: 'full' | 'read_only';
    };
    user?: {
      id: string;
      name: string;
      username: string;
      role: string;
      avatarInitials: string;
      authMethod?: 'local' | 'oidc' | 'saml';
      authProviderId?: string;
      authProviderName?: string;
      permissions: string[];
    };
  }
}
