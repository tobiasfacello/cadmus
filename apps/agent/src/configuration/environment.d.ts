// Deployments without the Containers block in wrangler.jsonc (Workers Free
// plan, coding opt-out) have no Sandbox binding at all, so it is declared
// optional here and every consumer degrades when it is absent.
interface Env {
  Sandbox?: DurableObjectNamespace<import('@cloudflare/sandbox').Sandbox>;
  DEVICE_SHARED_SECRET: string;
  DASHBOARD_SHARED_SECRET: string;
  WORKERS_AI_MODEL: string;
  WORKERS_AI_STT_MODEL: string;
  WORKERS_AI_RESEARCH_MODEL: string;
  WORKERS_AI_CODING_MODEL: string;
  WORKERS_AI_EMBEDDING_MODEL: string;
  WORKERS_AI_TTS_MODEL: string;
  // Optional override for the Aura-2 ES speaker: left out of wrangler.jsonc's
  // `vars` on purpose, so `wrangler types` never turns it into a literal type
  // and switching speakers never trips a typecheck lockstep with testing.ts.
  CADMUS_TTS_VOICE_OVERRIDE?: string;
  TAVILY_API_KEY: string;
  RESEND_API_KEY: string;
  CADMUS_OWNER_EMAIL?: string;
  GITHUB_APP_ID: string;
  GITHUB_APP_PRIVATE_KEY: string;
  MOCK_VOICE?: string;
  CODING_PROXY_ORIGIN?: string;
  CODING_ENGINE?: string;
  FIRMWARE_PUSH_DISABLED?: string;
}

declare namespace Cloudflare {
  interface Env {
    Sandbox?: DurableObjectNamespace<import('@cloudflare/sandbox').Sandbox>;
    DEVICE_SHARED_SECRET: string;
    DASHBOARD_SHARED_SECRET: string;
    WORKERS_AI_MODEL: string;
    WORKERS_AI_STT_MODEL: string;
    WORKERS_AI_RESEARCH_MODEL: string;
    WORKERS_AI_CODING_MODEL: string;
    WORKERS_AI_EMBEDDING_MODEL: string;
    WORKERS_AI_TTS_MODEL: string;
    CADMUS_TTS_VOICE_OVERRIDE?: string;
    TAVILY_API_KEY: string;
    RESEND_API_KEY: string;
    CADMUS_OWNER_EMAIL?: string;
    GITHUB_APP_ID: string;
    GITHUB_APP_PRIVATE_KEY: string;
    MOCK_VOICE?: string;
    CODING_PROXY_ORIGIN?: string;
    CODING_ENGINE?: string;
    FIRMWARE_PUSH_DISABLED?: string;
  }
}
