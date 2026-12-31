/* Renders the generated sounds away from the game's own thread. Started by loadSounds in sound-bank.js. */
import { renderBank } from './sound-bank.js';

onmessage = ({ data: sampleRate }) => {
  for (const sound of renderBank(sampleRate)) postMessage(sound, sound[1].channels.map((c) => c.buffer));
  close();
};
