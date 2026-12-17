#include <algorithm>
#include <iostream>
#include <limits>
#include <queue>
#include <string>
#include <vector>

using Graph = std::vector<std::vector<int>>;
using Matching = std::vector<int>; // 1-based student -> slot, 0 for unmatched

Matching first_fit(const Graph& edges, int slots) {
    Matching result(edges.size());
    std::vector<bool> taken(slots+1);
    for (size_t u = 1; u < edges.size(); ++u) {
        for (int v : edges[u]) {
            if (!taken[v]) {
                taken[v] = true;
                result[u] = v;
                break;
            }
        }
    }
    return result;
}

class HopcroftKarp {
    static constexpr int INF = std::numeric_limits<int>::max()/2;
    const Graph& edges;
    Matching left, right;
    std::vector<int> level;

    // The sentinel vertex 0 represents a free slot. Its level bounds each phase.
    bool layer() {
        std::queue<int> q;
        std::fill(level.begin(), level.end(), INF);
        for (size_t u=1; u<edges.size(); ++u) {
            if (!left[u]) { level[u]=0; q.push(static_cast<int>(u)); }
        }
        while (!q.empty()) {
            int u=q.front(); q.pop();
            if (level[u] >= level[0]) continue;
            for (int v : edges[u]) {
                int next=right[v];
                if (level[next]==INF) {
                    level[next]=level[u]+1;
                    if (next) q.push(next);
                }
            }
        }
        return level[0]!=INF;
    }
    bool augment(int u) {
        if (!u) return true;
        for (int v : edges[u]) {
            int next=right[v];
            if (level[next]==level[u]+1 && augment(next)) {
                left[u]=v;
                right[v]=u;
                return true;
            }
        }
        level[u]=INF; // no shortest augmenting path through u in this phase
        return false;
    }
public:
    HopcroftKarp(const Graph& graph,int slots)
        :edges(graph),left(graph.size()),right(slots+1),level(graph.size()) {}
    Matching solve() {
        while (layer()) {
            for (size_t u=1; u<edges.size(); ++u)
                if (!left[u]) augment(static_cast<int>(u));
        }
        return left;
    }
};

void print(const Matching& matched) {
    std::cout << std::count_if(matched.begin(),matched.end(),[](int x){return x!=0;}) << '\n';
    for (size_t u=1; u<matched.size(); ++u)
        if (matched[u]) std::cout << u << ' ' << matched[u] << '\n';
}

int main(int argc, char** argv) {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    int n,m,e;
    if (!(std::cin>>n>>m>>e) || n<0 || n>2000 || m<0 || m>2000 || e<0 || e>500000) return 1;
    Graph graph(n+1);
    for (int i=0; i<e; ++i) {
        int u,v;
        if (!(std::cin>>u>>v) || u<1 || u>n || v<1 || v>m) return 1;
        graph[u].push_back(v);
    }
    if (argc==2 && std::string(argv[1])=="--compare") print(first_fit(graph,m));
    print(HopcroftKarp(graph,m).solve());
}
