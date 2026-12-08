import { GoogleGenAI, Type } from '@google/genai';
import {
  EmployeeAiInsightPayload,
  SafeAiWorkforceContext,
} from '../phase3/employeeAiAnalytics.ts';

const EMPLOYEE_AI_MODEL = 'gemini-4-hydrogen';

export class GeminiEmployeeAiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiEmployeeAiError';
    this.statusCode = statusCode;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiEmployeeAiError(
      'GEMINI_API_KEY is not configured on the server. Please check your API key in Settings > Secrets.',
      503,
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientUpstreamError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('ECONNRESET') ||
    raw.includes('ETIMEDOUT')
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isTransientUpstreamError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function mapUpstreamGeminiError(err: unknown): GeminiEmployeeAiError {
  if (err instanceof GeminiEmployeeAiError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return new GeminiEmployeeAiError(
      'Gemini API key was rejected (403/invalid). Please verify your API key in Settings > Secrets.',
      403,
    );
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return new GeminiEmployeeAiError(
      'Gemini API rate limit or quota reached (429). Please retry shortly or check billing settings.',
      429,
    );
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return new GeminiEmployeeAiError(
      'Gemini AI service is temporarily experiencing high demand (503). Please click retry in a few seconds.',
      503,
    );
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return new GeminiEmployeeAiError(
      `Gemini model "${EMPLOYEE_AI_MODEL}" returned 404 Not Found.`,
      502,
    );
  }
  return new GeminiEmployeeAiError(
    `Unable to complete AI workforce analysis: ${raw.slice(0, 180)}`,
    502,
  );
}

export async function generateEmployeeAiBriefing(
  context: SafeAiWorkforceContext,
  lang: 'lo' | 'en' = 'lo',
): Promise<EmployeeAiInsightPayload> {
  const ai = getGeminiClient();

  const systemInstruction = [
    'You are an Enterprise HRM & Workforce Intelligence Analyst for LHSE Enterprise (Lao PDR — Vientiane Head Office & Hongsa Fly Ash Office, target workforce 103 employees).',
    'Base EVERY claim strictly on the supplied JSON workforce metrics. Never invent employee names, salaries, or numbers not present in the input.',
    'Reference Lao Labour Law No. 43/NA (e.g., Article 57 annual leave eligibility after 1 year continuous employment) only where supported by the provided metrics.',
    'Produce concise, executive-ready Lao and English bilingual outputs suitable for an enterprise HR dashboard. Do not use markdown asterisks.',
    `Primary user language preference: ${lang === 'lo' ? 'Lao (ລາວ)' : 'English'}.`,
  ].join(' ');

  const prompt = `Analyze the following anonymized LHSE Enterprise workforce dataset and return a structured executive briefing with 3 key findings, 3 prioritized HR recommendations, and 2-3 compliance/data-readiness watchlist items:\n\n${JSON.stringify(context)}`;

  try {
    const response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: EMPLOYEE_AI_MODEL,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummaryLo: {
                type: Type.STRING,
                description: '2-3 sentence executive summary in Lao language grounded in the exact metrics.',
              },
              executiveSummaryEn: {
                type: Type.STRING,
                description: '2-3 sentence executive summary in English grounded in the exact metrics.',
              },
              keyFindings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    titleLo: { type: Type.STRING },
                    titleEn: { type: Type.STRING },
                    detailLo: { type: Type.STRING },
                    detailEn: { type: Type.STRING },
                  },
                  required: ['titleLo', 'titleEn', 'detailLo', 'detailEn'],
                },
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    priority: { type: Type.STRING, description: 'HIGH, MEDIUM, or LOW' },
                    targetArea: { type: Type.STRING, description: 'Department code or HR area' },
                    actionLo: { type: Type.STRING },
                    actionEn: { type: Type.STRING },
                  },
                  required: ['priority', 'targetArea', 'actionLo', 'actionEn'],
                },
              },
              complianceWatchlistLo: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              complianceWatchlistEn: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'executiveSummaryLo',
              'executiveSummaryEn',
              'keyFindings',
              'recommendations',
              'complianceWatchlistLo',
              'complianceWatchlistEn',
            ],
          },
        },
      }),
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new GeminiEmployeeAiError('Gemini returned an empty analysis response.', 502);
    }

    const parsed = JSON.parse(rawText) as Omit<EmployeeAiInsightPayload, 'generatedAt' | 'model'>;
    return {
      executiveSummaryLo: parsed.executiveSummaryLo || '',
      executiveSummaryEn: parsed.executiveSummaryEn || '',
      keyFindings: Array.isArray(parsed.keyFindings) ? parsed.keyFindings.slice(0, 5) : [],
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations.slice(0, 5).map((r) => ({
            priority:
              r.priority === 'HIGH' || r.priority === 'LOW' ? r.priority : 'MEDIUM',
            targetArea: r.targetArea || 'HR',
            actionLo: r.actionLo || '',
            actionEn: r.actionEn || '',
          }))
        : [],
      complianceWatchlistLo: Array.isArray(parsed.complianceWatchlistLo)
        ? parsed.complianceWatchlistLo.slice(0, 5)
        : [],
      complianceWatchlistEn: Array.isArray(parsed.complianceWatchlistEn)
        ? parsed.complianceWatchlistEn.slice(0, 5)
        : [],
      generatedAt: new Date().toISOString(),
      model: EMPLOYEE_AI_MODEL,
    };
  } catch (err) {
    throw mapUpstreamGeminiError(err);
  }
}

export async function answerEmployeeAiQuestion(
  context: SafeAiWorkforceContext,
  question: string,
  lang: 'lo' | 'en' = 'lo',
): Promise<{ answer: string; generatedAt: string; model: string }> {
  const ai = getGeminiClient();

  const systemInstruction = [
    'You are an Enterprise HRM Data Analyst for LHSE Enterprise (Lao PDR).',
    'Answer the HR question concisely (under 180 words) using ONLY the supplied aggregated workforce metrics JSON.',
    'Do not fabricate employee names, personal contact info, or metrics not present in the dataset.',
    'Write in clean structured plain text using "• " for bullet items without raw markdown headings.',
    `Reply clearly in ${lang === 'lo' ? 'Lao language (ພາສາລາວ)' : 'English'}.`,
  ].join(' ');

  const prompt = `Workforce Dataset (Anonymized Aggregates):\n${JSON.stringify(context)}\n\nHR Question: ${question}`;

  try {
    const response = await withTransientRetry(() =>
      ai.models.generateContent({
        model: EMPLOYEE_AI_MODEL,
        contents: prompt,
        config: {
          systemInstruction,
        },
      }),
    );
    const text = (response.text ?? '').trim();
    if (!text) {
      throw new GeminiEmployeeAiError('Gemini returned an empty answer.', 502);
    }
    return {
      answer: text,
      generatedAt: new Date().toISOString(),
      model: EMPLOYEE_AI_MODEL,
    };
  } catch (err) {
    throw mapUpstreamGeminiError(err);
  }
}
