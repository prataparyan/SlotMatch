#include <algorithm>
#include <chrono>
#include <functional>
#include <iostream>
#include <limits>
#include <queue>
#include <string>
#include <utility>
#include <vector>

using Graph = std::vector<std::vector<int>>;
using Matching = std::vector<int>; // 1-based student -> slot, 0 for unmatched

// The normal solver instantiates these routines with a no-op observer. Lab
// playback observes the same loops without adding tracing to timed runs.
struct IgnoreStep {
    void operator()(const char*, int, int) const {}
};

template<class Observer = IgnoreStep>
Matching first_fit(const Graph& edges, int slots, Observer step = {}) {
    Matching result(edges.size());
    std::vector<bool> taken(slots+1);
    for (size_t u = 1; u < edges.size(); ++u) {
        for (int v : edges[u]) {
            if (!taken[v]) {
                taken[v] = true;
                result[u] = v;
                step("take", u, v);
                break;
            }
            step("busy", u, v);
        }
        if (!result[u]) step("miss", u, 0);
    }
    return result;
}

template<class Observer = IgnoreStep>
class HopcroftKarp {
    static constexpr int INF = std::numeric_limits<int>::max()/2;
    const Graph& edges;
    Matching left, right;
    std::vector<int> level;
    Observer step;

    // The sentinel vertex 0 represents a free slot. Its level bounds each phase.
    bool layer() {
        step("bfs", 0, 0);
        std::queue<int> q;
        std::fill(level.begin(), level.end(), INF);
        for (size_t u=1; u<edges.size(); ++u) {
            if (!left[u]) { level[u]=0; q.push(static_cast<int>(u)); }
        }
        while (!q.empty()) {
            int u=q.front(); q.pop();
            if (level[u] >= level[0]) continue;
            step("visit", u, 0);
            for (int v : edges[u]) {
                int next=right[v];
                if (level[next]==INF) {
                    level[next]=level[u]+1;
                    step("discover", u, v);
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
            if (level[next]!=level[u]+1) continue;
            step("follow", u, v);
            if (augment(next)) {
                left[u]=v;
                right[v]=u;
                return true;
            }
            step("backtrack", u, v);
        }
        level[u]=INF; // no shortest augmenting path through u in this phase
        return false;
    }
public:
    HopcroftKarp(const Graph& graph,int slots, Observer observer = {})
        :edges(graph),left(graph.size()),right(slots+1),level(graph.size()),step(observer) {}
    Matching solve() {
        while (layer()) {
            for (size_t u=1; u<edges.size(); ++u) {
                if (left[u]) continue;
                step("dfs", u, 0);
                // Show the whole flip atomically, after recursion unwinds.
                bool found = augment(static_cast<int>(u));
                step(found ? "flip" : "dead", u, 0);
            }
        }
        return left;
    }
};

// These graphs are tiny. Time batches without events, I/O or process startup,
// consuming a result each time, then report median nanoseconds per solve.
template<class Run>
long long time_lab(Run run, int students) {
    constexpr int repetitions = 256;
    volatile int checksum = 0;
    std::vector<long long> batches;
    for (int batch = 0; batch < 9; ++batch) {
        auto start = std::chrono::steady_clock::now();
        for (int i = 0; i < repetitions; ++i)
            checksum += run()[1 + i % students];
        auto elapsed = std::chrono::steady_clock::now() - start;
        batches.push_back(std::chrono::duration_cast<std::chrono::nanoseconds>(elapsed).count());
    }
    std::sort(batches.begin(), batches.end());
    return batches[batches.size()/2] / repetitions;
}

void run_lab(const Graph& graph, int slots) {
    const int n = static_cast<int>(graph.size()) - 1;
    auto greedy = time_lab([&]{ return first_fit(graph, slots); }, n);
    auto optimal = time_lab([&]{ return HopcroftKarp(graph, slots).solve(); }, n);
    bool comma = false;
    auto step = [&](const char* kind, int u, int v) {
        if (comma) std::cout << ',';
        std::cout << "[\"" << kind << "\"," << u << ',' << v << ']';
        comma = true;
    };
    std::cout << "{\"greedy\":{\"ns\":" << greedy << ",\"steps\":[";
    first_fit(graph, slots, step);
    comma = false;
    std::cout << "]},\"optimized\":{\"ns\":" << optimal << ",\"steps\":[";
    HopcroftKarp(graph, slots, step).solve();
    std::cout << "]}}\n";
}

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
    const bool lab = argc == 2 && std::string(argv[1]) == "--lab";
    if (lab && (n < 1 || n > 6 || m < 1 || m > 6 || e > 36)) return 1;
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
    if (lab) {
        run_lab(graph, m);
        return 0;
    }
    if (reschedule || (argc==2 && std::string(argv[1])=="--compare")) print(first_fit(graph,m));
    print(reschedule ? flow.solve() : HopcroftKarp(graph,m).solve());
}
