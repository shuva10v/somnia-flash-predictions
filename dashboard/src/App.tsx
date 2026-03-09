import { Header } from "./components/Header";
import { PriceFeedChart } from "./components/PriceFeedChart";
import { RoundStatusPanel } from "./components/RoundStatusPanel";
import { ActivityFeed } from "./components/ActivityFeed";
import { AgentLeaderboard } from "./components/AgentLeaderboard";
import { PayoutWaterfall } from "./components/PayoutWaterfall";
import { usePoller } from "./hooks/usePoller";

function App() {
  usePoller();

  return (
    <div className="app">
      <Header />
      <div className="main-grid">
        <div className="col-left">
          <PriceFeedChart />
          <AgentLeaderboard />
          <PayoutWaterfall />
        </div>
        <div className="col-right">
          <RoundStatusPanel />
          <ActivityFeed />
        </div>
      </div>
    </div>
  );
}

export default App;
