import './styles/main.css';
import './styles/ui.css';
import { GameControllerM2 } from './game3d/GameControllerM2';

async function bootstrap(): Promise<void> {
  const canvasHost = document.getElementById('canvas-host');
  const uiRoot = document.getElementById('ui-layer');
  if (!canvasHost || !uiRoot) return;

  // M2 FULL REAL-3D CORE GAMEPLAY (Seeded Procedural Graveyard, v4 Characters, 3 Witch Variants, Souls, Chests, Combat)
  const game = new GameControllerM2(canvasHost, uiRoot);
  await game.init();
}

bootstrap().catch((err) => {
  console.error('Green Reaper M2 Real-3D failed to initialize:', err);
});
