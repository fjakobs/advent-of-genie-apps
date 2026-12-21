import { AdventHeader } from './components/AdventHeader';
import { Explorer } from './explorer/Explorer';

export default function App() {
  return (
    <div className="flex h-full flex-col">
      <AdventHeader />
      <Explorer />
    </div>
  );
}
