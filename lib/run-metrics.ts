export interface RepeatSpread {
  n: number;
  mean: number | null;
  min: number | null;
  max: number | null;
}

export interface RunMetricSession {
  session_id: string;
  question_id: string;
  vertical: string;
  repeat_index: number;
}

export interface RunMetricMention {
  session_id: string;
  entity_id: string | null;
  position: number;
  framing: string;
}

export interface RunScopeMetrics {
  key: string;
  n_sessions: number;
  brand_seen: RepeatSpread;
  first_pick: RepeatSpread;
}

export interface RunMetrics {
  n_sessions: number;
  overall: RunScopeMetrics;
  questions: Array<RunScopeMetrics & { vertical: string }>;
  verticals: RunScopeMetrics[];
  targeted: {
    overall: RunScopeMetrics;
    questions: Array<RunScopeMetrics & { vertical: string }>;
    verticals: RunScopeMetrics[];
  };
  control: {
    set_name: string | null;
    question_ids: string[];
    available: boolean;
    overall: RunScopeMetrics | null;
    questions: Array<RunScopeMetrics & { vertical: string }>;
    verticals: RunScopeMetrics[];
  };
}

export function summarizeRepeats(values: Array<number | null | undefined>): RepeatSpread {
  const present = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (present.length === 0) return { n: 0, mean: null, min: null, max: null };
  return {
    n: present.length,
    mean: present.reduce((sum, value) => sum + value, 0) / present.length,
    min: Math.min(...present),
    max: Math.max(...present),
  };
}

export function configDifferences(
  baseline: Record<string, unknown>,
  compared: Record<string, unknown>
): Array<{ key: string; baseline: unknown; compared: unknown }> {
  const stable = (value: unknown) => JSON.stringify(sortKeys(value));
  const keys = new Set([...Object.keys(baseline), ...Object.keys(compared)]);
  return [...keys]
    .sort()
    .filter((key) => stable(baseline[key] ?? null) !== stable(compared[key] ?? null))
    .map((key) => ({ key, baseline: baseline[key] ?? null, compared: compared[key] ?? null }));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, sortKeys(child)])
    );
  }
  return value;
}

export function scopeMetrics(key: string, sessions: RunMetricSession[],
  visibility: Map<string, { seen: boolean; first: boolean }>): RunScopeMetrics {
  const byRepeat = new Map<number, RunMetricSession[]>();
  for (const session of sessions) {
    const bucket = byRepeat.get(session.repeat_index) ?? [];
    bucket.push(session);
    byRepeat.set(session.repeat_index, bucket);
  }
  const repeatRates = [...byRepeat.values()].map((repeatSessions) => {
    const seen = repeatSessions.filter((session) => visibility.get(session.session_id)?.seen).length;
    const first = repeatSessions.filter((session) => visibility.get(session.session_id)?.first).length;
    return { seen: seen / repeatSessions.length, first: first / repeatSessions.length };
  });
  return {
    key,
    n_sessions: sessions.length,
    brand_seen: summarizeRepeats(repeatRates.map((rate) => rate.seen)),
    first_pick: summarizeRepeats(repeatRates.map((rate) => rate.first)),
  };
}

function groupedMetrics(sessions: RunMetricSession[], visibility: Map<string, { seen: boolean; first: boolean }>) {
  const byQuestion = new Map<string, RunMetricSession[]>();
  const byVertical = new Map<string, RunMetricSession[]>();
  for (const session of sessions) {
    const questionRows = byQuestion.get(session.question_id) ?? [];
    questionRows.push(session);
    byQuestion.set(session.question_id, questionRows);
    const verticalRows = byVertical.get(session.vertical) ?? [];
    verticalRows.push(session);
    byVertical.set(session.vertical, verticalRows);
  }
  const questions = [...byQuestion.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({
    ...scopeMetrics(key, rows, visibility),
    vertical: rows[0].vertical,
  }));
  const verticals = [...byVertical.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => scopeMetrics(key, rows, visibility));
  return { questions, verticals };
}

export function computeRunMetrics(
  sessions: RunMetricSession[],
  mentions: RunMetricMention[],
  brandEntityId: string | null,
  controlSetName: string | null,
  controlQuestionIds: string[]
): RunMetrics {
  const mentionsBySession = new Map<string, RunMetricMention[]>();
  for (const mention of mentions) {
    const rows = mentionsBySession.get(mention.session_id) ?? [];
    rows.push(mention);
    mentionsBySession.set(mention.session_id, rows);
  }
  const visibility = new Map(sessions.map((session) => {
    const rows = mentionsBySession.get(session.session_id) ?? [];
    return [session.session_id, {
      seen: brandEntityId !== null && rows.some((mention) => mention.entity_id === brandEntityId),
      first: brandEntityId !== null && rows.some((mention) =>
        mention.entity_id === brandEntityId && mention.position === 1 && mention.framing === "recommended"
      ),
    }] as const;
  }));
  const allGroups = groupedMetrics(sessions, visibility);
  const controlSet = new Set(controlQuestionIds);
  const controlSessions = sessions.filter((session) => controlSet.has(session.question_id));
  const targetedSessions = sessions.filter((session) => !controlSet.has(session.question_id));
  const controlAvailable = controlQuestionIds.length > 0 && controlQuestionIds.every((id) =>
    controlSessions.some((session) => session.question_id === id)
  );
  const targetedGroups = groupedMetrics(targetedSessions, visibility);
  const controlGroups = groupedMetrics(controlSessions, visibility);

  return {
    n_sessions: sessions.length,
    overall: scopeMetrics("all", sessions, visibility),
    ...allGroups,
    targeted: {
      overall: scopeMetrics("targeted", targetedSessions, visibility),
      ...targetedGroups,
    },
    control: {
      set_name: controlSetName,
      question_ids: controlQuestionIds,
      available: controlAvailable,
      overall: controlAvailable ? scopeMetrics("control", controlSessions, visibility) : null,
      ...controlGroups,
    },
  };
}

function delta(baseline: RepeatSpread, compared: RepeatSpread): number | null {
  if (baseline.mean === null || compared.mean === null) return null;
  return compared.mean - baseline.mean;
}

export function compareRunMetrics(
  baseline: RunMetrics,
  compared: RunMetrics,
  baselineConfig: Record<string, unknown>,
  comparedConfig: Record<string, unknown>
) {
  const compareScopes = (left: RunScopeMetrics[], right: RunScopeMetrics[]) => {
    const rightByKey = new Map(right.map((scope) => [scope.key, scope]));
    return left.flatMap((scope) => {
      const other = rightByKey.get(scope.key);
      if (!other) return [];
      return [{
        key: scope.key,
        baseline: scope,
        compared: other,
        brand_seen_delta: delta(scope.brand_seen, other.brand_seen),
        first_pick_delta: delta(scope.first_pick, other.first_pick),
      }];
    });
  };
  const sameControlSet = baseline.control.available && compared.control.available &&
    baseline.control.set_name === compared.control.set_name &&
    JSON.stringify([...baseline.control.question_ids].sort()) === JSON.stringify([...compared.control.question_ids].sort());
  const control = sameControlSet && baseline.control.overall && compared.control.overall
    ? {
        available: true,
        question_ids: baseline.control.question_ids,
        baseline: baseline.control.overall,
        compared: compared.control.overall,
        brand_seen_delta: delta(baseline.control.overall.brand_seen, compared.control.overall.brand_seen),
        first_pick_delta: delta(baseline.control.overall.first_pick, compared.control.overall.first_pick),
        questions: compareScopes(baseline.control.questions, compared.control.questions),
        verticals: compareScopes(baseline.control.verticals, compared.control.verticals),
      }
    : {
        available: false,
        question_ids: [],
        baseline: null,
        compared: null,
        brand_seen_delta: null,
        first_pick_delta: null,
        questions: [],
        verticals: [],
      };

  return {
    questions: compareScopes(baseline.targeted.questions, compared.targeted.questions),
    verticals: compareScopes(baseline.targeted.verticals, compared.targeted.verticals),
    control,
    config_differences: configDifferences(baselineConfig, comparedConfig),
  };
}