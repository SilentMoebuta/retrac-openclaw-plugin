const DEFAULT_PROVIDER = 'anthropic';
const DEFAULT_MODEL = 'claude-opus-4-6';
function asConfig(input) {
    if (!input || typeof input !== 'object') {
        return null;
    }
    return input;
}
function normalizePrimarySelection(value) {
    if (typeof value === 'string' && value.trim()) {
        return value.trim();
    }
    if (!value || typeof value !== 'object') {
        return undefined;
    }
    const primary = value.primary;
    return typeof primary === 'string' && primary.trim() ? primary.trim() : undefined;
}
function resolveAgentOverride(cfg, agentId) {
    if (!agentId) {
        return undefined;
    }
    const agent = cfg.agents?.list?.find((item) => item?.id === agentId);
    return normalizePrimarySelection(agent?.model);
}
function resolveAliasTarget(cfg, raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
        return undefined;
    }
    const lower = trimmed.toLowerCase();
    for (const [ref, entry] of Object.entries(cfg.agents?.defaults?.models ?? {})) {
        const alias = String(entry?.alias ?? '').trim().toLowerCase();
        if (alias && alias === lower) {
            return ref;
        }
    }
    return undefined;
}
function parseModelRef(cfg, raw) {
    const aliased = resolveAliasTarget(cfg, raw) ?? raw.trim();
    const slashIndex = aliased.indexOf('/');
    if (slashIndex === -1) {
        return {
            provider: DEFAULT_PROVIDER,
            model: aliased,
            source: 'retrac_fallback',
        };
    }
    return {
        provider: aliased.slice(0, slashIndex).trim() || DEFAULT_PROVIDER,
        model: aliased.slice(slashIndex + 1).trim() || DEFAULT_MODEL,
        source: 'retrac_fallback',
    };
}
function resolveFallbackModel(cfg, agentId) {
    const selected = resolveAgentOverride(cfg, agentId) ??
        normalizePrimarySelection(cfg.agents?.defaults?.model) ??
        `${DEFAULT_PROVIDER}/${DEFAULT_MODEL}`;
    return parseModelRef(cfg, selected);
}
async function resolveViaPluginSdk(cfg, agentId) {
    try {
        const sdk = (await import('openclaw/plugin-sdk'));
        if (typeof sdk.resolveDefaultModelForAgent !== 'function') {
            return null;
        }
        const resolved = sdk.resolveDefaultModelForAgent({ cfg, agentId });
        return {
            provider: resolved.provider,
            model: resolved.model,
            source: 'openclaw_plugin_sdk',
        };
    }
    catch {
        return null;
    }
}
export async function resolvePreferredSummarizerModel(params) {
    if (params.modelSource === 'disabled') {
        return undefined;
    }
    const cfg = asConfig(params.config);
    if (!cfg) {
        return undefined;
    }
    const resolved = await resolveViaPluginSdk(cfg, params.agentId);
    return resolved ?? resolveFallbackModel(cfg, params.agentId);
}
//# sourceMappingURL=summarizer-model.js.map