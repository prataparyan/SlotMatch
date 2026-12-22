#include <algorithm>
#include <functional>
#include <iostream>
#include <limits>
#include <queue>
#include <string>
#include <utility>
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

// Unit-capacity min-cost max-flow. Keep sending flow until no augmenting
// path exists, even when scheduling one more student costs an old booking.
class Rescheduler {
    using Cost = long long;
    struct Edge { int to, reverse, cost; bool open; };
    int students, sink;
    std::vector<std::vector<Edge>> graph;
    std::vector<Cost> potential;
    std::vector<int> level;
    std::vector<size_t> cursor;

    void add(int u, int v, int cost) {
        int a = static_cast<int>(graph[u].size()), b = static_cast<int>(graph[v].size());
        graph[u].push_back({v, b, cost, true});
        graph[v].push_back({u, a, -cost, false});
    }
    Cost reduced(int u, const Edge& e) const {
        return e.cost + potential[u] - potential[e.to];
    }
    // Reweight residual edges so the cheapest augmenting paths have cost 0.
    bool shortest() {
        constexpr Cost INF = std::numeric_limits<Cost>::max()/2;
        std::vector<Cost> dist(graph.size(), INF);
        using Item = std::pair<Cost, int>;
        std::priority_queue<Item, std::vector<Item>, std::greater<Item>> q;
        dist[0] = 0;
        q.push({0, 0});
        while (!q.empty()) {
            auto [d, u] = q.top();
            q.pop();
            if (d != dist[u]) continue;
            for (const Edge& e : graph[u]) {
                if (!e.open) continue;
                Cost next = d + reduced(u, e);
                if (next < dist[e.to]) {
                    dist[e.to] = next;
                    q.push({next, e.to});
                }
            }
        }
        if (dist[sink] == INF) return false;
        for (int u = 0; u <= sink; ++u)
            potential[u] += std::min(dist[u], dist[sink]);
        return true;
    }
    // Batch equal-cost paths so dense drives don't need a shortest-path
    // search per appointment. Reverse edges can reroute earlier choices.
    bool layer() {
        std::fill(level.begin(), level.end(), -1);
        level[0] = 0;
        std::queue<int> q;
        q.push(0);
        while (!q.empty()) {
            int u = q.front();
            q.pop();
            for (const Edge& e : graph[u])
                if (e.open && level[e.to] < 0 && reduced(u, e) == 0) {
                    level[e.to] = level[u] + 1;
                    q.push(e.to);
                }
        }
        return level[sink] >= 0;
    }
    bool augment(int u) {
        if (u == sink) return true;
        for (auto& i = cursor[u]; i < graph[u].size(); ++i) {
            Edge& e = graph[u][i];
            if (e.open && level[e.to] == level[u]+1 && reduced(u, e) == 0 && augment(e.to)) {
                e.open = false;
                graph[e.to][e.reverse].open = true;
                return true;
            }
        }
        return false;
    }
public:
    Rescheduler(int n, int m) : students(n), sink(n+m+1), graph(sink+1),
        potential(sink+1), level(sink+1), cursor(sink+1) {
        for (int u = 1; u <= n; ++u) add(0, u, 0);
        for (int v = 1; v <= m; ++v) add(n+v, sink, 0);
    }
    void option(int u, int v, int cost) { add(u, students+v, cost); }
    Matching solve() {
        while (shortest()) {
            while (layer()) {
                std::fill(cursor.begin(), cursor.end(), 0);
                while (augment(0)) {}
            }
        }
        Matching result(students+1);
        for (int u = 1; u <= students; ++u)
            for (const Edge& e : graph[u])
                if (e.to != 0 && !e.open) result[u] = e.to - students;
        return result;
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
    const bool reschedule = argc == 2 && std::string(argv[1]) == "--reschedule";
    Rescheduler flow(reschedule ? n : 0, reschedule ? m : 0);
    for (int i=0; i<e; ++i) {
        int u,v;
        if (!(std::cin>>u>>v) || u<1 || u>n || v<1 || v>m) return 1;
        graph[u].push_back(v);
        if (reschedule) {
            int cost;
            if (!(std::cin >> cost) || cost < 0 || cost > n+2) return 1;
            flow.option(u, v, cost);
        }
    }
    if (reschedule || (argc==2 && std::string(argv[1])=="--compare")) print(first_fit(graph,m));
    print(reschedule ? flow.solve() : HopcroftKarp(graph,m).solve());
}
