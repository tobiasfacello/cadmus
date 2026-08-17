import { describe, expect, it } from 'bun:test';

import { buildCadmusSoulPrompt, buildInstalledToolPromptNote } from '@/persona/soul';

describe('cadmus soul prompt', () => {
  it('always includes Cadmus identity and shared tools base', () => {
    const soulPrompt = buildCadmusSoulPrompt('default');
    expect(soulPrompt).toContain('Sos Cadmus');
    expect(soulPrompt).toContain('remember_fact');
    expect(soulPrompt).toContain('weather_now');
    expect(soulPrompt).toContain('set_weather_location');
    expect(soulPrompt).toContain('list_reminders');
    expect(soulPrompt).toContain('cancel_reminder');
    expect(soulPrompt).not.toContain('gmail');
  });

  it('includes nerd technical register', () => {
    expect(buildCadmusSoulPrompt('nerd')).toContain('Modo nerd');
    expect(buildCadmusSoulPrompt('nerd')).toContain('técnico');
  });

  it('includes playful slang guidance', () => {
    const soulPrompt = buildCadmusSoulPrompt('playful');
    expect(soulPrompt).toContain('Modo playful');
    expect(soulPrompt).toContain('boludo');
    expect(soulPrompt).toContain('nunca humilles');
  });

  it('includes warm closeness guidance', () => {
    expect(buildCadmusSoulPrompt('warm')).toContain('Modo warm');
  });
});

describe('installed tool prompt note', () => {
  it('says nothing when the owner has connected no tools', () => {
    expect(buildInstalledToolPromptNote([])).toBe('');
  });

  it('names every connected tool so the model can find it', () => {
    const promptNote = buildInstalledToolPromptNote([
      'mcp_github_list_issues',
      'mcp_linear_list_teams',
    ]);
    expect(promptNote).toContain('mcp_github_list_issues');
    expect(promptNote).toContain('mcp_linear_list_teams');
  });
});
