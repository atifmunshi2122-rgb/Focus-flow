export interface CodeforcesSyncStats {
  handle: string;
  rating: number | null;
  maxRating: number | null;
  rank: string;
  uniqueSolvedRecent: number;
  streakDays: number;
  syncedAt: string;
}

export interface LeetCodeSyncStats {
  username: string;
  totalSolved: number;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  ranking: number | null;
  syncedAt: string;
}

export async function fetchCodeforcesLiveStats(handle: string): Promise<CodeforcesSyncStats> {
  const clean = handle.trim();
  if (!clean) throw new Error('Enter a Codeforces handle');

  const [infoRes, statusRes] = await Promise.all([
    fetch(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(clean)}`),
    fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(clean)}&from=1&count=250`),
  ]);

  if (!infoRes.ok) throw new Error(`Codeforces API error (${infoRes.status})`);
  const infoJson = await infoRes.json();
  if (infoJson.status !== 'OK' || !Array.isArray(infoJson.result) || infoJson.result.length === 0) {
    throw new Error(infoJson.comment || 'Codeforces handle not found');
  }
  const user = infoJson.result[0];

  const solvedKeys = new Set<string>();
  const activeDays = new Set<string>();
  if (statusRes.ok) {
    const statusJson = await statusRes.json();
    if (statusJson.status === 'OK' && Array.isArray(statusJson.result)) {
      for (const sub of statusJson.result) {
        if (sub.verdict === 'OK' && sub.problem) {
          solvedKeys.add(`${sub.problem.contestId ?? 'g'}_${sub.problem.index ?? sub.problem.name}`);
          if (typeof sub.creationTimeSeconds === 'number') {
            activeDays.add(new Date(sub.creationTimeSeconds * 1000).toISOString().slice(0, 10));
          }
        }
      }
    }
  }

  // Compute consecutive daily AC streak ending today or yesterday
  let streakDays = 0;
  const cursor = new Date();
  for (let i = 0; i < 60; i++) {
    const dayStr = cursor.toISOString().slice(0, 10);
    if (activeDays.has(dayStr)) {
      streakDays++;
    } else if (i > 0) {
      break;
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return {
    handle: user.handle || clean,
    rating: typeof user.rating === 'number' ? user.rating : null,
    maxRating: typeof user.maxRating === 'number' ? user.maxRating : null,
    rank: user.rank || 'Unrated',
    uniqueSolvedRecent: solvedKeys.size,
    streakDays,
    syncedAt: new Date().toISOString(),
  };
}

export async function fetchLeetCodeLiveStats(username: string): Promise<LeetCodeSyncStats> {
  const clean = username.trim();
  if (!clean) throw new Error('Enter a LeetCode username');

  const res = await fetch(`https://leetcode-stats-api.herokuapp.com/${encodeURIComponent(clean)}`);
  if (!res.ok) throw new Error(`LeetCode stats API error (${res.status})`);
  const data = await res.json();
  if (data.status === 'error' || typeof data.totalSolved !== 'number') {
    throw new Error(data.message || 'LeetCode username not found');
  }

  return {
    username: clean,
    totalSolved: data.totalSolved ?? 0,
    easySolved: data.easySolved ?? 0,
    mediumSolved: data.mediumSolved ?? 0,
    hardSolved: data.hardSolved ?? 0,
    ranking: typeof data.ranking === 'number' ? data.ranking : null,
    syncedAt: new Date().toISOString(),
  };
}
