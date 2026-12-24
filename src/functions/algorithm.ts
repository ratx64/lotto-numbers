type RawEuroJackpotDraw = {
  numbers: Array<number | string>;
  starNumbers: Array<number | string>;
  date?: string;
};

type EuroJackpotDraw = {
  numbers: number[];
  starNumbers: number[];
  date?: string;
};

export type GeneratedTicket = {
  numbers: number[];
  starNumbers: number[];
  strategy: string;
  rationale: string;
  disclaimer: string;
  closing: string;
};

import euroJackpotData from "../../eurojackpot_data.json";

const MAIN_MIN = 1;
const MAIN_MAX = 50;
const EURO_MIN = 1;
const EURO_MAX = 12;

const RECENT_TICKET_LIMIT = 20;
const MAX_SHARED_MAIN_NUMBERS = 2;
const GENERATION_ATTEMPTS = 60;

const EURO_2OF12_START_DATE = "2022-03-25";

const DISCLAIMER =
  "For fun only. Past draws do not predict the next one. Jackpot odds are 1 in 139,838,160 for every line, including this one. Lines based on past draws tend to cluster on popular numbers, increasing prize-sharing risk without improving your odds.";

const CLOSING =
  "Lotteries are built to take more money than they pay out. Only spend what you can afford to lose.";

const STRATEGIES = [
  { id: "uniform-random", label: "Uniform random quick pick" },
  { id: "balanced-frequency", label: "Mix of common and mid-range" },
  { id: "historical-shape", label: "Looks like a typical draw" },
  { id: "mild-hot-bias", label: "Favours numbers drawn often" },
  { id: "overdue-light-cold", label: "Favours numbers not drawn lately" },
  { id: "history-weighted-shape", label: "Weighted by past draws" },
] as const;

type StrategyId = (typeof STRATEGIES)[number]["id"];
type Strategy = (typeof STRATEGIES)[number];

type RememberedTicket = {
  numbers: number[];
  starNumbers: number[];
  key: string;
};

/** Session memory: cycle strategies and avoid near-duplicate tickets. */
let strategyQueue: StrategyId[] = [];
let strategyCursor = 0;
const recentTickets: RememberedTicket[] = [];

export const resetGenerationState = (): void => {
  strategyQueue = [];
  strategyCursor = 0;
  recentTickets.length = 0;
};

const shuffleStrategyIds = (): StrategyId[] => {
  const ids = STRATEGIES.map((strategy) => strategy.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
};

const nextStrategy = (): Strategy => {
  if (strategyCursor >= strategyQueue.length) {
    strategyQueue = shuffleStrategyIds();
    strategyCursor = 0;
  }

  const id = strategyQueue[strategyCursor];
  strategyCursor += 1;
  return STRATEGIES.find((strategy) => strategy.id === id) ?? STRATEGIES[0];
};

const ticketKey = (numbers: number[], starNumbers: number[]): string =>
  `${[...numbers].sort((a, b) => a - b).join(",")}|${[...starNumbers]
    .sort((a, b) => a - b)
    .join(",")}`;

const countShared = (left: number[], right: number[]): number => {
  const rightSet = new Set(right);
  return left.filter((value) => rightSet.has(value)).length;
};

const isTooSimilarToRecent = (
  numbers: number[],
  starNumbers: number[],
): boolean => {
  const key = ticketKey(numbers, starNumbers);

  return recentTickets.some((previous) => {
    if (previous.key === key) {
      return true;
    }

    return countShared(numbers, previous.numbers) > MAX_SHARED_MAIN_NUMBERS;
  });
};

const rememberTicket = (numbers: number[], starNumbers: number[]): void => {
  recentTickets.unshift({
    numbers: numbers.slice(),
    starNumbers: starNumbers.slice(),
    key: ticketKey(numbers, starNumbers),
  });

  if (recentTickets.length > RECENT_TICKET_LIMIT) {
    recentTickets.length = RECENT_TICKET_LIMIT;
  }
};

const normalizeDraws = (rawData: RawEuroJackpotDraw[]): EuroJackpotDraw[] =>
  rawData.map((draw) => ({
    numbers: normalizeNumberArray(draw.numbers, MAIN_MAX),
    starNumbers: normalizeNumberArray(draw.starNumbers, EURO_MAX),
    date: draw.date,
  }));

const normalizeNumberArray = (
  values: Array<number | string>,
  maxValue: number,
): number[] => {
  const parsed = values
    .map((value) => (typeof value === "number" ? value : parseInt(value, 10)))
    .filter((value) => Number.isFinite(value))
    .filter((value) => value >= 1 && value <= maxValue);

  return Array.from(new Set(parsed));
};

const range = (min: number, max: number): number[] =>
  Array.from({ length: max - min + 1 }, (_, index) => min + index);

const RNG_POOL_SIZE = 1024;
const rngPool = new Uint32Array(RNG_POOL_SIZE);
let rngCursor = RNG_POOL_SIZE;

const randomUint32 = (): number => {
  if (rngCursor >= RNG_POOL_SIZE) {
    globalThis.crypto.getRandomValues(rngPool);
    rngCursor = 0;
  }
  const value = rngPool[rngCursor];
  rngCursor += 1;
  return value;
};

const randomUnitFloat = (): number => {
  // 53-bit uniform float in [0, 1)
  const high = randomUint32() >>> 5;
  const low = randomUint32() >>> 6;
  return (high * 67108864 + low) / 9007199254740992;
};

const randomInt = (min: number, max: number): number => {
  const span = max - min + 1;
  if (span <= 1) {
    return min;
  }
  // Rejection sampling removes modulo bias over [0, 2^32)
  const maxUnbiased = Math.floor(0x100000000 / span) * span;
  let value = randomUint32();
  while (value >= maxUnbiased) {
    value = randomUint32();
  }
  return min + (value % span);
};

/** Numbers that have appeared at least once in the historical record. */
const historyPool = (
  frequencyMap: Map<number, number>,
  fallback: number[],
): number[] => {
  const seen = Array.from(frequencyMap.entries())
    .filter(([, count]) => count > 0)
    .map(([value]) => value)
    .sort((a, b) => a - b);

  return seen.length > 0 ? seen : fallback;
};

/**
 * Weight by how often a number appeared. +1 smoothing keeps rare history
 * numbers possible without treating never-seen values as equal to common ones
 * when a caller passes a mixed pool.
 */
const historyWeight = (
  frequencyMap: Map<number, number>,
  value: number,
): number => (frequencyMap.get(value) || 0) + 1;

const pickRandomUnique = (pool: number[], count: number): number[] => {
  if (count <= 0) {
    return [];
  }

  const available = pool.slice();
  const selected: number[] = [];

  while (selected.length < count && available.length > 0) {
    const index = randomInt(0, available.length - 1);
    selected.push(available.splice(index, 1)[0]);
  }

  return selected;
};

const pickWeightedUnique = (
  pool: number[],
  frequencyMap: Map<number, number>,
  count: number,
): number[] => {
  const available = pool.slice();
  const selected: number[] = [];

  while (selected.length < count && available.length > 0) {
    const totalWeight = available.reduce(
      (sum, value) => sum + historyWeight(frequencyMap, value),
      0,
    );

    if (totalWeight <= 0) {
      return selected.concat(
        pickRandomUnique(available, count - selected.length),
      );
    }

    let roll = randomUnitFloat() * totalWeight;
    let pickedIndex = 0;

    for (let i = 0; i < available.length; i += 1) {
      roll -= historyWeight(frequencyMap, available[i]);
      if (roll <= 0) {
        pickedIndex = i;
        break;
      }
    }

    selected.push(available.splice(pickedIndex, 1)[0]);
  }

  return selected;
};

const sumNumbers = (numbers: number[]): number =>
  numbers.reduce((total, value) => total + value, 0);

const countOdds = (numbers: number[]): number =>
  numbers.filter((value) => value % 2 !== 0).length;

const countLows = (numbers: number[]): number =>
  numbers.filter((value) => value <= 25).length;

const buildFrequencyMap = (
  draws: EuroJackpotDraw[],
  maxValue: number,
  key: "numbers" | "starNumbers",
): Map<number, number> => {
  const frequency = new Map<number, number>();
  range(1, maxValue).forEach((value) => frequency.set(value, 0));

  draws.forEach((draw) => {
    draw[key].forEach((value) => {
      frequency.set(value, (frequency.get(value) || 0) + 1);
    });
  });

  return frequency;
};

const sortByFrequency = (frequencyMap: Map<number, number>): number[] =>
  Array.from(frequencyMap.keys()).sort(
    (a, b) => (frequencyMap.get(b) || 0) - (frequencyMap.get(a) || 0),
  );

const buildOverdueList = (
  draws: EuroJackpotDraw[],
  maxValue: number,
  key: "numbers" | "starNumbers",
): number[] => {
  const lastSeen = new Map<number, number>();
  range(1, maxValue).forEach((value) => lastSeen.set(value, -1));

  draws.forEach((draw, index) => {
    draw[key].forEach((value) => {
      lastSeen.set(value, index);
    });
  });

  return range(1, maxValue).sort((a, b) => {
    const ageA = draws.length - 1 - (lastSeen.get(a) ?? -1);
    const ageB = draws.length - 1 - (lastSeen.get(b) ?? -1);
    if (ageA === ageB) {
      return a - b;
    }
    return ageB - ageA;
  });
};

const buildStats = (draws: EuroJackpotDraw[]) => {
  const allMainNumbers = range(MAIN_MIN, MAIN_MAX);
  const allEuroNumbers = range(EURO_MIN, EURO_MAX);

  const euroEraDraws = draws.filter(
    (draw) => !draw.date || draw.date >= EURO_2OF12_START_DATE,
  );
  const euroStatsDraws = euroEraDraws.length > 0 ? euroEraDraws : draws;

  const mainFrequency = buildFrequencyMap(draws, MAIN_MAX, "numbers");
  const euroFrequency = buildFrequencyMap(
    euroStatsDraws,
    EURO_MAX,
    "starNumbers",
  );

  const mainHistoryPool = historyPool(mainFrequency, allMainNumbers);
  const euroHistoryPool = historyPool(euroFrequency, allEuroNumbers);

  const mainSortedByFrequency = sortByFrequency(mainFrequency).filter(
    (value) => (mainFrequency.get(value) || 0) > 0,
  );
  const euroSortedByFrequency = sortByFrequency(euroFrequency).filter(
    (value) => (euroFrequency.get(value) || 0) > 0,
  );

  const recentDraws = draws.slice(Math.max(0, draws.length - 100));
  const recentMainFrequency = buildFrequencyMap(
    recentDraws,
    MAIN_MAX,
    "numbers",
  );
  const recentEuroDraws = euroStatsDraws.slice(
    Math.max(0, euroStatsDraws.length - 100),
  );
  const recentEuroFrequency = buildFrequencyMap(
    recentEuroDraws,
    EURO_MAX,
    "starNumbers",
  );
  const recentMainSortedByFrequency = sortByFrequency(
    recentMainFrequency,
  ).filter((value) => (recentMainFrequency.get(value) || 0) > 0);

  const mainOverdueSorted = buildOverdueList(draws, MAIN_MAX, "numbers").filter(
    (value) => (mainFrequency.get(value) || 0) > 0,
  );
  const euroOverdueSorted = buildOverdueList(
    euroStatsDraws,
    EURO_MAX,
    "starNumbers",
  ).filter((value) => (euroFrequency.get(value) || 0) > 0);

  const averageMainSum =
    draws.length > 0
      ? draws.reduce((total, draw) => total + sumNumbers(draw.numbers), 0) /
        draws.length
      : 135;

  return {
    allMainNumbers,
    allEuroNumbers,
    mainHistoryPool,
    euroHistoryPool,
    mainFrequency,
    euroFrequency,
    recentMainFrequency,
    recentEuroFrequency,
    mainSortedByFrequency,
    euroSortedByFrequency,
    recentMainSortedByFrequency,
    mainOverdueSorted,
    euroOverdueSorted,
    averageMainSum,
  };
};

type Stats = ReturnType<typeof buildStats>;

const statsCache = new WeakMap<RawEuroJackpotDraw[], Stats>();

const getStats = (rawData: RawEuroJackpotDraw[]): Stats => {
  const cached = statsCache.get(rawData);
  if (cached) {
    return cached;
  }
  const computed = buildStats(normalizeDraws(rawData));
  statsCache.set(rawData, computed);
  return computed;
};

const fillUniqueNumbers = (
  picked: number[],
  fallbackPool: number[],
  targetCount: number,
): number[] => {
  const unique = Array.from(
    new Set(picked.filter((value) => Number.isInteger(value))),
  );
  if (unique.length >= targetCount) {
    return unique.slice(0, targetCount);
  }
  const remaining = fallbackPool.filter((value) => !unique.includes(value));
  return unique.concat(
    pickRandomUnique(remaining, targetCount - unique.length),
  );
};

const pickEuroNumbers = (stats: Stats, strategy: StrategyId): number[] => {
  const hot = stats.euroSortedByFrequency.slice(0, 6);
  const mid = stats.euroSortedByFrequency.slice(4, 10);
  const overdue = stats.euroOverdueSorted.slice(0, 4);
  const history = stats.euroHistoryPool;
  const fallback = stats.allEuroNumbers;

  let chosen: number[];
  switch (strategy) {
    case "uniform-random":
      chosen = pickRandomUnique(fallback, 2);
      break;
    case "balanced-frequency": {
      const first =
        pickWeightedUnique(
          hot.length > 0 ? hot : history,
          stats.euroFrequency,
          1,
        )[0] ?? pickRandomUnique(fallback, 1)[0];
      const pool = mid.filter((value) => value !== first);
      const second = pickWeightedUnique(
        pool.length > 0 ? pool : history.filter((value) => value !== first),
        stats.euroFrequency,
        1,
      )[0];
      chosen = [first, second];
      break;
    }
    case "mild-hot-bias": {
      const first =
        pickWeightedUnique(
          hot.length > 0 ? hot : history,
          stats.euroFrequency,
          1,
        )[0] ?? pickRandomUnique(fallback, 1)[0];
      const secondaryPool = stats.euroSortedByFrequency
        .slice(6)
        .filter((value) => value !== first);
      const second = pickWeightedUnique(
        secondaryPool.length > 0
          ? secondaryPool
          : history.filter((value) => value !== first),
        stats.euroFrequency,
        1,
      )[0];
      chosen = [first, second];
      break;
    }
    case "overdue-light-cold": {
      const first =
        pickRandomUnique(overdue.length > 0 ? overdue : history, 1)[0] ??
        pickRandomUnique(fallback, 1)[0];
      const pool = hot.filter((value) => value !== first);
      const second = pickWeightedUnique(
        pool.length > 0 ? pool : history.filter((value) => value !== first),
        stats.euroFrequency,
        1,
      )[0];
      chosen = [first, second];
      break;
    }
    case "historical-shape":
      chosen = pickWeightedUnique(history, stats.recentEuroFrequency, 2);
      break;
    case "history-weighted-shape":
    default:
      chosen = pickWeightedUnique(history, stats.euroFrequency, 2);
      break;
  }

  return fillUniqueNumbers(chosen, fallback, 2).sort((a, b) => a - b);
};

const attemptWithConstraints = (
  attempts: number,
  generator: () => number[],
  isValid: (candidate: number[]) => boolean,
): number[] | null => {
  for (let i = 0; i < attempts; i += 1) {
    const candidate = generator();
    if (isValid(candidate)) {
      return candidate;
    }
  }
  return null;
};

const pickBalancedFrequency = (stats: Stats): number[] => {
  const hot = stats.recentMainSortedByFrequency.slice(0, 15);
  const cold = stats.mainSortedByFrequency.slice(-10);
  const mid = stats.mainSortedByFrequency.filter(
    (value) => !hot.includes(value) && !cold.includes(value),
  );

  const hotCount = randomInt(2, 3);
  const hotPicks = pickWeightedUnique(hot, stats.recentMainFrequency, hotCount);
  const midPool = mid.filter((value) => !hotPicks.includes(value));
  const fallbackPool = stats.mainSortedByFrequency.filter(
    (value) => !hotPicks.includes(value) && !cold.includes(value),
  );
  const fillPool = midPool.length >= 5 - hotCount ? midPool : fallbackPool;
  const midPicks = pickWeightedUnique(
    fillPool,
    stats.mainFrequency,
    5 - hotCount,
  );

  return [...hotPicks, ...midPicks];
};

/** History-weighted picks constrained to a typical past-draw shape. */
const pickHistoricalShape = (stats: Stats): number[] => {
  const minSum = Math.max(120, Math.floor(stats.averageMainSum - 15));
  const maxSum = Math.min(150, Math.ceil(stats.averageMainSum + 15));
  const pool = stats.mainHistoryPool;

  if (pool.length <= 5) {
    return pool.slice();
  }

  const candidate = attemptWithConstraints(
    600,
    () => pickWeightedUnique(pool, stats.mainFrequency, 5),
    (numbers) => {
      const sum = sumNumbers(numbers);
      const oddCount = countOdds(numbers);
      const lowCount = countLows(numbers);
      const highCount = numbers.length - lowCount;
      return (
        sum >= minSum &&
        sum <= maxSum &&
        oddCount >= 2 &&
        oddCount <= 3 &&
        lowCount >= 2 &&
        highCount >= 2
      );
    },
  );

  return candidate ?? pickWeightedUnique(pool, stats.mainFrequency, 5);
};

const pickMildHotBias = (stats: Stats): number[] => {
  const hot = stats.mainSortedByFrequency.slice(0, 15);
  const hotCount = randomInt(3, 4);
  const hotPicks = pickWeightedUnique(hot, stats.mainFrequency, hotCount);

  // Fillers stay history-sourced: mid-frequency band, weighted by past counts.
  const fillerPool = stats.mainSortedByFrequency
    .slice(10, 40)
    .filter((value) => !hotPicks.includes(value));
  const fallback = stats.mainHistoryPool.filter(
    (value) => !hotPicks.includes(value),
  );
  const rest = pickWeightedUnique(
    fillerPool.length >= 5 - hotCount ? fillerPool : fallback,
    stats.mainFrequency,
    5 - hotCount,
  );

  return [...hotPicks, ...rest];
};

const pickOverdueLightCold = (stats: Stats): number[] => {
  const overdue = stats.mainOverdueSorted.slice(0, 15);
  const hot = stats.mainSortedByFrequency.slice(0, 12);
  const overdueCount = randomInt(3, 4);
  const overduePicks = pickRandomUnique(overdue, overdueCount);
  const hotPool = hot.filter((value) => !overduePicks.includes(value));
  const hotPicks = pickWeightedUnique(
    hotPool.length > 0
      ? hotPool
      : stats.mainHistoryPool.filter((value) => !overduePicks.includes(value)),
    stats.mainFrequency,
    5 - overdueCount,
  );

  return [...overduePicks, ...hotPicks];
};

/** Weighted by full-history frequency, with light shape constraints. */
const pickHistoryWeightedShape = (stats: Stats): number[] => {
  const minSum = Math.max(110, Math.floor(stats.averageMainSum - 30));
  const maxSum = Math.min(170, Math.ceil(stats.averageMainSum + 30));
  const pool = stats.mainHistoryPool;

  if (pool.length <= 5) {
    return pool.slice();
  }

  const candidate = attemptWithConstraints(
    600,
    () => pickWeightedUnique(pool, stats.mainFrequency, 5),
    (numbers) => {
      const sum = sumNumbers(numbers);
      const oddCount = countOdds(numbers);
      const lowCount = countLows(numbers);
      const highCount = numbers.length - lowCount;
      return (
        sum >= minSum &&
        sum <= maxSum &&
        oddCount >= 1 &&
        oddCount <= 4 &&
        lowCount >= 1 &&
        highCount >= 1
      );
    },
  );

  return candidate ?? pickWeightedUnique(pool, stats.mainFrequency, 5);
};

const buildRationale = (
  strategy: StrategyId,
  numbers: number[],
  stats: Stats,
): string => {
  const sortedNumbers = numbers.slice().sort((a, b) => a - b);
  const sum = sumNumbers(sortedNumbers);
  const oddCount = countOdds(sortedNumbers);
  const lowCount = countLows(sortedNumbers);
  const highCount = sortedNumbers.length - lowCount;

  const hotSet = new Set(
    (strategy === "balanced-frequency"
      ? stats.recentMainSortedByFrequency
      : stats.mainSortedByFrequency
    ).slice(0, 15),
  );
  const overdueSet = new Set(stats.mainOverdueSorted.slice(0, 15));
  const hotHits = sortedNumbers.filter((value) => hotSet.has(value));
  const overdueHits = sortedNumbers.filter((value) => overdueSet.has(value));

  const pad = (value: number) => value.toString().padStart(2, "0");
  const hotText = hotHits.length > 0 ? ` (${hotHits.map(pad).join(", ")})` : "";
  const overdueText =
    overdueHits.length > 0 ? ` (${overdueHits.map(pad).join(", ")})` : "";

  switch (strategy) {
    case "uniform-random":
      return "Picked at random across all 50 main numbers and 12 Euro numbers, each with an equal chance.";
    case "balanced-frequency":
      return `A few numbers that showed up often lately${hotText}, balanced with mid-range picks from past draws.`;
    case "historical-shape":
      return `Picked from past results so the 5 main numbers look typical: they add up to ${sum}, with ${oddCount} odd, ${lowCount} low, and ${highCount} high.`;
    case "mild-hot-bias":
      return `Mostly numbers that have come up often${hotText}, paired with less common picks from past draws.`;
    case "overdue-light-cold":
      return `Mostly numbers that have been quiet lately${overdueText}, plus a few frequent picks${hotText}.`;
    case "history-weighted-shape":
    default:
      return "Each main number was weighted by how often it appeared in past draws.";
  }
};

const pickMainNumbers = (stats: Stats, strategyId: StrategyId): number[] => {
  switch (strategyId) {
    case "uniform-random":
      return pickRandomUnique(stats.allMainNumbers, 5);
    case "balanced-frequency":
      return pickBalancedFrequency(stats);
    case "historical-shape":
      return pickHistoricalShape(stats);
    case "mild-hot-bias":
      return pickMildHotBias(stats);
    case "overdue-light-cold":
      return pickOverdueLightCold(stats);
    case "history-weighted-shape":
    default:
      return pickHistoryWeightedShape(stats);
  }
};

const buildTicketOnce = (stats: Stats, strategy: Strategy): GeneratedTicket => {
  const numbers = fillUniqueNumbers(
    pickMainNumbers(stats, strategy.id),
    stats.allMainNumbers,
    5,
  ).sort((a, b) => a - b);
  const starNumbers = fillUniqueNumbers(
    pickEuroNumbers(stats, strategy.id),
    stats.allEuroNumbers,
    2,
  ).sort((a, b) => a - b);

  return {
    numbers,
    starNumbers,
    strategy: strategy.label,
    rationale: buildRationale(strategy.id, numbers, stats),
    disclaimer: DISCLAIMER,
    closing: CLOSING,
  };
};

export const generateTicket = (
  rawData: RawEuroJackpotDraw[],
): GeneratedTicket => {
  const stats = getStats(rawData);
  const strategy = nextStrategy();

  let bestTicket: GeneratedTicket | null = null;
  let bestOverlap = Number.POSITIVE_INFINITY;

  for (let attempt = 0; attempt < GENERATION_ATTEMPTS; attempt += 1) {
    const ticket = buildTicketOnce(stats, strategy);
    const overlap = recentTickets.reduce(
      (max, previous) =>
        Math.max(max, countShared(ticket.numbers, previous.numbers)),
      0,
    );

    if (!bestTicket || overlap < bestOverlap) {
      bestOverlap = overlap;
      bestTicket = ticket;
    }

    if (!isTooSimilarToRecent(ticket.numbers, ticket.starNumbers)) {
      rememberTicket(ticket.numbers, ticket.starNumbers);
      return ticket;
    }
  }

  const fallback = bestTicket as GeneratedTicket;
  rememberTicket(fallback.numbers, fallback.starNumbers);
  return fallback;
};

const typedEuroJackpotData: RawEuroJackpotDraw[] = euroJackpotData;

export const createInitialTicket = (): GeneratedTicket =>
  generateTicket(typedEuroJackpotData);

export const formatTicketForCopy = (
  numbers: number[],
  starNumbers: number[],
): string => {
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${numbers.map(pad).join(" ")} + ${starNumbers.map(pad).join(" ")}`;
};
