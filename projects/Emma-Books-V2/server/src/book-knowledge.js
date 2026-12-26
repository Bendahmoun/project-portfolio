const MAX_BOOK_PAGES = 2;
const MAX_BOOK_OCR_LENGTH = 1800;
const MAX_PAGE_EXCERPT_LENGTH = 900;
const MAX_QUERY_TOKENS = 12;
const MAX_BOOK_EXAMPLE_ENTRIES = 4;
const BOOK_QUERY_STOP_WORDS = new Set([
  "according",
  "and",
  "are",
  "about",
  "answer",
  "based",
  "be",
  "book",
  "briefly",
  "by",
  "cite",
  "could",
  "define",
  "did",
  "do",
  "does",
  "explain",
  "for",
  "from",
  "give",
  "has",
  "have",
  "how",
  "into",
  "its",
  "main",
  "mention",
  "mentions",
  "only",
  "page",
  "pages",
  "pdf",
  "please",
  "say",
  "says",
  "short",
  "support",
  "supporting",
  "summarize",
  "tell",
  "than",
  "that",
  "the",
  "their",
  "them",
  "these",
  "they",
  "this",
  "uploaded",
  "using",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "would",
  "اعتمادا",
  "اشرح",
  "اختصر",
  "الكتاب",
  "باختصار",
  "تعريف",
  "عرف",
  "علي",
  "عن",
  "في",
  "لخص",
  "ما",
  "ماذا",
  "هذا",
  "هذه",
]);
const ENGLISH_ENTITY_DESCRIPTORS = new Set([
  "family",
  "families",
  "household",
  "households",
]);
const ENGLISH_HONORIFICS = new Set(["dr", "mr", "mrs", "ms", "prof"]);
const ENGLISH_RELATIONSHIP_EVIDENCE_WORDS = [
  "aunt",
  "brother",
  "child",
  "daughter",
  "family",
  "families",
  "father",
  "home",
  "house",
  "lived",
  "living",
  "mother",
  "nephew",
  "niece",
  "parent",
  "parents",
  "related",
  "relative",
  "sister",
  "son",
  "uncle",
];
const ENGLISH_SHORT_FACT_EVIDENCE = {
  location: [
    "address",
    "avenue",
    "boulevard",
    "drive",
    "home",
    "house",
    "lane",
    "live",
    "lived",
    "lives",
    "living",
    "number",
    "place",
    "reside",
    "resided",
    "residence",
    "road",
    "street",
  ],
};

function normalizeDigits(value) {
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const eastern = "۰۱۲۳۴۵۶۷۸۹";
  return String(value ?? "")
    .replace(/[٠-٩]/g, (digit) => arabic.indexOf(digit))
    .replace(/[۰-۹]/g, (digit) => eastern.indexOf(digit));
}

function normalizeBookText(value) {
  return normalizeDigits(value)
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/gu, "")
    .replace(/[ـ\p{Cf}]/gu, "")
    .replace(/[أإآٱ]/gu, "ا")
    .replace(/[ؤ]/gu, "و")
    .replace(/[ئى]/gu, "ي");
}

function questionWordRecords(question) {
  return [...String(question ?? "").matchAll(/[\p{L}\p{N}]+/gu)].map(
    (match) => ({
      original: match[0],
      normalized: normalizeBookText(match[0]),
      index: match.index,
      end: match.index + match[0].length,
    }),
  );
}

function englishEntityGroups(question, records) {
  const groups = [];
  let current = [];
  let previous = null;
  const flush = () => {
    if (current.length) groups.push([...new Set(current)]);
    current = [];
  };

  for (const record of records) {
    const isCapitalized = /^[A-Z][A-Za-z]*$/u.test(record.original);
    const isMeaningful =
      (record.normalized.length > 2 ||
        ENGLISH_HONORIFICS.has(record.normalized)) &&
      !BOOK_QUERY_STOP_WORDS.has(record.normalized);
    const separator = previous
      ? String(question).slice(previous.end, record.index)
      : "";
    const continuesName = previous && /^[\s.'’\-]*$/u.test(separator);
    if (isCapitalized && isMeaningful) {
      if (!continuesName) flush();
      current.push(record.normalized);
    } else {
      flush();
    }
    previous = record;
  }
  flush();
  return groups.map((group, index) => {
    const following = groups[index + 1] ?? [];
    if (
      group.length === 1 &&
      ENGLISH_HONORIFICS.has(group[0]) &&
      ENGLISH_HONORIFICS.has(following[0]) &&
      following.length > 1
    ) {
      return [group[0], ...following.slice(1)];
    }
    return group;
  });
}

function englishShortFactIntent(question) {
  const value = String(question ?? "");
  if (
    /\b(?:where|address|residen(?:ce|t)|live|lived|lives|living|reside|resided|resides)\b/iu.test(
      value,
    )
  ) {
    return "location";
  }
  return null;
}

export function analyzeBookQuery(question) {
  const normalized = normalizeBookText(question);
  const records = questionWordRecords(question);
  const entityGroups = englishEntityGroups(question, records);
  const shortFactIntent = englishShortFactIntent(question);
  const entityTokens = new Set(entityGroups.flat());
  const attachedDescriptors = new Set();
  records.forEach((record, index) => {
    const previous = records[index - 1]?.normalized;
    if (
      ENGLISH_ENTITY_DESCRIPTORS.has(record.normalized) &&
      entityTokens.has(previous)
    ) {
      attachedDescriptors.add(index);
    }
  });
  const suppressedTerms = [];
  const semanticTokens = [];
  records.forEach((record, index) => {
    if (
      (record.normalized.length <= 2 &&
        !entityTokens.has(record.normalized)) ||
      BOOK_QUERY_STOP_WORDS.has(record.normalized) ||
      attachedDescriptors.has(index)
    ) {
      suppressedTerms.push(record.normalized);
      return;
    }
    semanticTokens.push(record.normalized);
  });
  const tokens = [
    ...new Set([...entityGroups.flat(), ...semanticTokens]),
  ].slice(0, MAX_QUERY_TOKENS);
  return {
    normalized,
    tokens,
    suppressedTerms: [...new Set(suppressedTerms.filter(Boolean))],
    entityGroups,
    relationshipQuery:
      entityGroups.length >= 2 &&
      /\b(?:and|between|family|families|relationship|related|with)\b/iu.test(
        String(question ?? ""),
      ),
    shortFactIntent,
    factEvidenceTerms: shortFactIntent
      ? ENGLISH_SHORT_FACT_EVIDENCE[shortFactIntent]
      : [],
    language: /[a-z]/iu.test(normalized) ? "english" : "other",
  };
}

function bookQueryTokens(question) {
  return analyzeBookQuery(question).tokens;
}

function requestedPage(question) {
  const normalized = normalizeBookText(question);
  const match = normalized.match(/(?:\bpage\s*|صفحة\s*)(\d{1,5})/u);
  return match ? Number(match[1]) : null;
}

function withinOneInsertionOrDeletion(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) return left === right;
  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) leftIndex += 1;
    else if (right.length > left.length) rightIndex += 1;
  }
  return edits + (leftIndex < left.length || rightIndex < right.length ? 1 : 0) <= 1;
}

function exactPositions(
  text,
  token,
  limit = 8,
  strength = 12,
  wholeWord = false,
) {
  const positions = [];
  if (wholeWord) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const expression = new RegExp(
      `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
      "gu",
    );
    for (const match of text.matchAll(expression)) {
      positions.push({ index: match.index, strength });
      if (positions.length >= limit) break;
    }
    return positions;
  }
  let start = 0;
  while (positions.length < limit) {
    const index = text.indexOf(token, start);
    if (index === -1) break;
    positions.push({ index, strength });
    start = index + token.length;
  }
  return positions;
}

function retrievalTokenVariants(token) {
  const isEnglish = /^[a-z][a-z0-9]*$/u.test(token);
  const variants = [{ value: token, strength: 12, wholeWord: isEnglish }];
  if (isEnglish && token.length >= 4) {
    if (token.endsWith("s") && !token.endsWith("ss")) {
      variants.push({ value: token.slice(0, -1), strength: 10, wholeWord: true });
    } else {
      variants.push({ value: `${token}s`, strength: 10, wholeWord: true });
    }
    if (token.endsWith("y")) {
      variants.push({ value: `${token.slice(0, -1)}ies`, strength: 9, wholeWord: true });
    } else if (token.endsWith("ies")) {
      variants.push({ value: `${token.slice(0, -3)}y`, strength: 9, wholeWord: true });
    }
  }
  // Arabic book prose commonly alternates between the broken plural and the
  // singular form (for example, a topic heading versus individual entries).
  if (token === "اسباب") {
    variants.push({ value: "سبب", strength: 9, wholeWord: false });
  }
  if (token === "سبب") {
    variants.push({ value: "اسباب", strength: 9, wholeWord: false });
  }
  return variants;
}

function tokenMatches(text, token) {
  const exact = retrievalTokenVariants(token)
    .flatMap((variant) =>
      exactPositions(
        text,
        variant.value,
        8,
        variant.strength,
        variant.wholeWord,
      ),
    )
    .sort((left, right) => left.index - right.index)
    .filter(
      (match, index, matches) =>
        index === 0 || match.index !== matches[index - 1].index,
    )
    .slice(0, 8);
  if (exact.length || token.length < 4) return exact;

  const fuzzy = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (withinOneInsertionOrDeletion(match[0], token)) {
      fuzzy.push({ index: match.index, strength: 6 });
      if (fuzzy.length >= 4) break;
    }
  }
  return fuzzy;
}

function minimumSpan(matchGroups) {
  const points = matchGroups
    .flatMap((group, tokenIndex) =>
      group.map((match) => ({ index: match.index, tokenIndex })),
    )
    .sort((left, right) => left.index - right.index);
  const counts = new Map();
  let covered = 0;
  let start = 0;
  let best = Number.POSITIVE_INFINITY;

  for (let end = 0; end < points.length; end += 1) {
    const endToken = points[end].tokenIndex;
    const nextCount = (counts.get(endToken) ?? 0) + 1;
    counts.set(endToken, nextCount);
    if (nextCount === 1) covered += 1;

    while (covered === matchGroups.length) {
      best = Math.min(best, points[end].index - points[start].index);
      const startToken = points[start].tokenIndex;
      const remaining = counts.get(startToken) - 1;
      counts.set(startToken, remaining);
      if (remaining === 0) covered -= 1;
      start += 1;
    }
  }
  return best;
}

function minimumMatchWindow(matchGroups) {
  if (!matchGroups.length || matchGroups.some((group) => !group.length)) {
    return null;
  }
  const points = matchGroups
    .flatMap((group, groupIndex) =>
      group.map((match) => ({ index: match.index, groupIndex })),
    )
    .sort((left, right) => left.index - right.index);
  const counts = new Map();
  let covered = 0;
  let start = 0;
  let best = null;
  for (let end = 0; end < points.length; end += 1) {
    const endGroup = points[end].groupIndex;
    const nextCount = (counts.get(endGroup) ?? 0) + 1;
    counts.set(endGroup, nextCount);
    if (nextCount === 1) covered += 1;
    while (covered === matchGroups.length) {
      const candidate = {
        start: points[start].index,
        end: points[end].index,
      };
      if (!best || candidate.end - candidate.start < best.end - best.start) {
        best = candidate;
      }
      const startGroup = points[start].groupIndex;
      const remaining = counts.get(startGroup) - 1;
      counts.set(startGroup, remaining);
      if (remaining === 0) covered -= 1;
      start += 1;
    }
  }
  return best;
}

function englishEntityEvidence(content, query) {
  if (query.language !== "english" || !query.entityGroups.length) {
    return {
      coverage: 0,
      complete: false,
      span: Number.POSITIVE_INFINITY,
      occurrenceBonus: 0,
      phraseBonus: 0,
      relationshipBonus: 0,
    };
  }
  const allEntityTokens = [...new Set(query.entityGroups.flat())];
  const tokenGroups = allEntityTokens.map((token) => tokenMatches(content, token));
  const entityGroups = query.entityGroups.map((entityGroup) =>
    entityGroup.flatMap((token) => tokenMatches(content, token)),
  );
  const coverage = entityGroups.filter((matches) => matches.length).length;
  const complete = coverage === query.entityGroups.length;
  const span = complete ? minimumSpan(entityGroups) : Number.POSITIVE_INFINITY;
  const occurrenceBonus = tokenGroups.reduce(
    (total, matches) => total + Math.min(matches.length, 6) * 12,
    0,
  );
  const phraseBonus = query.entityGroups.reduce((total, entityGroup) => {
    if (entityGroup.length < 2) return total;
    const phraseGroups = entityGroup.map((token) => tokenMatches(content, token));
    if (phraseGroups.some((matches) => !matches.length)) return total;
    const phraseSpan = minimumSpan(phraseGroups);
    return total + (phraseSpan <= entityGroup.join(" ").length + 8 ? 240 : 80);
  }, 0);
  const relationshipBonus =
    query.relationshipQuery && complete
      ? 420 + (Number.isFinite(span) ? Math.max(0, 180 - span) : 0)
      : 0;
  return {
    coverage,
    complete,
    span,
    occurrenceBonus,
    phraseBonus,
    relationshipBonus,
  };
}

function englishShortFactEvidence(content, query) {
  if (
    query.language !== "english" ||
    !query.shortFactIntent ||
    !query.entityGroups.length
  ) {
    return {
      complete: false,
      span: Number.POSITIVE_INFINITY,
      cueCoverage: 0,
    };
  }
  const entityMatches = query.entityGroups.map((entityGroup) =>
    entityGroup.flatMap((token) => tokenMatches(content, token)),
  );
  const cueMatches = query.factEvidenceTerms.flatMap((token) =>
    tokenMatches(content, token),
  );
  if (entityMatches.some((matches) => !matches.length) || !cueMatches.length) {
    return {
      complete: false,
      span: Number.POSITIVE_INFINITY,
      cueCoverage: 0,
    };
  }
  const window = minimumMatchWindow([...entityMatches, cueMatches]);
  return {
    complete: Boolean(window),
    span: window ? window.end - window.start : Number.POSITIVE_INFINITY,
    cueCoverage: query.factEvidenceTerms.reduce(
      (total, token) => total + (tokenMatches(content, token).length ? 1 : 0),
      0,
    ),
  };
}

function titleEchoPenalty(content, title) {
  if (content.length > 500) return 0;
  const titleTokens = [
    ...new Set(
      normalizeBookText(title)
        .split(/[^\p{L}\p{N}]+/u)
        .filter((token) => token.length > 2 && token !== "في"),
    ),
  ];
  if (titleTokens.length < 4) return 0;
  const points = titleTokens
    .flatMap((token, tokenIndex) =>
      exactPositions(content, token, 4).map((match) => ({
        index: match.index,
        tokenIndex,
      })),
    )
    .sort((left, right) => left.index - right.index);
  let start = 0;
  const counts = new Map();
  let distinct = 0;
  let mostDistinct = 0;

  for (let end = 0; end < points.length; end += 1) {
    const tokenIndex = points[end].tokenIndex;
    const nextCount = (counts.get(tokenIndex) ?? 0) + 1;
    counts.set(tokenIndex, nextCount);
    if (nextCount === 1) distinct += 1;
    while (points[end].index - points[start].index > 140) {
      const oldToken = points[start].tokenIndex;
      const remaining = counts.get(oldToken) - 1;
      counts.set(oldToken, remaining);
      if (remaining === 0) distinct -= 1;
      start += 1;
    }
    mostDistinct = Math.max(mostDistinct, distinct);
  }

  // A title page or repeated volume title can otherwise look like the best
  // answer simply because it repeats every word in the user's question.
  return mostDistinct >= 4 ? 520 : 0;
}

function extractionSourcePriority(source) {
  switch (String(source ?? "").toLowerCase()) {
    case "embedded":
    case "pdf-text":
      return 40;
    case "text":
      return 32;
    case "ocr":
      return 8;
    case "internet-archive":
      return 0;
    default:
      return 4;
  }
}

function contentScore(contentValue, title, queryValue) {
  const content = normalizeBookText(contentValue);
  const query = Array.isArray(queryValue)
    ? {
        tokens: queryValue,
        entityGroups: [],
        relationshipQuery: false,
        shortFactIntent: null,
        factEvidenceTerms: [],
        language: "other",
      }
    : queryValue;
  const tokens = query.tokens;
  const groups = tokens.map((token) => tokenMatches(content, token));
  const matchedGroups = groups.filter((group) => group.length);
  const coverage = matchedGroups.length;
  if (!coverage) {
    return { score: 0, coverage: 0, entityCoverage: 0, entityComplete: false };
  }

  const matchStrength = matchedGroups.reduce(
    (total, group) => total + Math.max(...group.map((match) => match.strength)),
    0,
  );
  const exactMatchBonus = matchedGroups.reduce(
    (total, group) =>
      total + (group.some((match) => match.strength === 12) ? 20 : 0),
    0,
  );
  const occurrenceBonus = matchedGroups.reduce(
    (total, group) => total + Math.min(group.length, 3) * 2,
    0,
  );
  const span = coverage > 1 ? minimumSpan(matchedGroups) : Number.POSITIVE_INFINITY;
  const proximityBonus = Number.isFinite(span)
    ? Math.max(0, 90 - Math.floor(span / 8))
    : 0;
  let orderedPairBonus = 0;
  for (let index = 0; index < groups.length - 1; index += 1) {
    let foundOrderedPair = false;
    for (const left of groups[index]) {
      for (const right of groups[index + 1]) {
        const distance = right.index - left.index;
        if (distance > 0 && distance <= 80) {
          orderedPairBonus += Math.max(10, 40 - Math.floor(distance / 3));
          foundOrderedPair = true;
          break;
        }
      }
      if (foundOrderedPair) break;
    }
  }
  const fullCoverageBonus = coverage === tokens.length ? 80 : 0;
  const entityEvidence = englishEntityEvidence(content, query);
  const factEvidence = englishShortFactEvidence(content, query);
  const score =
    coverage * 100 +
    matchStrength +
    exactMatchBonus +
    occurrenceBonus +
    proximityBonus +
    orderedPairBonus +
    fullCoverageBonus -
    titleEchoPenalty(content, title) +
    entityEvidence.occurrenceBonus +
    entityEvidence.phraseBonus +
    entityEvidence.relationshipBonus +
    (factEvidence.complete
      ? 180 +
        factEvidence.cueCoverage * 18 +
        Math.max(0, 100 - Math.floor(factEvidence.span / 5))
      : 0);
  return {
    score: Math.max(0, score),
    coverage,
    entityCoverage: entityEvidence.coverage,
    entityComplete: entityEvidence.complete,
    entitySpan: entityEvidence.span,
    factComplete: factEvidence.complete,
    factSpan: factEvidence.span,
  };
}

function excerptAroundStrongestMatches(content, queryValue, maxLength) {
  const text = String(content ?? "");
  if (text.length <= maxLength) return text.trim();

  const searchable = normalizeBookText(text);
  const query = Array.isArray(queryValue)
    ? {
        tokens: queryValue,
        entityGroups: [],
        relationshipQuery: false,
        shortFactIntent: null,
        factEvidenceTerms: [],
        language: "other",
      }
    : queryValue;
  const tokens = query.tokens;
  const relationshipTerms = query.relationshipQuery
    ? ENGLISH_RELATIONSHIP_EVIDENCE_WORDS
    : [];
  const contextualTerms = [
    ...new Set([...relationshipTerms, ...(query.factEvidenceTerms ?? [])]),
  ];
  const matches = [];
  for (const token of [...tokens, ...contextualTerms]) {
    matches.push(
      ...tokenMatches(searchable, token).map((match) => ({
        index: match.index,
        token,
      })),
    );
  }

  if (!matches.length) return text.slice(0, maxLength).trim();

  const relationshipWindow = query.relationshipQuery
    ? minimumMatchWindow([
        ...query.entityGroups.map((entityGroup) =>
          entityGroup.flatMap((token) => tokenMatches(searchable, token)),
        ),
        relationshipTerms.flatMap((token) => tokenMatches(searchable, token)),
      ])
    : null;
  const factWindow = query.shortFactIntent
    ? minimumMatchWindow([
        ...query.entityGroups.map((entityGroup) =>
          entityGroup.flatMap((token) => tokenMatches(searchable, token)),
        ),
        query.factEvidenceTerms.flatMap((token) =>
          tokenMatches(searchable, token),
        ),
      ])
    : null;
  const focusWindow = factWindow ?? relationshipWindow;
  const focusWindowSpan = focusWindow
    ? focusWindow.end - focusWindow.start
    : Number.POSITIVE_INFINITY;
  const evidenceAnchorStart =
    focusWindow && focusWindowSpan <= maxLength
      ? Math.min(
          Math.max(
            0,
            focusWindow.start -
              Math.floor((maxLength - focusWindowSpan) / 2),
          ),
          text.length - maxLength,
        )
      : null;

  let bestStart = 0;
  let bestScore = -1;
  let bestRelationshipCoverage = -1;
  for (const match of matches) {
    const candidateStart = Math.min(
      Math.max(0, match.index - Math.floor(maxLength / 2)),
      text.length - maxLength,
    );
    const candidate = searchable.slice(
      candidateStart,
      candidateStart + maxLength,
    );
    const entityEvidence = englishEntityEvidence(candidate, query);
    const contextualCoverage = contextualTerms.reduce(
      (total, token) =>
        total + (tokenMatches(candidate, token).length ? 1 : 0),
      0,
    );
    const score = tokens.reduce((total, token) => {
      const occurrences = Math.min(tokenMatches(candidate, token).length, 4);
      return total + (occurrences ? 20 + occurrences * 3 + token.length : 0);
    }, Math.min(tokenMatches(searchable, match.token).length, 4) * 2 + match.token.length) +
      contextualCoverage * 50 +
      entityEvidence.occurrenceBonus +
      entityEvidence.phraseBonus +
      entityEvidence.relationshipBonus;

    const supportedRelationshipCoverage =
      (query.relationshipQuery || query.shortFactIntent) &&
      entityEvidence.complete
        ? contextualCoverage
        : -1;
    if (supportedRelationshipCoverage > bestRelationshipCoverage) {
      bestRelationshipCoverage = supportedRelationshipCoverage;
      bestScore = score;
      bestStart = candidateStart;
      continue;
    }
    if (supportedRelationshipCoverage < bestRelationshipCoverage) continue;

    if (score > bestScore) {
      bestScore = score;
      bestStart = candidateStart;
    }
  }

  let excerptStart = evidenceAnchorStart ?? ((query.relationshipQuery || query.shortFactIntent)
    ? Math.max(0, bestStart - Math.min(220, Math.floor(maxLength / 2)))
    : bestStart);
  if (excerptStart > 0) {
    const boundaryText = text.slice(excerptStart, excerptStart + 160);
    let sentenceStart = null;
    for (const boundary of boundaryText.matchAll(/[.!?]["']?\s+/gu)) {
      const prefix = boundaryText.slice(0, boundary.index + 1);
      if (/\b(?:dr|mr|mrs|ms|prof|st)\.$/iu.test(prefix)) continue;
      sentenceStart = excerptStart + boundary.index + boundary[0].length;
      break;
    }
    if (sentenceStart !== null) {
      excerptStart = sentenceStart;
    } else {
      const nextSpace = text.indexOf(" ", excerptStart);
      if (nextSpace >= 0 && nextSpace - excerptStart <= 30) {
        excerptStart = nextSpace + 1;
      }
    }
  }
  let excerptEnd = Math.min(text.length, excerptStart + maxLength);
  if (excerptEnd < text.length) {
    const candidate = text.slice(excerptStart, excerptEnd);
    const boundaries = [...candidate.matchAll(/[.!?]["']?(?=\s|$)/gu)].filter(
      (boundary) => {
        const prefix = candidate.slice(0, boundary.index + 1);
        return !/\b(?:dr|mr|mrs|ms|prof|st)\.$/iu.test(prefix);
      },
    );
    const lastBoundary = boundaries.at(-1);
    if (lastBoundary && lastBoundary.index >= Math.floor(maxLength * 0.7)) {
      excerptEnd = excerptStart + lastBoundary.index + lastBoundary[0].length;
    } else {
      const lastSpace = text.lastIndexOf(" ", excerptEnd);
      if (lastSpace >= excerptStart + Math.floor(maxLength * 0.85)) {
        excerptEnd = lastSpace;
      }
    }
  }
  return text.slice(excerptStart, excerptEnd).trim();
}

export function requestedBookExampleCount(question) {
  const text = normalizeBookText(question);
  const numeric = text.match(/(?:^|\s)([1-4])\s+(?:examples?|امثله|مثال)/u);
  if (numeric) return Number(numeric[1]);
  if (/(?:مثالين|مثالان|two\s+examples?)/u.test(text)) return 2;
  if (/(?:ثلاثه\s+امثله|three\s+examples?)/u.test(text)) return 3;
  if (/(?:اربعه\s+امثله|four\s+examples?)/u.test(text)) return 4;
  return /(?:examples?|امثله|مثال)/u.test(text) ? 2 : 0;
}

export function isBookExampleQuestion(question) {
  return requestedBookExampleCount(question) > 0;
}

function completeBookEntries(page) {
  const content = String(page.content ?? "");
  const markers = [
    ...content.matchAll(/\(\s*#?\s*(\d{1,5})\s*\)/gu),
  ];
  const entries = [];
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index];
    const start = marker.index;
    const end = markers[index + 1]?.index ?? content.length;
    const raw = content
      .slice(start + marker[0].length, end)
      .replace(/(?:#\s*\$|\$)\s*[\p{L}\s]+$/u, "")
      .trim();
    const cause = /(?:سببه|سببها|سببهم)/u.exec(raw);
    if (!cause) continue;
    const lead = raw.slice(0, cause.index).trim();
    const reason = raw.slice(cause.index + cause[0].length).trim();
    const sourceStart = lead.search(
      /\s(?:أخرجه|أخرجها|أخرج|رواه|رواها)\s/u,
    );
    const heading = lead
      .slice(0, sourceStart >= 0 ? sourceStart : lead.length)
      .trim();
    if (heading.length < 3 || reason.length < 15) continue;
    entries.push({
      entryNumber: Number(marker[1]),
      start,
      end,
      heading,
      lead,
      reason,
    });
  }
  return entries;
}

function formatCompleteEntry(entry) {
  return `COMPLETE BOOK ENTRY ${entry.entryNumber}\nHADITH HEADING/TEXT: ${entry.heading}\nASSOCIATED REASON (سببه): ${entry.reason}`;
}

export function retrieveBookExampleSections(
  question,
  repository,
  {
    bookId = null,
    limit = requestedBookExampleCount(question),
    maxTotalLength = MAX_BOOK_OCR_LENGTH,
    maxExcerptLength = MAX_PAGE_EXCERPT_LENGTH,
    excludePageNumbers = [],
  } = {},
) {
  const entryLimit = Math.min(
    MAX_BOOK_EXAMPLE_ENTRIES,
    Math.max(1, Math.floor(Number(limit) || 2)),
  );
  const totalLengthLimit = Math.min(
    MAX_BOOK_OCR_LENGTH,
    Math.max(1, Math.floor(Number(maxTotalLength) || MAX_BOOK_OCR_LENGTH)),
  );
  const excerptLengthLimit = Math.min(
    MAX_PAGE_EXCERPT_LENGTH,
    Math.max(
      1,
      Math.floor(Number(maxExcerptLength) || MAX_PAGE_EXCERPT_LENGTH),
    ),
  );
  const excludedPages = new Set(
    (Array.isArray(excludePageNumbers) ? excludePageNumbers : [])
      .map(Number)
      .filter((pageNumber) => Number.isInteger(pageNumber) && pageNumber > 0),
  );
  const pages = repository
    .listAllBookPages(bookId)
    .filter(
      (page) =>
        !excludedPages.has(Number(page.page_number)) &&
        (bookId === null ||
          bookId === undefined ||
          Number(page.book_id) === Number(bookId)),
    );
  if (!pages.length) return [];
  const tokens = bookQueryTokens(question);
  const exactPage = requestedPage(question);
  const rankedPages = pages
    .map((page) => {
      const entries = completeBookEntries(page).filter((entry) => {
        const length = formatCompleteEntry(entry).length;
        return length <= excerptLengthLimit && length <= totalLengthLimit;
      });
      const relevance = exactPage
        ? page.page_number === exactPage
          ? 1000
          : Math.abs(page.page_number - exactPage) === 1
            ? 100
            : 0
        : contentScore(page.content, page.title, tokens).score;
      return {
        page,
        entries,
        relevance,
        sourcePriority: extractionSourcePriority(page.source),
      };
    })
    .filter((candidate) => candidate.entries.length && candidate.relevance > 0)
    .sort((left, right) => {
      if (exactPage) {
        return (
          right.relevance - left.relevance ||
          right.sourcePriority - left.sourcePriority ||
          left.page.page_number - right.page.page_number
        );
      }
      // A list request is best served by one relevant page containing enough
      // intact entries. This avoids promoting nearby commentary from a page
      // that cannot supply the requested number of heading/reason pairs.
      return (
        Math.min(right.entries.length, entryLimit) -
          Math.min(left.entries.length, entryLimit) ||
        right.relevance - left.relevance ||
        right.sourcePriority - left.sourcePriority ||
        left.page.page_number - right.page.page_number
      );
    });
  if (!rankedPages.length) return [];

  const candidates = [];
  rankedPages.forEach(({ page, entries }, pageRank) => {
    const strongestExcerpt = excerptAroundStrongestMatches(
      page.content,
      tokens,
      MAX_PAGE_EXCERPT_LENGTH,
    );
    const excerptStart = String(page.content).indexOf(strongestExcerpt);
    const excerptEnd = excerptStart + strongestExcerpt.length;
    for (const entry of entries) {
      const overlapsExcerpt =
        excerptStart >= 0 && entry.start < excerptEnd && entry.end > excerptStart;
      candidates.push({
        ...entry,
        page,
        pageRank,
        overlapsExcerpt,
      });
    }
  });
  candidates.sort(
    (left, right) =>
      Number(right.overlapsExcerpt) - Number(left.overlapsExcerpt) ||
      left.pageRank - right.pageRank ||
      left.start - right.start,
  );

  const selected = [];
  let used = 0;
  for (const candidate of candidates) {
    if (selected.length >= entryLimit) break;
    const excerpt = formatCompleteEntry(candidate);
    if (
      excerpt.length > excerptLengthLimit ||
      used + excerpt.length > totalLengthLimit
    ) {
      continue;
    }
    selected.push({
      bookId: candidate.page.book_id,
      title: candidate.page.title,
      pageNumber: candidate.page.page_number,
      source: candidate.page.source,
      evidenceType: "complete-book-entry",
      entryNumber: candidate.entryNumber,
      heading: candidate.heading,
      lead: candidate.lead,
      reason: candidate.reason,
      excerpt,
    });
    used += excerpt.length;
  }
  return selected;
}

export function retrieveBookSections(
  question,
  repository,
  {
    bookId = null,
    limit = MAX_BOOK_PAGES,
    maxTotalLength = MAX_BOOK_OCR_LENGTH,
    maxExcerptLength = MAX_PAGE_EXCERPT_LENGTH,
    excludePageNumbers = [],
    preferredPageNumbers = [],
  } = {},
) {
  const pageLimit = Math.min(
    MAX_BOOK_PAGES,
    Math.max(1, Math.floor(Number(limit) || MAX_BOOK_PAGES)),
  );
  const totalLengthLimit = Math.min(
    MAX_BOOK_OCR_LENGTH,
    Math.max(1, Math.floor(Number(maxTotalLength) || MAX_BOOK_OCR_LENGTH)),
  );
  const excerptLengthLimit = Math.min(
    MAX_PAGE_EXCERPT_LENGTH,
    Math.max(
      1,
      Math.floor(Number(maxExcerptLength) || MAX_PAGE_EXCERPT_LENGTH),
    ),
  );
  const excludedPages = new Set(
    (Array.isArray(excludePageNumbers) ? excludePageNumbers : [])
      .map(Number)
      .filter((pageNumber) => Number.isInteger(pageNumber) && pageNumber > 0),
  );
  const preferredPages = new Set(
    (Array.isArray(preferredPageNumbers) ? preferredPageNumbers : [])
      .map(Number)
      .filter((pageNumber) => Number.isInteger(pageNumber) && pageNumber > 0),
  );
  const pages = repository
    .listAllBookPages(bookId)
    .filter(
      (page) =>
        !excludedPages.has(Number(page.page_number)) &&
        (bookId === null ||
          bookId === undefined ||
          Number(page.book_id) === Number(bookId)),
  );
  if (!pages.length) return [];
  const query = analyzeBookQuery(question);
  const tokens = query.tokens;
  const exactPage = requestedPage(question);
  let ranked;

  if (exactPage) {
    ranked = pages
      .map((page) => ({
        ...page,
        score:
          page.page_number === exactPage
            ? 1000
            : Math.abs(page.page_number - exactPage) === 1
              ? 100
              : 0,
      }))
      .filter((page) => page.score > 0)
      .sort((a, b) => b.score - a.score || a.page_number - b.page_number);
  } else {
    if (!tokens.length) return [];
    ranked = pages
      .map((page) => {
        const result = contentScore(page.content, page.title, query);
        const title = normalizeBookText(page.title);
        const titleBonus = bookId
          ? 0
          : tokens.reduce(
              (total, token) => total + (title.includes(token) ? 6 : 0),
              0,
            );
        return {
          ...page,
          score: result.score
            ? result.score +
              titleBonus +
              extractionSourcePriority(page.source) +
              (preferredPages.has(Number(page.page_number)) ? 2000 : 0)
            : 0,
          coverage: result.coverage,
          entityCoverage: result.entityCoverage,
          entityComplete: result.entityComplete,
          sourcePriority: extractionSourcePriority(page.source),
        };
      })
      .filter((page) => page.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.coverage - a.coverage ||
          b.sourcePriority - a.sourcePriority ||
          a.page_number - b.page_number,
      );
    const bestScore = ranked[0]?.score ?? 0;
    const bestEntityCoverage = ranked[0]?.entityCoverage ?? 0;
    ranked = ranked.filter(
      (page, index) =>
        index === 0 ||
        (query.relationshipQuery && bestEntityCoverage > 1
          ? page.entityCoverage === bestEntityCoverage &&
            page.score >= bestScore * 0.82
          : page.score >= bestScore * 0.97),
    );
  }

  const selected = [];
  let used = 0;
  for (const page of ranked) {
    if (selected.length >= pageLimit || used >= totalLengthLimit) break;
    const excerpt = excerptAroundStrongestMatches(
      page.content,
      query,
      Math.min(excerptLengthLimit, totalLengthLimit - used),
    );
    if (!excerpt) continue;
    selected.push({
      bookId: page.book_id,
      title: page.title,
      pageNumber: page.page_number,
      source: page.source,
      excerpt,
    });
    used += excerpt.length;
  }
  return selected;
}

export function inspectBookQueryEvidence(
  question,
  repository,
  { bookId = null } = {},
) {
  const query = analyzeBookQuery(question);
  const pages = repository
    .listAllBookPages(bookId)
    .filter(
      (page) =>
        bookId === null ||
        bookId === undefined ||
        Number(page.book_id) === Number(bookId),
    );
  const matchedTerms = new Set();
  const directEvidencePageNumbers = [];
  for (const page of pages) {
    const content = normalizeBookText(page.content);
    for (const token of query.tokens) {
      if (tokenMatches(content, token).length) matchedTerms.add(token);
    }
    const entityEvidence = englishEntityEvidence(content, query);
    if (
      query.entityGroups.length &&
      entityEvidence.complete &&
      (!query.relationshipQuery || entityEvidence.span <= 500)
    ) {
      directEvidencePageNumbers.push(Number(page.page_number));
    }
  }
  return {
    normalizedQuery: query.normalized,
    queryTerms: query.tokens,
    suppressedTerms: query.suppressedTerms,
    entityGroups: query.entityGroups,
    matchedTerms: query.tokens.filter((token) => matchedTerms.has(token)),
    missingTerms: query.tokens.filter((token) => !matchedTerms.has(token)),
    searchedPageCount: pages.length,
    directEvidencePageNumbers,
  };
}
