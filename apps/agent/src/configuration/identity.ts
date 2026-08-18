// The owner seam: every non-secret value that makes a deployment personal
// lives in this one file, so pointing Cadmus at a new owner is a single edit
// here plus `wrangler secret put` for the credentials. Deliberately no
// imports and no functions: the wizard's identity rewriters
// (apps/wizard/src/identity.ts) treat this file as a flat list of literal
// `export const` declarations and even run a stripped-down copy of it
// through `new Function(...)` as a parse smoke test.

// Default Aura-2 ES speaker — one of the ten Spanish speakers the model
// documents. Resolved (with an optional per-deployment override) by
// resolveCadmusTtsSpeaker in src/voice/speech.ts; read this constant
// directly only where no Env is in scope.
export const CADMUS_TTS_VOICE = 'carina';

export const CADMUS_TIME_ZONE = 'America/Argentina/Buenos_Aires';

export const CADMUS_TIME_ZONE_SPOKEN_LABEL = 'hora de Buenos Aires';

export const DEFAULT_DESK_WEATHER_LOCATION = {
  latitude: -34.6037,
  longitude: -58.3816,
  locationLabel: 'Buenos Aires',
  timezone: CADMUS_TIME_ZONE,
} as const;

// Resend's sandbox sender only delivers to the Resend account owner's own
// address — exactly Cadmus's use case (reports and notes to the owner, never
// arbitrary recipients). Swap for a verified-domain sender to lift that limit.
export const CADMUS_EMAIL_SENDER = 'Cadmus <onboarding@resend.dev>';
