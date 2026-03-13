/**
 * Re-TRAC plugin types aligned with the paper's
 * group -> round -> trajectory -> structured-state model.
 */
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type VerificationStatus = 'yes' | 'no' | 'partial';
export type RecordStatus = 'active' | 'completed' | 'aborted' | 'error';
export interface ToolCallRecord {
    id: string;
    toolName: string;
    params: Record<string, unknown>;
    result?: unknown;
    error?: string;
    durationMs?: number;
    timestamp: number;
}
export interface SourceReference {
    id: string;
    kind: 'url' | 'file' | 'tool' | 'note';
    locator: string;
    title?: string;
    toolName?: string;
    verificationStatus: VerificationStatus;
    notes?: string;
    timestamp: number;
}
export interface FactEvidence {
    id: string;
    statement: string;
    confidence: ConfidenceLevel;
    sourceIds: string[];
    toolName?: string;
    timestamp: number;
}
export interface AnalysisConclusion {
    id: string;
    conclusion: string;
    supportingFactIds: string[];
    isInference?: boolean;
    timestamp: number;
}
export interface GapItem {
    id: string;
    question: string;
    priority: ConfidenceLevel;
    relatedSourceIds?: string[];
    timestamp: number;
}
export interface AuditItem {
    id: string;
    content: string;
    timestamp: number;
}
export interface RecommendedBranch {
    id: string;
    description: string;
    priority: number;
    rationale?: string;
    timestamp: number;
}
export interface ReflectionInput {
    summary: string;
    currentAnswer?: string;
    evidenceGathered: string[];
    analysisConclusions?: string[];
    failuresEncountered: string[];
    remainingUncertainties: string[];
    proposedNextSteps: string[];
    sourceNotes?: Array<{
        locator: string;
        kind?: 'url' | 'file' | 'tool' | 'note';
        title?: string;
        verificationStatus?: VerificationStatus;
        notes?: string;
    }>;
    failedAttempts?: string[];
    uncompletedProposals?: string[];
    discardedPossibilities?: string[];
}
export interface ReflectionRecord extends ReflectionInput {
    id: string;
    timestamp: number;
}
export interface TrajectoryRecord {
    trajectoryId: string;
    sessionId: string;
    sessionKey?: string;
    explorationGroupKey: string;
    roundIndex: number;
    agentId?: string;
    runId?: string;
    parentTrajectoryId?: string;
    status: RecordStatus;
    startTime: number;
    endTime?: number;
    toolCalls: ToolCallRecord[];
    factsAndEvidence: FactEvidence[];
    sourceInventory: SourceReference[];
    analysisAndConclusions: AnalysisConclusion[];
    uncertaintiesAndGaps: GapItem[];
    failedAttempts: AuditItem[];
    uncompletedProposals: AuditItem[];
    discardedPossibilities: AuditItem[];
    recommendedNextBranches: RecommendedBranch[];
    reflections: ReflectionRecord[];
    currentAnswer?: string;
    metadata: {
        totalToolCalls: number;
        successfulToolCalls: number;
        failedToolCalls: number;
        lastUpdated: number;
    };
}
export interface ExplorationRound {
    groupKey: string;
    roundIndex: number;
    status: RecordStatus;
    trajectoryIds: string[];
    continuationStateId?: string;
    roundStateId?: string;
    startedAt: number;
    updatedAt: number;
    completedAt?: number;
}
export interface ExplorationPolicy {
    maxRounds?: number;
    maxConcurrentTrajectories?: number;
    compressionStrategy?: 'rules' | 'hybrid';
    stopWhenAnswerVerified?: boolean;
}
export interface ExplorationGroup {
    groupKey: string;
    originSessionKey?: string;
    query?: string;
    status: RecordStatus;
    currentRoundIndex: number;
    roundIds: string[];
    finalAnswer?: string;
    createdAt: number;
    updatedAt: number;
    policy: ExplorationPolicy;
}
export interface StructuredRoundState {
    id: string;
    groupKey: string;
    roundIndex: number;
    currentAnswer: string;
    factsAndEvidenceCollected: FactEvidence[];
    analysisAndConclusions: AnalysisConclusion[];
    sourceInventoryAndVerificationStatus: SourceReference[];
    uncertaintiesLimitationsGaps: GapItem[];
    failedAttempts: AuditItem[];
    uncompletedProposals: AuditItem[];
    discardedPossibilities: AuditItem[];
    recommendedNextBranches: RecommendedBranch[];
    compressionMetadata?: {
        strategy: 'rules' | 'hybrid';
        preferredSummarizerModel?: {
            provider: string;
            model: string;
            source: 'openclaw_plugin_sdk' | 'retrac_fallback';
        };
        llmRun?: {
            status: 'applied' | 'failed' | 'disabled' | 'unavailable';
            provider?: string;
            model?: string;
            error?: string;
            generatedAt?: number;
        };
        llmSummary?: {
            currentAnswer?: string;
            analysisConclusions?: string[];
            remainingUncertainties?: string[];
            proposedNextSteps?: string[];
            freeUseWarnings?: string[];
        };
    };
    freeUseWarnings: string[];
    createdAt: number;
}
export interface RedundancyMatch {
    toolName: string;
    params: Record<string, unknown>;
    timestamp: number;
    source: 'current-round' | 'previous-round';
    note: string;
}
export interface ManagedTrajectoryStorage {
    saveGroup(group: ExplorationGroup): Promise<void>;
    loadGroup(groupKey: string): Promise<ExplorationGroup | null>;
    saveRound(round: ExplorationRound): Promise<void>;
    loadRound(groupKey: string, roundIndex: number): Promise<ExplorationRound | null>;
    saveTrajectory(trajectory: TrajectoryRecord): Promise<void>;
    loadTrajectoryBySessionId(sessionId: string): Promise<TrajectoryRecord | null>;
    listTrajectoriesForRound(groupKey: string, roundIndex: number): Promise<TrajectoryRecord[]>;
    saveRoundState(state: StructuredRoundState): Promise<void>;
    loadRoundState(groupKey: string, roundIndex: number): Promise<StructuredRoundState | null>;
    loadLatestRoundStateBefore(groupKey: string, roundIndex: number): Promise<StructuredRoundState | null>;
    cleanup(maxCount: number, groupKey?: string): Promise<void>;
}
export interface RetracPluginConfig {
    storagePath: string;
    enableRedundancyCheck: boolean;
    maxStoredTrajectories: number;
    summarizerModelSource: 'openclaw_default' | 'disabled';
    compressionStrategy: 'rules' | 'hybrid';
}
export interface RetracLogger {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
    debug?(message: string): void;
}
export interface RetracPluginServices {
    storage: ManagedTrajectoryStorage;
    logger: RetracLogger;
    hostConfig?: unknown;
    pluginConfig?: RetracPluginConfig;
    runtime?: unknown;
}
export interface PluginHookAgentContext {
    agentId?: string;
    sessionKey?: string;
    explorationGroupKey?: string;
    roundIndex?: number;
    sessionId?: string;
    workspaceDir?: string;
    messageProvider?: string;
    trigger?: string;
    channelId?: string;
}
export interface PluginHookToolContext {
    agentId?: string;
    sessionKey?: string;
    explorationGroupKey?: string;
    roundIndex?: number;
    sessionId?: string;
    runId?: string;
    toolName: string;
    toolCallId?: string;
}
export interface PluginHookSessionContext {
    agentId?: string;
    sessionId: string;
    sessionKey?: string;
    explorationGroupKey?: string;
    roundIndex?: number;
}
export interface PluginHookAfterToolCallEvent {
    toolName: string;
    params: Record<string, unknown>;
    result?: unknown;
    error?: string;
    durationMs?: number;
}
export interface PluginHookAgentEndEvent {
    reason?: string;
}
export interface PluginHookBeforePromptBuildEvent {
    prompt: string;
}
export interface PluginHookBeforeToolCallEvent {
    toolName: string;
    params: Record<string, unknown>;
}
export interface PluginHookBeforePromptBuildResult {
    systemPrompt?: string;
    prependContext?: string;
    prependSystemContext?: string;
    appendSystemContext?: string;
}
export interface PluginHookBeforeToolCallResult {
    params?: Record<string, unknown>;
    block?: boolean;
    blockReason?: string;
}
export type { AgentTool, AgentToolResult } from '@mariozechner/pi-agent-core';
export interface OpenClawPluginToolContext {
    config?: unknown;
    workspaceDir?: string;
    agentDir?: string;
    agentId?: string;
    sessionKey?: string;
    explorationGroupKey?: string;
    roundIndex?: number;
    sessionId?: string;
    messageChannel?: string;
    agentAccountId?: string;
    requesterSenderId?: string;
    senderIsOwner?: boolean;
    sandboxed?: boolean;
}
//# sourceMappingURL=types.d.ts.map