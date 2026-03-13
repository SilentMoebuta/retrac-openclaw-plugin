import type { ExplorationGroup, ExplorationRound, RedundancyMatch, ReflectionInput, ReflectionRecord, StructuredRoundState, TrajectoryRecord } from './types.js';
export declare class TrajectoryStateManager {
    private groups;
    private rounds;
    private trajectories;
    private roundStates;
    ensureTrajectory(params: {
        sessionId: string;
        sessionKey?: string;
        explorationGroupKey?: string;
        roundIndex?: number;
        agentId?: string;
        query?: string;
    }): TrajectoryRecord;
    restoreGroup(group: ExplorationGroup): ExplorationGroup;
    restoreRound(round: ExplorationRound): ExplorationRound;
    restoreTrajectory(trajectory: TrajectoryRecord): TrajectoryRecord;
    restoreRoundState(state: StructuredRoundState): StructuredRoundState;
    getTrajectory(sessionId: string): TrajectoryRecord | undefined;
    getRound(groupKey: string, roundIndex: number): ExplorationRound | undefined;
    getGroup(groupKey: string): ExplorationGroup | undefined;
    getRoundState(groupKey: string, roundIndex: number): StructuredRoundState | undefined;
    recordToolCall(sessionId: string, payload: {
        toolName: string;
        params: Record<string, unknown>;
        result?: unknown;
        error?: string;
        durationMs?: number;
        runId?: string;
    }): void;
    recordReflection(sessionId: string, input: ReflectionInput): ReflectionRecord | null;
    finalizeTrajectory(sessionId: string, status?: TrajectoryRecord['status']): TrajectoryRecord | undefined;
    compressRound(params: {
        groupKey: string;
        roundIndex: number;
        trajectories: TrajectoryRecord[];
        previousState?: StructuredRoundState | null;
        compressionStrategy?: 'rules' | 'hybrid';
        preferredSummarizerModel?: NonNullable<StructuredRoundState['compressionMetadata']>['preferredSummarizerModel'];
    }): StructuredRoundState;
    detectRedundantToolCall(params: {
        toolName: string;
        sanitizedParams: Record<string, unknown>;
        siblingTrajectories?: TrajectoryRecord[];
        previousState?: StructuredRoundState | null;
    }): RedundancyMatch | null;
    formatContinuationPrompt(state: StructuredRoundState): string;
    clearState(sessionId: string): void;
    getActiveSessionIds(): string[];
}
export declare const trajectoryStateManager: TrajectoryStateManager;
//# sourceMappingURL=trajectory-state-manager.d.ts.map