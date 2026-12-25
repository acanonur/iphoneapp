import { describe, expect, it } from 'vitest';
import {
  AGENT_PROMPT_TEMPLATE,
  INBOUND_PROMPT_TEMPLATE,
  RECORDED,
  buildAgentVariables,
  disclosureLine,
  greetingLine,
  liveTask,
  rightsLine,
  spokenAddress,
} from '../src/prompt.js';
import { newTask } from '../src/tasks.js';
import type { SecretaryTask } from '../src/types.js';

const baseTask: SecretaryTask = newTask({
  id: 't1',
  deviceId: 'd1',
  kind: 'call',
  goal: 'Book a dentist appointment for next week',
  phoneNumber: '+493012345678',
  language: 'de',
  summaryLanguage: 'en',
  userName: 'Ali',
});

describe('disclosureLine', () => {
  it('identifies as AI in German and includes the user name', () => {
    const line = disclosureLine('de', 'Ali');
    expect(line).toContain('KI-Assistent');
    expect(line).toContain('Ali');
  });

  it('identifies as AI in Turkish', () => {
    const line = disclosureLine('tr', 'Ali');
    expect(line).toContain('yapay zekâ');
    expect(line).toContain('Ali');
  });

  it('identifies as AI in English without a name', () => {
    const line = disclosureLine('en', null);
    expect(line).toContain('AI assistant');
    expect(line).not.toContain('null');
  });
});

describe('the recording notice', () => {
  // The phone service records every real call. Recording someone without
  // telling them is a crime in Germany (§ 201 StGB) and Türkiye (TCK 133), so
  // the opening of every call says it — placed or answered, with or without
  // a name, in every language.
  const languages = ['de', 'en', 'tr'] as const;
  const names = ['Ali', null];

  it('is in the opening of every call Yaver places', () => {
    for (const language of languages) {
      for (const name of names) {
        const line = disclosureLine(language, name);
        expect(line.endsWith(RECORDED[language])).toBe(true);
      }
    }
  });

  it('is in the greeting of every call Yaver answers, before the question', () => {
    for (const language of languages) {
      for (const name of names) {
        const line = greetingLine(language, name);
        expect(line).toContain(RECORDED[language]);
        expect(line.indexOf(RECORDED[language])).toBeLessThan(line.lastIndexOf('?'));
      }
    }
  });

  it('is what the agents say when asked — never that nothing is recorded', () => {
    for (const prompt of [AGENT_PROMPT_TEMPLATE, INBOUND_PROMPT_TEMPLATE]) {
      expect(prompt).toContain('yes, the call is recorded');
      expect(prompt).not.toContain('not kept');
    }
  });
});

describe('what whoever is called is told about their rights', () => {
  it('names the right, and an address one can write down while it is read out', () => {
    expect(spokenAddress('yaver-abc.sliplane.app', 'de')).toBe('yaver Bindestrich abc Punkt sliplane Punkt app');
    expect(rightsLine('de', 'yaver.app')).toContain('das Recht, der Verwendung Ihrer Daten zu widersprechen');
    expect(rightsLine('de', 'yaver.app')).toContain('yaver Punkt app.');
    expect(rightsLine('tr', 'yaver.app')).toContain('itiraz etme hakkınız var');
    expect(rightsLine('tr', 'yaver.app')).toContain('yaver nokta app.');
    expect(rightsLine('en', 'yaver.app')).toContain('the right to object to the use of your data');
    expect(rightsLine('en', 'yaver.app')).toContain('yaver dot app.');
  });

  it("is only there where there is such an address: not on somebody's own server", () => {
    const details = { opening: 'Guten Tag!', clock: 'ten' };
    expect(liveTask(baseTask, details)).not.toContain('object');
    expect(liveTask(baseTask, { ...details, about: 'yaver.app' })).toContain('at yaver Punkt app.');
  });
});

describe('buildAgentVariables', () => {
  it('exposes goal, disclosure and language name', () => {
    const vars = buildAgentVariables(baseTask);
    expect(vars.goal).toBe(baseTask.goal);
    expect(vars.language_name).toBe('German');
    expect(vars.disclosure).toContain('KI-Assistent');
    expect(vars.user_name).toBe('Ali');
  });

  it('uses a neutral name when userName is missing', () => {
    const vars = buildAgentVariables({ ...baseTask, userName: null });
    expect(vars.user_name).toBe('the client');
  });
});
