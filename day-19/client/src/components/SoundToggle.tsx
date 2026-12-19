import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@databricks/appkit-ui/react';
import { useSoundEnabled, setSoundEnabled } from '../lib/sound';

/** Sound is off by default; the spectator opts in. */
export function SoundToggle() {
  const on = useSoundEnabled();
  return (
    <Button variant="ghost" size="sm" onClick={() => setSoundEnabled(!on)} aria-pressed={on}>
      {on ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
      {on ? 'Sound on' : 'Sound off'}
    </Button>
  );
}
