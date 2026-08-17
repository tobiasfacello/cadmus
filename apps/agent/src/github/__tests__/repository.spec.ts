import { describe, expect, it } from 'bun:test';

import {
  formatGithubRepositoryReference,
  parseGithubRepositoryReference,
  redactSecretsFromText,
  resolveSpokenRepositoryReference,
} from '@/github/repository';

describe('resolveSpokenRepositoryReference', () => {
  const installedList = ['example/cadmus', 'example/cadmus-firmware', 'example/dotfiles'];

  it('matches a bare spoken name regardless of case and separators', () => {
    expect(resolveSpokenRepositoryReference('dotfiles', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/dotfiles',
    });
    expect(resolveSpokenRepositoryReference('Cadmus Firmware', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/cadmus-firmware',
    });
    expect(resolveSpokenRepositoryReference('cadmus_firmware', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/cadmus-firmware',
    });
  });

  it('prefers an exact name over a partial containment', () => {
    expect(resolveSpokenRepositoryReference('cadmus', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/cadmus',
    });
  });

  it('matches a spoken full name with the owner attached', () => {
    expect(
      resolveSpokenRepositoryReference('example cadmus firmware', installedList),
    ).toEqual({ kind: 'match', fullName: 'example/cadmus-firmware' });
  });

  it('ignores surrounding words in any language without a stopword list', () => {
    expect(resolveSpokenRepositoryReference('el repo cadmus', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/cadmus',
    });
    expect(
      resolveSpokenRepositoryReference('the cadmus firmware repository', installedList),
    ).toEqual({ kind: 'match', fullName: 'example/cadmus-firmware' });
    expect(
      resolveSpokenRepositoryReference('mis dotfiles de siempre', installedList),
    ).toEqual({ kind: 'match', fullName: 'example/dotfiles' });
  });

  it('prefers the widest window over its inner names', () => {
    expect(resolveSpokenRepositoryReference('cadmus firmware', installedList)).toEqual({
      kind: 'match',
      fullName: 'example/cadmus-firmware',
    });
  });

  it('prefers the longer match when a generically named repository also matches', () => {
    const listWithGenericName = ['example/repo', 'example/cadmus'];
    expect(
      resolveSpokenRepositoryReference('el repo cadmus', listWithGenericName),
    ).toEqual({ kind: 'match', fullName: 'example/cadmus' });
    expect(resolveSpokenRepositoryReference('el repo', listWithGenericName)).toEqual({
      kind: 'match',
      fullName: 'example/repo',
    });
  });

  it('reports ambiguity instead of guessing', () => {
    const resolution = resolveSpokenRepositoryReference('cadm', installedList);
    expect(resolution.kind).toBe('ambiguous');
    if (resolution.kind === 'ambiguous') {
      expect(resolution.candidateFullNameList).toEqual([
        'example/cadmus',
        'example/cadmus-firmware',
      ]);
    }
  });

  it('reports none for an unknown name or empty input', () => {
    expect(resolveSpokenRepositoryReference('inexistente', installedList)).toEqual({
      kind: 'none',
    });
    expect(resolveSpokenRepositoryReference('   ', installedList)).toEqual({
      kind: 'none',
    });
  });
});

describe('parseGithubRepositoryReference', () => {
  it('accepts the shapes a user might say or paste', () => {
    const expected = { owner: 'example', repository: 'cadmus' };
    for (const rawReference of [
      'example/cadmus',
      '  example/cadmus  ',
      'github.com/example/cadmus',
      'https://github.com/example/cadmus',
      'https://www.github.com/example/cadmus.git',
      'git@github.com:example/cadmus.git',
      'https://github.com/example/cadmus/',
    ]) {
      expect(parseGithubRepositoryReference(rawReference)).toEqual(expected);
    }
  });

  it('rejects anything that is not a single owner/repository pair', () => {
    for (const rawReference of [
      '',
      '   ',
      'cadmus',
      'example/cadmus/tree/main',
      'example//cadmus',
      'gal frevn/cadmus',
      'example/apo llo',
      '../../etc/passwd',
    ]) {
      expect(() => parseGithubRepositoryReference(rawReference)).toThrow();
    }
  });

  it('round-trips through the display format', () => {
    expect(
      formatGithubRepositoryReference(parseGithubRepositoryReference('example/cadmus')),
    ).toBe('example/cadmus');
  });
});

describe('redactSecretsFromText', () => {
  it('removes a known secret from command output', () => {
    const redacted = redactSecretsFromText(
      'remote: https://x-access-token:supersecrettoken@github.com/o/r',
      ['supersecrettoken'],
    );
    expect(redacted).not.toContain('supersecrettoken');
    expect(redacted).toContain('***');
  });

  it('removes github token shapes even when the value was never passed in', () => {
    const redacted = redactSecretsFromText(
      'fatal: auth failed for ghs_abcdefghijklmnopqrstuvwxyz0123456789',
      [],
    );
    expect(redacted).not.toContain('ghs_abcdefghijklmnopqrstuvwxyz0123456789');
  });

  it('leaves ordinary output alone and ignores short or missing secrets', () => {
    expect(redactSecretsFromText('todo bien', ['ab', undefined])).toBe('todo bien');
  });
});
