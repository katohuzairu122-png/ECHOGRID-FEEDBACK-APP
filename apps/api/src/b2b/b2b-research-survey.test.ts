import { describe, expect, it } from 'vitest';
import { AppError } from '../lib/errors';
import {
  buildB2bResearchReport,
  validateB2bResearchAnswers,
  type B2bResearchQuestion,
} from './b2b-research-survey';

const questions: B2bResearchQuestion[] = [
  { key: 'satisfaction', label: 'Satisfaction', type: 'rating', required: true, options: null },
  {
    key: 'channel',
    label: 'Preferred channel',
    type: 'single_choice',
    required: true,
    options: ['email', 'in_app'],
  },
  { key: 'renew', label: 'Would renew', type: 'boolean', required: true, options: null },
];

describe('confidential B2B research survey rules', () => {
  it('accepts only survey-defined closed answers and rejects free text, extra keys, and invalid domains', () => {
    expect(
      validateB2bResearchAnswers(questions, { satisfaction: 8, channel: 'in_app', renew: true }),
    ).toEqual({ satisfaction: 8, channel: 'in_app', renew: true });
    for (const answers of [
      { satisfaction: 8, channel: 'other', renew: true },
      { satisfaction: 8, channel: 'in_app', renew: true, email: 'person@example.com' },
      { satisfaction: 'very happy', channel: 'in_app', renew: true },
    ]) {
      expect(() => validateB2bResearchAnswers(questions, answers)).toThrow(AppError);
    }
    expect(() =>
      validateB2bResearchAnswers([{ ...questions[0]!, type: 'textarea' }], {
        satisfaction: 'secret',
      }),
    ).toThrow(AppError);
  });

  it('suppresses the whole report below ten distinct businesses and small response cohorts above ten', () => {
    const responses = Array.from({ length: 9 }, () => ({
      satisfaction: 8,
      channel: 'in_app',
      renew: true,
    }));
    const belowThreshold = buildB2bResearchReport({
      businessCount: 9,
      responses,
      questions,
      minGroupSize: 10,
      disclosurePolicyVersion: 'v1',
    });
    expect(belowThreshold.distinctBusinessCount).toBeNull();
    expect(
      belowThreshold.questions.every(
        (question) => question.suppressed && question.cohorts.length === 0,
      ),
    ).toBe(true);

    const exactMinimum = buildB2bResearchReport({
      businessCount: 10,
      responses: Array.from({ length: 10 }, () => ({
        satisfaction: 8,
        channel: 'in_app',
        renew: true,
      })),
      questions,
      minGroupSize: 10,
      disclosurePolicyVersion: 'v1',
    });
    expect(exactMinimum.distinctBusinessCount).toBe(10);
    expect(exactMinimum.questions.every((question) => !question.suppressed)).toBe(true);

    const mixed = buildB2bResearchReport({
      businessCount: 12,
      responses: [
        ...Array.from({ length: 10 }, () => ({ satisfaction: 8, channel: 'in_app', renew: true })),
        { satisfaction: 2, channel: 'email', renew: false },
        { satisfaction: 3, channel: 'email', renew: false },
      ],
      questions,
      minGroupSize: 10,
      disclosurePolicyVersion: 'v1',
    });
    expect(mixed.distinctBusinessCount).toBe(12);
    expect(mixed.questions[1]?.cohorts).toEqual([{ key: null, businessCount: 12 }]);
  });

  it('includes optional-question nonresponses in complementary suppression', () => {
    const optionalSatisfaction = { ...questions[0]!, required: false };
    const report = buildB2bResearchReport({
      businessCount: 11,
      responses: [
        ...Array.from({ length: 9 }, () => ({ satisfaction: 8 })),
        {},
        {},
      ],
      questions: [optionalSatisfaction],
      minGroupSize: 10,
      disclosurePolicyVersion: 'v1',
    });

    expect(report.distinctBusinessCount).toBe(11);
    expect(report.questions[0]).toEqual({
      key: 'satisfaction',
      label: 'Satisfaction',
      suppressed: true,
      cohorts: [{ key: null, businessCount: 11 }],
    });
  });

  it('fails closed when the reported business total does not match response rows', () => {
    expect(() =>
      buildB2bResearchReport({
        businessCount: 10,
        responses: Array.from({ length: 9 }, () => ({ satisfaction: 8 })),
        questions: [questions[0]!],
        minGroupSize: 10,
        disclosurePolicyVersion: 'v1',
      }),
    ).toThrow(AppError);
  });

  it('does not publish aggregates from malformed or undeclared stored answers', () => {
    expect(() =>
      buildB2bResearchReport({
        businessCount: 10,
        responses: Array.from({ length: 10 }, () => ({
          satisfaction: 8,
          channel: 'in_app',
          renew: true,
          undeclared: 'sensitive value',
        })),
        questions,
        minGroupSize: 10,
        disclosurePolicyVersion: 'v1',
      }),
    ).toThrow(AppError);
  });
});
