import { randomUUID } from 'node:crypto';
import { safeJsonStringify } from './sanitize.js';
import type { RetracPluginServices, StructuredRoundState, TrajectoryRecord } from './types.js';

type RuntimeLlmRunTextParams = {
  config: unknown;
  prompt: string;
  agentId?: string;
  provider?: string;
  model?: string;
  timeoutMs?: number;
  extraSystemPrompt?: string;
  disableTools?: boolean;
  sessionKey?: string;
};

type RuntimeLlmRunTextResult = {
  text: string | null;
  provider: string;
  model: string;
};

type RuntimeWithLlm = {
  llm?: {
    runText?: (params: RuntimeLlmRunTextParams) => Promise<RuntimeLlmRunTextResult>;
  };
};

type LlmRoundSummary = {
  current_answer?: string;
  analysis_conclusions?: string[];
  remaining_uncertainties?: string[];
  proposed_next_steps?: string[];
  free_use_warnings?: string[];
};

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('```')) {
    return trimmed;
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

function parseSummary(text: string): LlmRoundSummary | null {
  const cleaned = stripCodeFence(text);
  try {
    return JSON.parse(cleaned) as LlmRoundSummary;
  } catch {
    return null;
  }
}

function dedupeStrings(values: string[] | undefined): string[] {
  return Array.from(
    new Set((values ?? []).map((item) => item.trim()).filter(Boolean))
  );
}

function createSummaryPrompt(params: {
  state: StructuredRoundState;
  trajectories: TrajectoryRecord[];
}): string {
  const payload = {
    groupKey: params.state.groupKey,
    roundIndex: params.state.roundIndex,
    currentAnswer: params.state.currentAnswer,
    factsAndEvidenceCollected: params.state.factsAndEvidenceCollected
      .slice(0, 12)
      .map((item) => item.statement),
    analysisAndConclusions: params.state.analysisAndConclusions
      .slice(0, 10)
      .map((item) => item.conclusion),
    uncertaintiesLimitationsGaps: params.state.uncertaintiesLimitationsGaps
      .slice(0, 10)
      .map((item) => item.question),
    failedAttempts: params.state.failedAttempts.slice(0, 8).map((item) => item.content),
    uncompletedProposals: params.state.uncompletedProposals.slice(0, 8).map((item) => item.content),
    discardedPossibilities: params.state.discardedPossibilities
      .slice(0, 8)
      .map((item) => item.content),
    recommendedNextBranches: params.state.recommendedNextBranches
      .slice(0, 8)
      .map((item) => item.description),
    trajectoryHints: params.trajectories.slice(0, 8).map((trajectory) => ({
      sessionId: trajectory.sessionId,
      currentAnswer: trajectory.currentAnswer,
      recentFacts: trajectory.factsAndEvidence.slice(0, 3).map((item) => item.statement),
      recentGaps: trajectory.uncertaintiesAndGaps.slice(0, 3).map((item) => item.question),
    })),
  };

  return [
    'You are a Re-TRAC round summarizer.',
    'Given a rule-compressed round state, refine only the high-level synthesis.',
    'Do not invent facts that are not supported by the provided state.',
    'Prefer concise, actionable outputs.',
    'Return JSON only with this schema:',
    '{',
    '  "current_answer"?: string,',
    '  "analysis_conclusions"?: string[],',
    '  "remaining_uncertainties"?: string[],',
    '  "proposed_next_steps"?: string[],',
    '  "free_use_warnings"?: string[]',
    '}',
    '',
    safeJsonStringify(payload, {
      maxDepth: 5,
      maxArrayLength: 20,
      maxObjectKeys: 20,
      maxStringLength: 500,
    }),
  ].join('\n');
}

export function applyLlmSummaryToState(
  state: StructuredRoundState,
  summary: LlmRoundSummary
): StructuredRoundState {
  const now = Date.now();
  const nextState: StructuredRoundState = {
    ...state,
    currentAnswer: summary.current_answer?.trim() || state.currentAnswer,
    analysisAndConclusions: [
      ...state.analysisAndConclusions,
      ...dedupeStrings(summary.analysis_conclusions).map((conclusion) => ({
        id: randomUUID(),
        conclusion,
        supportingFactIds: [],
        isInference: true,
        timestamp: now,
      })),
    ],
    uncertaintiesLimitationsGaps: [
      ...state.uncertaintiesLimitationsGaps,
      ...dedupeStrings(summary.remaining_uncertainties).map((question) => ({
        id: randomUUID(),
        question,
        priority: 'medium' as const,
        timestamp: now,
      })),
    ],
    recommendedNextBranches: [
      ...state.recommendedNextBranches,
      ...dedupeStrings(summary.proposed_next_steps).map((description, index) => ({
        id: randomUUID(),
        description,
        priority: Math.max(1, 9 - index),
        rationale: 'llm summarizer',
        timestamp: now,
      })),
    ],
    freeUseWarnings: Array.from(
      new Set([...state.freeUseWarnings, ...dedupeStrings(summary.free_use_warnings)])
    ),
    compressionMetadata: {
      ...state.compressionMetadata,
      strategy: state.compressionMetadata?.strategy ?? 'rules',
      llmSummary: {
        currentAnswer: summary.current_answer?.trim() || undefined,
        analysisConclusions: dedupeStrings(summary.analysis_conclusions),
        remainingUncertainties: dedupeStrings(summary.remaining_uncertainties),
        proposedNextSteps: dedupeStrings(summary.proposed_next_steps),
        freeUseWarnings: dedupeStrings(summary.free_use_warnings),
      },
    },
  };
  return nextState;
}

export async function maybeRunRoundSummarizer(params: {
  state: StructuredRoundState;
  trajectories: TrajectoryRecord[];
  services: RetracPluginServices;
  agentId?: string;
}): Promise<StructuredRoundState> {
  if (params.services.pluginConfig?.compressionStrategy !== 'hybrid') {
    return {
      ...params.state,
      compressionMetadata: {
        ...params.state.compressionMetadata,
        strategy: 'rules',
        llmRun: {
          status: 'disabled',
          generatedAt: Date.now(),
        },
      },
    };
  }

  const runtime = params.services.runtime as RuntimeWithLlm | undefined;
  const runText = runtime?.llm?.runText;
  if (typeof runText !== 'function' || !params.services.hostConfig) {
    return {
      ...params.state,
      compressionMetadata: {
        ...params.state.compressionMetadata,
        strategy: 'hybrid',
        llmRun: {
          status: 'unavailable',
          generatedAt: Date.now(),
        },
      },
    };
  }

  const preferred = params.state.compressionMetadata?.preferredSummarizerModel;
  try {
    const result = await runText({
      config: params.services.hostConfig,
      agentId: params.agentId,
      provider: preferred?.provider,
      model: preferred?.model,
      disableTools: true,
      timeoutMs: 20_000,
      extraSystemPrompt:
        'You are refining a Re-TRAC round state. Output strict JSON only. Never call tools.',
      prompt: createSummaryPrompt({
        state: params.state,
        trajectories: params.trajectories,
      }),
      sessionKey: `temp:retrac:summarizer:${params.state.groupKey}:${params.state.roundIndex}`,
    });
    const parsed = result.text ? parseSummary(result.text) : null;
    if (!parsed) {
      return {
        ...params.state,
        compressionMetadata: {
          ...params.state.compressionMetadata,
          strategy: 'hybrid',
          llmRun: {
            status: 'failed',
            provider: result.provider,
            model: result.model,
            error: 'Failed to parse summarizer JSON output.',
            generatedAt: Date.now(),
          },
        },
      };
    }
    const merged = applyLlmSummaryToState(params.state, parsed);
    return {
      ...merged,
      compressionMetadata: {
        ...merged.compressionMetadata,
        strategy: 'hybrid',
        llmRun: {
          status: 'applied',
          provider: result.provider,
          model: result.model,
          generatedAt: Date.now(),
        },
      },
    };
  } catch (error) {
    return {
      ...params.state,
      compressionMetadata: {
        ...params.state.compressionMetadata,
        strategy: 'hybrid',
        llmRun: {
          status: 'failed',
          provider: preferred?.provider,
          model: preferred?.model,
          error: String(error),
          generatedAt: Date.now(),
        },
      },
    };
  }
}
