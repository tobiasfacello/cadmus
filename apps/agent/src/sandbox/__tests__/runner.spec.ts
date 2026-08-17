import { describe, expect, it } from 'bun:test';

import { createFakeCadmusEnvironment } from '@/configuration/testing';
import { SANDBOX_UNAVAILABLE_SPOKEN_SUMMARY } from '@/sandbox/capability';
import {
  buildCadmusSandboxId,
  formatSandboxCodeSummary,
  MAX_SANDBOX_TOOL_RESULT_OUTPUT_CHARACTERS,
  truncateSandboxOutputForToolResult,
} from '@/sandbox/helpers';
import { execCommandInCadmusSandbox, runCodeInCadmusSandbox } from '@/sandbox/runner';
import { sandboxExecTool, sandboxRunCodeTool } from '@/tools/sandbox';

describe('sandbox helpers', () => {
  it('builds a normalized sandbox id per device', () => {
    expect(buildCadmusSandboxId(' Desk-01 ')).toBe('cadmus-desk-01');
    expect(buildCadmusSandboxId('')).toBe('cadmus-default');
  });

  it('summarizes stdout, stderr, and errors', () => {
    expect(
      formatSandboxCodeSummary({
        language: 'python',
        stdout: '  42\n',
        stderr: '',
      }),
    ).toBe('42');

    expect(
      formatSandboxCodeSummary({
        language: 'javascript',
        stdout: '',
        stderr: 'warn',
      }),
    ).toBe('warn');

    expect(
      formatSandboxCodeSummary({
        language: 'typescript',
        stdout: '',
        stderr: '',
        errorName: 'SyntaxError',
        errorValue: 'unexpected token',
      }),
    ).toBe('Sandbox typescript error: SyntaxError: unexpected token');

    expect(
      formatSandboxCodeSummary({
        language: 'python',
        stdout: '',
        stderr: '',
      }),
    ).toBe('Sandbox python: sin salida');
  });

  it('leaves short output untouched and truncates long output', () => {
    expect(truncateSandboxOutputForToolResult('short output')).toBe('short output');

    const longOutput = 'x'.repeat(MAX_SANDBOX_TOOL_RESULT_OUTPUT_CHARACTERS + 500);
    const truncated = truncateSandboxOutputForToolResult(longOutput);
    expect(
      truncated.startsWith('x'.repeat(MAX_SANDBOX_TOOL_RESULT_OUTPUT_CHARACTERS)),
    ).toBe(true);
    expect(truncated.endsWith('… (truncado)')).toBe(true);
    expect(truncated.length).toBeLessThan(longOutput.length);
  });

  it('exposes unsafe run_code and exec tools that both require confirmation', () => {
    expect(sandboxRunCodeTool.name).toBe('sandbox_run_code');
    expect(sandboxRunCodeTool.safety).toBe('unsafe');
    expect(
      sandboxRunCodeTool.buildConfirmSummary?.({
        code: 'print(42)',
        language: 'python',
      }),
    ).toBe('Ejecutar código python en sandbox');
    expect(sandboxExecTool.name).toBe('sandbox_exec');
    expect(sandboxExecTool.safety).toBe('unsafe');
    expect(
      sandboxExecTool.buildConfirmSummary?.({
        command: 'ls /workspace',
      }),
    ).toBe('Ejecutar en sandbox: ls /workspace');
  });
});

describe('sandbox runner without the Sandbox binding', () => {
  const environmentWithoutSandbox = createFakeCadmusEnvironment({
    Sandbox: undefined,
  });

  it('degrades run_code with the spoken unavailable summary', async () => {
    const result = await runCodeInCadmusSandbox({
      environment: environmentWithoutSandbox,
      deviceId: 'desk-01',
      code: 'print(42)',
      language: 'python',
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toBe(SANDBOX_UNAVAILABLE_SPOKEN_SUMMARY);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('degrades exec with the spoken unavailable summary', async () => {
    const result = await execCommandInCadmusSandbox({
      environment: environmentWithoutSandbox,
      deviceId: 'desk-01',
      command: 'ls /workspace',
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toBe(SANDBOX_UNAVAILABLE_SPOKEN_SUMMARY);
    expect(result.exitCode).toBe(1);
  });
});
