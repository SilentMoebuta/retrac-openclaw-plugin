import type { RetracPluginServices, StructuredRoundState, TrajectoryRecord } from './types.js';
type LlmRoundSummary = {
    current_answer?: string;
    analysis_conclusions?: string[];
    remaining_uncertainties?: string[];
    proposed_next_steps?: string[];
    free_use_warnings?: string[];
};
export declare function applyLlmSummaryToState(state: StructuredRoundState, summary: LlmRoundSummary): StructuredRoundState;
export declare function maybeRunRoundSummarizer(params: {
    state: StructuredRoundState;
    trajectories: TrajectoryRecord[];
    services: RetracPluginServices;
    agentId?: string;
}): Promise<StructuredRoundState>;
export {};
//# sourceMappingURL=llm-summarizer.d.ts.map