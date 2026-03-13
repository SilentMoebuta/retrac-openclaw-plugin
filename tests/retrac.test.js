import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import retracPlugin, {
  FileTrajectoryStorage,
  trajectoryStateManager,
} from '../dist/index.js';
import { registerHooks } from '../dist/hooks.js';
import { sanitizeForStorage, safeJsonStringify } from '../dist/sanitize.js';
import { resolvePreferredSummarizerModel } from '../dist/summarizer-model.js';
import { createReflectTool } from '../dist/tools/reflect-tool.js';
import { createGetStateTool } from '../dist/tools/get-state-tool.js';
import { maybeRunRoundSummarizer } from '../dist/llm-summarizer.js';

function createLogger() {
  return {
    info() {},
    warn() {},
    error() {},
    debug() {},
  };
}

function clearAllStates() {
  for (const sessionId of trajectoryStateManager.getActiveSessionIds()) {
    trajectoryStateManager.clearState(sessionId);
  }
}

function createPluginApi(pluginConfig = {}) {
  const hooks = new Map();
  const tools = [];
  return {
    api: {
      pluginConfig,
      logger: createLogger(),
      on(name, handler) {
        hooks.set(name, handler);
      },
      registerTool(factory) {
        tools.push(factory);
      },
    },
    hooks,
    tools,
  };
}

function createHookHarness(storagePath, config = {}) {
  const hooks = new Map();
  const services = {
    storage: new FileTrajectoryStorage(storagePath),
    logger: createLogger(),
  };
  registerHooks(
    {
      on(name, handler) {
        hooks.set(name, handler);
      },
    },
    {
      storagePath,
      enableRedundancyCheck: true,
      maxStoredTrajectories: 5,
      ...config,
    },
    services
  );
  return { hooks, services };
}

test('插件配置会注册工具，并按 group/round/trajectory/state 四层落盘', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-layout-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { api, hooks, tools } = createPluginApi({
    storagePath,
    enableRedundancyCheck: false,
    maxStoredTrajectories: 2,
  });
  retracPlugin(api);
  assert.equal(tools.length, 6);
  const toolNames = tools.map((factory) =>
    factory({
      sessionId: 'inspect-session',
      sessionKey: 'inspect-key',
      explorationGroupKey: 'inspect-group',
      roundIndex: 0,
      agentId: 'main',
    }).name
  );
  assert.deepEqual(toolNames, [
    'reflect_round',
    'plan_next_round',
    'get_retrac_state',
    'reflect',
    'plan',
    'get_trajectory_state',
  ]);
  assert.equal(hooks.has('before_tool_call'), false);

  const harness = createHookHarness(storagePath, { enableRedundancyCheck: false });
  await harness.hooks.get('session_start')(
    {},
    {
      sessionId: 'session-a',
      sessionKey: 'task-a',
      explorationGroupKey: 'group-a',
      roundIndex: 0,
      agentId: 'main',
    }
  );
  await harness.hooks.get('after_tool_call')(
    {
      toolName: 'web_fetch',
      params: { url: 'https://example.com/report' },
      result: 'important evidence from report',
      durationMs: 12,
    },
    {
      sessionId: 'session-a',
      sessionKey: 'task-a',
      explorationGroupKey: 'group-a',
      roundIndex: 0,
      agentId: 'main',
    }
  );
  await harness.hooks.get('agent_end')(
    {},
    {
      sessionId: 'session-a',
      sessionKey: 'task-a',
      explorationGroupKey: 'group-a',
      roundIndex: 0,
      agentId: 'main',
    }
  );

  assert.equal(existsSync(join(storagePath, 'groups', 'group-a.json')), true);
  assert.equal(existsSync(join(storagePath, 'rounds', 'group-a', '0.json')), true);
  assert.equal(existsSync(join(storagePath, 'states', 'group-a', '0.json')), true);

  const trajectoryFiles = await readdir(join(storagePath, 'trajectories'));
  assert.equal(trajectoryFiles.length, 1);
  const trajectory = JSON.parse(
    await readFile(join(storagePath, 'trajectories', trajectoryFiles[0]), 'utf-8')
  );
  assert.equal(trajectory.explorationGroupKey, 'group-a');
  assert.equal(trajectory.roundIndex, 0);
});

test('多个 sibling trajectory 会被归并到同一 round compression', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-round-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { hooks } = createHookHarness(storagePath);
  for (const [sessionId, result] of [
    ['child-1', 'branch one found source alpha'],
    ['child-2', 'branch two found source beta'],
  ]) {
    await hooks.get('session_start')(
      {},
      {
        sessionId,
        sessionKey: `${sessionId}-key`,
        explorationGroupKey: 'research-group',
        roundIndex: 0,
        agentId: 'main',
      }
    );
    await hooks.get('after_tool_call')(
      {
        toolName: 'search_workspace',
        params: { query: result },
        result,
        durationMs: 5,
      },
      {
        sessionId,
        sessionKey: `${sessionId}-key`,
        explorationGroupKey: 'research-group',
        roundIndex: 0,
        agentId: 'main',
      }
    );
    await hooks.get('agent_end')(
      {},
      {
        sessionId,
        sessionKey: `${sessionId}-key`,
        explorationGroupKey: 'research-group',
        roundIndex: 0,
        agentId: 'main',
      }
    );
  }

  const roundState = JSON.parse(
    await readFile(join(storagePath, 'states', 'research-group', '0.json'), 'utf-8')
  );
  const statements = roundState.factsAndEvidenceCollected.map((item) => item.statement).join('\n');
  assert.match(statements, /alpha/);
  assert.match(statements, /beta/);
});

test('continuation prompt 只继承上一轮压缩 state，不读取同轮实时轨迹', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-continuation-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { hooks } = createHookHarness(storagePath);
  await hooks.get('after_tool_call')(
    {
      toolName: 'open_file',
      params: { path: '/tmp/round0.txt' },
      result: 'round zero evidence',
      durationMs: 3,
    },
    {
      sessionId: 'r0',
      sessionKey: 'r0-key',
      explorationGroupKey: 'paper-group',
      roundIndex: 0,
      agentId: 'main',
    }
  );
  await hooks.get('agent_end')(
    {},
    {
      sessionId: 'r0',
      sessionKey: 'r0-key',
      explorationGroupKey: 'paper-group',
      roundIndex: 0,
      agentId: 'main',
    }
  );

  await hooks.get('after_tool_call')(
    {
      toolName: 'open_file',
      params: { path: '/tmp/round1.txt' },
      result: 'round one live evidence',
      durationMs: 3,
    },
    {
      sessionId: 'r1a',
      sessionKey: 'r1a-key',
      explorationGroupKey: 'paper-group',
      roundIndex: 1,
      agentId: 'main',
    }
  );

  const promptResult = await hooks.get('before_prompt_build')(
    { prompt: 'continue research' },
    {
      sessionId: 'r1b',
      sessionKey: 'r1b-key',
      explorationGroupKey: 'paper-group',
      roundIndex: 1,
      agentId: 'main',
    }
  );

  assert.ok(promptResult);
  assert.match(promptResult.prependContext, /round zero evidence/);
  assert.doesNotMatch(promptResult.prependContext, /round one live evidence/);
});

test('reflect 工具会记录 failed attempts / uncompleted proposals / discarded possibilities', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-reflect-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const services = {
    storage: new FileTrajectoryStorage(storagePath),
    logger: createLogger(),
    hostConfig: {
      agents: {
        defaults: {
          model: 'openai/gpt-5.1',
        },
      },
    },
    pluginConfig: {
      storagePath,
      enableRedundancyCheck: true,
      maxStoredTrajectories: 100,
      summarizerModelSource: 'openclaw_default',
    },
  };
  const tool = createReflectTool(
    {
      sessionId: 'reflect-session',
      sessionKey: 'reflect-key',
      explorationGroupKey: 'reflect-group',
      roundIndex: 2,
      agentId: 'main',
    },
    services
  );

  const result = await tool.execute('call-1', {
    summary: 'current branch stalled on auth detail',
    current_answer: 'tentative answer',
    evidence_gathered: ['found relevant auth middleware'],
    analysis_conclusions: ['middleware order likely matters'],
    failures_encountered: ['initial grep path was wrong'],
    remaining_uncertainties: ['need verify exact gateway route'],
    proposed_next_steps: ['inspect gateway server methods'],
    failed_attempts: ['tried deprecated endpoint path'],
    uncompleted_proposals: ['compare child session propagation'],
    discarded_possibilities: ['sharing sessionId across siblings'],
  });

  assert.match(result.content[0].text, /reflect-group/);

  const getStateTool = createGetStateTool(
    {
      sessionId: 'reflect-session',
      sessionKey: 'reflect-key',
      explorationGroupKey: 'reflect-group',
      roundIndex: 2,
      agentId: 'main',
    },
    services
  );
  const state = await getStateTool.execute('call-2', {
    view: 'trajectory',
    detail_level: 'full',
  });

  assert.match(state.content[0].text, /deprecated endpoint path/);
  assert.match(state.content[0].text, /sharing sessionId across siblings/);

  const roundState = await services.storage.loadRoundState('reflect-group', 2);
  assert.equal(roundState?.compressionMetadata?.strategy, 'rules');
  assert.equal(roundState?.compressionMetadata?.preferredSummarizerModel?.provider, 'openai');
  assert.equal(roundState?.compressionMetadata?.preferredSummarizerModel?.model, 'gpt-5.1');
});

test('summarizer model resolver 会优先沿用 OpenClaw 默认模型', async () => {
  const resolved = await resolvePreferredSummarizerModel({
    config: {
      agents: {
        defaults: {
          model: 'openai/gpt-5.1',
        },
      },
    },
    modelSource: 'openclaw_default',
  });

  assert.equal(resolved?.provider, 'openai');
  assert.equal(resolved?.model, 'gpt-5.1');
  assert.match(resolved?.source ?? '', /openclaw_plugin_sdk|retrac_fallback/);
});

test('hybrid compression 会调用宿主 llm summarizer 并合并结果', async () => {
  const state = {
    id: 'state-1',
    groupKey: 'hybrid-group',
    roundIndex: 1,
    currentAnswer: '暂无经过验证的最终答案',
    factsAndEvidenceCollected: [],
    analysisAndConclusions: [],
    sourceInventoryAndVerificationStatus: [],
    uncertaintiesLimitationsGaps: [],
    failedAttempts: [],
    uncompletedProposals: [],
    discardedPossibilities: [],
    recommendedNextBranches: [],
    freeUseWarnings: [],
    createdAt: Date.now(),
    compressionMetadata: {
      strategy: 'hybrid',
      preferredSummarizerModel: {
        provider: 'openai',
        model: 'gpt-5.1',
        source: 'retrac_fallback',
      },
    },
  };

  const next = await maybeRunRoundSummarizer({
    state,
    trajectories: [],
    agentId: 'main',
    services: {
      storage: new FileTrajectoryStorage(join(tmpdir(), 'unused-storage')),
      logger: createLogger(),
      hostConfig: {},
      pluginConfig: {
        storagePath: '/tmp/retrac',
        enableRedundancyCheck: true,
        maxStoredTrajectories: 100,
        summarizerModelSource: 'openclaw_default',
        compressionStrategy: 'hybrid',
      },
      runtime: {
        llm: {
          async runText() {
            return {
              text: JSON.stringify({
                current_answer: 'refined answer',
                analysis_conclusions: ['synthesized conclusion'],
                remaining_uncertainties: ['verify one edge case'],
                proposed_next_steps: ['check the final route binding'],
                free_use_warnings: ['do not over-trust compressed memory'],
              }),
              provider: 'openai',
              model: 'gpt-5.1',
            };
          },
        },
      },
    },
  });

  assert.equal(next.currentAnswer, 'refined answer');
  assert.equal(next.compressionMetadata?.llmRun?.status, 'applied');
  assert.match(
    next.analysisAndConclusions.map((item) => item.conclusion).join('\n'),
    /synthesized conclusion/
  );
  assert.match(
    next.recommendedNextBranches.map((item) => item.description).join('\n'),
    /final route binding/
  );
});

test('新旧工具名会返回同一套核心能力', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-tool-alias-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { tools } = createPluginApi({ storagePath });
  retracPlugin({
    pluginConfig: { storagePath },
    logger: createLogger(),
    on() {},
    registerTool(factory) {
      tools.push(factory);
    },
  });

  const ctx = {
    sessionId: 'alias-session',
    sessionKey: 'alias-key',
    explorationGroupKey: 'alias-group',
    roundIndex: 1,
    agentId: 'main',
  };
  const names = tools.map((factory) => factory(ctx).name);
  assert.ok(names.includes('reflect_round'));
  assert.ok(names.includes('plan_next_round'));
  assert.ok(names.includes('get_retrac_state'));
  assert.ok(names.includes('reflect'));
  assert.ok(names.includes('plan'));
  assert.ok(names.includes('get_trajectory_state'));
});

test('cleanup 会按 group 保留最新 trajectory，session_end 会释放内存状态', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-cleanup-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { hooks } = createHookHarness(storagePath, { maxStoredTrajectories: 2 });
  for (const sessionId of ['cleanup-1', 'cleanup-2', 'cleanup-3']) {
    await hooks.get('after_tool_call')(
      {
        toolName: 'search_workspace',
        params: { query: sessionId },
        result: `evidence ${sessionId}`,
        durationMs: 2,
      },
      {
        sessionId,
        sessionKey: `${sessionId}-key`,
        explorationGroupKey: 'cleanup-group',
        roundIndex: 0,
        agentId: 'main',
      }
    );
    await hooks.get('agent_end')(
      {},
      {
        sessionId,
        sessionKey: `${sessionId}-key`,
        explorationGroupKey: 'cleanup-group',
        roundIndex: 0,
        agentId: 'main',
      }
    );
  }

  const files = await readdir(join(storagePath, 'trajectories'));
  assert.equal(files.length, 2);

  await hooks.get('session_start')(
    {},
    {
      sessionId: 'cleanup-memory',
      sessionKey: 'cleanup-memory-key',
      explorationGroupKey: 'cleanup-group',
      roundIndex: 1,
      agentId: 'main',
    }
  );
  assert.ok(trajectoryStateManager.getTrajectory('cleanup-memory'));
  await hooks.get('session_end')(
    {},
    {
      sessionId: 'cleanup-memory',
      sessionKey: 'cleanup-memory-key',
      explorationGroupKey: 'cleanup-group',
      roundIndex: 1,
      agentId: 'main',
    }
  );
  assert.equal(trajectoryStateManager.getTrajectory('cleanup-memory'), undefined);
});

test('before_tool_call 会识别 sibling trajectory 中语义相近的搜索调用', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-redundancy-search-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { hooks } = createHookHarness(storagePath, { enableRedundancyCheck: true });
  await hooks.get('after_tool_call')(
    {
      toolName: 'search_workspace',
      params: { query: 'openclaw plugin runtime llm summarizer' },
      result: 'found runtime llm implementation',
      durationMs: 4,
    },
    {
      sessionId: 'sibling-a',
      sessionKey: 'sibling-a-key',
      explorationGroupKey: 'redundancy-group',
      roundIndex: 0,
      agentId: 'main',
    }
  );

  const hint = await hooks.get('before_tool_call')(
    {
      toolName: 'search_workspace',
      params: { query: 'plugin runtime llm summarizer openclaw' },
    },
    {
      sessionId: 'sibling-b',
      sessionKey: 'sibling-b-key',
      explorationGroupKey: 'redundancy-group',
      roundIndex: 0,
      agentId: 'main',
      toolName: 'search_workspace',
    }
  );

  assert.match(hint?.params?._retracRedundancyHint ?? '', /语义上高度相近/);
});

test('before_tool_call 会识别上一轮已覆盖的相同来源对象', { concurrency: false }, async (t) => {
  clearAllStates();
  const storagePath = await mkdtemp(join(tmpdir(), 'retrac-redundancy-source-'));
  t.after(async () => {
    clearAllStates();
    await rm(storagePath, { recursive: true, force: true });
  });

  const { hooks } = createHookHarness(storagePath, { enableRedundancyCheck: true });
  await hooks.get('after_tool_call')(
    {
      toolName: 'web_fetch',
      params: { url: 'https://example.com/docs?id=1&utm_source=test' },
      result: 'round zero source',
      durationMs: 4,
    },
    {
      sessionId: 'round0-a',
      sessionKey: 'round0-a-key',
      explorationGroupKey: 'source-group',
      roundIndex: 0,
      agentId: 'main',
    }
  );
  await hooks.get('agent_end')(
    {},
    {
      sessionId: 'round0-a',
      sessionKey: 'round0-a-key',
      explorationGroupKey: 'source-group',
      roundIndex: 0,
      agentId: 'main',
    }
  );

  const hint = await hooks.get('before_tool_call')(
    {
      toolName: 'web_fetch',
      params: { url: 'https://example.com/docs?utm_medium=email&id=1#section' },
    },
    {
      sessionId: 'round1-a',
      sessionKey: 'round1-a-key',
      explorationGroupKey: 'source-group',
      roundIndex: 1,
      agentId: 'main',
      toolName: 'web_fetch',
    }
  );

  assert.match(hint?.params?._retracRedundancyHint ?? '', /source inventory/);
});

test('sanitize helpers 仍会安全处理敏感字段与复杂对象', { concurrency: false }, () => {
  const circular = {};
  circular.self = circular;
  const sanitized = sanitizeForStorage({
    token: 'secret-token',
    nested: { password: '123456' },
    circular,
  });
  assert.equal(sanitized.token, '[Redacted]');
  assert.equal(sanitized.nested.password, '[Redacted]');
  assert.equal(sanitized.circular.self, '[Circular]');

  const json = safeJsonStringify({ apiKey: 'value', ok: true });
  assert.match(json, /Redacted/);
});
