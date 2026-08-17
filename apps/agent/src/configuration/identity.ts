// The owner seam: every non-secret value that makes a deployment personal
// lives in this one file, so pointing Cadmus at a new owner is a single edit
// here plus `wrangler secret put` for the credentials.

// ElevenLabs voice id. eleven_multilingual_v2 takes no language_code, so the
// Rioplatense accent has to live in the voice itself: pick one from the Voice
// Library (Spanish / Argentina, e.g. Malena or Tomás), add it to My Voices,
// and paste its id here.
export const CADMUS_TTS_VOICE = 'ByVRQtaK1WDOvTmP1PKO';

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
