import { AppError } from '../lib/errors';
import { suppressB2bResearchCohorts } from './b2b-research-privacy';

export type B2bResearchQuestion = {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[] | null;
};

export type B2bResearchAnswer = string | number | boolean;

/** B2B research deliberately excludes free text and unbounded numeric responses. */
export function validateB2bResearchAnswers(
  questions: readonly B2bResearchQuestion[],
  answers: Record<string, unknown>,
): Record<string, B2bResearchAnswer> {
  if (
    !questions.length ||
    questions.length > 20 ||
    !answers ||
    typeof answers !== 'object' ||
    Array.isArray(answers)
  ) {
    throw new AppError('Research response is invalid.', 400, 'B2B_RESEARCH_ANSWERS_INVALID');
  }
  const allowedKeys = new Set(questions.map((question) => question.key));
  if (Object.keys(answers).some((key) => !allowedKeys.has(key))) {
    throw new AppError(
      'Research response contains an unknown question.',
      400,
      'B2B_RESEARCH_ANSWERS_INVALID',
    );
  }
  const normalized: Record<string, B2bResearchAnswer> = {};
  for (const question of questions) {
    if (!['rating', 'single_choice', 'boolean'].includes(question.type)) {
      throw new AppError(
        'This survey is not eligible for confidential B2B research.',
        409,
        'B2B_RESEARCH_SURVEY_INELIGIBLE',
      );
    }
    if (!Object.hasOwn(answers, question.key)) {
      if (question.required)
        throw new AppError(
          'A required research answer is missing.',
          400,
          'B2B_RESEARCH_ANSWERS_INVALID',
        );
      continue;
    }
    const value = answers[question.key];
    if (question.type === 'rating') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 10) {
        throw new AppError(
          'Rating answers must be an integer from 1 to 10.',
          400,
          'B2B_RESEARCH_ANSWERS_INVALID',
        );
      }
      normalized[question.key] = value;
    } else if (question.type === 'boolean') {
      if (typeof value !== 'boolean')
        throw new AppError(
          'Boolean research answers must be true or false.',
          400,
          'B2B_RESEARCH_ANSWERS_INVALID',
        );
      normalized[question.key] = value;
    } else {
      if (typeof value !== 'string' || !question.options?.includes(value) || value.length > 80) {
        throw new AppError(
          'Choice answer is not an allowed survey option.',
          400,
          'B2B_RESEARCH_ANSWERS_INVALID',
        );
      }
      normalized[question.key] = value;
    }
  }
  return normalized;
}

/** Fixed whole-request report: no caller-selected filters, segments, or repeated snapshots. */
export function buildB2bResearchReport(input: {
  businessCount: number;
  responses: readonly Record<string, B2bResearchAnswer>[];
  questions: readonly B2bResearchQuestion[];
  minGroupSize: number;
  disclosurePolicyVersion: string;
}) {
  if (
    !Number.isSafeInteger(input.businessCount) ||
    input.businessCount < 0 ||
    input.responses.length !== input.businessCount
  ) {
    throw new AppError('Research aggregate is invalid.', 500, 'B2B_RESEARCH_AGGREGATE_INVALID');
  }
  const responses = input.responses.map((response) => {
    try {
      return validateB2bResearchAnswers(input.questions, response);
    } catch {
      throw new AppError('Research aggregate is invalid.', 500, 'B2B_RESEARCH_AGGREGATE_INVALID');
    }
  });
  const eligible = input.businessCount >= input.minGroupSize;
  return {
    disclosurePolicyVersion: input.disclosurePolicyVersion,
    distinctBusinessCount: eligible ? input.businessCount : null,
    questions: input.questions.map((question) => {
      const values = new Map<string, number>();
      let unansweredCount = 0;
      for (const response of responses) {
        if (!Object.hasOwn(response, question.key)) {
          unansweredCount += 1;
          continue;
        }
        const value = String(response[question.key]);
        values.set(value, (values.get(value) ?? 0) + 1);
      }
      if (!eligible)
        return { key: question.key, label: question.label, suppressed: true, cohorts: [] };

      // Treat nonresponse as part of the same privacy partition. Otherwise a
      // report's study-wide total minus visible answer cohorts reveals a small
      // count of businesses that skipped an optional question.
      let noAnswerKey = '\u0000b2b_research_no_answer';
      while (values.has(noAnswerKey)) noAnswerKey += '\u0000';
      if (unansweredCount > 0) values.set(noAnswerKey, unansweredCount);
      const suppressed = suppressB2bResearchCohorts(
        [...values].map(([key, businessCount]) => ({ key, businessCount })),
        { minGroupSize: input.minGroupSize },
      );
      const cohorts = suppressed.cohorts.reduce<
        { key: string | null; businessCount: number | null }[]
      >((result, cohort) => {
        const key = cohort.key === noAnswerKey ? null : cohort.key;
        const existing = result.find((item) => item.key === key);
        if (!existing) {
          result.push({ key, businessCount: cohort.businessCount });
        } else if (existing.businessCount !== null && cohort.businessCount !== null) {
          existing.businessCount += cohort.businessCount;
        } else {
          existing.businessCount = null;
        }
        return result;
      }, []);
      return {
        key: question.key,
        label: question.label,
        suppressed:
          suppressed.totalBusinessCount === null ||
          suppressed.cohorts.some((cohort) => cohort.key === null || cohort.key === noAnswerKey),
        cohorts,
      };
    }),
  };
}
