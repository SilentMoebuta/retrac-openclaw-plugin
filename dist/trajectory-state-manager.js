import { randomUUID } from 'node:crypto';
import { sanitizeForStorage, summarizeForDisplay, truncateText } from './sanitize.js';
function mapRoundKey(groupKey, roundIndex) {
    return `${groupKey}::${roundIndex}`;
}
function defaultPolicy() {
    return {
        maxRounds: 6,
        maxConcurrentTrajectories: 4,
        compressionStrategy: 'rules',
        stopWhenAnswerVerified: false,
    };
}
function normalizeRoundIndex(roundIndex) {
    if (typeof roundIndex === 'number' && Number.isFinite(roundIndex) && roundIndex >= 0) {
        return Math.floor(roundIndex);
    }
    return 0;
}
function dedupeBy(items, keyFn) {
    const seen = new Set();
    const results = [];
    for (const item of items) {
        const key = keyFn(item);
        if (!key || seen.has(key)) {
            continue;
        }
        seen.add(key);
        results.push(item);
    }
    return results;
}
function createAuditItems(values) {
    return (values ?? [])
        .map((value) => value.trim())
        .filter(Boolean)
        .map((value) => ({
        id: randomUUID(),
        content: truncateText(value, 600),
        timestamp: Date.now(),
    }));
}
function summarizeLocator(toolName, params) {
    const url = typeof params.url === 'string' ? params.url.trim() : '';
    if (url) {
        return url;
    }
    const path = typeof params.path === 'string' ? params.path.trim() : '';
    if (path) {
        return path;
    }
    const query = typeof params.query === 'string' ? params.query.trim() : '';
    if (query) {
        return `${toolName}:${query}`;
    }
    return null;
}
function createSourceReference(toolName, params, result) {
    const locator = summarizeLocator(toolName, params);
    if (!locator) {
        return null;
    }
    return {
        id: randomUUID(),
        kind: locator.startsWith('http') ? 'url' : locator.includes('/') ? 'file' : 'tool',
        locator: truncateText(locator, 400),
        toolName,
        verificationStatus: result ? 'partial' : 'no',
        notes: truncateText(summarizeForDisplay(result ?? params, 240), 240),
        timestamp: Date.now(),
    };
}
function createFactFromToolCall(toolName, result, sourceId) {
    const summary = summarizeForDisplay(result, 320).trim();
    if (!summary || summary === 'undefined' || summary === 'null') {
        return null;
    }
    return {
        id: randomUUID(),
        statement: truncateText(`${toolName}: ${summary}`, 320),
        confidence: 'medium',
        sourceIds: sourceId ? [sourceId] : [],
        toolName,
        timestamp: Date.now(),
    };
}
function createGapFromError(toolName, error) {
    return {
        id: randomUUID(),
        question: truncateText(`${toolName} failed and still needs resolution: ${error}`, 320),
        priority: 'high',
        timestamp: Date.now(),
    };
}
const REDUNDANCY_STOP_WORDS = new Set([
    'a',
    'an',
    'and',
    'are',
    'for',
    'from',
    'how',
    'http',
    'https',
    'in',
    'into',
    'of',
    'on',
    'or',
    'that',
    'the',
    'to',
    'using',
    'what',
    'when',
    'where',
    'with',
    'www',
]);
function normalizeTextForRedundancy(value) {
    return value
        .toLowerCase()
        .replace(/[`"'()[\]{}:;,!?]+/g, ' ')
        .replace(/[^\p{L}\p{N}/._-]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
function tokenizeForRedundancy(value) {
    return normalizeTextForRedundancy(value)
        .split(' ')
        .map((item) => item.trim())
        .filter((item) => item.length >= 2 && !REDUNDANCY_STOP_WORDS.has(item));
}
function normalizeUrlForRedundancy(value) {
    try {
        const url = new URL(value);
        const params = [...url.searchParams.entries()]
            .filter(([key]) => !key.toLowerCase().startsWith('utm_'))
            .sort(([a], [b]) => a.localeCompare(b));
        const query = params.map(([key, raw]) => `${key}=${raw}`).join('&');
        return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`;
    }
    catch {
        return null;
    }
}
function normalizePathForRedundancy(value) {
    return value.trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
}
function computeTokenOverlap(a, b) {
    if (a.length === 0 || b.length === 0) {
        return 0;
    }
    const aSet = new Set(a);
    const bSet = new Set(b);
    let overlap = 0;
    for (const token of aSet) {
        if (bSet.has(token)) {
            overlap += 1;
        }
    }
    return overlap / Math.max(aSet.size, bSet.size);
}
function resolveToolFamily(toolName) {
    const normalized = toolName.toLowerCase();
    if (normalized.includes('search')) {
        return 'search';
    }
    if (normalized.includes('fetch') || normalized.includes('open_url') || normalized.includes('browse')) {
        return 'fetch';
    }
    if (normalized.includes('file') || normalized.includes('read')) {
        return 'file';
    }
    return 'other';
}
function buildSemanticKey(toolName, params) {
    const family = resolveToolFamily(toolName);
    const url = typeof params.url === 'string' ? normalizeUrlForRedundancy(params.url) : null;
    if (url) {
        return {
            family,
            exact: `url:${url}`,
            tokens: tokenizeForRedundancy(url),
        };
    }
    const path = typeof params.path === 'string' ? normalizePathForRedundancy(params.path) : '';
    if (path) {
        return {
            family,
            exact: `path:${path}`,
            tokens: tokenizeForRedundancy(path),
        };
    }
    const query = typeof params.query === 'string' ? params.query.trim() : '';
    if (query) {
        const tokens = tokenizeForRedundancy(query);
        return {
            family,
            exact: tokens.length > 0 ? `query:${tokens.join(' ')}` : undefined,
            tokens,
        };
    }
    const serialized = summarizeForDisplay(params, 240).trim();
    if (!serialized) {
        return null;
    }
    const tokens = tokenizeForRedundancy(serialized);
    if (tokens.length === 0) {
        return null;
    }
    return {
        family,
        tokens,
    };
}
function isSemanticallyRedundant(current, candidate) {
    if (!current || !candidate) {
        return false;
    }
    if (current.family !== candidate.family) {
        return false;
    }
    if (current.exact && candidate.exact && current.exact === candidate.exact) {
        return true;
    }
    const currentTokens = current.tokens ?? [];
    const candidateTokens = candidate.tokens ?? [];
    if (currentTokens.length < 3 || candidateTokens.length < 3) {
        return false;
    }
    return computeTokenOverlap(currentTokens, candidateTokens) >= 0.75;
}
export class TrajectoryStateManager {
    groups = new Map();
    rounds = new Map();
    trajectories = new Map();
    roundStates = new Map();
    ensureTrajectory(params) {
        const existing = this.trajectories.get(params.sessionId);
        if (existing) {
            return existing;
        }
        const groupKey = params.explorationGroupKey?.trim() ||
            params.sessionKey?.trim() ||
            `session:${params.sessionId}`;
        const roundIndex = normalizeRoundIndex(params.roundIndex);
        const groupRoundKey = mapRoundKey(groupKey, roundIndex);
        const now = Date.now();
        const group = this.groups.get(groupKey) ??
            {
                groupKey,
                originSessionKey: params.sessionKey,
                query: params.query,
                status: 'active',
                currentRoundIndex: roundIndex,
                roundIds: [groupRoundKey],
                createdAt: now,
                updatedAt: now,
                policy: defaultPolicy(),
            };
        group.originSessionKey ??= params.sessionKey;
        group.query ??= params.query;
        group.currentRoundIndex = Math.max(group.currentRoundIndex, roundIndex);
        group.updatedAt = now;
        if (!group.roundIds.includes(groupRoundKey)) {
            group.roundIds.push(groupRoundKey);
        }
        this.groups.set(groupKey, group);
        const round = this.rounds.get(groupRoundKey) ??
            {
                groupKey,
                roundIndex,
                status: 'active',
                trajectoryIds: [],
                startedAt: now,
                updatedAt: now,
            };
        round.status = 'active';
        round.updatedAt = now;
        this.rounds.set(groupRoundKey, round);
        const trajectory = {
            trajectoryId: randomUUID(),
            sessionId: params.sessionId,
            sessionKey: params.sessionKey,
            explorationGroupKey: groupKey,
            roundIndex,
            agentId: params.agentId,
            status: 'active',
            startTime: now,
            toolCalls: [],
            factsAndEvidence: [],
            sourceInventory: [],
            analysisAndConclusions: [],
            uncertaintiesAndGaps: [],
            failedAttempts: [],
            uncompletedProposals: [],
            discardedPossibilities: [],
            recommendedNextBranches: [],
            reflections: [],
            metadata: {
                totalToolCalls: 0,
                successfulToolCalls: 0,
                failedToolCalls: 0,
                lastUpdated: now,
            },
        };
        round.trajectoryIds.push(trajectory.trajectoryId);
        this.trajectories.set(params.sessionId, trajectory);
        return trajectory;
    }
    restoreGroup(group) {
        this.groups.set(group.groupKey, group);
        return group;
    }
    restoreRound(round) {
        this.rounds.set(mapRoundKey(round.groupKey, round.roundIndex), round);
        return round;
    }
    restoreTrajectory(trajectory) {
        this.groups.set(trajectory.explorationGroupKey, this.groups.get(trajectory.explorationGroupKey) ?? {
            groupKey: trajectory.explorationGroupKey,
            originSessionKey: trajectory.sessionKey,
            status: 'active',
            currentRoundIndex: trajectory.roundIndex,
            roundIds: [mapRoundKey(trajectory.explorationGroupKey, trajectory.roundIndex)],
            createdAt: trajectory.startTime,
            updatedAt: trajectory.metadata.lastUpdated,
            policy: defaultPolicy(),
        });
        this.rounds.set(mapRoundKey(trajectory.explorationGroupKey, trajectory.roundIndex), this.rounds.get(mapRoundKey(trajectory.explorationGroupKey, trajectory.roundIndex)) ?? {
            groupKey: trajectory.explorationGroupKey,
            roundIndex: trajectory.roundIndex,
            status: trajectory.status === 'active' ? 'active' : 'completed',
            trajectoryIds: [trajectory.trajectoryId],
            startedAt: trajectory.startTime,
            updatedAt: trajectory.metadata.lastUpdated,
            completedAt: trajectory.endTime,
        });
        this.trajectories.set(trajectory.sessionId, trajectory);
        return trajectory;
    }
    restoreRoundState(state) {
        this.roundStates.set(mapRoundKey(state.groupKey, state.roundIndex), state);
        return state;
    }
    getTrajectory(sessionId) {
        return this.trajectories.get(sessionId);
    }
    getRound(groupKey, roundIndex) {
        return this.rounds.get(mapRoundKey(groupKey, roundIndex));
    }
    getGroup(groupKey) {
        return this.groups.get(groupKey);
    }
    getRoundState(groupKey, roundIndex) {
        return this.roundStates.get(mapRoundKey(groupKey, roundIndex));
    }
    recordToolCall(sessionId, payload) {
        const trajectory = this.trajectories.get(sessionId);
        if (!trajectory) {
            return;
        }
        const now = Date.now();
        if (payload.runId) {
            trajectory.runId = payload.runId;
        }
        const toolCall = {
            id: randomUUID(),
            toolName: payload.toolName,
            params: sanitizeForStorage(payload.params),
            result: payload.result !== undefined ? sanitizeForStorage(payload.result) : undefined,
            error: payload.error,
            durationMs: payload.durationMs,
            timestamp: now,
        };
        trajectory.toolCalls.push(toolCall);
        trajectory.metadata.totalToolCalls += 1;
        trajectory.metadata.lastUpdated = now;
        if (payload.error) {
            trajectory.metadata.failedToolCalls += 1;
            trajectory.failedAttempts.push({
                id: randomUUID(),
                content: truncateText(`${payload.toolName}: ${payload.error}`, 400),
                timestamp: now,
            });
            trajectory.uncertaintiesAndGaps.push(createGapFromError(payload.toolName, payload.error));
            return;
        }
        trajectory.metadata.successfulToolCalls += 1;
        const source = createSourceReference(payload.toolName, payload.params, payload.result);
        if (source) {
            trajectory.sourceInventory.push(source);
        }
        const fact = createFactFromToolCall(payload.toolName, payload.result, source?.id);
        if (fact) {
            trajectory.factsAndEvidence.push(fact);
        }
    }
    recordReflection(sessionId, input) {
        const trajectory = this.trajectories.get(sessionId);
        if (!trajectory) {
            return null;
        }
        const reflection = {
            id: randomUUID(),
            timestamp: Date.now(),
            summary: truncateText(input.summary, 1200),
            currentAnswer: input.currentAnswer ? truncateText(input.currentAnswer, 1200) : undefined,
            evidenceGathered: (input.evidenceGathered ?? []).map((item) => truncateText(item, 400)),
            analysisConclusions: (input.analysisConclusions ?? []).map((item) => truncateText(item, 400)),
            failuresEncountered: (input.failuresEncountered ?? []).map((item) => truncateText(item, 400)),
            remainingUncertainties: (input.remainingUncertainties ?? []).map((item) => truncateText(item, 400)),
            proposedNextSteps: (input.proposedNextSteps ?? []).map((item) => truncateText(item, 400)),
            sourceNotes: input.sourceNotes,
            failedAttempts: input.failedAttempts,
            uncompletedProposals: input.uncompletedProposals,
            discardedPossibilities: input.discardedPossibilities,
        };
        trajectory.reflections.push(reflection);
        trajectory.currentAnswer = reflection.currentAnswer ?? trajectory.currentAnswer;
        for (const item of reflection.evidenceGathered) {
            trajectory.factsAndEvidence.push({
                id: randomUUID(),
                statement: item,
                confidence: 'medium',
                sourceIds: [],
                toolName: 'reflect_round',
                timestamp: reflection.timestamp,
            });
        }
        for (const item of reflection.analysisConclusions ?? []) {
            trajectory.analysisAndConclusions.push({
                id: randomUUID(),
                conclusion: item,
                supportingFactIds: [],
                isInference: true,
                timestamp: reflection.timestamp,
            });
        }
        trajectory.failedAttempts.push(...createAuditItems(reflection.failedAttempts));
        trajectory.uncompletedProposals.push(...createAuditItems(reflection.uncompletedProposals));
        trajectory.discardedPossibilities.push(...createAuditItems(reflection.discardedPossibilities));
        trajectory.uncertaintiesAndGaps.push(...(reflection.remainingUncertainties ?? []).map((question) => ({
            id: randomUUID(),
            question,
            priority: 'medium',
            timestamp: reflection.timestamp,
        })));
        trajectory.recommendedNextBranches.push(...(reflection.proposedNextSteps ?? []).map((description, index) => ({
            id: randomUUID(),
            description,
            priority: Math.max(1, 10 - index),
            rationale: 'manual reflection',
            timestamp: reflection.timestamp,
        })));
        for (const note of reflection.sourceNotes ?? []) {
            const locator = note.locator.trim();
            if (!locator) {
                continue;
            }
            trajectory.sourceInventory.push({
                id: randomUUID(),
                kind: note.kind ?? 'note',
                locator: truncateText(locator, 400),
                title: note.title ? truncateText(note.title, 200) : undefined,
                verificationStatus: note.verificationStatus ?? 'partial',
                notes: note.notes ? truncateText(note.notes, 300) : undefined,
                toolName: 'reflect_round',
                timestamp: reflection.timestamp,
            });
        }
        trajectory.metadata.lastUpdated = reflection.timestamp;
        return reflection;
    }
    finalizeTrajectory(sessionId, status = 'completed') {
        const trajectory = this.trajectories.get(sessionId);
        if (!trajectory) {
            return undefined;
        }
        trajectory.status = status;
        trajectory.endTime = Date.now();
        trajectory.metadata.lastUpdated = trajectory.endTime;
        return trajectory;
    }
    compressRound(params) {
        const now = Date.now();
        const previous = params.previousState ?? undefined;
        const factsAndEvidenceCollected = dedupeBy([
            ...(previous?.factsAndEvidenceCollected ?? []),
            ...params.trajectories.flatMap((item) => item.factsAndEvidence),
        ], (item) => item.statement.toLowerCase());
        const analysisAndConclusions = dedupeBy([
            ...(previous?.analysisAndConclusions ?? []),
            ...params.trajectories.flatMap((item) => item.analysisAndConclusions),
        ], (item) => item.conclusion.toLowerCase());
        const sourceInventoryAndVerificationStatus = dedupeBy([
            ...(previous?.sourceInventoryAndVerificationStatus ?? []),
            ...params.trajectories.flatMap((item) => item.sourceInventory),
        ], (item) => `${item.kind}:${item.locator}`);
        const uncertaintiesLimitationsGaps = dedupeBy([
            ...(previous?.uncertaintiesLimitationsGaps ?? []),
            ...params.trajectories.flatMap((item) => item.uncertaintiesAndGaps),
        ], (item) => item.question.toLowerCase());
        const failedAttempts = dedupeBy([
            ...(previous?.failedAttempts ?? []),
            ...params.trajectories.flatMap((item) => item.failedAttempts),
        ], (item) => item.content.toLowerCase());
        const uncompletedProposals = dedupeBy([
            ...(previous?.uncompletedProposals ?? []),
            ...params.trajectories.flatMap((item) => item.uncompletedProposals),
        ], (item) => item.content.toLowerCase());
        const discardedPossibilities = dedupeBy([
            ...(previous?.discardedPossibilities ?? []),
            ...params.trajectories.flatMap((item) => item.discardedPossibilities),
        ], (item) => item.content.toLowerCase());
        const recommendedNextBranches = dedupeBy([
            ...(previous?.recommendedNextBranches ?? []),
            ...params.trajectories.flatMap((item) => item.recommendedNextBranches),
        ], (item) => item.description.toLowerCase()).sort((a, b) => b.priority - a.priority);
        const currentAnswer = params.trajectories
            .map((item) => item.currentAnswer?.trim())
            .filter((item) => Boolean(item))
            .at(-1) ??
            previous?.currentAnswer ??
            '暂无经过验证的最终答案';
        const state = {
            id: randomUUID(),
            groupKey: params.groupKey,
            roundIndex: params.roundIndex,
            currentAnswer,
            factsAndEvidenceCollected,
            analysisAndConclusions,
            sourceInventoryAndVerificationStatus,
            uncertaintiesLimitationsGaps,
            failedAttempts,
            uncompletedProposals,
            discardedPossibilities,
            recommendedNextBranches,
            compressionMetadata: {
                strategy: params.compressionStrategy ?? 'rules',
                ...(params.preferredSummarizerModel
                    ? { preferredSummarizerModel: params.preferredSummarizerModel }
                    : {}),
            },
            freeUseWarnings: [
                '历史 state 是压缩后的工作记忆，不是真理本身。',
                '如果新的证据与旧 state 冲突，应优先验证冲突而不是机械继承旧结论。',
                '允许主动开辟新的搜索分支，不必局限于既有候选方案。',
            ],
            createdAt: now,
        };
        this.roundStates.set(mapRoundKey(params.groupKey, params.roundIndex), state);
        const round = this.rounds.get(mapRoundKey(params.groupKey, params.roundIndex));
        if (round) {
            round.roundStateId = state.id;
            round.updatedAt = now;
            if (params.trajectories.every((trajectory) => trajectory.status !== 'active')) {
                round.status = 'completed';
                round.completedAt = now;
            }
        }
        const group = this.groups.get(params.groupKey);
        if (group) {
            group.updatedAt = now;
            group.currentRoundIndex = Math.max(group.currentRoundIndex, params.roundIndex);
            if (currentAnswer && currentAnswer !== '暂无经过验证的最终答案') {
                group.finalAnswer = currentAnswer;
            }
        }
        return state;
    }
    detectRedundantToolCall(params) {
        const currentSignature = JSON.stringify({
            toolName: params.toolName,
            params: sanitizeForStorage(params.sanitizedParams),
        });
        const currentSemanticKey = buildSemanticKey(params.toolName, params.sanitizedParams);
        for (const candidate of params.siblingTrajectories ?? []) {
            for (const call of candidate.toolCalls) {
                const signature = JSON.stringify({
                    toolName: call.toolName,
                    params: sanitizeForStorage(call.params),
                });
                if (signature === currentSignature) {
                    return {
                        toolName: call.toolName,
                        params: call.params,
                        timestamp: call.timestamp,
                        source: 'current-round',
                        note: `当前 round 中已有 sibling trajectory 执行过同样的 ${call.toolName} 调用。`,
                    };
                }
                if (isSemanticallyRedundant(currentSemanticKey, buildSemanticKey(call.toolName, call.params))) {
                    return {
                        toolName: call.toolName,
                        params: call.params,
                        timestamp: call.timestamp,
                        source: 'current-round',
                        note: `当前 round 中已有 sibling trajectory 执行过语义上高度相近的 ${call.toolName} 调用，建议先复用已有结果。`,
                    };
                }
            }
        }
        const previousNotes = [
            ...(params.previousState?.failedAttempts ?? []),
            ...(params.previousState?.uncompletedProposals ?? []),
            ...(params.previousState?.discardedPossibilities ?? []),
            ...(params.previousState?.recommendedNextBranches ?? []).map((item) => ({
                id: item.id,
                content: item.description,
                timestamp: item.timestamp,
            })),
            ...(params.previousState?.sourceInventoryAndVerificationStatus ?? []).map((item) => ({
                id: item.id,
                content: item.locator,
                timestamp: item.timestamp,
            })),
            ...(params.previousState?.uncertaintiesLimitationsGaps ?? []).map((item) => ({
                id: item.id,
                content: item.question,
                timestamp: item.timestamp,
            })),
        ];
        const serialized = JSON.stringify(sanitizeForStorage(params.sanitizedParams));
        const serializedTokens = tokenizeForRedundancy(serialized);
        for (const note of previousNotes) {
            const noteTokens = tokenizeForRedundancy(note.content);
            if (note.content.includes(params.toolName) ||
                note.content.includes(serialized) ||
                (serializedTokens.length >= 3 && computeTokenOverlap(serializedTokens, noteTokens) >= 0.75)) {
                return {
                    toolName: params.toolName,
                    params: params.sanitizedParams,
                    timestamp: note.timestamp,
                    source: 'previous-round',
                    note: '上一轮压缩 state 已记录相似探索，建议先复用已知结论再决定是否重试。',
                };
            }
        }
        const currentLocator = typeof params.sanitizedParams.url === 'string'
            ? normalizeUrlForRedundancy(params.sanitizedParams.url)
            : typeof params.sanitizedParams.path === 'string'
                ? normalizePathForRedundancy(params.sanitizedParams.path)
                : null;
        for (const source of params.previousState?.sourceInventoryAndVerificationStatus ?? []) {
            const candidateLocator = source.kind === 'url'
                ? normalizeUrlForRedundancy(source.locator)
                : source.kind === 'file'
                    ? normalizePathForRedundancy(source.locator)
                    : null;
            if (currentLocator && candidateLocator && currentLocator === candidateLocator) {
                return {
                    toolName: params.toolName,
                    params: params.sanitizedParams,
                    timestamp: source.timestamp,
                    source: 'previous-round',
                    note: '上一轮压缩 state 已覆盖相同来源对象，建议先检查已有 source inventory。',
                };
            }
        }
        return null;
    }
    formatContinuationPrompt(state) {
        const lines = [];
        lines.push('## Re-TRAC Continuation State');
        lines.push(`当前继承的是 group=${state.groupKey} 的第 ${state.roundIndex} 轮压缩状态。`);
        lines.push('');
        lines.push('### CurrentAnswer');
        lines.push(state.currentAnswer || '暂无');
        if (state.factsAndEvidenceCollected.length > 0) {
            lines.push('');
            lines.push('### FactsAndEvidenceCollected');
            for (const fact of state.factsAndEvidenceCollected.slice(0, 8)) {
                lines.push(`- ${fact.statement}`);
            }
        }
        if (state.analysisAndConclusions.length > 0) {
            lines.push('');
            lines.push('### AnalysisAndConclusions');
            for (const item of state.analysisAndConclusions.slice(0, 6)) {
                lines.push(`- ${item.conclusion}`);
            }
        }
        if (state.sourceInventoryAndVerificationStatus.length > 0) {
            lines.push('');
            lines.push('### SourceInventoryAndVerificationStatus');
            for (const source of state.sourceInventoryAndVerificationStatus.slice(0, 8)) {
                lines.push(`- [${source.verificationStatus}] ${source.locator}`);
            }
        }
        if (state.uncertaintiesLimitationsGaps.length > 0) {
            lines.push('');
            lines.push('### UncertaintiesLimitationsGaps');
            for (const gap of state.uncertaintiesLimitationsGaps.slice(0, 6)) {
                lines.push(`- ${gap.question}`);
            }
        }
        if (state.failedAttempts.length > 0) {
            lines.push('');
            lines.push('### FailedAttempts');
            for (const item of state.failedAttempts.slice(0, 5)) {
                lines.push(`- ${item.content}`);
            }
        }
        if (state.uncompletedProposals.length > 0) {
            lines.push('');
            lines.push('### UncompletedProposals');
            for (const item of state.uncompletedProposals.slice(0, 5)) {
                lines.push(`- ${item.content}`);
            }
        }
        if (state.discardedPossibilities.length > 0) {
            lines.push('');
            lines.push('### DiscardedPossibilities');
            for (const item of state.discardedPossibilities.slice(0, 5)) {
                lines.push(`- ${item.content}`);
            }
        }
        if (state.recommendedNextBranches.length > 0) {
            lines.push('');
            lines.push('### RecommendedNextBranches');
            for (const branch of state.recommendedNextBranches.slice(0, 6)) {
                lines.push(`- ${branch.description}`);
            }
        }
        lines.push('');
        lines.push('### FreeUseContinuationPrompt');
        for (const warning of state.freeUseWarnings) {
            lines.push(`- ${warning}`);
        }
        lines.push('请把这些信息当作上一轮压缩出来的工作记忆：优先复用高价值事实，避免重复踩坑，但也允许主动打开新的搜索方向并修正旧状态。');
        return lines.join('\n');
    }
    clearState(sessionId) {
        this.trajectories.delete(sessionId);
    }
    getActiveSessionIds() {
        return Array.from(this.trajectories.keys());
    }
}
export const trajectoryStateManager = new TrajectoryStateManager();
//# sourceMappingURL=trajectory-state-manager.js.map