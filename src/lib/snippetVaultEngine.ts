export interface CodeSnippet {
  id: string;
  title: string;
  language: string;
  tags: string[];
  code: string;
}

export const STARTER_SNIPPETS: CodeSnippet[] = [
  {
    id: 'snip_cpp_fastio',
    title: 'C++ Competitive Fast I/O + Boilerplate',
    language: 'C++',
    tags: ['cpp', 'dsa', 'cp', 'template'],
    code: `#include <bits/stdc++.h>
using namespace std;
int main() {
  ios::sync_with_stdio(false);
  cin.tie(nullptr);
  return 0;
}`,
  },
  {
    id: 'snip_py_dijkstra',
    title: 'Python Dijkstra Shortest Path (Heapq)',
    language: 'Python',
    tags: ['python', 'graph', 'dsa', 'dijkstra'],
    code: `import heapq
def dijkstra(adj, src):
    dist = {src: 0}
    pq = [(0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        for v, w in adj[u]:
            if d + w < dist.get(v, 1e18):
                dist[v] = d + w
                heapq.heappush(pq, (dist[v], v))
    return dist`,
  },
  {
    id: 'snip_sql_nth',
    title: 'SQL Nth Highest Salary (DENSE_RANK)',
    language: 'SQL',
    tags: ['sql', 'dbms', 'interview', 'window'],
    code: `SELECT salary FROM (
  SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS rnk
  FROM employees
) t WHERE rnk = 2;`,
  },
  {
    id: 'snip_vhdl_dff',
    title: 'VHDL Rising-Edge D Flip-Flop',
    language: 'VHDL',
    tags: ['vhdl', 'coa', 'digital', 'flipflop'],
    code: `process(clk, rst)
begin
  if rst = '1' then q <= '0';
  elsif rising_edge(clk) then q <= d;
  end if;
end process;`,
  },
  {
    id: 'snip_coa_amat',
    title: 'COA Cache AMAT & Speedup Formulas',
    language: 'Formula',
    tags: ['coa', 'cache', 'amat', 'amdahl'],
    code: `AMAT = Hit_Time + (Miss_Rate * Miss_Penalty)
Amdahl Speedup = 1 / ((1 - f) + (f / s))
CPI_effective = CPI_ideal + Memory_Stall_Cycles_per_Inst`,
  },
  {
    id: 'snip_mac_port',
    title: 'Mac Terminal: Kill Process on Port',
    language: 'Shell',
    tags: ['mac', 'terminal', 'port', 'lsof'],
    code: `lsof -ti :3000 | xargs kill -9`,
  },
];

const SNIPPET_STORAGE_PREFIX = 'ff_snippet_vault_v1_';

export function loadSnippets(uid?: string | null): CodeSnippet[] {
  const key = `${SNIPPET_STORAGE_PREFIX}${uid || 'usr_guest'}`;
  if (typeof window === 'undefined') return STARTER_SNIPPETS;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return STARTER_SNIPPETS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : STARTER_SNIPPETS;
  } catch {
    return STARTER_SNIPPETS;
  }
}

export function saveSnippets(snippets: CodeSnippet[], uid?: string | null): void {
  if (typeof window === 'undefined') return;
  const key = `${SNIPPET_STORAGE_PREFIX}${uid || 'usr_guest'}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(snippets));
  } catch {
    // ignore
  }
}

export function searchSnippets(query: string, uid?: string | null): CodeSnippet[] {
  const q = query.trim().toLowerCase();
  const list = loadSnippets(uid);
  if (!q) return list;
  return list.filter(
    (s) =>
      s.title.toLowerCase().includes(q) ||
      s.language.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q))
  );
}

