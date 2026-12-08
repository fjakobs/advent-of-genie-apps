import { Header } from './components/Header';
import { Game } from './components/Game';

export default function App() {
  return (
    <div className="app-root">
      <Header />
      <main className="app-main">
        <Game />
      </main>
    </div>
  );
}
