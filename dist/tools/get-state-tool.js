import { Type } from '@sinclair/typebox';
import { safeJsonStringify } from '../sanitize.js';
import { ensureTrajectoryContext, loadPreviousRoundState, loadRoundTrajectories } from '../state-access.js';
import { trajectoryStateManager } from '../trajectory-state-manager.js';
export const getStateToolName = 'get_retrac_state';
export const legacyGetStateToolName = 'get_trajectory_state';
export const getStateToolSchema = Type.Object({
    view: Type.Optional(Type.Union([
        Type.Literal('group'),
        Type.Literal('round'),
        Type.Literal('trajectory'),
        Type.Literal('all'),
    ])),
    detail_level: Type.Optional(Type.Union([
        Type.Literal('summary'),
        Type.Literal('detailed'),
        Type.Literal('full'),
    ])),
});
function renderSummary(params) {
    return [
        `group=${params.groupKey}`,
        `round=${params.roundIndex}`,
        `trajectoryCount=${params.trajectoryCount}`,
        `currentAnswer=${params.currentAnswer ?? '暂无'}`,
    ].join('\n');
}
export function createGetStateTool(ctx, services) {
    return createNamedGetStateTool(ctx, services, getStateToolName);
}
export function createLegacyGetStateTool(ctx, services) {
    return createNamedGetStateTool(ctx, services, legacyGetStateToolName);
}
function createNamedGetStateTool(ctx, services, toolName) {
    return {
        name: toolName,
        label: 'Get Re-TRAC state',
        description: '读取当前 exploration group / round / trajectory 的状态视图。',
        parameters: getStateToolSchema,
        async execute(_toolCallId, params) {
            if (!ctx.sessionId) {
                return {
                    content: [{ type: 'text', text: 'Error: No session ID available.' }],
                    details: { error: 'No session ID available.' },
                };
            }
            try {
                const context = await ensureTrajectoryContext({
                    sessionId: ctx.sessionId,
                    sessionKey: ctx.sessionKey,
                    explorationGroupKey: ctx.explorationGroupKey,
                    roundIndex: ctx.roundIndex,
                    agentId: ctx.agentId,
                    storage: services.storage,
                });
                const previousState = await loadPreviousRoundState({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const roundTrajectories = await loadRoundTrajectories({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const group = trajectoryStateManager.getGroup(context.groupKey);
                const round = trajectoryStateManager.getRound(context.groupKey, context.roundIndex);
                const trajectory = trajectoryStateManager.getTrajectory(ctx.sessionId);
                const view = params.view ?? 'all';
                const detailLevel = params.detail_level ?? 'detailed';
                if (detailLevel === 'summary') {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: renderSummary({
                                    groupKey: context.groupKey,
                                    roundIndex: context.roundIndex,
                                    trajectoryCount: roundTrajectories.length,
                                    currentAnswer: previousState?.currentAnswer ?? trajectory.currentAnswer,
                                }),
                            },
                        ],
                        details: {
                            groupKey: context.groupKey,
                            roundIndex: context.roundIndex,
                            view,
                        },
                    };
                }
                const payload = view === 'group'
                    ? { group, previousState }
                    : view === 'round'
                        ? { round, previousState, roundTrajectories }
                        : view === 'trajectory'
                            ? { trajectory }
                            : { group, round, trajectory, previousState, roundTrajectories };
                return {
                    content: [
                        {
                            type: 'text',
                            text: detailLevel === 'full'
                                ? safeJsonStringify(payload)
                                : safeJsonStringify(payload, {
                                    maxDepth: 4,
                                    maxArrayLength: 10,
                                    maxObjectKeys: 25,
                                    maxStringLength: 600,
                                }),
                        },
                    ],
                    details: {
                        groupKey: context.groupKey,
                        roundIndex: context.roundIndex,
                        view,
                        detailLevel,
                    },
                };
            }
            catch (error) {
                services.logger.error(`[Re-TRAC] get-state tool failed: ${String(error)}`);
                return {
                    content: [{ type: 'text', text: `Error retrieving Re-TRAC state: ${String(error)}` }],
                    details: { error: String(error) },
                };
            }
        },
    };
}
//# sourceMappingURL=get-state-tool.js.map