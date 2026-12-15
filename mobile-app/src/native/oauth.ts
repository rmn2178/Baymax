/**
 * OAuth authentication for provider subscriptions.
 * Based on pi-mono OAuth implementations.
 *
 *   anthropic        — PKCE via claude.ai (Claude Pro/Max)
 *   openai           — PKCE via auth.openai.com (ChatGPT Plus/Pro)
 *   github-copilot   — Device Flow via github.com
 *   google-gemini-cli — PKCE via accounts.google.com
 */
import { NativeModules, NativeEventEmitter, Linking } from 'react-native';

const { BaymaxOAuth } = NativeModules;

const emitter = BaymaxOAuth ? new NativeEventEmitter(BaymaxOAuth) : null;

export interface OAuthToken {
  accessToken: string;
  expiresAt?: number;
  provider: string;
  apiBaseUrl?: string;
}

export interface DeviceCodeEvent {
  provider: string;
  userCode: string;
  verificationUri: string;
}

export interface PromptCodeEvent {
  provider: string;
  message: string;
}

type AuthEventCallback = {
  onDeviceCode?: (event: DeviceCodeEvent) => void;
  onSuccess?: (provider: string) => void;
  onError?: (provider: string, error: string) => void;
  onOpenBrowser?: (provider: string, uri: string, instructions?: string) => void;
  onProgress?: (provider: string, message: string) => void;
  /** For Anthropic: UI should show a text input for the user to paste authorization code */
  onPromptCode?: (event: PromptCodeEvent) => void;
};

export function addAuthListeners(callbacks: AuthEventCallback): () => void {
  if (!emitter) return () => {};
  const subs = [
    emitter.addListener('oauth_device_code_ready', (data: any) => {
      callbacks.onDeviceCode?.({ provider: data.provider, userCode: data.userCode, verificationUri: data.verificationUri });
    }),
    emitter.addListener('oauth_success', (data: any) => callbacks.onSuccess?.(data.provider)),
    emitter.addListener('oauth_error', (data: any) => callbacks.onError?.(data.provider, data.error)),
    emitter.addListener('oauth_open_browser', (data: any) => callbacks.onOpenBrowser?.(data.provider, data.uri, data.instructions)),
    emitter.addListener('oauth_progress', (data: any) => callbacks.onProgress?.(data.provider, data.message)),
    emitter.addListener('oauth_prompt_code', (data: any) => callbacks.onPromptCode?.({ provider: data.provider, message: data.message })),
  ];
  return () => subs.forEach(s => s.remove());
}

// ================================================================
//  Auth Flows
// ================================================================

/** Anthropic OAuth (PKCE) — Claude Pro/Max subscription */
export async function startAnthropicAuth(): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.startAnthropicAuth(); }
  catch (e: any) { console.warn('[oauth] Anthropic auth failed:', e.message); return null; }
}

/** OpenAI OAuth (PKCE) — ChatGPT Plus/Pro subscription */
export async function startOpenAIAuth(): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.startOpenAIAuth(); }
  catch (e: any) { console.warn('[oauth] OpenAI auth failed:', e.message); return null; }
}

/** GitHub Copilot (Device Flow) — shows code to enter at github.com/login/device */
export async function startCopilotAuth(): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.startCopilotAuth(); }
  catch (e: any) { console.warn('[oauth] Copilot auth failed:', e.message); return null; }
}

/** Google Gemini CLI (PKCE) — Gemini via Google Cloud Code Assist */
export async function startGeminiAuth(): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.startGeminiAuth(); }
  catch (e: any) { console.warn('[oauth] Gemini auth failed:', e.message); return null; }
}

/** Submit Anthropic authorization code pasted by user */
export async function completeAnthropicCode(code: string): Promise<boolean> {
  if (!BaymaxOAuth) return false;
  try { return await BaymaxOAuth.completeAnthropicCode(code); }
  catch (e: any) { console.warn('[oauth] completeAnthropicCode failed:', e.message); return false; }
}

/** Handle OAuth redirect (from deep link baymax://oauth/callback?code=...) */
export async function handleOAuthRedirect(uri: string): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.handleRedirect(uri); }
  catch (e: any) { console.warn('[oauth] Redirect failed:', e.message); return null; }
}

/** Get valid token (auto-refresh) */
export async function getToken(provider: string): Promise<OAuthToken | null> {
  if (!BaymaxOAuth) return null;
  try { return await BaymaxOAuth.getToken(provider); } catch { return null; }
}

/** Check if we have a token */
export async function hasToken(provider: string): Promise<boolean> {
  if (!BaymaxOAuth) return false;
  try { return await BaymaxOAuth.hasToken(provider); } catch { return false; }
}

/** Clear token */
export async function clearToken(provider: string): Promise<void> {
  if (!BaymaxOAuth) return;
  await BaymaxOAuth.clearToken(provider);
}

/**
 * Setup deep link handler — legacy, no longer needed.
 * OAuth now uses local HTTP callback server (same as pi-mono).
 * Kept for backward compatibility but is a no-op.
 */
export function setupOAuthDeepLinkHandler(): () => void {
  return () => {};
}

/** Provider catalog — IDs match pi-mono */
export const OAUTH_PROVIDERS = [
  {
    id: 'anthropic',
    name: 'Anthropic (Claude Pro/Max)',
    flow: 'pkce' as const,
    description: 'Sign in with your Anthropic account',
  },
  {
    id: 'openai',
    name: 'OpenAI (ChatGPT Plus/Pro)',
    flow: 'pkce' as const,
    description: 'Sign in with your OpenAI account',
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot',
    flow: 'device' as const,
    description: 'Sign in with GitHub to use Copilot models',
  },
  {
    id: 'google-gemini-cli',
    name: 'Google Gemini (Cloud Code Assist)',
    flow: 'pkce' as const,
    description: 'Sign in with Google for Gemini models',
  },
] as const;
