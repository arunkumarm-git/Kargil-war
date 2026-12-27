/* Sets globalThis.THREE before classic KargilAssets executes. */
import * as THREE from 'three';

globalThis.THREE = THREE;
export default THREE;
export { THREE };
