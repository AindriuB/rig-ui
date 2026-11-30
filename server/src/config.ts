import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  publicUrl: string;
  scopes: string;
  righqUrl: string;
  allowInsecure: boolean;
  port: number;
  staticDir: string;
  cookieSecure: boolean;
  appVersion: string;
  sessionIdleTtlSeconds: number;
  loginFlowMax: number;
}

export class ConfigError extends Error {
  readonly variable: string;
  constructor(variable: string, reason: string) {
    super(`${variable}: ${reason}`);
    this.variable = variable;
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new ConfigError(name, 'required but not set');
  return v;
}

function bool(env: Env, name: string, def: boolean): boolean {
  const v = env[name]?.trim().toLowerCase();
  if (v === undefined || v === '') return def;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new ConfigError(name, `must be "true" or "false", got "${v}"`);
}

function posInt(env: Env, name: string, def: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return def;
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    throw new ConfigError(name, `must be a positive integer, got "${raw}"`);
  }
  return Number(raw);
}

function url(name: string, value: string): string {
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('scheme');
  } catch {
    throw new ConfigError(name, `must be an http(s) URL, got "${value}"`);
  }
  return value.replace(/\/+$/, '');
}

export function loadConfig(env: Env = process.env): Config {
  const issuer = url('OIDC_ISSUER', required(env, 'OIDC_ISSUER'));
  const clientId = required(env, 'OIDC_CLIENT_ID');
  const publicUrl = url('PUBLIC_URL', required(env, 'PUBLIC_URL'));
  const righqUrl = url('RIGHQ_URL', required(env, 'RIGHQ_URL'));
  const portRaw = env.PORT?.trim() || '8080';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigError('PORT', `must be a port number, got "${portRaw}"`);
  }
  const defaultStatic = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../dist');
  return {
    issuer,
    clientId,
    clientSecret: env.OIDC_CLIENT_SECRET?.trim() || undefined,
    publicUrl,
    scopes: env.OIDC_SCOPES?.trim() || 'openid profile offline_access rig.read',
    righqUrl,
    allowInsecure: bool(env, 'OIDC_ALLOW_INSECURE', false),
    port,
    staticDir: env.STATIC_DIR?.trim() ? resolve(env.STATIC_DIR.trim()) : defaultStatic,
    cookieSecure: bool(env, 'COOKIE_SECURE', true),
    appVersion: env.APP_VERSION?.trim() || 'dev',
    sessionIdleTtlSeconds: posInt(env, 'SESSION_IDLE_TTL_SECONDS', 2592000),
    loginFlowMax: posInt(env, 'LOGIN_FLOW_MAX', 1000),
  };
}
